'use strict';

/**
 * Radar de Compras — extração de produto a partir de um link colado pelo usuário.
 *
 * POST /.netlify/functions/extrair   body JSON {"url":"..."}
 * Sucesso 200: {"ok":true,"produto":{...},"avisos":[...]}
 * Erro:        {"ok":false,"erro":{"codigo":"...","mensagem":"..."},"urlLimpa":"..."|null}
 *
 * Sem dependências externas: só Node nativo (fetch global, dns, net).
 *
 * Ordem de extração (da fonte mais confiável para a mais fraca):
 *   1. Shopify  — /products/<handle>.js no mesmo host (JSON público da loja)
 *   2. JSON-LD  — <script type="application/ld+json"> com @type Product
 *   3. Open Graph — og:title / og:image / product:price:amount
 *   4. Slug     — nome humanizado do caminho da URL, com aviso explícito de
 *                 que preço/imagem NÃO foram confirmados (reserva honesta)
 *
 * Segurança (SSRF): a URL é validada (só http/https, sem credenciais, porta
 * 80/443 ou ausente), nomes internos e IPs privados/reservados são bloqueados,
 * o DNS é resolvido e TODOS os endereços precisam ser públicos antes de
 * buscar, e cada redirect é seguido manualmente revalidando destino + DNS.
 * Sem cookies, sem credenciais, User-Agent identificado, timeout total curto
 * e teto de tamanho da resposta com aborto ao passar.
 *
 * LIMITE HONESTO (TOCTOU / DNS rebinding): validamos o DNS e depois o fetch
 * resolve o hostname de novo por conta própria. Entre a validação e a conexão
 * existe uma janela em que um DNS malicioso poderia trocar a resposta por um
 * IP privado (rebinding com TTL 0). Fechar isso de verdade exigiria conectar
 * no IP já validado fixando SNI/Host/certificado manualmente, o que o fetch
 * nativo não expõe. As defesas aqui (validar todos os endereços, revalidar a
 * cada redirect, não enviar credenciais/cookies, timeout e teto de tamanho,
 * só devolver campos de produto) reduzem muito o risco, mas NÃO são proteção
 * absoluta contra rebinding. Não trate este endpoint como fronteira para
 * segredos: ele não tem acesso a nenhum.
 */

const dns = require('node:dns').promises;
const net = require('node:net');

const TIMEOUT_TOTAL_MS = 8000; // orçamento total: Shopify + HTML + redirects
const MAX_REDIRECTS = 4;
const MAX_RESPOSTA_BYTES = 1_500_000; // ~1,5 MB, aborta ao passar
const MAX_BODY_BYTES = 16_384; // link com rastreamento cabe folgado
const MAX_URL_CHARS = 4096;
const USER_AGENT =
  'RadarDeCompras/1.0 (+https://radar-de-compras.netlify.app; extracao de produto a pedido do usuario)';

// ---------------------------------------------------------------------------
// Erro tipado: codigo do contrato + status HTTP + mensagem clara em pt-BR
// ---------------------------------------------------------------------------
class ErroExtracao extends Error {
  constructor(codigo, status, mensagem) {
    super(mensagem);
    this.codigo = codigo; // url-invalida | bloqueado | nao-extraido | timeout | interno
    this.status = status;
    this.mensagem = mensagem;
  }
}

function respostaJson(status, objeto) {
  return {
    statusCode: status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify(objeto),
  };
}

function erroResposta(erro, urlLimpa) {
  return respostaJson(erro.status, {
    ok: false,
    erro: { codigo: erro.codigo, mensagem: erro.mensagem },
    urlLimpa: urlLimpa || null,
  });
}

// ---------------------------------------------------------------------------
// Limpeza de rastreamento
// ---------------------------------------------------------------------------
// Denylist: parâmetros de anúncio/medição saem; o resto fica (variant, id,
// tamanho, cor etc. são funcionais e podem mudar o produto/preço).
const PARAMS_RASTREIO = new Set([
  'fbclid', 'gclid', 'dclid', 'msclkid', 'yclid', 'twclid', 'ttclid',
  'igshid', 'mc_cid', 'mc_eid', '_ga', '_gl', '_hsenc', '_hsmi', 'mkt_tok',
  'srsltid', 'gad_source', 'gad_campaignid', 'gbraid', 'wbraid', 'li_fat_id',
  'epik', 'rb_clickid', 's_cid', 'vero_id', 'wickedid', 'trk', 'campaign_id',
  'ad_id', 'adgroup_id', 'adset_id', 'media_type', 'ref', 'ref_src',
  'referrer', 'source_campaign', 'hsa_acc', 'hsa_cam', 'hsa_grp', 'hsa_ad',
  'hsa_src', 'hsa_tgt', 'hsa_kw', 'hsa_mt', 'hsa_net', 'hsa_ver',
]);
const PREFIXOS_RASTREIO = ['utm_', 'sol_', 'pk_', 'mtm_', 'hsa_'];

function ehRastreio(nome) {
  const n = nome.toLowerCase();
  return PARAMS_RASTREIO.has(n) || PREFIXOS_RASTREIO.some((p) => n.startsWith(p));
}

/** Devolve uma cópia da URL sem rastreamento, sem credenciais e sem fragmento. */
function limparUrlObj(url) {
  const limpa = new URL(url.toString());
  limpa.username = '';
  limpa.password = '';
  limpa.hash = '';
  limpa.hostname = limpa.hostname.toLowerCase().replace(/\.$/, '');
  const remover = [];
  for (const nome of limpa.searchParams.keys()) {
    if (ehRastreio(nome)) remover.push(nome);
  }
  for (const nome of remover) limpa.searchParams.delete(nome);
  return limpa;
}

/** limparUrl(entrada: string|URL) -> string (urlLimpa). Lança se não parsear. */
function limparUrl(entrada) {
  const url = entrada instanceof URL ? entrada : new URL(String(entrada));
  return limparUrlObj(url).toString();
}

// ---------------------------------------------------------------------------
// SSRF: IPs públicos, nomes internos, estrutura da URL e DNS
// ---------------------------------------------------------------------------
function ipv4ParaNumero(ip) {
  const partes = ip.split('.');
  if (partes.length !== 4) return null;
  let n = 0;
  for (const parte of partes) {
    if (!/^\d{1,3}$/.test(parte)) return null;
    const v = Number(parte);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

// Faixas IPv4 que nunca são destino público legítimo de produto.
const FAIXAS_IPV4_BLOQUEADAS = [
  ['0.0.0.0', 8], // "esta rede" / não especificado
  ['10.0.0.0', 8], // privado
  ['100.64.0.0', 10], // CGNAT (compartilhado)
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local (inclui metadata 169.254.169.254)
  ['172.16.0.0', 12], // privado
  ['192.0.0.0', 24], // IETF special registry
  ['192.0.2.0', 24], // TEST-NET-1 (documentação)
  ['192.88.99.0', 24], // 6to4 relay (depreciado)
  ['192.168.0.0', 16], // privado
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // TEST-NET-2
  ['203.0.113.0', 24], // TEST-NET-3
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reservado (inclui 255.255.255.255)
].map(([base, bits]) => ({ base: ipv4ParaNumero(base), bits }));

function ipv4EhPublico(ip) {
  const n = ipv4ParaNumero(ip);
  if (n === null) return false;
  for (const { base, bits } of FAIXAS_IPV4_BLOQUEADAS) {
    const mascara = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    if ((n & mascara) >>> 0 === (base & mascara) >>> 0) return false;
  }
  return true;
}

/** Expande IPv6 para 8 grupos de 16 bits; null se inválido. */
function expandirIpv6(ip) {
  let texto = ip.toLowerCase();
  // Cauda IPv4 embutida (::ffff:127.0.0.1) vira dois grupos hex.
  const m = texto.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (m) {
    const n = ipv4ParaNumero(m[1]);
    if (n === null) return null;
    texto =
      texto.slice(0, texto.length - m[1].length) +
      Math.floor(n / 65536).toString(16) +
      ':' +
      (n % 65536).toString(16);
  }
  const [esquerda, direita] = texto.split('::');
  const parse = (s) => (s ? s.split(':').filter(Boolean).map((g) => parseInt(g, 16)) : []);
  let grupos;
  if (direita === undefined) {
    grupos = parse(esquerda);
  } else {
    const e = parse(esquerda);
    const d = parse(direita);
    if (e.length + d.length > 8) return null;
    grupos = [...e, ...Array(8 - e.length - d.length).fill(0), ...d];
  }
  if (grupos.length !== 8 || grupos.some((g) => Number.isNaN(g) || g < 0 || g > 0xffff)) {
    return null;
  }
  return grupos;
}

function ipv6EhPublico(ip) {
  const g = expandirIpv6(ip);
  if (!g) return false;
  // IPv4-mapeado ::ffff:a.b.c.d — julga pelo IPv4 embutido.
  if (g.slice(0, 5).every((v) => v === 0) && g[5] === 0xffff) {
    return ipv4EhPublico(
      [g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff].join('.'),
    );
  }
  // Só unicast global 2000::/3; fora disso é loopback (::1), link-local
  // (fe80::/10), unique-local (fc00::/7), multicast (ff00::/8), NAT64 etc.
  if ((g[0] & 0xe000) !== 0x2000) return false;
  if (g[0] === 0x2001 && g[1] === 0x0db8) return false; // documentação
  if (g[0] === 0x2001 && g[1] === 0x0000) return false; // Teredo (embute IPv4)
  if (g[0] === 0x2001 && (g[1] & 0xfff0) === 0x0020) return false; // ORCHIDv2
  if (g[0] === 0x2002) return false; // 6to4 (embute IPv4)
  return true;
}

/** true somente para IP público roteável (v4 ou v6). */
function ipEhPublico(ip) {
  const tipo = net.isIP(ip);
  if (tipo === 4) return ipv4EhPublico(ip);
  if (tipo === 6) return ipv6EhPublico(ip);
  return false;
}

/** Nomes que nunca devem ser buscados, mesmo antes do DNS. */
function hostNomeBloqueado(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (host.includes('%')) return true; // zone id IPv6 e afins
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (/\.(local|internal|intranet|lan|home|corp)$/.test(host)) return true;
  if (host === 'metadata.google.internal' || host === 'instance-data') return true;
  // Nome sem ponto (ex.: "intranet", "servidor") é nome interno, não site.
  if (!host.includes('.') && !net.isIP(host)) return true;
  return false;
}

/**
 * Validação estrutural síncrona (sem rede). Lança ErroExtracao.
 * Host interno/IP privado vira "bloqueado" mesmo se a porta também for
 * inválida (ex.: http://localhost:8888/ é bloqueio SSRF, não só URL ruim).
 */
function validarUrlEstrutura(url) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ErroExtracao('url-invalida', 400, 'O link precisa começar com http:// ou https://.');
  }
  if (url.username || url.password) {
    throw new ErroExtracao(
      'url-invalida',
      400,
      'O link traz usuário/senha embutidos e não pode ser usado. Cole o link público do produto.',
    );
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (!ipEhPublico(host)) {
      throw new ErroExtracao('bloqueado', 422, 'Esse endereço é interno/privado e não pode ser acessado.');
    }
  } else if (hostNomeBloqueado(host)) {
    throw new ErroExtracao('bloqueado', 422, 'Esse endereço é interno/local e não pode ser acessado.');
  }
  if (url.port && url.port !== '80' && url.port !== '443') {
    throw new ErroExtracao('url-invalida', 400, 'O link usa uma porta não permitida (só 80/443).');
  }
  return url;
}

/**
 * Validação completa do destino: estrutura + DNS.
 * TODOS os endereços resolvidos precisam ser públicos; um único privado
 * bloqueia (senão o fetch poderia escolher justamente ele).
 */
async function validarDestino(url) {
  try {
    validarUrlEstrutura(url);
  } catch (e) {
    // Marca bloqueio de destino (SSRF) p/ o fluxo não tentar de novo no
    // mesmo host pela outra rota. Propriedade interna, nunca serializada.
    if (e instanceof ErroExtracao && e.codigo === 'bloqueado') e.bloqueioDestino = true;
    throw e;
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) return { url, enderecos: [host] };

  let registros;
  let relogioDns = null;
  try {
    // dns.lookup não aceita timeout: corrida com um teto curto (como na
    // buscar-loja) para um DNS travado não segurar a função além do
    // orçamento da requisição.
    registros = await Promise.race([
      dns.lookup(host, { all: true, verbatim: true }),
      new Promise((_, rejeitar) => {
        relogioDns = setTimeout(() => rejeitar(new Error('dns-tempo')), 4000);
      }),
    ]);
  } catch {
    throw new ErroExtracao(
      'nao-extraido',
      422,
      'Não consegui localizar esse site (o endereço não resolveu). Confira o link.',
    );
  } finally {
    if (relogioDns) clearTimeout(relogioDns);
  }
  if (!registros || registros.length === 0) {
    throw new ErroExtracao('nao-extraido', 422, 'Não consegui localizar esse site. Confira o link.');
  }
  const enderecos = registros.map((r) => r.address);
  if (!enderecos.every(ipEhPublico)) {
    const erro = new ErroExtracao(
      'bloqueado',
      422,
      'Esse site aponta para um endereço interno/privado e foi bloqueado por segurança.',
    );
    erro.bloqueioDestino = true;
    throw erro;
  }
  return { url, enderecos };
}

// ---------------------------------------------------------------------------
// Busca segura: redirects manuais revalidados, timeout, teto de tamanho
// ---------------------------------------------------------------------------
const TIPOS_HTML = new Set(['text/html', 'application/xhtml+xml']);
const TIPOS_JSON = new Set([
  'application/json',
  'text/json',
  'application/ld+json',
  // Exceção estreita: o endpoint .js da Shopify responde text/javascript.
  // O corpo é tratado SOMENTE como JSON (JSON.parse), nunca executado.
  'text/javascript',
  'application/javascript',
]);

async function lerCorpoComLimite(res, controlador) {
  const declarado = Number(res.headers.get('content-length'));
  if (Number.isFinite(declarado) && declarado > MAX_RESPOSTA_BYTES) {
    controlador.abort();
    throw new ErroExtracao('nao-extraido', 422, 'A página é grande demais para extrair automaticamente.');
  }
  if (!res.body || typeof res.body.getReader !== 'function') {
    const texto = await res.text();
    if (Buffer.byteLength(texto) > MAX_RESPOSTA_BYTES) {
      throw new ErroExtracao('nao-extraido', 422, 'A página é grande demais para extrair automaticamente.');
    }
    return texto;
  }
  const leitor = res.body.getReader();
  const pedacos = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPOSTA_BYTES) {
      controlador.abort();
      try { await leitor.cancel(); } catch { /* já abortado */ }
      throw new ErroExtracao('nao-extraido', 422, 'A página é grande demais para extrair automaticamente.');
    }
    pedacos.push(Buffer.from(value));
  }
  const bytes = Buffer.concat(pedacos);
  const tipo = res.headers.get('content-type') || '';
  const charset = (tipo.match(/charset=([\w-]+)/i) || [])[1];
  try {
    return new TextDecoder(charset || 'utf-8').decode(bytes);
  } catch {
    return bytes.toString('utf8');
  }
}

/**
 * Busca `urlInicial` seguindo redirects manualmente (máx. MAX_REDIRECTS),
 * revalidando URL + DNS a cada salto. `aceitar`: 'html' | 'json'.
 * Devolve { texto, urlFinal }. Lança ErroExtracao com código do contrato.
 */
async function buscarSeguro(urlInicial, { deadline, aceitar }) {
  let atual = urlInicial;
  for (let salto = 0; ; salto++) {
    await validarDestino(atual);

    const restante = deadline - Date.now();
    if (restante <= 0) {
      throw new ErroExtracao('timeout', 502, 'O site demorou demais para responder.');
    }
    const controlador = new AbortController();
    let estourouTempo = false;
    const relogio = setTimeout(() => {
      estourouTempo = true;
      controlador.abort();
    }, restante);

    let res;
    try {
      res = await fetch(atual.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controlador.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept:
            aceitar === 'json'
              ? 'application/json, text/javascript;q=0.9'
              : 'text/html, application/xhtml+xml;q=0.9',
          'Accept-Language': 'pt-BR, pt;q=0.9',
          // Sem Cookie/Authorization de propósito: nada de credencial nossa
          // ou do usuário vai para o site de destino.
        },
      });
    } catch (e) {
      clearTimeout(relogio);
      if (estourouTempo || (e && e.name === 'AbortError')) {
        throw new ErroExtracao('timeout', 502, 'O site demorou demais para responder.');
      }
      const causa = (e && e.cause && e.cause.code) || '';
      if (causa === 'ENOTFOUND' || causa === 'EAI_AGAIN') {
        throw new ErroExtracao('nao-extraido', 422, 'Não consegui localizar esse site. Confira o link.');
      }
      throw new ErroExtracao(
        'nao-extraido',
        422,
        'Não consegui acessar esse site agora (conexão falhou). Tente de novo ou salve manualmente.',
      );
    }

    try {
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const destino = res.headers.get('location');
        try { if (res.body) await res.body.cancel(); } catch { /* ignora */ }
        if (!destino) {
          throw new ErroExtracao('nao-extraido', 422, 'O site redirecionou sem dizer para onde.');
        }
        if (salto >= MAX_REDIRECTS) {
          throw new ErroExtracao('nao-extraido', 422, 'O site redirecionou vezes demais (possível loop).');
        }
        let proxima;
        try {
          proxima = new URL(destino, atual);
        } catch {
          throw new ErroExtracao('nao-extraido', 422, 'O site redirecionou para um endereço inválido.');
        }
        // Redirect também perde rastreamento/credenciais antes do próximo salto.
        atual = limparUrlObj(proxima);
        continue;
      }

      if (res.status !== 200) {
        try { if (res.body) await res.body.cancel(); } catch { /* ignora */ }
        if (res.status === 401 || res.status === 403 || res.status === 429) {
          throw new ErroExtracao(
            'bloqueado',
            422,
            res.status === 429
              ? 'O site limitou o acesso automático agora (muitas requisições).'
              : 'O site bloqueou o acesso automático (pode exigir login ou ter proteção anti-robô).',
          );
        }
        if (res.status === 404 || res.status === 410) {
          throw new ErroExtracao('nao-extraido', 422, 'A página do produto não foi encontrada (pode ter saído do ar).');
        }
        throw new ErroExtracao('nao-extraido', 422, `O site respondeu com erro (HTTP ${res.status}).`);
      }

      const tipoBruto = (res.headers.get('content-type') || '').toLowerCase();
      const mime = tipoBruto.split(';')[0].trim();
      const aceitos = aceitar === 'json' ? TIPOS_JSON : TIPOS_HTML;
      if (mime && !aceitos.has(mime)) {
        controlador.abort();
        throw new ErroExtracao(
          'nao-extraido',
          422,
          'Esse link não aponta para uma página de produto (conteúdo de outro tipo).',
        );
      }

      const texto = await lerCorpoComLimite(res, controlador);
      // Sem content-type: só aceita se o corpo realmente parece HTML/JSON.
      if (!mime) {
        const inicio = texto.trimStart().slice(0, 64).toLowerCase();
        const parece =
          aceitar === 'json'
            ? inicio.startsWith('{') || inicio.startsWith('[')
            : inicio.startsWith('<!doctype html') || inicio.startsWith('<html');
        if (!parece) {
          throw new ErroExtracao('nao-extraido', 422, 'Esse link não aponta para uma página de produto.');
        }
      }
      return { texto, urlFinal: atual };
    } catch (e) {
      if (e instanceof ErroExtracao) throw e;
      if (estourouTempo || (e && e.name === 'AbortError')) {
        throw new ErroExtracao('timeout', 502, 'O site demorou demais para responder.');
      }
      throw new ErroExtracao('nao-extraido', 422, 'Não consegui ler a página do produto.');
    } finally {
      clearTimeout(relogio);
    }
  }
}

// ---------------------------------------------------------------------------
// Utilidades de texto/preço
// ---------------------------------------------------------------------------
function decodificarEntidades(texto) {
  return String(texto)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function textoLimpo(valor, max = 300) {
  if (typeof valor !== 'string') return null;
  const t = decodificarEntidades(valor).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
}

/** Aceita 149.9, "149.90", "R$ 149,90", "1.299,90", "149,90". */
function parsePreco(valor) {
  if (typeof valor === 'number') {
    return Number.isFinite(valor) && valor > 0 ? Math.round(valor * 100) / 100 : null;
  }
  if (typeof valor !== 'string') return null;
  let s = valor.replace(/[^\d.,]/g, '').trim();
  if (!s) return null;
  if (s.includes(',') && s.includes('.')) {
    // Formato pt-BR: ponto é milhar, vírgula é decimal (último separador manda).
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function formatarPreco(preco, moeda) {
  if (preco === null || preco === undefined) return null;
  try {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: moeda || 'BRL' })
      .format(preco)
      .replace(/\u00a0/g, ' ');
  } catch {
    return `R$ ${preco.toFixed(2).replace('.', ',')}`;
  }
}

function imagemValida(valor, base) {
  if (typeof valor !== 'string' || !valor.trim()) return null;
  try {
    const u = new URL(valor.trim(), base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    // CDN costuma vir como //cdn... — URL resolve com o esquema da base.
    // Imagem sempre https: a CSP do site só aceita img-src https: (imagem
    // http seria bloqueada no navegador e viraria placeholder), e http em
    // página https ainda seria mixed content. QA 2026-12-20.
    if (u.protocol === 'http:') u.protocol = 'https:';
    return u.toString();
  } catch {
    return null;
  }
}

function dominioDe(url) {
  return url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
}

/** Monta o produto no formato exato do contrato, com avisos honestos. */
function montarProduto(dados, urlLimpaObj, fonte, avisosExtras = []) {
  const avisos = [...avisosExtras];
  const nome = textoLimpo(dados.nome);
  if (!nome) return null;
  const preco = parsePreco(dados.preco);
  const moeda =
    typeof dados.moeda === 'string' && /^[A-Za-z]{3}$/.test(dados.moeda.trim())
      ? dados.moeda.trim().toUpperCase()
      : 'BRL';
  const imagem = imagemValida(dados.imagem, urlLimpaObj);
  if (preco === null) avisos.push('Preço não confirmado na página; confira antes de salvar.');
  if (!imagem) avisos.push('Imagem não confirmada na página.');
  return {
    produto: {
      nome,
      lojaNome: textoLimpo(dados.lojaNome, 120),
      dominio: dominioDe(urlLimpaObj),
      preco,
      precoTexto: formatarPreco(preco, moeda),
      moeda,
      imagem,
      categoria: textoLimpo(dados.categoria, 120),
      urlLimpa: urlLimpaObj.toString(),
      fonte,
    },
    avisos,
  };
}

// ---------------------------------------------------------------------------
// 1) Shopify — /products/<handle>.js
// ---------------------------------------------------------------------------
function handleShopify(url) {
  const m = url.pathname.match(/(?:^|\/)products\/([A-Za-z0-9][A-Za-z0-9\-_]*)\/?$/);
  return m ? m[1] : null;
}

/** dados: objeto (ou JSON em texto) do endpoint .js. variantId: ?variant= */
function parseShopify(dados, variantId) {
  let obj = dados;
  if (typeof dados === 'string') {
    try { obj = JSON.parse(dados); } catch { return null; }
  }
  if (!obj || typeof obj !== 'object') return null;
  const p = obj.product && typeof obj.product === 'object' ? obj.product : obj;
  const nome = textoLimpo(p.title);
  if (!nome) return null;

  const avisos = [];
  const variantes = Array.isArray(p.variants) ? p.variants : [];
  let variante = null;
  if (variantId) {
    variante = variantes.find((v) => String(v && v.id) === String(variantId)) || null;
    if (!variante && variantes.length) {
      avisos.push('A variante do link não foi encontrada; preço da variante principal.');
    }
  }
  if (!variante) {
    variante = variantes.find((v) => v && v.available) || variantes[0] || null;
  }
  // Preço Shopify vem em centavos (inteiro). Sem variante, usa o do produto.
  const centavos =
    variante && Number.isFinite(variante.price)
      ? variante.price
      : Number.isFinite(p.price)
        ? p.price
        : null;
  const preco = centavos !== null && centavos > 0 ? Math.round(centavos) / 100 : null;

  const imagemBruta =
    (variante && variante.featured_image && variante.featured_image.src) ||
    p.featured_image ||
    (Array.isArray(p.images) ? p.images[0] : null) ||
    null;

  return {
    nome,
    lojaNome: textoLimpo(p.vendor, 120),
    categoria: textoLimpo(p.type, 120),
    preco,
    moeda: 'BRL',
    imagem: typeof imagemBruta === 'string' ? imagemBruta : null,
    avisos,
  };
}

// ---------------------------------------------------------------------------
// 2) JSON-LD Product
// ---------------------------------------------------------------------------
function textoDeValor(valor) {
  if (typeof valor === 'string') return textoLimpo(valor, 200);
  if (Array.isArray(valor)) {
    for (const item of valor) {
      const t = textoDeValor(item);
      if (t) return t;
    }
    return null;
  }
  if (valor && typeof valor === 'object') {
    return textoLimpo(valor.name, 200) || textoLimpo(valor.url, 500) || textoLimpo(valor.contentUrl, 500);
  }
  return null;
}

function imagemDeValor(valor) {
  if (typeof valor === 'string') return valor;
  if (Array.isArray(valor)) {
    for (const item of valor) {
      const img = imagemDeValor(item);
      if (img) return img;
    }
    return null;
  }
  if (valor && typeof valor === 'object') {
    return valor.url || valor.contentUrl || null;
  }
  return null;
}

function precoDeOffers(offers) {
  const lista = Array.isArray(offers) ? offers : offers ? [offers] : [];
  for (const oferta of lista) {
    if (!oferta || typeof oferta !== 'object') continue;
    const candidatos = [
      [oferta.price, oferta.priceCurrency],
      [oferta.lowPrice, oferta.priceCurrency],
      [oferta.priceSpecification && oferta.priceSpecification.price,
       oferta.priceSpecification && oferta.priceSpecification.priceCurrency],
    ];
    for (const [valor, moeda] of candidatos) {
      const preco = parsePreco(valor);
      if (preco !== null) return { preco, moeda: moeda || 'BRL' };
    }
    if (oferta.offers) {
      const aninhado = precoDeOffers(oferta.offers);
      if (aninhado) return aninhado;
    }
  }
  return null;
}

function coletarProdutosJsonLd(no, achados, profundidade = 0) {
  if (!no || typeof no !== 'object' || profundidade > 8 || achados.length >= 20) return;
  if (Array.isArray(no)) {
    for (const item of no) coletarProdutosJsonLd(item, achados, profundidade + 1);
    return;
  }
  const tipos = Array.isArray(no['@type']) ? no['@type'] : [no['@type']];
  if (tipos.some((t) => typeof t === 'string' && /^(Product|ProductGroup)$/i.test(t))) {
    achados.push(no);
  }
  for (const chave of ['@graph', 'hasVariant', 'itemListElement', 'mainEntity']) {
    if (no[chave]) coletarProdutosJsonLd(no[chave], achados, profundidade + 1);
  }
}

function produtoDeJsonLd(p) {
  const nome = textoLimpo(p.name);
  if (!nome) return null;
  const oferta = precoDeOffers(p.offers);
  return {
    nome,
    lojaNome: textoDeValor(p.brand),
    categoria: textoDeValor(p.category),
    preco: oferta ? oferta.preco : null,
    moeda: oferta ? oferta.moeda : 'BRL',
    imagem: imagemDeValor(p.image),
    avisos: [],
  };
}

/** Extrai o melhor Product dos blocos JSON-LD do HTML; null se não houver. */
function parseJsonLd(html) {
  if (typeof html !== 'string') return null;
  const blocos = [];
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json[^"']*["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null && blocos.length < 30) blocos.push(m[1]);

  const candidatos = [];
  for (const bloco of blocos) {
    let dados = null;
    for (const tentativa of [bloco.trim(), decodificarEntidades(bloco.trim())]) {
      try { dados = JSON.parse(tentativa); break; } catch { /* tenta a próxima forma */ }
    }
    if (!dados) continue;
    const achados = [];
    coletarProdutosJsonLd(dados, achados);
    for (const p of achados) {
      const produto = produtoDeJsonLd(p);
      if (produto) candidatos.push(produto);
    }
  }
  if (!candidatos.length) return null;
  // Prefere quem tem preço + imagem; empate fica com o primeiro da página.
  const nota = (c) => (c.preco !== null ? 2 : 0) + (c.imagem ? 1 : 0);
  candidatos.sort((a, b) => nota(b) - nota(a));
  return candidatos[0];
}

// ---------------------------------------------------------------------------
// 3) Open Graph
// ---------------------------------------------------------------------------
function parseOpenGraph(html) {
  if (typeof html !== 'string') return null;
  const metas = {};
  const reTag = /<meta\b[^>]*>/gi;
  let tag;
  while ((tag = reTag.exec(html)) !== null) {
    const attrs = {};
    const reAttr = /([a-zA-Z][a-zA-Z0-9:_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
    let a;
    while ((a = reAttr.exec(tag[0])) !== null) {
      attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? '';
    }
    const chave = (attrs.property || attrs.name || attrs.itemprop || '').toLowerCase();
    if (chave && attrs.content !== undefined && !(chave in metas)) {
      metas[chave] = decodificarEntidades(attrs.content).trim();
    }
  }

  const lojaNome = textoLimpo(metas['og:site_name'], 120);
  let nome = textoLimpo(metas['og:title'] || metas['twitter:title']);
  if (!nome) return null;
  // "Produto | Loja" -> "Produto" (só quando o sufixo é o nome do site).
  if (lojaNome) {
    const sufixo = new RegExp(`\\s*[|\\-–—]\\s*${lojaNome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');
    nome = nome.replace(sufixo, '').trim() || nome;
  }
  const preco = parsePreco(
    metas['product:price:amount'] || metas['og:price:amount'] || metas['product:pretax_price:amount'],
  );
  const imagem =
    metas['og:image:secure_url'] || metas['og:image'] || metas['twitter:image'] || null;
  const tipo = (metas['og:type'] || '').toLowerCase();
  // Título genérico do site, sem preço nem imagem e sem tipo produto:
  // não é página de produto — deixa o slug/erro honesto decidir.
  if (!preco && !imagem && tipo && !tipo.includes('product')) return null;
  if (lojaNome && nome.toLowerCase() === lojaNome.toLowerCase() && !preco) return null;

  return {
    nome,
    lojaNome,
    categoria: textoLimpo(metas['product:category'], 120),
    preco,
    moeda: metas['product:price:currency'] || metas['og:price:currency'] || 'BRL',
    imagem,
    avisos: [],
  };
}

// ---------------------------------------------------------------------------
// 4) Slug da URL (reserva honesta)
// ---------------------------------------------------------------------------
const SEGMENTOS_GENERICOS = new Set([
  'p', 'produto', 'produtos', 'product', 'products', 'item', 'itens', 'dp',
  'gp', 'loja', 'shop', 'categoria', 'category', 'collections', 'collection',
  'oferta', 'ofertas', 'detalhes', 'detail', 'details', 'comprar', 'buy',
  'anuncio', 'anuncios', 'login', 'entrar', 'signin', 'sign-in', 'carrinho',
  'cart', 'checkout', 'conta', 'account', 'busca', 'search', 'home', 'index',
  'pagina', 'page', 'catalogo', 'catalog', 'redirect', 'redirecionar', 'out',
  'go', 'link', 'click', 'track', 'tracking', 'api',
]);

function nomeDoSlug(entrada) {
  let url;
  try {
    url = entrada instanceof URL ? entrada : new URL(String(entrada));
  } catch {
    return null;
  }
  const segmentos = url.pathname.split('/').filter(Boolean);
  for (let i = segmentos.length - 1; i >= 0; i--) {
    let seg = segmentos[i];
    try { seg = decodeURIComponent(seg); } catch { /* mantém cru */ }
    seg = seg.replace(/\.(html?|php|aspx?|jsp)$/i, '').toLowerCase();
    if (SEGMENTOS_GENERICOS.has(seg)) continue;
    if (/^[0-9]+$/.test(seg)) continue; // só código numérico
    if (/^[a-z]{0,4}-?[0-9]{5,}$/.test(seg)) continue; // código tipo mlb123456789
    if (/^[0-9a-f]{16,}$/.test(seg)) continue; // hash
    if (!/[a-zà-ÿ]/.test(seg)) continue;

    const tokens = seg
      .split(/[-_+.]+/)
      .filter(Boolean)
      .filter((t) => !/^[0-9]{7,}$/.test(t)) // id longo colado no slug
      .filter((t) => !SEGMENTOS_GENERICOS.has(t));
    // Token solto de 1 letra no fim costuma ser sufixo de rota ("...-p").
    while (tokens.length > 1 && tokens[tokens.length - 1].length === 1) tokens.pop();
    if (!tokens.length) continue;
    const letras = tokens.join('').replace(/[^a-zà-ÿ]/g, '');
    if (letras.length < 4) continue;
    const nome = tokens
      .map((t) => (/^[0-9]/.test(t) ? t : t.charAt(0).toUpperCase() + t.slice(1)))
      .join(' ');
    return textoLimpo(nome);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Detecção de parede de login / captcha (só quando não achou produto)
// ---------------------------------------------------------------------------
function detectarParede(html, urlFinal) {
  const caminho = (urlFinal ? urlFinal.pathname : '').toLowerCase();
  if (/\/(login|signin|sign-in|entrar|auth|captcha|challenge)(\/|$)/.test(caminho)) {
    return 'O site pediu login para mostrar essa página.';
  }
  const texto = String(html || '').toLowerCase();
  const sinaisCaptcha = [
    'cf-challenge', 'are you a robot', 'verifique que você é humano',
    'verifique que voce e humano', 'unusual traffic', 'tráfego incomum',
    'access denied', 'acesso negado', 'complete o captcha', 'resolver o captcha',
  ];
  if (sinaisCaptcha.some((s) => texto.includes(s))) {
    return 'O site apresentou uma verificação anti-robô (captcha/bloqueio).';
  }
  const sinaisLogin = [
    'faça login para continuar', 'faca login para continuar',
    'entre para continuar', 'sign in to continue', 'login to continue',
  ];
  if (sinaisLogin.some((s) => texto.includes(s))) {
    return 'O site pediu login para mostrar essa página.';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Fluxo de extração
// ---------------------------------------------------------------------------
async function extrair(urlLimpaObj) {
  const deadline = Date.now() + TIMEOUT_TOTAL_MS;
  const motivos = []; // ErroExtracao de cada tentativa, p/ aviso/erro final
  const variantId = urlLimpaObj.searchParams.get('variant');

  // 1) Shopify
  const handle = handleShopify(urlLimpaObj);
  if (handle) {
    const endpoint = new URL(`/products/${handle}.js`, urlLimpaObj.origin);
    if (variantId) endpoint.searchParams.set('variant', variantId);
    try {
      const { texto } = await buscarSeguro(endpoint, { deadline, aceitar: 'json' });
      const dados = parseShopify(texto, variantId);
      const montado = dados && montarProduto(dados, urlLimpaObj, 'shopify', dados.avisos);
      if (montado) return montado;
      motivos.push(
        new ErroExtracao('nao-extraido', 422, 'A loja não devolveu os dados desse produto.'),
      );
    } catch (e) {
      if (!(e instanceof ErroExtracao)) throw e;
      motivos.push(e);
      // Timeout já consumiu o orçamento e bloqueio SSRF é do destino:
      // nos dois casos não adianta tentar o HTML no mesmo host.
      if (e.codigo === 'timeout' || e.bloqueioDestino) {
        return reservaOuErro(urlLimpaObj, motivos);
      }
    }
  }

  // 2) HTML: JSON-LD, depois Open Graph
  try {
    const { texto: html, urlFinal } = await buscarSeguro(urlLimpaObj, {
      deadline,
      aceitar: 'html',
    });
    const viaJsonLd = parseJsonLd(html);
    if (viaJsonLd) {
      const montado = montarProduto(viaJsonLd, urlLimpaObj, 'json-ld', viaJsonLd.avisos);
      if (montado) return montado;
    }
    const viaOg = parseOpenGraph(html);
    if (viaOg) {
      const montado = montarProduto(viaOg, urlLimpaObj, 'open-graph', viaOg.avisos);
      if (montado) return montado;
    }
    const parede = detectarParede(html, urlFinal);
    motivos.push(
      parede
        ? new ErroExtracao('bloqueado', 422, parede)
        : new ErroExtracao(
            'nao-extraido',
            422,
            'Não encontrei dados de produto nessa página (pode não ser uma página de produto).',
          ),
    );
  } catch (e) {
    if (!(e instanceof ErroExtracao)) throw e;
    motivos.push(e);
  }

  return reservaOuErro(urlLimpaObj, motivos);
}

/**
 * Sem extração confirmada: se o slug rende um nome plausível, devolve o
 * produto "slug" com o motivo nos avisos (o front pré-preenche p/ edição
 * manual). Sem slug, lança o erro mais relevante com urlLimpa p/ salvar manual.
 */
function reservaOuErro(urlLimpaObj, motivos) {
  const nomeSlug = nomeDoSlug(urlLimpaObj);
  const principal =
    motivos.find((m) => m.codigo === 'timeout') ||
    motivos.find((m) => m.codigo === 'bloqueado') ||
    motivos[motivos.length - 1] ||
    new ErroExtracao('nao-extraido', 422, 'Não consegui extrair esse produto.');
  if (nomeSlug) {
    const montado = montarProduto(
      { nome: nomeSlug, lojaNome: null, categoria: null, preco: null, moeda: 'BRL', imagem: null },
      urlLimpaObj,
      'slug',
      [
        principal.mensagem,
        'Nome estimado pelo endereço do link (slug); preço e imagem não foram confirmados. Confira e complete antes de salvar.',
      ],
    );
    // montarProduto já avisa preço/imagem ausentes; aqui o aviso acima cobre
    // os dois, então remove os duplicados genéricos.
    montado.avisos = montado.avisos.filter(
      (a) => !a.startsWith('Preço não confirmado') && !a.startsWith('Imagem não confirmada'),
    );
    return montado;
  }
  throw principal;
}

// ---------------------------------------------------------------------------
// Handler Netlify
// ---------------------------------------------------------------------------
function parseUrlEntrada(bruta) {
  const texto = String(bruta).trim();
  if (!texto || texto.length > MAX_URL_CHARS) {
    throw new ErroExtracao('url-invalida', 400, 'Cole um link de produto válido.');
  }
  try {
    return new URL(texto);
  } catch {
    // Link colado sem esquema ("loja.com.br/produto") ganha https://.
    if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(texto)) {
      try { return new URL(`https://${texto}`); } catch { /* cai no erro abaixo */ }
    }
    throw new ErroExtracao('url-invalida', 400, 'Isso não parece um link válido. Cole o endereço completo do produto.');
  }
}

async function handler(event) {
  let urlLimpa = null;
  try {
    if (!event || event.httpMethod !== 'POST') {
      return erroResposta(
        new ErroExtracao('interno', 405, 'Método não permitido. Use POST com {"url":"..."}.'),
        null,
      );
    }
    const tipoConteudo = String(
      (event.headers && (event.headers['content-type'] || event.headers['Content-Type'])) || '',
    ).toLowerCase();
    if (!tipoConteudo.includes('application/json')) {
      throw new ErroExtracao('url-invalida', 400, 'Envie JSON: {"url":"https://..."}.');
    }
    const corpoBruto = event.isBase64Encoded
      ? Buffer.from(event.body || '', 'base64').toString('utf8')
      : event.body || '';
    if (Buffer.byteLength(corpoBruto) > MAX_BODY_BYTES) {
      throw new ErroExtracao('url-invalida', 400, 'O pedido é grande demais. Envie só o link do produto.');
    }
    let corpo;
    try {
      corpo = JSON.parse(corpoBruto);
    } catch {
      throw new ErroExtracao('url-invalida', 400, 'Envie JSON válido: {"url":"https://..."}.');
    }
    if (!corpo || typeof corpo.url !== 'string') {
      throw new ErroExtracao('url-invalida', 400, 'Envie o link no campo "url".');
    }

    const url = parseUrlEntrada(corpo.url);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new ErroExtracao('url-invalida', 400, 'O link precisa começar com http:// ou https://.');
    }
    // urlLimpa sai mesmo em erro de validação/bloqueio (sem credenciais nem
    // rastreamento), para o front oferecer salvar manualmente.
    const urlLimpaObj = limparUrlObj(url);
    urlLimpa = urlLimpaObj.toString();

    validarUrlEstrutura(url); // bloqueado/url-invalida antes de qualquer rede
    const { produto, avisos } = await extrair(urlLimpaObj);
    return respostaJson(200, { ok: true, produto, avisos });
  } catch (e) {
    if (e instanceof ErroExtracao) return erroResposta(e, urlLimpa);
    // Sem vazar stack/detalhe interno; log só com o tipo do erro.
    console.error('extrair: erro interno', e && e.name ? e.name : 'desconhecido');
    return erroResposta(
      new ErroExtracao('interno', 502, 'Algo falhou ao extrair esse link. Tente de novo ou salve manualmente.'),
      urlLimpa,
    );
  }
}

exports.handler = handler;
// Funções puras exportadas para teste local sem rede (o Netlify só usa handler).
exports.limparUrl = limparUrl;
exports.validarDestino = validarDestino;
exports.validarUrlEstrutura = validarUrlEstrutura;
exports.ipEhPublico = ipEhPublico;
exports.parseShopify = parseShopify;
exports.parseJsonLd = parseJsonLd;
exports.parseOpenGraph = parseOpenGraph;
exports.nomeDoSlug = nomeDoSlug;
exports.parsePreco = parsePreco;
exports.formatarPreco = formatarPreco;
exports.ErroExtracao = ErroExtracao;

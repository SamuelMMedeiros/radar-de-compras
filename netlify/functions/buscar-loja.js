'use strict';

/**
 * Radar de Compras — busca de loja pelo nome (lojas fora do diretório interno;
 * o front casa o diretório localmente e só chama aqui para o resto).
 *
 * POST /.netlify/functions/buscar-loja   body JSON {"termo":"growth suplementos"}
 * Sucesso 200: {"ok":true,"termo":"...","candidatos":[{nome,dominio,url,
 *               titulo,descricao,fonte:"busca"}],"avisos":[...]}
 * Sem resultado NÃO é erro: ok:true, candidatos:[] e aviso explicando.
 * Erro: status apropriado + {"ok":false,"erro":{"codigo","mensagem"}}
 *   termo-invalido (400) | pedido-invalido (400) | metodo-nao-permitido (405)
 *   busca-indisponivel (502, fonte bloqueou/falhou — front oferece colar o
 *   link da loja) | interno (502)
 *
 * Candidatos são SUGESTÕES para a pessoa confirmar — nunca afirmamos que um
 * domínio é "o oficial". O aviso de sucesso deixa isso claro.
 *
 * Fontes (validadas na prática em 2026-12-20 a partir do ambiente de
 * desenvolvimento; nenhuma é API oficial gratuita — ver limite honesto):
 *   1. Brave Search (search.brave.com) — melhor qualidade p/ loja BR nos
 *      testes ("growth suplementos", "kabum", "alpha co",
 *      "black dragon esporte" trouxeram o domínio certo no topo), mas
 *      responde 429 se chamado em rajada.
 *   2. Bing (www.bing.com) — responde, porém às vezes devolve resultado
 *      genérico/sem relação com o termo; o filtro de relevância descarta e
 *      a próxima fonte é tentada.
 *   3. DuckDuckGo Lite (lite.duckduckgo.com) — no ambiente de teste respondeu
 *      202 com página anti-robô (anomaly/captcha) para os dois hosts
 *      (lite/html); fica como reserva caso o IP de produção não seja
 *      barrado. Parser entende o redirect uddg=.
 * A próxima fonte só é tentada se a anterior bloquear/falhar ou não render
 * nenhum candidato após os filtros. Cache curto em memória por termo
 * normalizado reduz chamadas repetidas.
 *
 * Segurança: nenhum endereço vem do usuário — só buscamos em três hosts
 * fixos (SSRF mínimo; redirect só para esses mesmos hosts), termo saneado
 * com teto de tamanho, sem cookies/credenciais, User-Agent identificado,
 * timeout total curto, teto de bytes da resposta e do body.
 *
 * LIMITE HONESTO (termos de uso): Brave/Bing/DuckDuckGo não oferecem API
 * pública gratuita para isto e os termos deles restringem coleta
 * automatizada de resultados (o RSS do Bing, por exemplo, traz aviso
 * expresso de uso pessoal/não comercial — por isso NÃO usamos RSS). Isto é
 * uma busca pontual a pedido da pessoa, com volume baixo, cache e UA
 * identificado, mas pode ser bloqueado a qualquer momento (403/429/captcha)
 * ou quebrar se o HTML mudar. O caminho duradouro é uma API de busca com
 * chave (ex.: Brave Search API) — até lá, o erro busca-indisponivel e a
 * reserva de colar o link mantêm o fluxo honesto.
 */

const TIMEOUT_TOTAL_MS = 7500; // orçamento total p/ até 3 fontes em sequência
const TIMEOUT_FONTE_MS = 4000; // teto por fonte (dentro do orçamento total)
const MAX_REDIRECTS = 2;
const MAX_RESPOSTA_BYTES = 1_000_000; // Brave devolve ~200–370 KB; aborta ao passar
const MAX_BODY_BYTES = 4096; // só {"termo":"..."} cabe folgado
const MAX_TERMO_CHARS = 80;
const MAX_CANDIDATOS = 6;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRADAS = 100;
const USER_AGENT =
  'RadarDeCompras/1.0 (+https://radar-de-compras.netlify.app; busca de loja a pedido do usuario)';

const AVISO_SUGESTOES =
  'Sugestões encontradas na web: confira o domínio antes de salvar — nem sempre o primeiro resultado é o site oficial da loja.';
const AVISO_SEM_RESULTADO =
  'Não encontrei uma loja provável com esse nome. Confira a grafia ou cole o link da loja para salvar manualmente.';
const MSG_INDISPONIVEL =
  'A busca na web está indisponível agora (a fonte limitou ou bloqueou o acesso). Tente de novo em alguns minutos ou cole o link da loja para salvar manualmente.';

// ---------------------------------------------------------------------------
// Erro tipado: codigo do contrato + status HTTP + mensagem clara em pt-BR
// ---------------------------------------------------------------------------
class ErroBusca extends Error {
  constructor(codigo, status, mensagem) {
    super(mensagem);
    this.codigo = codigo;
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

function erroResposta(erro) {
  return respostaJson(erro.status, {
    ok: false,
    erro: { codigo: erro.codigo, mensagem: erro.mensagem },
  });
}

// ---------------------------------------------------------------------------
// Texto: entidades, limpeza, normalização p/ comparação
// ---------------------------------------------------------------------------
function decodificarEntidades(texto) {
  return String(texto)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => {
      const n = parseInt(h, 16);
      return n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
    })
    .replace(/&#(\d+);/g, (_, d) => {
      const n = Number(d);
      return n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
    })
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

/** HTML -> texto limpo de uma linha (sem comentários/tags), com teto. */
function textoLimpo(valor, max = 300) {
  if (typeof valor !== 'string') return null;
  // Comentário sai sem espaço: o Brave intercala marcadores no meio do
  // endereço exibido ("<!--[0-->https://<!--]-->www.loja.com.br").
  const t = decodificarEntidades(
    valor.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
  return t ? t.slice(0, max) : null;
}

/** Minúsculas, sem acento, só [a-z0-9 ] — p/ comparar termo x domínio/título. */
function normalizar(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const PALAVRAS_GENERICAS = new Set([
  'loja', 'oficial', 'site', 'brasil', 'br', 'com', 'de', 'da', 'do', 'das',
  'dos', 'e', 'the', 'shop', 'store', 'online', 'comprar', 'compra',
]);

/** Tokens significativos do termo (sem genéricos); se sobrar nada, usa tudo. */
function tokensDoTermo(termo) {
  const todos = normalizar(termo).split(' ').filter(Boolean);
  const significativos = todos.filter((t) => !PALAVRAS_GENERICAS.has(t));
  return significativos.length ? significativos : todos;
}

// ---------------------------------------------------------------------------
// Termo: saneamento e atalho p/ domínio digitado
// ---------------------------------------------------------------------------
function sanitizarTermo(bruto) {
  if (typeof bruto !== 'string') {
    throw new ErroBusca('termo-invalido', 400, 'Digite o nome da loja para buscar.');
  }
  // Sem aspas/operadores/HTML: o termo vai entre aspas na consulta e não pode
  // quebrar nem injetar sintaxe de busca (site:, filetype: etc.).
  const termo = bruto
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[<>"'`\\]/g, ' ')
    .replace(/\b(site|filetype|inurl|intitle|cache|related):/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TERMO_CHARS)
    .trim();
  if (termo.length < 2 || !/[a-zà-ÿ0-9]/i.test(termo)) {
    throw new ErroBusca(
      'termo-invalido',
      400,
      'Digite pelo menos 2 caracteres do nome da loja.',
    );
  }
  return termo;
}

/**
 * Se a pessoa digitou um domínio/URL em vez do nome ("gsuplementos.com.br"),
 * o candidato é o próprio endereço digitado — sem busca e sem inventar nada.
 * Devolve o candidato ou null.
 */
function candidatoDeDominioDigitado(termo) {
  const m = termo.match(
    /^(?:https?:\/\/)?(www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:[/?#]\S*)?$/i,
  );
  if (!m) return null;
  const host = `${m[1] || ''}${m[2]}`.toLowerCase();
  const registravel = dominioRegistravel(host);
  if (!registravel || !/\.[a-z]{2,}$/.test(registravel)) return null;
  return {
    nome: nomeDoDominio(registravel),
    dominio: registravel,
    url: `https://${host.startsWith('www.') ? host : registravel}/`,
    titulo: nomeDoDominio(registravel),
    descricao: null,
    fonte: 'busca',
  };
}

// ---------------------------------------------------------------------------
// Domínio registrável (www/subdomínio colapsa) e nome humanizado
// ---------------------------------------------------------------------------
// Segundo nível comum em ccTLD (com.br, net.br, co.uk...): registrável = 3 rótulos.
const SEGUNDO_NIVEL = new Set([
  'com', 'net', 'org', 'gov', 'edu', 'mil', 'art', 'eco', 'emp', 'ind',
  'inf', 'pro', 'srv', 'tur', 'tv', 'blog', 'flog', 'etc', 'far', 'fm',
  'g12', 'imb', 'jus', 'leg', 'med', 'mus', 'not', 'ntr', 'odo', 'ppg',
  'psc', 'psi', 'qsl', 'rec', 'slg', 'tmp', 'trd', 'vet', 'zlg', 'co', 'ac',
  'sch', 'nhs', 'police', 'mod', 'me', 'name', 'adm', 'adv', 'arq', 'ato',
  'bio', 'bmd', 'cim', 'cng', 'cnt', 'ecn', 'eng', 'esp', 'eti', 'fnd',
  'fot', 'fst', 'ggf', 'jor', 'lel', 'mat', 'ntr', 'ppg', 'pro', 'psc',
]);

function dominioRegistravel(hostname) {
  const host = String(hostname || '')
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^\[|\]$/g, '');
  if (!host || host.includes(':') || !host.includes('.')) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return null; // IP não é loja
  const rotulos = host.split('.').filter(Boolean);
  if (rotulos.length < 2) return null;
  const tld = rotulos[rotulos.length - 1];
  if (!/^[a-z]{2,}$/.test(tld)) return null;
  const segundo = rotulos[rotulos.length - 2];
  const qtd =
    tld.length === 2 && SEGUNDO_NIVEL.has(segundo) && rotulos.length >= 3 ? 3 : 2;
  return rotulos.slice(-qtd).join('.');
}

/** Rótulo principal do domínio registrável ("gsuplementos" em gsuplementos.com.br). */
function rotuloPrincipal(registravel) {
  return String(registravel || '').split('.')[0] || '';
}

/** Nome de reserva a partir do domínio, sem inventar marca. */
function nomeDoDominio(registravel) {
  const rotulo = rotuloPrincipal(registravel);
  const nome = rotulo
    .split('-')
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
  return nome || registravel;
}

// ---------------------------------------------------------------------------
// Filtros: o que NÃO é loja própria provável
// ---------------------------------------------------------------------------
// Comparação por rótulo principal: pega .com e .com.br do mesmo serviço.
const ROTULOS_BLOQUEADOS = new Set([
  // Redes sociais / vídeo / mensageria
  'instagram', 'facebook', 'fb', 'tiktok', 'youtube', 'youtu', 'x',
  'twitter', 'linkedin', 'pinterest', 'threads', 'whatsapp', 'telegram',
  'snapchat', 'reddit', 'twitch', 'kwai', 'discord',
  // Marketplaces / varejistas de terceiros (a loja dentro deles não é o
  // site próprio; se o termo FOR eles, a exceção de nome libera)
  'mercadolivre', 'mercadolibre', 'shopee', 'amazon', 'magazineluiza',
  'magalu', 'americanas', 'aliexpress', 'ebay', 'shein', 'netshoes',
  'centauro', 'casasbahia', 'pontofrio', 'submarino', 'shoptime', 'dafiti',
  'zattini', 'enjoei', 'olx', 'carrefour', 'walmart', 'wish', 'temu',
  // Cupom / comparação / review / reclamação
  'cuponomia', 'pelando', 'promobit', 'gatry', 'cupomvalido', 'zoom',
  'buscape', 'reclameaqui', 'trustpilot', 'consumidor',
  // Enciclopédia / notícias / portais
  'wikipedia', 'wikimedia', 'globo', 'uol', 'terra', 'estadao', 'folha',
  'cnnbrasil', 'bbc', 'abril', 'r7', 'band', 'jovempan', 'metropoles',
  // Buscadores / lojas de aplicativo / plataformas
  'google', 'bing', 'duckduckgo', 'brave', 'yahoo', 'ecosia', 'mojeek',
  'apple', 'microsoft', 'mozilla', 'wordpress', 'blogspot', 'wixsite',
  'linktr', 'linktree', 'beacons', 'bio',
]);

const TITULO_NAO_LOJA =
  /\b(review|vale a pena|e confiavel|reclamacoes|opiniao|opinioes|cupom|cupons|desconto de|promocoes e ofertas)\b/;

/**
 * O termo É esse serviço? ("mercado livre" -> mercadolivre). Nesse caso o
 * bloqueio não se aplica: a pessoa está procurando justamente ele.
 */
function termoEhODominio(termo, registravel) {
  const rotulo = normalizar(rotuloPrincipal(registravel)).replace(/ /g, '');
  if (!rotulo) return false;
  const concat = tokensDoTermo(termo).join('');
  return concat === rotulo || concat === normalizar(registravel).replace(/ /g, '');
}

function dominioBloqueado(termo, host, registravel) {
  if (termoEhODominio(termo, registravel)) return false;
  const rotulo = rotuloPrincipal(registravel);
  if (ROTULOS_BLOQUEADOS.has(rotulo)) return true;
  if (/(cupom|cupons|descontos)/.test(rotulo)) return true;
  if (/\.(gov|edu|jus|leg|mil)\.br$/.test(registravel)) return true;
  if (/(^|\.)(noticias|news|jornal|blog)\./.test(host)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Nome do candidato a partir do título/site, sem inventar marca
// ---------------------------------------------------------------------------
function limparNome(bruto) {
  let nome = textoLimpo(bruto, 120);
  if (!nome) return null;
  nome = nome
    .replace(/[\u{1f300}-\u{1faff}\u{2600}-\u{27bf}\u{fe0f}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b(loja oficial|site oficial|official store|official site)\b/gi, ' ')
    .replace(/^[\s|:\-–—·]+|[\s|:\-–—·]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!nome || nome.length < 2) return null;
  if (PALAVRAS_GENERICAS.has(normalizar(nome))) return null;
  return nome.slice(0, 80);
}

function nomeDoCandidato(resultado, registravel, termo) {
  const doSite = limparNome(resultado.nomeSite);
  if (doSite) return doSite;

  const titulo = textoLimpo(resultado.titulo, 200);
  if (titulo) {
    const tokens = tokensDoTermo(termo);
    const segmentos = titulo
      .split(/\s*[|–—·]\s*|\s+-\s+/)
      .map((s) => limparNome(s))
      .filter(Boolean);
    // Segmento que casa com o termo ("Masculino – Alpha" -> "Alpha";
    // "Growth Supplements | Loja Oficial" -> "Growth Supplements").
    const casa = segmentos.find((s) => {
      const n = normalizar(s);
      return tokens.some((t) => t.length >= 3 && n.includes(t));
    });
    if (casa && casa.length <= 60) return casa;
    const primeiro = segmentos[0];
    if (primeiro && primeiro.length <= 60) return primeiro;
  }
  return nomeDoDominio(registravel);
}

// ---------------------------------------------------------------------------
// Ranking/filtros: resultados crus -> candidatos do contrato (máx. 6)
// ---------------------------------------------------------------------------
function montarCandidatos(resultados, termo) {
  const tokens = tokensDoTermo(termo);
  const concat = tokens.join('');
  const porDominio = new Map();

  for (const resultado of resultados || []) {
    let url;
    try {
      url = new URL(resultado.url);
    } catch {
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    if (url.username || url.password) continue;
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    const registravel = dominioRegistravel(host);
    if (!registravel) continue;
    if (dominioBloqueado(termo, host, registravel)) continue;

    const rotulo = normalizar(rotuloPrincipal(registravel)).replace(/ /g, '');
    const tituloNorm = normalizar(resultado.titulo);
    const siteNorm = normalizar(resultado.nomeSite);
    const descNorm = normalizar(resultado.descricao);

    // Relevância mínima: algum token significativo precisa aparecer no
    // domínio, no título ou no nome do site. É isto que descarta a página
    // genérica que buscador às vezes devolve sem relação com o termo.
    const tokenNoDominio = tokens.filter((t) => rotulo.includes(t));
    const tokenNoTitulo = tokens.filter(
      (t) => t.length >= 3 && (tituloNorm.includes(t) || siteNorm.includes(t)),
    );
    const dominioCasaTermo =
      concat.length >= 3 && (rotulo.includes(concat) || concat.includes(rotulo));
    if (!dominioCasaTermo && tokenNoDominio.length === 0 && tokenNoTitulo.length === 0) {
      continue;
    }
    // Página de review/cupom sobre a loja não é a loja (domínio de terceiro
    // que só cita o termo no título).
    if (
      !dominioCasaTermo &&
      tokenNoDominio.length === 0 &&
      TITULO_NAO_LOJA.test(tituloNorm)
    ) {
      continue;
    }

    let nota = Math.max(0, 30 - (resultado.posicao || 0) * 3);
    if (rotulo === concat) nota += 60;
    else if (concat.length >= 3 && rotulo.includes(concat)) nota += 45;
    else if (rotulo.length >= 4 && concat.includes(rotulo)) nota += 25;
    nota += tokenNoDominio.length * 15;
    nota += tokenNoTitulo.length * 6;
    if (registravel.endsWith('.com.br')) nota += 12;
    else if (registravel.endsWith('.br')) nota += 8;
    else if (registravel.endsWith('.com')) nota += 6;
    else if (/\.(net|org|store|shop)$/.test(registravel)) nota += 2;
    else if (/\.[a-z]{2}$/.test(registravel)) nota -= 5; // ccTLD estrangeiro
    const ehRaizOuWww = host === registravel || host === `www.${registravel}`;
    nota += ehRaizOuWww ? 8 : -10; // sac./suporte./clube. é caminho, não vitrine
    if (url.pathname === '/' || url.pathname === '') nota += 6;
    else if (url.pathname.split('/').filter(Boolean).length <= 1) nota += 2;
    else nota -= 2;
    if (/\b(loja oficial|site oficial)\b/.test(tituloNorm)) nota += 8;
    if (tokens.some((t) => t.length >= 3 && descNorm.includes(t))) nota += 3;

    const candidato = {
      nome: nomeDoCandidato(resultado, registravel, termo),
      dominio: registravel,
      // Raiz https do domínio (preserva www quando o resultado era www;
      // subdomínio de serviço colapsa para a raiz).
      url: `https://${host === `www.${registravel}` ? host : registravel}/`,
      titulo: textoLimpo(resultado.titulo, 200) || nomeDoCandidato(resultado, registravel, termo),
      // Descrição que é só menu de navegação ("Loja · Fale Conosco · ...")
      // não ajuda a confirmar a loja: melhor nenhuma do que ruído.
      descricao: (() => {
        const d = textoLimpo(resultado.descricao, 300);
        return d && (d.match(/·/g) || []).length >= 3 ? null : d;
      })(),
      fonte: 'busca',
      _nota: nota,
      _posicao: resultado.posicao || 0,
    };

    const existente = porDominio.get(registravel);
    if (!existente || candidato._nota > existente._nota) {
      // Mantém a melhor ocorrência; descrição/título ausentes herdam da outra.
      if (existente) {
        candidato.descricao = candidato.descricao || existente.descricao;
        candidato.titulo = candidato.titulo || existente.titulo;
      }
      porDominio.set(registravel, candidato);
    } else {
      existente.descricao = existente.descricao || candidato.descricao;
    }
  }

  return [...porDominio.values()]
    .sort((a, b) => b._nota - a._nota || a._posicao - b._posicao)
    .slice(0, MAX_CANDIDATOS)
    .map(({ _nota, _posicao, ...candidato }) => candidato);
}

// ---------------------------------------------------------------------------
// Parsers das fontes (HTML -> resultados crus {url,titulo,descricao,nomeSite,posicao})
// ---------------------------------------------------------------------------
function atributo(tag, nome) {
  const re = new RegExp(
    `${nome}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    'i',
  );
  const m = String(tag).match(re);
  if (!m) return null;
  return decodificarEntidades(m[1] ?? m[2] ?? m[3] ?? '');
}

/** Desfaz redirect de buscador (DuckDuckGo uddg=, Bing ck/a u=a1<base64url>). */
function resolverRedirect(href, base) {
  if (!href) return null;
  let url;
  try {
    url = new URL(decodificarEntidades(href).trim(), base);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host.endsWith('duckduckgo.com')) {
    const uddg = url.searchParams.get('uddg');
    if (uddg) {
      try {
        return new URL(uddg).toString();
      } catch {
        return null;
      }
    }
    return null; // link interno do DuckDuckGo, não resultado
  }
  if (host.endsWith('bing.com') && url.pathname.startsWith('/ck/')) {
    const u = url.searchParams.get('u') || '';
    if (u.startsWith('a1')) {
      try {
        const decodificado = Buffer.from(u.slice(2), 'base64url').toString('utf8');
        return new URL(decodificado).toString();
      } catch {
        return null;
      }
    }
    return null;
  }
  return url.toString();
}

/**
 * Brave: cada resultado web é <div class="snippet" data-pos="N"
 * data-type="web">; o link principal é um redirect opaco (/go/v1/...), mas o
 * <cite class="snippet-url"> traz o endereço real e há nome do site, título
 * e descrição no bloco. Como o candidato usa a raiz do domínio, o cite basta.
 */
function parseBrave(html) {
  const resultados = [];
  if (typeof html !== 'string') return resultados;
  const reBloco =
    /<div class="snippet[^"]*" data-pos="(\d+)" data-type="web"[^>]*>([\s\S]*?)(?=<div class="snippet[^"]*" data-pos=|<div class="result-cluster|<\/main>|$)/g;
  let m;
  while ((m = reBloco.exec(html)) !== null && resultados.length < 25) {
    const bloco = m[2];
    let endereco = null;
    const cite = bloco.match(/<cite class="snippet-url[^"]*">([\s\S]*?)<\/cite>/);
    if (cite) {
      const texto = textoLimpo(cite[1], 300);
      // "https://gsuplementos.com.br › link-rapido" -> host + caminho exibido
      const mm = texto && texto.match(/^(https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})(?:\s*›\s*(\S+))?/i);
      if (mm) {
        endereco = `https://${mm[2].toLowerCase()}${mm[3] ? `/${mm[3].replace(/^\/+/, '')}` : '/'}`;
      }
    }
    if (!endereco) {
      const a = bloco.match(/<a\b[^>]*href="([^"]+)"[^>]*class="[^"]*\bl1\b[^"]*"/) ||
        bloco.match(/<a\b[^>]*class="[^"]*\bl1\b[^"]*"[^>]*href="([^"]+)"/);
      const resolvido = a && resolverRedirect(a[1], 'https://search.brave.com/');
      if (resolvido && !resolvido.includes('search.brave.com')) endereco = resolvido;
    }
    if (!endereco) continue;

    const tituloTag = bloco.match(
      /<div class="title search-snippet-title[^"]*"[^>]*>([\s\S]*?)<\/div>/,
    );
    const titulo =
      (tituloTag && atributo(tituloTag[0], 'title')) ||
      (tituloTag && textoLimpo(tituloTag[1], 200));
    const siteTag = bloco.match(
      /<div class="desktop-small-semibold[^"]*">([\s\S]*?)<\/div>/,
    );
    const descTag = bloco.match(
      /<div class="generic-snippet[^"]*">[\s\S]*?<div class="content[^"]*">([\s\S]*?)<\/div>/,
    );
    resultados.push({
      url: endereco,
      titulo: textoLimpo(titulo, 200),
      descricao: descTag ? textoLimpo(descTag[1], 300) : null,
      nomeSite: siteTag ? textoLimpo(siteTag[1], 120) : null,
      posicao: Number(m[1]) || resultados.length,
    });
  }
  return resultados;
}

/** Bing: <li class="b_algo"> com <h2><a href="...ck/a?...u=a1..."> e <p>. */
function parseBing(html) {
  const resultados = [];
  if (typeof html !== 'string') return resultados;
  const reBloco = /<li class="b_algo"[^>]*>([\s\S]*?)<\/li>/g;
  let m;
  while ((m = reBloco.exec(html)) !== null && resultados.length < 25) {
    const bloco = m[1];
    const h2 = bloco.match(/<h2[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>/);
    if (!h2) continue;
    const endereco = resolverRedirect(atributo(h2[1], 'href'), 'https://www.bing.com/');
    if (!endereco) continue;
    const p = bloco.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    const cite = bloco.match(/<cite[^>]*>([\s\S]*?)<\/cite>/);
    resultados.push({
      url: endereco,
      titulo: textoLimpo(h2[2], 200),
      descricao: p ? textoLimpo(p[1], 300) : null,
      nomeSite: null,
      posicao: resultados.length,
      _cite: cite ? textoLimpo(cite[1], 120) : null,
    });
  }
  for (const r of resultados) delete r._cite;
  return resultados;
}

/**
 * DuckDuckGo Lite/HTML: âncoras result-link/result__a com href
 * //duckduckgo.com/l/?uddg=<url codificada> e snippet logo depois.
 */
function parseDuckDuckGo(html) {
  const resultados = [];
  if (typeof html !== 'string') return resultados;
  const reAncora =
    /<a\b([^>]*class=["'][^"']*(?:result-link|result__a)[^"']*["'][^>]*)>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = reAncora.exec(html)) !== null && resultados.length < 25) {
    const endereco = resolverRedirect(
      atributo(m[1], 'href'),
      'https://lite.duckduckgo.com/',
    );
    if (!endereco) continue;
    const depois = html.slice(reAncora.lastIndex, reAncora.lastIndex + 2500);
    const snippet = depois.match(
      /class=["'][^"']*(?:result-snippet|result__snippet)[^"']*["'][^>]*>([\s\S]*?)<\/(?:td|a|div)>/,
    );
    resultados.push({
      url: endereco,
      titulo: textoLimpo(m[2], 200),
      descricao: snippet ? textoLimpo(snippet[1], 300) : null,
      nomeSite: null,
      posicao: resultados.length,
    });
  }
  return resultados;
}

// ---------------------------------------------------------------------------
// Fontes: hosts fixos, consulta orientada a loja oficial
// ---------------------------------------------------------------------------
function consulta(termo) {
  // Aspas no nome + "loja oficial": nos testes, sem aspas o Bing desviava
  // ("growth suplementos loja oficial" virou futebol) e com aspas acertou.
  // Sem site:.com.br para não excluir .com legítimo; .com.br ganha no ranking.
  return /\bloja oficial\b/i.test(termo) ? `"${termo}"` : `"${termo}" loja oficial`;
}

const FONTES = [
  {
    nome: 'brave',
    host: 'search.brave.com',
    url(termo) {
      const u = new URL('https://search.brave.com/search');
      u.searchParams.set('q', consulta(termo));
      u.searchParams.set('source', 'web');
      u.searchParams.set('country', 'br');
      u.searchParams.set('search_lang', 'pt-br');
      return u;
    },
    parse: parseBrave,
  },
  {
    nome: 'bing',
    host: 'www.bing.com',
    url(termo) {
      const u = new URL('https://www.bing.com/search');
      u.searchParams.set('q', consulta(termo));
      u.searchParams.set('setlang', 'pt-BR');
      u.searchParams.set('cc', 'BR');
      u.searchParams.set('count', '10');
      return u;
    },
    parse: parseBing,
  },
  {
    nome: 'duckduckgo',
    host: 'lite.duckduckgo.com',
    url(termo) {
      const u = new URL('https://lite.duckduckgo.com/lite/');
      u.searchParams.set('q', consulta(termo));
      u.searchParams.set('kl', 'br-pt');
      return u;
    },
    parse: parseDuckDuckGo,
  },
];
const HOSTS_PERMITIDOS = new Set(FONTES.map((f) => f.host));

const SINAIS_BLOQUEIO = [
  'anomaly.js', 'challenge-form', 'are you a robot', 'unusual traffic',
  'verifique que você é humano', 'verifique que voce e humano',
  'complete o captcha', 'cf-challenge', '<title>captcha',
];

async function lerCorpoComLimite(res, controlador) {
  const declarado = Number(res.headers.get('content-length'));
  if (Number.isFinite(declarado) && declarado > MAX_RESPOSTA_BYTES) {
    controlador.abort();
    throw new Error('resposta-grande');
  }
  if (!res.body || typeof res.body.getReader !== 'function') {
    const texto = await res.text();
    if (Buffer.byteLength(texto) > MAX_RESPOSTA_BYTES) throw new Error('resposta-grande');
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
      throw new Error('resposta-grande');
    }
    pedacos.push(Buffer.from(value));
  }
  return Buffer.concat(pedacos).toString('utf8');
}

/**
 * Busca numa fonte (host fixo). Devolve { resultados } se a fonte respondeu
 * de verdade (mesmo que vazia) ou { bloqueada:true } se barrou/falhou —
 * quem chama decide tentar a próxima e, no fim, erro honesto vs. vazio.
 */
async function buscarNaFonte(fonte, termo, deadline) {
  let atual = fonte.url(termo);
  for (let salto = 0; ; salto++) {
    const restante = Math.min(deadline - Date.now(), TIMEOUT_FONTE_MS);
    if (restante <= 250) return { bloqueada: true, motivo: 'sem-tempo' };
    const controlador = new AbortController();
    const relogio = setTimeout(() => controlador.abort(), restante);
    let res;
    try {
      res = await fetch(atual.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controlador.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html, application/xhtml+xml;q=0.9',
          'Accept-Language': 'pt-BR, pt;q=0.9',
          // Sem Cookie/Authorization de propósito.
        },
      });
    } catch {
      clearTimeout(relogio);
      return { bloqueada: true, motivo: 'rede-ou-timeout' };
    }
    try {
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const destino = res.headers.get('location');
        try { if (res.body) await res.body.cancel(); } catch { /* ignora */ }
        if (!destino || salto >= MAX_REDIRECTS) {
          return { bloqueada: true, motivo: 'redirect' };
        }
        let proxima;
        try {
          proxima = new URL(destino, atual);
        } catch {
          return { bloqueada: true, motivo: 'redirect-invalido' };
        }
        // Redirect só dentro dos hosts fixos das fontes (nada de seguir
        // para endereço arbitrário).
        if (proxima.protocol !== 'https:' || !HOSTS_PERMITIDOS.has(proxima.hostname)) {
          return { bloqueada: true, motivo: 'redirect-fora-da-fonte' };
        }
        atual = proxima;
        continue;
      }
      if (res.status !== 200) {
        try { if (res.body) await res.body.cancel(); } catch { /* ignora */ }
        // 202 (anti-robô do DuckDuckGo), 403, 429, 5xx: fonte indisponível.
        return { bloqueada: true, motivo: `http-${res.status}` };
      }
      const mime = (res.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
      if (mime && mime !== 'text/html' && mime !== 'application/xhtml+xml') {
        controlador.abort();
        return { bloqueada: true, motivo: 'tipo-inesperado' };
      }
      const html = await lerCorpoComLimite(res, controlador);
      const minusculo = html.toLowerCase();
      if (SINAIS_BLOQUEIO.some((s) => minusculo.includes(s))) {
        return { bloqueada: true, motivo: 'captcha' };
      }
      const resultados = fonte.parse(html);
      // Página grande sem nenhum resultado parseável = HTML mudou ou parede
      // que não reconhecemos; trata como indisponível p/ tentar a próxima,
      // em vez de fingir "não achei nada".
      const semResultadoDeclarado =
        /(no results|nenhum resultado|não encontramos|nao encontramos|sem resultados)/.test(
          minusculo,
        );
      if (resultados.length === 0 && html.length > 20000 && !semResultadoDeclarado) {
        return { bloqueada: true, motivo: 'html-sem-resultados' };
      }
      return { resultados };
    } catch {
      return { bloqueada: true, motivo: 'leitura' };
    } finally {
      clearTimeout(relogio);
    }
  }
}

// ---------------------------------------------------------------------------
// Cache curto em memória (só sucesso com candidato; instância pode reciclar)
// ---------------------------------------------------------------------------
const cache = new Map(); // chave normalizada -> { expira, candidatos }

function cacheLer(chave) {
  const entrada = cache.get(chave);
  if (!entrada) return null;
  if (Date.now() > entrada.expira) {
    cache.delete(chave);
    return null;
  }
  return JSON.parse(JSON.stringify(entrada.candidatos));
}

function cacheGuardar(chave, candidatos) {
  if (cache.size >= CACHE_MAX_ENTRADAS) {
    cache.delete(cache.keys().next().value); // sai o mais antigo
  }
  cache.set(chave, {
    expira: Date.now() + CACHE_TTL_MS,
    candidatos: JSON.parse(JSON.stringify(candidatos)),
  });
}

// ---------------------------------------------------------------------------
// Handler Netlify
// ---------------------------------------------------------------------------
async function handler(event) {
  try {
    if (!event || event.httpMethod !== 'POST') {
      return erroResposta(
        new ErroBusca('metodo-nao-permitido', 405, 'Método não permitido. Use POST com {"termo":"..."}.'),
      );
    }
    const tipoConteudo = String(
      (event.headers && (event.headers['content-type'] || event.headers['Content-Type'])) || '',
    ).toLowerCase();
    if (!tipoConteudo.includes('application/json')) {
      throw new ErroBusca('pedido-invalido', 400, 'Envie JSON: {"termo":"nome da loja"}.');
    }
    const corpoBruto = event.isBase64Encoded
      ? Buffer.from(event.body || '', 'base64').toString('utf8')
      : event.body || '';
    if (Buffer.byteLength(corpoBruto) > MAX_BODY_BYTES) {
      throw new ErroBusca('pedido-invalido', 400, 'O pedido é grande demais. Envie só o nome da loja.');
    }
    let corpo;
    try {
      corpo = JSON.parse(corpoBruto);
    } catch {
      throw new ErroBusca('pedido-invalido', 400, 'Envie JSON válido: {"termo":"nome da loja"}.');
    }
    const termo = sanitizarTermo(corpo && corpo.termo);

    const direto = candidatoDeDominioDigitado(termo);
    if (direto) {
      return respostaJson(200, {
        ok: true,
        termo,
        candidatos: [direto],
        avisos: ['Você digitou um endereço; confira se é mesmo o site da loja antes de salvar.'],
      });
    }

    const chaveCache = normalizar(termo);
    const emCache = cacheLer(chaveCache);
    if (emCache) {
      return respostaJson(200, { ok: true, termo, candidatos: emCache, avisos: [AVISO_SUGESTOES] });
    }

    const deadline = Date.now() + TIMEOUT_TOTAL_MS;
    let algumaFonteRespondeu = false;
    for (const fonte of FONTES) {
      if (Date.now() >= deadline) break;
      const { resultados, bloqueada } = await buscarNaFonte(fonte, termo, deadline);
      if (bloqueada) continue;
      algumaFonteRespondeu = true;
      const candidatos = montarCandidatos(resultados, termo);
      if (candidatos.length > 0) {
        cacheGuardar(chaveCache, candidatos);
        return respostaJson(200, {
          ok: true,
          termo,
          candidatos,
          avisos: [AVISO_SUGESTOES],
        });
      }
      // Fonte respondeu mas nada passou nos filtros: tenta a próxima antes
      // de declarar vazio (resultado genérico de uma não condena a busca).
    }

    if (algumaFonteRespondeu) {
      return respostaJson(200, {
        ok: true,
        termo,
        candidatos: [],
        avisos: [AVISO_SEM_RESULTADO],
      });
    }
    throw new ErroBusca('busca-indisponivel', 502, MSG_INDISPONIVEL);
  } catch (e) {
    if (e instanceof ErroBusca) return erroResposta(e);
    console.error('buscar-loja: erro interno', e && e.name ? e.name : 'desconhecido');
    return erroResposta(
      new ErroBusca('interno', 502, 'Algo falhou ao buscar essa loja. Tente de novo ou cole o link da loja.'),
    );
  }
}

exports.handler = handler;
// Funções puras exportadas para teste local sem rede (o Netlify só usa handler).
exports.sanitizarTermo = sanitizarTermo;
exports.candidatoDeDominioDigitado = candidatoDeDominioDigitado;
exports.dominioRegistravel = dominioRegistravel;
exports.montarCandidatos = montarCandidatos;
exports.parseBrave = parseBrave;
exports.parseBing = parseBing;
exports.parseDuckDuckGo = parseDuckDuckGo;
exports.resolverRedirect = resolverRedirect;
exports.consulta = consulta;
exports.limparCache = () => cache.clear();
exports.ErroBusca = ErroBusca;

'use strict';

/**
 * Radar de Compras — busca de loja pelo nome (lojas fora do diretório interno;
 * o front casa o diretório localmente e só chama aqui para o resto).
 *
 * POST /.netlify/functions/buscar-loja   body JSON {"termo":"growth suplementos"}
 * Sucesso 200: {"ok":true,"termo":"...","candidatos":[{nome,dominio,url,
 *               titulo,descricao,fonte:"busca"|"dominio-provavel"}],"avisos":[...]}
 * Sem resultado NÃO é erro: ok:true, candidatos:[] e aviso explicando.
 * Erro: status apropriado + {"ok":false,"erro":{"codigo","mensagem"}}
 *   termo-invalido (400) | pedido-invalido (400) | metodo-nao-permitido (405)
 *   busca-indisponivel (502, fontes bloquearam/falharam e nenhum domínio
 *   provável casou — front oferece colar o link da loja) | interno (502)
 *
 * Candidatos são SUGESTÕES para a pessoa confirmar — nunca afirmamos que um
 * domínio é "o oficial" nem "verificado". O aviso de sucesso deixa isso claro.
 *
 * Duas camadas em PARALELO, com deadline comum (~9 s no total):
 *   A. Buscadores (Brave -> Bing -> DuckDuckGo Lite, em sequência entre si).
 *   B. Domínios prováveis derivados do nome (ex.: "growth suplementos" ->
 *      gsuplementos.com.br; "kabum" -> kabum.com.br), verificados um a um
 *      buscando a página inicial com as mesmas proteções SSRF de extrair.js
 *      e confirmando casamento título/og x termo. Esta camada NÃO depende
 *      de buscador: é a garantia de fluxo quando o IP da hospedagem
 *      (datacenter) é bloqueado pelas fontes de busca — foi o que aconteceu
 *      em produção em 2026-12-20 (candidatos:[] para loja nova).
 * Os candidatos das duas camadas são mesclados e deduplicados por domínio.
 *
 * Fontes (validadas na prática em 2026-12-20 a partir do ambiente de
 * desenvolvimento; nenhuma é API oficial gratuita — ver limite honesto):
 *   1. Brave Search (search.brave.com) — melhor qualidade p/ loja BR nos
 *      testes ("growth suplementos", "kabum", "alpha co",
 *      "black dragon esporte" trouxeram o domínio certo no topo), mas
 *      responde 429 se chamado em rajada.
 *   2. Bing (www.bing.com) — responde, porém intermitentemente devolve
 *      SERP-isca: resultados parseáveis sem nenhuma relação com o termo
 *      (diagnóstico 2026-12-20). Isso é tratado como fonte bloqueada
 *      (motivo serp-isca), nunca como "respondeu e não achou"; com
 *      resultados mas 0 candidatos, há 1 retry com consulta sem aspas
 *      (dentro do sub-orçamento da camada de busca, sem comer o deadline
 *      da camada de domínios). UA identificado é o que passa nas fontes —
 *      UA de navegador deu 429 no Brave; não trocar.
 *   3. DuckDuckGo Lite (lite.duckduckgo.com) — no ambiente de teste respondeu
 *      202 com página anti-robô (anomaly/captcha) para os dois hosts
 *      (lite/html); fica como reserva caso o IP de produção não seja
 *      barrado. Parser entende o redirect uddg=.
 * A próxima fonte só é tentada se a anterior bloquear/falhar ou não render
 * nenhum candidato após os filtros. Cache curto em memória por termo
 * normalizado reduz chamadas repetidas.
 *
 * Segurança: na camada de buscadores nenhum endereço vem do usuário — só
 * três hosts fixos (redirect só para esses mesmos hosts). Na camada de
 * domínios prováveis os endereços são derivados do nome digitado, então ela
 * usa as MESMAS proteções SSRF de netlify/functions/extrair.js (só
 * http/https, sem credenciais, portas 80/443, nomes internos e IPs
 * privados/reservados/metadata bloqueados, DNS resolvido com TODOS os
 * endereços públicos, redirect manual revalidado a cada salto, timeout,
 * teto de bytes, sem cookies). Termo saneado com teto de tamanho e
 * User-Agent identificado nas duas camadas.
 *
 * Diagnóstico interno: cada fonte/camada registra uma linha JSON no log da
 * função (console) com fonte, status/motivo, nº de resultados crus e nº de
 * candidatos — sem o termo digitado e sem dado pessoal (os domínios
 * tentados aparecem, pois são derivados do nome da loja). A resposta ao
 * usuário mantém o contrato, sem diagnóstico.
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

const dns = require('node:dns').promises;
const net = require('node:net');

// Orçamentos (função síncrona do Netlify tem teto ~10 s): buscadores e
// domínios prováveis rodam em paralelo sob o deadline total; a camada de
// busca tem sub-deadline menor para nunca segurar a resposta quando a
// camada de domínios já resolveu.
const TIMEOUT_TOTAL_MS = 9000; // deadline comum das duas camadas
const TIMEOUT_BUSCA_MS = 7000; // sub-orçamento da camada de buscadores
const TIMEOUT_FONTE_MS = 3500; // teto por buscador (dentro do sub-orçamento)
const TIMEOUT_DOMINIO_MS = 3000; // teto por domínio provável (todas as tentativas)
const MAX_DOMINIOS_PROVAVEIS = 12; // domínios derivados tentados por busca
const CONCORRENCIA_DOMINIOS = 6; // verificações simultâneas (1 por host)
const MAX_REDIRECTS = 2; // buscadores
const MAX_REDIRECTS_DOMINIO = 3; // página inicial da loja (apex->www etc.)
const MAX_RESPOSTA_BYTES = 1_000_000; // Brave devolve ~200–370 KB; aborta ao passar
const MAX_PAGINA_BYTES = 600_000; // página inicial: lê até aqui (título/meta vêm cedo) e corta
const MAX_BODY_BYTES = 4096; // só {"termo":"..."} cabe folgado
const MAX_TERMO_CHARS = 80;
const MAX_CANDIDATOS = 6;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRADAS = 100;
const USER_AGENT =
  'RadarDeCompras/1.0 (+https://radar-de-compras.netlify.app; busca de loja a pedido do usuario)';

const AVISO_SUGESTOES =
  'Sugestões encontradas: confira o domínio antes de salvar — nem sempre a primeira opção é o site oficial da loja.';

// ---------------------------------------------------------------------------
// Diagnóstico interno (log da função): uma linha JSON por fonte/camada.
// Nunca inclui o termo digitado nem dado pessoal; domínio tentado é derivado
// do nome da loja e é o que permite diagnosticar bloqueio/falha em produção.
// ---------------------------------------------------------------------------
function registrarDiagnostico(campos) {
  try {
    console.log(JSON.stringify({ evento: 'buscar-loja', ...campos }));
  } catch {
    /* diagnóstico nunca derruba a busca */
  }
}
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

/**
 * Tokens significativos do termo (sem genéricos). Termo só genérico
 * ("loja", "brasil", "shop") devolve []: sem token que identifique a loja,
 * qualquer domínio/título com a palavra genérica "casaria" e viraria
 * candidato inventado — o handler recusa esse termo com mensagem clara.
 */
function tokensDoTermo(termo) {
  return normalizar(termo)
    .split(' ')
    .filter((t) => t && !PALAVRAS_GENERICAS.has(t));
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
  // Prefixo "usuario:senha@" (URL colada com credencial) ou "contato@"
  // (e-mail) é descartado: sem isso o termo inteiro iria para os buscadores
  // e a credencial apareceria concatenada nos domínios derivados do log.
  const m = termo.match(
    /^(?:https?:\/\/)?(?:[^/@\s]+@)?(www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:[/?#]\S*)?$/i,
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
// A versão interna mantém _nota/_posicao para mesclar com a camada de
// domínios prováveis; a exportada devolve só o contrato.
// ---------------------------------------------------------------------------
function montarCandidatosComNota(resultados, termo) {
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
    // Token curto (<3) só conta como prefixo do rótulo: "ab" solto no meio
    // de qualquer domínio (zabumba...) não é relevância.
    const tokenNoDominio = tokens.filter((t) =>
      t.length >= 3 ? rotulo.includes(t) : rotulo.startsWith(t),
    );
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
    .slice(0, MAX_CANDIDATOS);
}

function montarCandidatos(resultados, termo) {
  return montarCandidatosComNota(resultados, termo).map(
    ({ _nota, _posicao, ...candidato }) => candidato,
  );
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

/** Variante de retry (só Bing): mesma consulta sem aspas. */
function consultaSemAspas(termo) {
  return /\bloja oficial\b/i.test(termo) ? termo : `${termo} loja oficial`;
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
    url(termo, variante) {
      const u = new URL('https://www.bing.com/search');
      u.searchParams.set('q', variante === 'sem-aspas' ? consultaSemAspas(termo) : consulta(termo));
      u.searchParams.set('setlang', 'pt-BR');
      u.searchParams.set('cc', 'BR');
      u.searchParams.set('mkt', 'pt-BR');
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

/**
 * Lê o corpo com teto de bytes. Sem `truncar`, passar do teto aborta e lança
 * (buscadores: resposta gigante é anomalia). Com `truncar`, devolve o começo
 * lido até o teto (página inicial de loja pode ser enorme; título/meta e o
 * texto inicial — o que confirma o casamento — vêm cedo).
 */
async function lerCorpoComLimite(res, controlador, maxBytes = MAX_RESPOSTA_BYTES, truncar = false) {
  const declarado = Number(res.headers.get('content-length'));
  if (!truncar && Number.isFinite(declarado) && declarado > maxBytes) {
    controlador.abort();
    throw new Error('resposta-grande');
  }
  if (!res.body || typeof res.body.getReader !== 'function') {
    const texto = await res.text();
    if (Buffer.byteLength(texto) > maxBytes) {
      if (truncar) return texto.slice(0, maxBytes);
      throw new Error('resposta-grande');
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
    if (total > maxBytes) {
      if (!truncar) {
        controlador.abort();
        try { await leitor.cancel(); } catch { /* já abortado */ }
        throw new Error('resposta-grande');
      }
      pedacos.push(Buffer.from(value).subarray(0, value.byteLength - (total - maxBytes)));
      try { await leitor.cancel(); } catch { /* já encerrado */ }
      break;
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
 * Busca numa fonte (host fixo). Devolve { resultados } se a fonte respondeu
 * de verdade (mesmo que vazia) ou { bloqueada:true } se barrou/falhou —
 * quem chama decide tentar a próxima e, no fim, erro honesto vs. vazio.
 */
async function buscarNaFonte(fonte, termo, deadline, variante, tetoMs = TIMEOUT_FONTE_MS) {
  let atual = fonte.url(termo, variante);
  for (let salto = 0; ; salto++) {
    const restante = Math.min(deadline - Date.now(), tetoMs);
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
// Camada de domínios prováveis: derivar do nome, verificar a página inicial
// e confirmar casamento título/og x termo. Não depende de buscador — é a
// garantia de fluxo quando as fontes bloqueiam o IP da hospedagem.
// ---------------------------------------------------------------------------

/**
 * Rótulos-base prováveis a partir dos tokens significativos, em ordem de
 * probabilidade. Exemplos:
 *   "growth suplementos" -> growthsuplementos, gsuplementos (inicial do 1º
 *     token + resto), growth-suplementos, lojagrowthsuplementos,
 *     usegrowthsuplementos, growthsuplementosstore, ..., growth, usegrowth
 *   "kabum" -> kabum, lojakabum, usekabum, kabumstore, kabumshop, ...
 *   "alpha co" -> alphaco, aco, alpha-co, lojaalphaco, usealphaco, ...
 *   "black dragon esporte" -> blackdragonesporte, bdragonesporte,
 *     black-dragon-esporte, blackdragon, ...
 */
function rotulosProvaveis(termo) {
  const tokens = tokensDoTermo(termo).filter((t) => /^[a-z0-9]+$/.test(t));
  if (!tokens.length) return [];
  const concat = tokens.join('');
  if (concat.length < 2) return [];
  const bases = [];
  const adicionar = (rotulo) => {
    if (!rotulo || rotulo.length < 2 || rotulo.length > 63) return;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(rotulo)) return;
    if (!bases.includes(rotulo)) bases.push(rotulo);
  };

  adicionar(concat);
  if (tokens.length >= 2) {
    // Inicial do 1º token + resto ("growth suplementos" -> "gsuplementos";
    // resto curto demais, ex. "alpha co" -> "aco", não vale o slot).
    const resto = tokens.slice(1).join('');
    if (resto.length >= 5) adicionar(tokens[0][0] + resto);
    adicionar(tokens.join('-'));
  }
  if (tokens.length >= 3) {
    adicionar(tokens.slice(0, 2).join('')); // "black dragon esporte" -> "blackdragon"
  }
  // Padrões comuns de loja BR (use<nome>, loja<nome>, <nome>store/shop).
  adicionar(`loja${concat}`);
  adicionar(`use${concat}`);
  adicionar(`${concat}store`);
  adicionar(`${concat}shop`);
  if (tokens.length >= 2 && tokens[0].length >= 3) {
    adicionar(tokens[0]); // só a marca ("growth", "alpha") — casamento decide
    adicionar(`use${tokens[0]}`);
    adicionar(`${tokens[0]}store`);
    adicionar(`${tokens[0]}shop`);
  }
  if (tokens.length >= 3) {
    adicionar(tokens[0][0] + tokens[1]); // "black dragon ..." -> "bdragon"
    adicionar(tokens[0] + tokens[tokens.length - 1]); // marca + segmento final
  }
  if (tokens.length === 1) {
    adicionar(`${concat}oficial`);
    adicionar(`shop${concat}`);
    adicionar(`get${concat}`);
  }
  return bases;
}

/**
 * Domínios prováveis (máx. MAX_DOMINIOS_PROVAVEIS): .com.br primeiro (loja
 * brasileira), .com logo depois para os 3 rótulos mais prováveis, e .com
 * dos demais só se sobrar espaço. Rótulo bloqueado (rede social, cupom,
 * marketplace...) não é gerado — salvo se o termo É esse serviço.
 */
function gerarDominiosProvaveis(termo) {
  const bases = rotulosProvaveis(termo);
  const dominios = [];
  const adicionar = (dominio) => {
    if (dominios.length >= MAX_DOMINIOS_PROVAVEIS) return;
    if (dominios.includes(dominio)) return;
    if (dominioBloqueado(termo, dominio, dominio)) return;
    dominios.push(dominio);
  };
  bases.forEach((base, i) => {
    adicionar(`${base}.com.br`);
    if (i < 3) adicionar(`${base}.com`);
  });
  for (const base of bases.slice(3)) adicionar(`${base}.com`);
  return dominios;
}

// --- SSRF: mesmas proteções de netlify/functions/extrair.js ----------------
// (duplicado de propósito para esta função ser autossuficiente e o lookup de
// DNS ser injetável em teste; se as faixas mudarem lá, mudam aqui também —
// extrair.js é a referência canônica. Limite honesto idêntico: validar o DNS
// e depois o fetch resolver de novo deixa janela teórica de rebinding; sem
// credenciais/cookies e só devolvendo título/descrição, o risco é mínimo.)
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

const FAIXAS_IPV4_BLOQUEADAS = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local (inclui metadata 169.254.169.254)
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4],
  ['240.0.0.0', 4],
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

function expandirIpv6(ip) {
  let texto = ip.toLowerCase();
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
  if (g.slice(0, 5).every((v) => v === 0) && g[5] === 0xffff) {
    return ipv4EhPublico([g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff].join('.'));
  }
  if ((g[0] & 0xe000) !== 0x2000) return false; // só unicast global 2000::/3
  if (g[0] === 0x2001 && g[1] === 0x0db8) return false; // documentação
  if (g[0] === 0x2001 && g[1] === 0x0000) return false; // Teredo
  if (g[0] === 0x2001 && (g[1] & 0xfff0) === 0x0020) return false; // ORCHIDv2
  if (g[0] === 0x2002) return false; // 6to4
  return true;
}

function ipEhPublico(ip) {
  const tipo = net.isIP(ip);
  if (tipo === 4) return ipv4EhPublico(ip);
  if (tipo === 6) return ipv6EhPublico(ip);
  return false;
}

function hostNomeBloqueado(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (host.includes('%')) return true;
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (/\.(local|internal|intranet|lan|home|corp)$/.test(host)) return true;
  if (host === 'metadata.google.internal' || host === 'instance-data') return true;
  if (!host.includes('.') && !net.isIP(host)) return true;
  return false;
}

// Lookup de DNS injetável só para teste local determinístico (o sandbox de
// desenvolvimento resolve tudo para IP falso da faixa 198.18.0.0/15, que a
// guarda recusa — sem injeção, o teste local não prova a camada).
let lookupDns = dns.lookup;

/**
 * Valida um destino antes de buscar: estrutura + DNS (todos públicos).
 * Devolve null se pode buscar, ou { motivo, bloqueio } — bloqueio=true é
 * recusa SSRF (não tentar variante www/http do mesmo nome).
 */
async function validarDestinoDominio(url, deadline) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { motivo: 'protocolo', bloqueio: true };
  }
  if (url.username || url.password) return { motivo: 'credenciais', bloqueio: true };
  if (url.port && url.port !== '80' && url.port !== '443') {
    return { motivo: 'porta', bloqueio: true };
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    return ipEhPublico(host) ? null : { motivo: 'ip-privado', bloqueio: true };
  }
  if (hostNomeBloqueado(host)) return { motivo: 'host-interno', bloqueio: true };

  const restante = deadline - Date.now();
  if (restante <= 0) return { motivo: 'sem-tempo', bloqueio: false };
  let registros;
  let relogioDns = null;
  try {
    // dns.lookup não aceita timeout: corrida com o deadline para a camada
    // nunca segurar a resposta além do orçamento.
    registros = await Promise.race([
      lookupDns(host, { all: true, verbatim: true }),
      new Promise((_, rejeitar) => {
        relogioDns = setTimeout(() => rejeitar(new Error('dns-tempo')), restante);
      }),
    ]);
  } catch (e) {
    return {
      motivo: e && e.message === 'dns-tempo' ? 'dns-tempo' : 'dns-nao-resolveu',
      bloqueio: false,
    };
  } finally {
    if (relogioDns) clearTimeout(relogioDns);
  }
  if (!registros || registros.length === 0) {
    return { motivo: 'dns-nao-resolveu', bloqueio: false };
  }
  if (!registros.every((r) => ipEhPublico(r.address))) {
    return { motivo: 'dns-privado', bloqueio: true };
  }
  return null;
}

// --- Sinais da página inicial e casamento com o termo -----------------------
function extrairSinaisPagina(html) {
  const fonte = typeof html === 'string' ? html : '';
  const tituloTag = fonte.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const metas = {};
  const reMeta = /<meta\b[^>]*>/gi;
  let tag;
  while ((tag = reMeta.exec(fonte)) !== null) {
    const chave = (atributo(tag[0], 'property') || atributo(tag[0], 'name') || '')
      .toLowerCase()
      .trim();
    const conteudo = atributo(tag[0], 'content');
    if (chave && conteudo && !(chave in metas)) metas[chave] = conteudo;
  }
  // Texto inicial visível + alt de imagens (logo costuma trazer a marca).
  const alts = [];
  const reAlt = /<img\b[^>]*\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let alt;
  while ((alt = reAlt.exec(fonte)) !== null && alts.length < 20) {
    alts.push(alt[1] ?? alt[2] ?? '');
  }
  const texto = textoLimpo(
    fonte
      .replace(/<title\b[\s\S]*?<\/title>/gi, ' ') // título já é sinal forte
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' '),
    6000,
  );
  return {
    titulo: tituloTag ? textoLimpo(tituloTag[1], 200) : null,
    nomeSite: textoLimpo(metas['og:site_name'], 120),
    ogTitulo: textoLimpo(metas['og:title'] || metas['twitter:title'], 200),
    descricao: textoLimpo(metas.description || metas['og:description'], 300),
    textoInicial: [texto, ...alts.map((a) => textoLimpo(a, 120))].filter(Boolean).join(' '),
  };
}

// Domínio estacionado/à venda, placeholder ou parede anti-robô: responde,
// mas não é loja — descartado mesmo se o nome casar.
const SINAIS_PARKED = [
  'dominio a venda', 'este dominio esta a venda', 'o dominio esta a venda',
  'domain for sale', 'this domain is for sale', 'buy this domain',
  'comprar este dominio', 'dominio estacionado', 'parked domain',
  'pagina estacionada', 'domain parking', 'sedoparking', 'hugedomains',
  'afternic', 'make an offer for this domain',
];
const SINAIS_PLACEHOLDER = [
  'site em construcao', 'pagina em construcao', 'under construction',
  'coming soon', 'default web site page', 'welcome to nginx',
  'apache2 default page', 'future home of', 'site em manutencao',
];
// "Em breve" sozinho é placeholder, mas loja de verdade anuncia lançamento
// assim no título ("KaBuM! - Em breve: nova linha gamer"): só recusa quando
// os sinais fortes são curtos (página é só o aviso) ou o texto é curto.
const SINAIS_EM_BREVE = ['loja em breve', 'em breve'];
const SINAIS_PAREDE = [
  'attention required', 'just a moment', 'are you a robot',
  'verifique que voce e humano', 'complete o captcha', 'cf challenge',
  'access denied', 'acesso negado', 'unusual traffic',
];

/** Token presente no texto normalizado (palavra, ou colado em marca maior). */
function tokenPresente(token, textoNorm) {
  if (!token || !textoNorm) return false;
  const palavras = textoNorm.split(' ');
  return palavras.some(
    (p) =>
      p === token ||
      (token.length >= 4 && p.startsWith(token)) ||
      (token.length >= 5 && p.endsWith(token)),
  );
}

/**
 * Avalia se a página inicial casa com o termo. Função pura (testável sem
 * rede). Regras: parked/placeholder/parede fora; título que é só o domínio
 * fora; o 1º token significativo (a marca, em geral) precisa aparecer no
 * conteúdo; algum token precisa aparecer no conteúdo (domínio que responde
 * mas não casa é descartado); pontos medem a força do casamento p/ ranking.
 */
function avaliarPaginaInicial(termo, dominioFinal, html) {
  const sinais = extrairSinaisPagina(html);
  const forte = normalizar(
    [sinais.titulo, sinais.nomeSite, sinais.ogTitulo].filter(Boolean).join(' '),
  );
  const fraco = normalizar(
    [sinais.descricao, sinais.textoInicial].filter(Boolean).join(' '),
  );
  const tudo = `${forte} ${fraco}`.trim();
  const recusar = (motivo) => ({ casa: false, pontos: 0, motivo, ...sinais });

  if (SINAIS_PARKED.some((s) => tudo.includes(s))) return recusar('parked');
  if (SINAIS_PAREDE.some((s) => forte.includes(s))) return recusar('parede-anti-robo');
  if (
    SINAIS_PLACEHOLDER.some((s) => forte.includes(s)) ||
    (sinais.textoInicial.length < 1200 &&
      SINAIS_PLACEHOLDER.some((s) => fraco.includes(s))) ||
    // Tirado o aviso, sobra só a marca ("kabum em breve") = página-aviso;
    // sobrando anúncio ("kabum em breve nova linha gamer") = loja real.
    (SINAIS_EM_BREVE.some((s) => forte.includes(s)) &&
      forte.replace(/loja em breve|em breve/g, ' ').split(' ').filter(Boolean).length <= 2) ||
    (sinais.textoInicial.length < 1200 &&
      SINAIS_EM_BREVE.some((s) => fraco.includes(s)))
  ) {
    return recusar('placeholder');
  }
  const rotulo = rotuloPrincipal(dominioFinal).replace(/-/g, '');
  const tituloCompacto = normalizar(sinais.titulo).replace(/ /g, '');
  if (
    tituloCompacto &&
    (tituloCompacto === dominioFinal.replace(/\./g, '') || tituloCompacto === rotulo)
  ) {
    return recusar('titulo-eh-dominio');
  }

  const tokens = tokensDoTermo(termo);
  const concat = tokens.join('');
  const inicialResto =
    tokens.length >= 2 ? tokens[0][0] + tokens.slice(1).join('') : null;

  const primeiro = tokens[0];
  const primeiroNoConteudo = tokenPresente(primeiro, tudo);
  const todosNoForte = tokens.every((t) => tokenPresente(t, forte));
  if (!primeiroNoConteudo && !todosNoForte) return recusar('sem-casamento');

  const tokensConteudo = tokens.filter((t) => t.length >= 3);
  const noForte = tokensConteudo.filter((t) => tokenPresente(t, forte));
  const noFraco = tokensConteudo.filter(
    (t) => !noForte.includes(t) && tokenPresente(t, fraco),
  );
  if (noForte.length === 0 && noFraco.length === 0) return recusar('sem-casamento');

  let pontos = Math.min(noForte.length, 4) * 3 + Math.min(noFraco.length, 3);
  if (todosNoForte) pontos += 4;
  if (rotulo === concat) pontos += 4;
  else if (inicialResto && rotulo === inicialResto) pontos += 3;
  else if (concat.length >= 3 && rotulo.includes(concat)) pontos += 3;
  else if (rotulo.length >= 4 && concat.includes(rotulo)) pontos += 2;
  else if (primeiro.length >= 3 && rotulo.startsWith(primeiro)) pontos += 1;

  if (pontos < 5) return { casa: false, pontos, motivo: 'casamento-fraco', ...sinais };
  return { casa: true, pontos, motivo: 'casou', ...sinais };
}

/**
 * Busca a página inicial de `urlInicial` com redirect manual revalidado
 * (estrutura + DNS a cada salto), timeout até `deadline` e teto de bytes
 * com corte. Devolve { html, urlFinal } ou { falha: { motivo, bloqueio,
 * tipo } } — tipo 'dns'/'conexao' autoriza tentar variante www/http.
 */
async function buscarPaginaInicial(urlInicial, deadline) {
  let atual = urlInicial;
  for (let salto = 0; ; salto++) {
    const recusado = await validarDestinoDominio(atual, deadline);
    if (recusado) {
      return {
        falha: {
          motivo: recusado.motivo,
          bloqueio: recusado.bloqueio,
          tipo: recusado.motivo.startsWith('dns-') ? 'dns' : 'bloqueio',
        },
      };
    }
    const restante = deadline - Date.now();
    if (restante <= 0) return { falha: { motivo: 'sem-tempo', bloqueio: false, tipo: 'tempo' } };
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
          Accept: 'text/html, application/xhtml+xml;q=0.9',
          'Accept-Language': 'pt-BR, pt;q=0.9',
          // Sem Cookie/Authorization de propósito.
        },
      });
    } catch (e) {
      clearTimeout(relogio);
      if (estourouTempo || (e && e.name === 'AbortError')) {
        return { falha: { motivo: 'timeout', bloqueio: false, tipo: 'tempo' } };
      }
      const causa = (e && e.cause && e.cause.code) || '';
      return {
        falha: {
          motivo: causa === 'ENOTFOUND' || causa === 'EAI_AGAIN' ? 'dns-nao-resolveu' : 'conexao',
          bloqueio: false,
          tipo: causa === 'ENOTFOUND' || causa === 'EAI_AGAIN' ? 'dns' : 'conexao',
        },
      };
    }
    try {
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const destino = res.headers.get('location');
        try { if (res.body) await res.body.cancel(); } catch { /* ignora */ }
        if (!destino || salto >= MAX_REDIRECTS_DOMINIO) {
          return { falha: { motivo: 'redirect', bloqueio: false, tipo: 'http' } };
        }
        let proxima;
        try {
          proxima = new URL(destino, atual);
        } catch {
          return { falha: { motivo: 'redirect-invalido', bloqueio: false, tipo: 'http' } };
        }
        proxima.username = '';
        proxima.password = '';
        proxima.hash = '';
        atual = proxima; // revalidado no topo do laço (estrutura + DNS)
        continue;
      }
      if (res.status !== 200) {
        try { if (res.body) await res.body.cancel(); } catch { /* ignora */ }
        return { falha: { motivo: `http-${res.status}`, bloqueio: false, tipo: 'http' } };
      }
      const mime = (res.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
      if (mime && mime !== 'text/html' && mime !== 'application/xhtml+xml') {
        controlador.abort();
        return { falha: { motivo: 'tipo-inesperado', bloqueio: false, tipo: 'http' } };
      }
      const html = await lerCorpoComLimite(res, controlador, MAX_PAGINA_BYTES, true);
      return { html, urlFinal: atual };
    } catch (e) {
      if (estourouTempo || (e && e.name === 'AbortError')) {
        return { falha: { motivo: 'timeout', bloqueio: false, tipo: 'tempo' } };
      }
      return { falha: { motivo: 'leitura', bloqueio: false, tipo: 'http' } };
    } finally {
      clearTimeout(relogio);
    }
  }
}

/**
 * Verifica um domínio provável: https://dominio/ e, só se a conexão/DNS
 * falhar (nunca após bloqueio SSRF nem erro HTTP), https://www.dominio/ e
 * por fim http://dominio/ — tudo dentro do teto por domínio. Candidato só
 * se a página final casar com o termo e o domínio final não for agregador/
 * rede social (redirect para marketplace não é site próprio).
 */
async function verificarDominioProvavel(dominio, termo, deadlineGlobal) {
  const inicio = Date.now();
  const deadline = Math.min(deadlineGlobal, inicio + TIMEOUT_DOMINIO_MS);
  const tentativas = [`https://${dominio}/`];
  const jaTentadas = new Set();
  let ultimoMotivo = 'sem-tempo';

  while (tentativas.length && Date.now() < deadline) {
    const endereco = tentativas.shift();
    if (jaTentadas.has(endereco)) continue;
    jaTentadas.add(endereco);
    const { html, urlFinal, falha } = await buscarPaginaInicial(new URL(endereco), deadline);
    if (falha) {
      ultimoMotivo = falha.motivo;
      if (!falha.bloqueio && (falha.tipo === 'dns' || falha.tipo === 'conexao')) {
        if (endereco === `https://${dominio}/`) {
          tentativas.push(`https://www.${dominio}/`, `http://${dominio}/`);
        }
      }
      continue;
    }
    const hostFinal = urlFinal.hostname.toLowerCase().replace(/\.$/, '');
    const registravel = dominioRegistravel(hostFinal);
    if (!registravel) {
      ultimoMotivo = 'dominio-final-invalido';
      break;
    }
    if (dominioBloqueado(termo, hostFinal, registravel)) {
      ultimoMotivo = 'dominio-final-bloqueado';
      break;
    }
    const avaliacao = avaliarPaginaInicial(termo, registravel, html);
    if (!avaliacao.casa) {
      ultimoMotivo = avaliacao.motivo;
      break;
    }
    const nome = nomeDoCandidato(
      { titulo: avaliacao.titulo, nomeSite: avaliacao.nomeSite },
      registravel,
      termo,
    );
    // Nota na mesma escala da camada de busca: casamento forte verificado
    // na página inicial vai ao topo; fraco fica abaixo de resultado bom
    // de buscador. .com.br ganha o mesmo bônus das duas camadas.
    let nota = 30 + avaliacao.pontos * 6;
    if (registravel.endsWith('.com.br')) nota += 12;
    else if (registravel.endsWith('.com')) nota += 6;
    const candidato = {
      nome,
      dominio: registravel,
      url: `${urlFinal.protocol}//${hostFinal}/`,
      titulo: avaliacao.titulo || avaliacao.ogTitulo || nome,
      descricao: (() => {
        const d = avaliacao.descricao;
        return d && (d.match(/·/g) || []).length >= 3 ? null : d;
      })(),
      fonte: 'dominio-provavel',
      _nota: nota,
      _posicao: 0,
    };
    registrarDiagnostico({
      fonte: 'dominio-provavel',
      dominio,
      dominioFinal: registravel,
      status: 'candidato',
      motivo: 'casou',
      pontos: avaliacao.pontos,
      ms: Date.now() - inicio,
    });
    return candidato;
  }
  registrarDiagnostico({
    fonte: 'dominio-provavel',
    dominio,
    status: 'descartado',
    motivo: ultimoMotivo,
    ms: Date.now() - inicio,
  });
  return null;
}

/** Camada de domínios prováveis: concorrência limitada, ordem de probabilidade. */
async function buscarNosDominiosProvaveis(termo, deadlineGlobal) {
  const dominios = gerarDominiosProvaveis(termo);
  const candidatos = [];
  let proximo = 0;
  async function trabalhador() {
    while (proximo < dominios.length && Date.now() < deadlineGlobal) {
      const dominio = dominios[proximo++];
      try {
        const candidato = await verificarDominioProvavel(dominio, termo, deadlineGlobal);
        if (candidato) candidatos.push(candidato);
      } catch {
        registrarDiagnostico({
          fonte: 'dominio-provavel',
          dominio,
          status: 'descartado',
          motivo: 'erro-interno',
        });
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(CONCORRENCIA_DOMINIOS, dominios.length) }, trabalhador),
  );
  return { candidatos, tentados: dominios.length };
}

/**
 * Mescla candidatos das camadas deduplicando por domínio: fica o de maior
 * nota (campos ausentes herdam do outro); domínio confirmado nas duas
 * camadas ganha bônus. Devolve só o contrato (sem _nota), máx. 6.
 */
function mesclarCandidatos(listas) {
  const porDominio = new Map();
  for (const lista of listas) {
    for (const candidato of lista || []) {
      const existente = porDominio.get(candidato.dominio);
      if (!existente) {
        porDominio.set(candidato.dominio, { ...candidato, _fontes: new Set([candidato.fonte]) });
        continue;
      }
      existente._fontes.add(candidato.fonte);
      const vencedor = candidato._nota > existente._nota ? candidato : existente;
      const perdedor = vencedor === candidato ? existente : candidato;
      const mesclado = {
        ...vencedor,
        descricao: vencedor.descricao || perdedor.descricao,
        titulo: vencedor.titulo || perdedor.titulo,
        _nota: Math.max(existente._nota, candidato._nota),
        _posicao: Math.min(existente._posicao || 0, candidato._posicao || 0),
        _fontes: existente._fontes,
      };
      porDominio.set(candidato.dominio, mesclado);
    }
  }
  return [...porDominio.values()]
    .map((c) => ({ ...c, _nota: c._nota + (c._fontes.size > 1 ? 15 : 0) }))
    .sort(
      (a, b) =>
        b._nota - a._nota ||
        a._posicao - b._posicao ||
        a.dominio.localeCompare(b.dominio),
    )
    .slice(0, MAX_CANDIDATOS)
    .map(({ _nota, _posicao, _fontes, ...candidato }) => candidato);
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

/**
 * Algum resultado cru menciona token significativo do termo (título,
 * descrição, nome do site ou endereço)? Se nenhum menciona, a SERP é isca/
 * genérica — não prova que a loja não existe.
 */
function algumResultadoContemToken(resultados, termo) {
  const significativos = tokensDoTermo(termo).filter((t) => t.length >= 3);
  const tokens = significativos.length ? significativos : tokensDoTermo(termo);
  return (resultados || []).some((r) => {
    const texto = normalizar(
      [r.titulo, r.descricao, r.nomeSite].filter(Boolean).join(' '),
    );
    let endereco = '';
    try {
      const u = new URL(r.url);
      endereco = normalizar(`${u.hostname} ${u.pathname}`).replace(/ /g, '');
    } catch { /* resultado sem URL válida não conta */ }
    const compacto = texto.replace(/ /g, '') + endereco;
    return tokens.some((t) => tokenPresente(t, texto) || compacto.includes(t));
  });
}

/**
 * Camada de buscadores: Brave -> Bing -> DuckDuckGo Lite em sequência; a
 * próxima só é tentada se a anterior bloquear/falhar ou não render candidato
 * após os filtros. SERP-isca (resultados sem nenhum token do termo) conta
 * como bloqueada (motivo serp-isca), não como "respondeu vazio" — senão o
 * desfecho vira "não encontrei" quando o honesto é "indisponível". Bing com
 * resultados mas 0 candidatos ganha 1 retry sem aspas, só se sobrar tempo
 * no sub-orçamento desta camada (a camada de domínios tem deadline próprio
 * e não é afetada). Diagnóstico estruturado por tentativa no log.
 */
async function buscarNosBuscadores(termo, deadline) {
  let algumaFonteRespondeu = false;
  for (const fonte of FONTES) {
    if (Date.now() >= deadline) {
      registrarDiagnostico({
        fonte: fonte.nome,
        status: 'bloqueada',
        motivo: 'sem-tempo',
        resultadosCrus: 0,
        candidatos: 0,
      });
      continue;
    }
    const variantes = fonte.nome === 'bing' ? ['padrao', 'sem-aspas'] : ['padrao'];
    for (const variante of variantes) {
      if (variante === 'sem-aspas' && deadline - Date.now() < 1800) break;
      const inicioFonte = Date.now();
      const { resultados, bloqueada, motivo } = await buscarNaFonte(
        fonte,
        termo,
        deadline,
        variante,
        variante === 'sem-aspas' ? 2500 : TIMEOUT_FONTE_MS,
      );
      const diag = {
        fonte: fonte.nome,
        ...(variante === 'sem-aspas' ? { variante } : {}),
        ms: Date.now() - inicioFonte,
      };
      if (bloqueada) {
        registrarDiagnostico({
          ...diag,
          status: 'bloqueada',
          motivo: motivo || 'desconhecido',
          resultadosCrus: 0,
          candidatos: 0,
        });
        break; // bloqueio não se resolve com variante de consulta
      }
      const candidatos = montarCandidatosComNota(resultados, termo);
      const isca =
        resultados.length > 0 &&
        candidatos.length === 0 &&
        !algumResultadoContemToken(resultados, termo);
      if (isca) {
        registrarDiagnostico({
          ...diag,
          status: 'bloqueada',
          motivo: 'serp-isca',
          resultadosCrus: resultados.length,
          candidatos: 0,
        });
        continue; // Bing: tenta a variante sem aspas; demais: próxima fonte
      }
      algumaFonteRespondeu = true;
      registrarDiagnostico({
        ...diag,
        status: 'respondeu',
        motivo: 'ok',
        resultadosCrus: resultados.length,
        candidatos: candidatos.length,
      });
      if (candidatos.length > 0) return { candidatos, algumaFonteRespondeu };
      // Respondeu mas nada passou nos filtros: Bing tenta sem aspas (se
      // houve resultado); senão, próxima fonte antes de declarar vazio.
      if (resultados.length === 0) break;
    }
  }
  return { candidatos: [], algumaFonteRespondeu };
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
        // Ecoa só o domínio: o digitado pode trazer credencial embutida.
        termo: direto.dominio,
        candidatos: [direto],
        avisos: ['Você digitou um endereço; confira se é mesmo o site da loja antes de salvar.'],
      });
    }
    if (tokensDoTermo(termo).length === 0) {
      throw new ErroBusca(
        'termo-invalido',
        400,
        'Esse nome é genérico demais para identificar a loja. Digite o nome completo dela ou cole o link da loja aqui embaixo.',
      );
    }

    const chaveCache = normalizar(termo);
    const emCache = cacheLer(chaveCache);
    if (emCache) {
      registrarDiagnostico({ fonte: 'cache', status: 'respondeu', candidatos: emCache.length });
      return respostaJson(200, { ok: true, termo, candidatos: emCache, avisos: [AVISO_SUGESTOES] });
    }

    const inicio = Date.now();
    const deadline = inicio + TIMEOUT_TOTAL_MS;
    // Camadas em paralelo sob o mesmo deadline: buscadores (sequência entre
    // si, sub-orçamento menor) e domínios prováveis verificados. Se os
    // buscadores bloquearem o IP da hospedagem, a camada de domínios ainda
    // entrega candidato para confirmar — ela é a garantia principal.
    let buscaPronta = null;
    const promessaBusca = buscarNosBuscadores(
      termo,
      Math.min(deadline, inicio + TIMEOUT_BUSCA_MS),
    )
      .then((r) => {
        buscaPronta = r;
        return r;
      })
      .catch(() => {
        buscaPronta = { candidatos: [], algumaFonteRespondeu: false };
        return buscaPronta;
      });
    const dominios = await buscarNosDominiosProvaveis(termo, deadline).catch(() => ({
      candidatos: [],
      tentados: 0,
    }));
    let busca;
    let buscaAbandonada = false;
    if (buscaPronta) {
      busca = buscaPronta;
    } else if (dominios.candidatos.some((c) => c._nota >= 100)) {
      // Domínio provável forte já confirmado na página inicial: graça curta
      // para o buscador mesclar, sem segurar a resposta pelo sub-orçamento
      // inteiro dele (buscador pendurado não atrasa a garantia).
      let relogioGraca = null;
      busca = await Promise.race([
        promessaBusca,
        new Promise((resolver) => {
          relogioGraca = setTimeout(() => resolver(null), 1200);
        }),
      ]);
      if (relogioGraca) clearTimeout(relogioGraca);
      if (!busca) {
        buscaAbandonada = true;
        busca = { candidatos: [], algumaFonteRespondeu: false };
      }
    } else {
      busca = await promessaBusca;
    }
    const candidatos = mesclarCandidatos([busca.candidatos, dominios.candidatos]);
    registrarDiagnostico({
      fonte: 'resumo',
      status: candidatos.length ? 'candidatos' : 'vazio',
      candidatosBusca: busca.candidatos.length,
      candidatosDominio: dominios.candidatos.length,
      dominiosTentados: dominios.tentados,
      candidatosFinais: candidatos.length,
      algumaFonteRespondeu: busca.algumaFonteRespondeu,
      ...(buscaAbandonada ? { buscaAbandonada: true } : {}),
      ms: Date.now() - inicio,
    });

    if (candidatos.length > 0) {
      cacheGuardar(chaveCache, candidatos);
      return respostaJson(200, { ok: true, termo, candidatos, avisos: [AVISO_SUGESTOES] });
    }
    if (busca.algumaFonteRespondeu) {
      return respostaJson(200, {
        ok: true,
        termo,
        candidatos: [],
        avisos: [AVISO_SEM_RESULTADO],
      });
    }
    // Nenhum buscador respondeu e nenhum domínio provável casou: não dá para
    // afirmar que a loja não existe — erro honesto com reserva de colar link.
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
exports.consultaSemAspas = consultaSemAspas;
exports.algumResultadoContemToken = algumResultadoContemToken;
exports.gerarDominiosProvaveis = gerarDominiosProvaveis;
exports.avaliarPaginaInicial = avaliarPaginaInicial;
exports.mesclarCandidatos = mesclarCandidatos;
exports.ipEhPublico = ipEhPublico;
exports.limparCache = () => cache.clear();
// Só para teste local determinístico: injeta o lookup de DNS (null restaura).
exports.definirLookupParaTeste = (fn) => {
  lookupDns = fn || dns.lookup;
};
exports.ErroBusca = ErroBusca;

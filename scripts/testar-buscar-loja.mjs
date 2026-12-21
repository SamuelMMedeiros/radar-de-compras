#!/usr/bin/env node
/**
 * Testes locais da função netlify/functions/buscar-loja.js.
 *
 * Uso:  node scripts/testar-buscar-loja.mjs
 *       SEM_REDE=1 node scripts/testar-buscar-loja.mjs      (pula o teste real)
 *       EXIGIR_REAL=1 node scripts/testar-buscar-loja.mjs   (falha se a busca
 *                                                            real não achar a Growth)
 *
 * Os testes determinísticos rodam sem rede: parsers/filtros com HTML
 * simulado e handler com fetch + lookup de DNS substituídos (buscadores e
 * páginas iniciais simulados). A injeção de DNS é necessária porque o
 * sandbox de desenvolvimento resolve qualquer nome para IP falso da faixa
 * 198.18.0.0/15, que a guarda SSRF recusa (corretamente) — sem mock, a
 * camada de domínios prováveis não pode ser provada localmente.
 * O último bloco é a tentativa REAL separada e rotulada: se a fonte
 * bloquear este ambiente (403/429/captcha/sem rede/DNS falso), o resultado
 * é INCONCLUSIVO — nunca sucesso fingido nem falha do código.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const buscarLoja = require('../netlify/functions/buscar-loja.js');
const {
  handler, sanitizarTermo, candidatoDeDominioDigitado, dominioRegistravel,
  montarCandidatos, parseBrave, parseBing, parseDuckDuckGo, resolverRedirect,
  consulta, limparCache, gerarDominiosProvaveis, avaliarPaginaInicial,
  ipEhPublico, definirLookupParaTeste,
} = buscarLoja;

let passaram = 0;
let falharam = 0;
let inconclusivos = 0;

function ok(condicao, rotulo, detalhe = '') {
  if (condicao) {
    passaram++;
    console.log(`  PASS  ${rotulo}`);
  } else {
    falharam++;
    console.log(`  FAIL  ${rotulo}${detalhe ? ` — ${detalhe}` : ''}`);
  }
}

function inconclusivo(rotulo, detalhe) {
  inconclusivos++;
  console.log(`  INCONCLUSIVO  ${rotulo} — ${detalhe}`);
}

async function chamar(corpo, { metodo = 'POST', tipo = 'application/json' } = {}) {
  const res = await handler({
    httpMethod: metodo,
    headers: { 'content-type': tipo },
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
    isBase64Encoded: false,
  });
  return { status: res.statusCode, headers: res.headers, corpo: JSON.parse(res.body) };
}

// ---------------------------------------------------------------------------
// Fixtures de HTML (formatos reais observados em 2026-12-20, enxugados)
// ---------------------------------------------------------------------------
const HTML_BRAVE_GROWTH = `<html><body><main>
<div class="snippet svelte-x" data-pos="0" data-type="web"><div class="result-body"><div class="result-content">
<a href="/go/v1/OPACO" target="_self" rel="noopener" class="svelte-y l1"><div class="site-name-wrapper"><div class="site-name-content"><div class="desktop-small-semibold t-secondary">G Suplementos</div><div class="url-wrapper"><cite class="snippet-url desktop-small-regular"><!--[0-->https://<!--]-->www.gsuplementos.com.br <!--[-1--><span class="text-ellipsis"></span><!--]--></cite></div></div></div>
<div class="title search-snippet-title line-clamp-1" title="Suplementos: comprar suplementos alimentares é na Growth!">Suplementos: comprar suplementos alimentares é na Growth!</div></a>
<div class="generic-snippet"><div class="content desktop-default-regular"><span>Compre suplementos direto do fabricante na <strong>Growth</strong>.</span></div></div>
</div></div></div>
<div class="snippet svelte-x" data-pos="1" data-type="web"><div class="result-body"><div class="result-content">
<a href="/go/v1/OPACO2" class="svelte-y l1"><div class="site-name-content"><div class="desktop-small-semibold">Mercado Livre</div><cite class="snippet-url">https://www.mercadolivre.com.br</cite></div>
<div class="title search-snippet-title" title="Growth Supplements | Loja Oficial - Mercado Livre">Growth Supplements | Loja Oficial - Mercado Livre</div></a>
<div class="generic-snippet"><div class="content">Loja oficial dentro do marketplace.</div></div>
</div></div></div>
<div class="snippet svelte-x" data-pos="2" data-type="web"><div class="result-body"><div class="result-content">
<a href="/go/v1/OPACO3" class="svelte-y l1"><div class="site-name-content"><div class="desktop-small-semibold">Instagram</div><cite class="snippet-url">https://www.instagram.com</cite></div>
<div class="title search-snippet-title" title="Growth Supplements (@growthsupplements)">Growth Supplements (@growthsupplements)</div></a>
<div class="generic-snippet"><div class="content">Perfil social.</div></div>
</div></div></div>
</main></body></html>`;

function hrefBing(urlReal) {
  const u = 'a1' + Buffer.from(urlReal, 'utf8').toString('base64url');
  return `https://www.bing.com/ck/a?!&amp;&amp;p=abc&amp;ptn=3&amp;u=${u}&amp;ntb=1`;
}
const HTML_BING_GROWTH = `<html><body><ol>
<li class="b_algo"><h2><a href="${hrefBing('https://www.gsuplementos.com.br/')}">Suplementos: comprar suplementos alimentares é na <strong>Growth</strong>!</a></h2><div class="b_caption"><p>Compre direto do fabricante.</p></div></li>
<li class="b_algo"><h2><a href="${hrefBing('https://www.instagram.com/growthsupplements/')}">Growth Supplements - Instagram</a></h2><p>Perfil.</p></li>
</ol></body></html>`;

// SERP-isca do Bing (diagnóstico 2026-12-20): resultados parseáveis sem
// nenhuma relação com o termo.
const HTML_BING_ISCA = `<html><body><ol>
<li class="b_algo"><h2><a href="${hrefBing('https://www.exemplo-noticias.com.br/futebol')}">Futebol ao vivo: resultados da rodada</a></h2><p>Placar e tabela do campeonato.</p></li>
<li class="b_algo"><h2><a href="${hrefBing('https://www.exemplo-clima.com.br/hoje')}">Previsão do tempo para hoje</a></h2><p>Temperatura e chuva na sua cidade.</p></li>
</ol></body></html>`;

const HTML_DDG_GROWTH = `<html><body><table>
<tr><td><a rel="nofollow" href="//duckduckgo.com/l/?uddg=${encodeURIComponent('https://www.gsuplementos.com.br/')}&amp;rut=abc" class='result-link'>Growth Supplements | Loja Oficial</a></td></tr>
<tr><td class='result-snippet'>Suplementos direto do fabricante.</td></tr>
<tr><td><a rel="nofollow" href="//duckduckgo.com/l/?uddg=${encodeURIComponent('https://pt.wikipedia.org/wiki/Growth_Suplementos')}&amp;rut=def" class='result-link'>Growth Suplementos – Wikipédia</a></td></tr>
<tr><td class='result-snippet'>Enciclopédia.</td></tr>
</table></body></html>`;

// Páginas iniciais simuladas (título/og no padrão real das lojas).
function paginaInicial(titulo, nomeSite, descricao, corpo = '') {
  return `<html><head><title>${titulo}</title>` +
    (nomeSite ? `<meta property="og:site_name" content="${nomeSite}">` : '') +
    (descricao ? `<meta name="description" content="${descricao}">` : '') +
    `</head><body>${corpo}</body></html>`;
}
const HOME_GSUPLEMENTOS = paginaInicial(
  'Suplementos: comprar suplementos alimentares é na Growth!',
  'G Suplementos',
  'Compre suplementos direto do fabricante na Growth.',
  '<h1>Growth Supplements</h1><p>Whey, creatina e vitaminas.</p>',
);
const HOME_KABUM = paginaInicial(
  'KaBuM! | Maior E-commerce de Tecnologia e Games da América Latina',
  'KaBuM!',
  'Hardware, games e tecnologia.',
  '<p>Ofertas de hardware</p>',
);
// Loja real fora do diretório (conferida em 2026-12-20): Soldiers Nutrition,
// soldiersnutrition.com.br — concat direto dos dois tokens.
const HOME_SOLDIERS = paginaInicial(
  'Soldiers Nutrition | Suplementos direto da fábrica',
  'Soldiers Nutrition',
  'Whey, creatina e pré-treino direto da fábrica.',
  '<p>Suplementos Soldiers</p>',
);
const HOME_PARKED = paginaInicial(
  'growthsuplementos.com.br está à venda',
  null,
  null,
  '<p>Este domínio está à venda. Faça uma oferta.</p>',
);

// ---------------------------------------------------------------------------
console.log('\n[0] Termo, domínio e consulta (sem rede)');
// ---------------------------------------------------------------------------
{
  ok(sanitizarTermo('  growth   suplementos ') === 'growth suplementos',
    'sanitizarTermo colapsa espaços');
  ok(sanitizarTermo('"growth" site:.com.br <script>') === 'growth .com.br script',
    'sanitizarTermo remove aspas/operadores/HTML', sanitizarTermo('"growth" site:.com.br <script>'));
  for (const ruim of ['', ' ', 'a', '!', null, 42]) {
    let codigo = null;
    try { sanitizarTermo(ruim); } catch (e) { codigo = e.codigo; }
    ok(codigo === 'termo-invalido', `termo vazio/curto/inválido recusado: ${JSON.stringify(ruim)}`);
  }
  ok(consulta('growth suplementos') === '"growth suplementos" loja oficial',
    'consulta orientada a loja oficial, com aspas e sem site:.com.br');
  ok(dominioRegistravel('www.gsuplementos.com.br') === 'gsuplementos.com.br',
    'dominioRegistravel tira www');
  ok(dominioRegistravel('sac.pichau.com.br') === 'pichau.com.br',
    'dominioRegistravel colapsa subdomínio (.com.br = 3 rótulos)');
  ok(dominioRegistravel('loja.exemplo.com') === 'exemplo.com',
    'dominioRegistravel .com = 2 rótulos');
  ok(dominioRegistravel('127.0.0.1') === null, 'IP não é domínio de loja');
  const direto = candidatoDeDominioDigitado('www.gsuplementos.com.br/ofertas');
  ok(direto && direto.dominio === 'gsuplementos.com.br' &&
    direto.url === 'https://www.gsuplementos.com.br/' && direto.fonte === 'busca',
    'domínio digitado vira candidato da raiz, sem busca', JSON.stringify(direto));
  ok(candidatoDeDominioDigitado('growth suplementos') === null,
    'nome de loja não é confundido com domínio');
}

// ---------------------------------------------------------------------------
console.log('\n[1] Parsers com HTML simulado (sem rede)');
// ---------------------------------------------------------------------------
{
  const brave = parseBrave(HTML_BRAVE_GROWTH);
  ok(brave.length === 3, 'parseBrave acha 3 resultados web', String(brave.length));
  ok(brave[0].url === 'https://www.gsuplementos.com.br/' &&
    brave[0].nomeSite === 'G Suplementos' &&
    /Growth/.test(brave[0].titulo) && /fabricante/.test(brave[0].descricao),
    'parseBrave: cite vira endereço, nome do site, título e descrição', JSON.stringify(brave[0]));

  const bing = parseBing(HTML_BING_GROWTH);
  ok(bing.length === 2 && bing[0].url === 'https://www.gsuplementos.com.br/',
    'parseBing decodifica redirect ck/a (u=a1<base64url>)', JSON.stringify(bing[0]));
  ok(resolverRedirect('//duckduckgo.com/l/?uddg=https%3A%2F%2Fexemplo.com.br%2F', 'https://lite.duckduckgo.com/') === 'https://exemplo.com.br/',
    'resolverRedirect decodifica uddg=');

  const ddg = parseDuckDuckGo(HTML_DDG_GROWTH);
  ok(ddg.length === 2 && ddg[0].url === 'https://www.gsuplementos.com.br/' &&
    /fabricante/.test(ddg[0].descricao),
    'parseDuckDuckGo: uddg + snippet', JSON.stringify(ddg[0]));
}

// ---------------------------------------------------------------------------
console.log('\n[2] Filtros e ranking (sem rede)');
// ---------------------------------------------------------------------------
{
  const candidatos = montarCandidatos([
    { url: 'https://www.instagram.com/growthsupplements/', titulo: 'Growth Supplements (@growthsupplements)', descricao: null, nomeSite: 'Instagram', posicao: 0 },
    { url: 'https://www.mercadolivre.com.br/loja/growth-supplements', titulo: 'Growth Supplements | Loja Oficial - Mercado Livre', descricao: null, nomeSite: null, posicao: 1 },
    { url: 'https://www.cuponomia.com.br/desconto/growth', titulo: 'Cupom Growth Suplementos', descricao: null, nomeSite: null, posicao: 2 },
    { url: 'https://pt.wikipedia.org/wiki/Growth_Suplementos', titulo: 'Growth Suplementos – Wikipédia', descricao: null, nomeSite: null, posicao: 3 },
    { url: 'https://www.reclameaqui.com.br/empresa/growth-supplementos/', titulo: 'Growth Supplements - Reclame Aqui', descricao: null, nomeSite: null, posicao: 4 },
    { url: 'https://www.gsuplementos.com.br/', titulo: 'Suplementos: comprar suplementos alimentares é na Growth!', descricao: 'Direto do fabricante.', nomeSite: 'G Suplementos', posicao: 5 },
    { url: 'https://www.gsuplementos.com.br/marcas/growth-supplements', titulo: 'Growth Supplements | Growth Supplements', descricao: null, nomeSite: null, posicao: 6 },
    { url: 'https://sac.gsuplementos.com.br/ajuda', titulo: 'Suporte Growth Suplementos', descricao: null, nomeSite: null, posicao: 7 },
    { url: 'https://www.growthsupplements.com.br/index.php', titulo: 'Growth Supplements', descricao: 'Um novo conceito em suplementos.', nomeSite: null, posicao: 8 },
    { url: 'https://thiagoexemplo.com.br/growth-review', titulo: 'Growth Suplementos é boa? Vale a pena? - Review completa', descricao: null, nomeSite: null, posicao: 9 },
    { url: 'https://g1.globo.com/', titulo: 'g1 - O portal de notícias da Globo', descricao: 'Últimas notícias.', nomeSite: null, posicao: 10 },
  ], 'growth suplementos');

  const dominios = candidatos.map((c) => c.dominio);
  ok(dominios[0] === 'gsuplementos.com.br',
    'growth suplementos: gsuplementos.com.br em primeiro', dominios.join(', '));
  ok(candidatos[0].url === 'https://www.gsuplementos.com.br/' &&
    candidatos[0].nome === 'G Suplementos' && candidatos[0].fonte === 'busca',
    'candidato no contrato (nome, url raiz https, fonte busca)', JSON.stringify(candidatos[0]));
  ok(dominios.filter((d) => d === 'gsuplementos.com.br').length === 1,
    'dedupe: www + página profunda + subdomínio sac. colapsam num candidato só');
  for (const fora of ['instagram.com', 'mercadolivre.com.br', 'cuponomia.com.br',
    'wikipedia.org', 'reclameaqui.com.br', 'thiagoexemplo.com.br', 'globo.com']) {
    ok(!dominios.includes(fora), `filtrado (social/marketplace/cupom/wiki/review/notícia): ${fora}`);
  }
  ok(dominios.includes('growthsupplements.com.br'),
    'domínio parecido continua como sugestão p/ a pessoa confirmar (não afirmamos oficial)');
  ok(candidatos.length <= 6, 'máximo de 6 candidatos');

  // Termo É o marketplace: não filtra.
  const ml = montarCandidatos([
    { url: 'https://www.mercadolivre.com.br/', titulo: 'Mercado Livre Brasil - Frete Grátis', descricao: null, nomeSite: 'Mercado Livre', posicao: 0 },
    { url: 'https://lista.mercadolivre.com.br/growth', titulo: 'Growth - Mercado Livre', descricao: null, nomeSite: null, posicao: 1 },
  ], 'mercado livre');
  ok(ml.length === 1 && ml[0].dominio === 'mercadolivre.com.br',
    'termo "mercado livre": marketplace não é filtrado e lista. colapsa', JSON.stringify(ml));

  // Resultado genérico sem relação com o termo não vira candidato.
  const generico = montarCandidatos([
    { url: 'https://g1.globo.com/', titulo: 'Notícias do dia', descricao: null, nomeSite: null, posicao: 0 },
    { url: 'https://www.zhihu.com/question/1', titulo: 'Pizza', descricao: null, nomeSite: null, posicao: 1 },
  ], 'kabum');
  ok(generico.length === 0, 'resultado sem relação com o termo é descartado (relevância mínima)');

  const comMenu = montarCandidatos([
    { url: 'https://www.gsuplementos.com.br/', titulo: 'Growth Suplementos', descricao: 'Loja · Fale Conosco · Instagram · TikTok · Facebook ·', nomeSite: 'G Suplementos', posicao: 0 },
  ], 'growth suplementos');
  ok(comMenu[0]?.descricao === null, 'descrição que é só menu de navegação vira null');
}

// ---------------------------------------------------------------------------
console.log('\n[2b] Domínios prováveis derivados do nome (sem rede)');
// ---------------------------------------------------------------------------
{
  const growth = gerarDominiosProvaveis('growth suplementos');
  ok(growth.includes('gsuplementos.com.br'),
    'growth suplementos alcança gsuplementos.com.br (inicial do 1º token + 2º)', growth.join(', '));
  ok(growth[0] === 'growthsuplementos.com.br' && growth.length <= 12,
    'concat .com.br primeiro, teto de 12 domínios', growth.join(', '));
  ok(gerarDominiosProvaveis('kabum')[0] === 'kabum.com.br',
    'kabum -> kabum.com.br direto');
  ok(gerarDominiosProvaveis('alpha co').includes('usealphaco.com.br'),
    'alpha co alcança usealphaco.com.br (padrão use<nome>)',
    gerarDominiosProvaveis('alpha co').join(', '));
  const black = gerarDominiosProvaveis('black dragon esporte');
  ok(black.includes('blackdragonesporte.com.br') && black.includes('blackdragon.com.br'),
    'black dragon esporte: concat e dois primeiros tokens', black.join(', '));
  ok(gerarDominiosProvaveis('soldiers nutrition')[0] === 'soldiersnutrition.com.br',
    'soldiers nutrition -> soldiersnutrition.com.br');
  ok(gerarDominiosProvaveis('insider').includes('insiderstore.com.br') &&
    gerarDominiosProvaveis('terabyte').includes('terabyteshop.com.br'),
    'padrões <nome>store e <nome>shop presentes');
  ok(gerarDominiosProvaveis('farmácia são joão')[0] === 'farmaciasaojoao.com.br',
    'acento removido na derivação');
  ok(!gerarDominiosProvaveis('growth suplementos').some((d) => d.includes('instagram')),
    'nenhum domínio de rede social/agregador é gerado');
  const todos = gerarDominiosProvaveis('growth suplementos');
  ok(new Set(todos).size === todos.length, 'sem domínio repetido');
}

// ---------------------------------------------------------------------------
console.log('\n[2c] Casamento página inicial x termo + guarda SSRF (sem rede)');
// ---------------------------------------------------------------------------
{
  const g = avaliarPaginaInicial('growth suplementos', 'gsuplementos.com.br', HOME_GSUPLEMENTOS);
  ok(g.casa && g.pontos >= 10, 'gsuplementos casa forte com growth suplementos', JSON.stringify(g));
  ok(avaliarPaginaInicial('kabum', 'kabum.com.br', HOME_KABUM).casa,
    'kabum.com.br casa com kabum');
  ok(avaliarPaginaInicial('soldiers nutrition', 'soldiersnutrition.com.br', HOME_SOLDIERS).casa,
    'soldiersnutrition.com.br casa com soldiers nutrition');
  ok(!avaliarPaginaInicial('growth suplementos', 'growthsuplementos.com.br', HOME_PARKED).casa,
    'domínio parked/à venda é descartado');
  ok(!avaliarPaginaInicial('growth suplementos', 'growthsuplementos.com.br',
    paginaInicial('growthsuplementos.com.br', null, null, '<p>Bem-vindo</p>')).casa,
    'título que é só o domínio (placeholder) é descartado');
  ok(!avaliarPaginaInicial('growth suplementos', 'suplementos.com.br',
    paginaInicial('Suplementos naturais e vitaminas', 'Suplementos', null, '<p>Vitaminas</p>')).casa,
    'página sem a marca (só o segmento) não casa');
  ok(!avaliarPaginaInicial('kabum', 'kabum.com.br',
    paginaInicial('Just a moment...', null, null, '<p>Checking your browser</p>')).casa,
    'parede anti-robô (Cloudflare) é descartada');
  ok(!avaliarPaginaInicial('loja inexistente xyzqw', 'inexistentexyzqw.com.br',
    paginaInicial('Página inicial', 'Empresa X', null, '<p>Conteúdo qualquer</p>')).casa,
    'nome inexistente: página genérica não vira candidato inventado');
  const fraco = avaliarPaginaInicial('growth suplementos', 'growth.com.br',
    paginaInicial('Growth Marketing Digital', 'Growth', null, '<p>Agência</p>'));
  ok(fraco.casa && fraco.pontos < g.pontos,
    'homônima parcial casa fraco (sugestão abaixo da forte, pessoa confirma)',
    JSON.stringify(fraco));

  for (const privado of ['127.0.0.1', '10.0.0.5', '172.16.1.1', '192.168.0.1',
    '169.254.169.254', '198.18.0.1', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1',
    'fd00::1', '::ffff:127.0.0.1']) {
    ok(!ipEhPublico(privado), `SSRF: IP não público recusado: ${privado}`);
  }
  for (const publico of ['8.8.8.8', '93.184.216.34', '2606:4700:4700::1111']) {
    ok(ipEhPublico(publico), `SSRF: IP público aceito: ${publico}`);
  }
}

// ---------------------------------------------------------------------------
console.log('\n[3] Handler com fontes simuladas (fetch + DNS substituídos, sem rede)');
// ---------------------------------------------------------------------------
const fetchReal = globalThis.fetch;
const HOSTS_BUSCADORES = ['search.brave.com', 'www.bing.com', 'lite.duckduckgo.com'];
/**
 * mapa: host de buscador -> resposta simulada.
 * opcoes.dominios: host de loja -> resposta (ou função host->resposta|null);
 * domínio sem resposta simulada = conexão recusada (loja não responde).
 */
function simularFontes(mapa, opcoes = {}) {
  const chamadas = [];
  globalThis.fetch = async (url, opcoesFetch = {}) => {
    const host = new URL(url).hostname;
    chamadas.push({ host, url: String(url), headers: opcoesFetch.headers || {} });
    let resposta = mapa[host];
    if (Array.isArray(resposta)) resposta = resposta.shift(); // fila (retry)
    if (!resposta && !HOSTS_BUSCADORES.includes(host)) {
      resposta = typeof opcoes.dominios === 'function'
        ? opcoes.dominios(host)
        : (opcoes.dominios || {})[host];
      if (!resposta) {
        const erro = new Error('conexão recusada (simulado)');
        erro.cause = { code: 'ECONNREFUSED' };
        throw erro;
      }
    }
    if (!resposta) throw new Error(`host inesperado no teste: ${host}`);
    if (resposta.erro) throw new Error('rede simulada fora do ar');
    return new Response(resposta.corpo ?? '', {
      status: resposta.status ?? 200,
      headers: {
        'content-type': resposta.tipo ?? 'text/html; charset=utf-8',
        ...(resposta.headers || {}),
      },
    });
  };
  return chamadas;
}
const chamadasBuscadores = (chamadas) =>
  chamadas.filter((c) => HOSTS_BUSCADORES.includes(c.host));
// DNS simulado público (o sandbox resolve p/ 198.18.0.0/15 e a guarda
// recusa; aqui provamos a camada, e o bloco real documenta o ambiente).
definirLookupParaTeste(async () => [{ address: '93.184.216.34', family: 4 }]);

try {
  // 3a. Brave responde: growth suplementos no contrato completo.
  limparCache();
  let chamadas = simularFontes({ 'search.brave.com': { corpo: HTML_BRAVE_GROWTH } });
  let r = await chamar({ termo: 'growth suplementos' });
  ok(r.status === 200 && r.corpo.ok === true && r.corpo.termo === 'growth suplementos',
    'handler 200 ok com termo ecoado', JSON.stringify(r.corpo));
  ok(r.headers['Cache-Control'] === 'no-store', 'resposta com Cache-Control: no-store');
  ok(r.corpo.candidatos.length === 1 &&
    r.corpo.candidatos[0].dominio === 'gsuplementos.com.br' &&
    r.corpo.candidatos[0].url === 'https://www.gsuplementos.com.br/' &&
    r.corpo.candidatos[0].fonte === 'busca',
    'só a loja própria vira candidato (marketplace e social fora)', JSON.stringify(r.corpo.candidatos));
  ok(Array.isArray(r.corpo.avisos) && /confira o domínio/i.test(r.corpo.avisos.join(' ')),
    'aviso deixa claro que é sugestão a confirmar, não "oficial"');
  const chamadasBusca = chamadasBuscadores(chamadas);
  ok(chamadasBusca.length === 1 && chamadasBusca[0].host === 'search.brave.com' &&
    /RadarDeCompras/.test(chamadasBusca[0].headers['User-Agent'] || '') &&
    !('Cookie' in chamadasBusca[0].headers) && !('Authorization' in chamadasBusca[0].headers),
    'buscador: só host fixo da fonte, UA identificado, sem cookie/credencial');
  ok(decodeURIComponent(chamadasBusca[0].url.replace(/\+/g, ' ')).includes('"growth suplementos" loja oficial'),
    'consulta enviada orientada a loja oficial', chamadasBusca[0].url);
  ok(chamadas.some((c) => c.host === 'gsuplementos.com.br'),
    'camada de domínios rodou em paralelo (tentou gsuplementos.com.br)');

  // 3b. Cache: segunda chamada igual não bate na rede de novo.
  const totalChamadas = chamadas.length;
  r = await chamar({ termo: 'Growth Suplementos' });
  ok(r.corpo.ok && r.corpo.candidatos[0]?.dominio === 'gsuplementos.com.br' &&
    chamadas.length === totalChamadas,
    'cache por termo normalizado evita nova chamada à rede');

  // 3c. Brave 429 -> Bing responde.
  limparCache();
  chamadas = simularFontes({
    'search.brave.com': { status: 429, corpo: 'Too Many Requests' },
    'www.bing.com': { corpo: HTML_BING_GROWTH },
  });
  r = await chamar({ termo: 'growth suplementos' });
  ok(r.corpo.ok && r.corpo.candidatos[0]?.dominio === 'gsuplementos.com.br' &&
    chamadasBuscadores(chamadas).map((c) => c.host).join(',') === 'search.brave.com,www.bing.com',
    'fonte bloqueada (429) cai para a próxima', JSON.stringify(r.corpo));

  // 3d. Brave+Bing fora -> DuckDuckGo Lite (uddg) responde.
  limparCache();
  chamadas = simularFontes({
    'search.brave.com': { erro: true },
    'www.bing.com': { status: 403, corpo: 'Forbidden' },
    'lite.duckduckgo.com': { corpo: HTML_DDG_GROWTH },
  });
  r = await chamar({ termo: 'growth suplementos' });
  ok(r.corpo.ok && r.corpo.candidatos.length === 1 &&
    r.corpo.candidatos[0].dominio === 'gsuplementos.com.br',
    'reserva DuckDuckGo Lite funciona (wikipédia filtrada)', JSON.stringify(r.corpo.candidatos));

  // 3e. Todas bloqueadas (incl. 202 anti-robô) e nenhum domínio provável
  // responde -> busca-indisponivel honesto.
  limparCache();
  simularFontes({
    'search.brave.com': { status: 429, corpo: 'Too Many Requests' },
    'www.bing.com': { status: 403, corpo: 'Forbidden' },
    'lite.duckduckgo.com': { status: 202, corpo: '<html><form id="challenge-form" action="//duckduckgo.com/anomaly.js"></form></html>' },
  });
  r = await chamar({ termo: 'growth suplementos' });
  ok(r.status === 502 && r.corpo.ok === false &&
    r.corpo.erro.codigo === 'busca-indisponivel' &&
    /cole o link/i.test(r.corpo.erro.mensagem),
    'buscadores bloqueados + domínios sem resposta: 502 busca-indisponivel c/ reserva',
    JSON.stringify(r.corpo));

  // 3e2. O CASO DE PRODUÇÃO: buscadores bloqueiam o IP da hospedagem, mas a
  // camada de domínios prováveis entrega a loja (growth -> gsuplementos).
  limparCache();
  simularFontes(
    {
      'search.brave.com': { status: 429, corpo: 'Too Many Requests' },
      'www.bing.com': { status: 403, corpo: 'Forbidden' },
      'lite.duckduckgo.com': { status: 202, corpo: '<html><form id="challenge-form"></form></html>' },
    },
    { dominios: { 'gsuplementos.com.br': { corpo: HOME_GSUPLEMENTOS } } },
  );
  r = await chamar({ termo: 'growth suplementos' });
  ok(r.status === 200 && r.corpo.ok && r.corpo.candidatos.length === 1 &&
    r.corpo.candidatos[0].dominio === 'gsuplementos.com.br' &&
    r.corpo.candidatos[0].fonte === 'dominio-provavel' &&
    r.corpo.candidatos[0].url === 'https://gsuplementos.com.br/',
    'buscadores bloqueados: domínio provável verificado na página inicial entrega a Growth',
    JSON.stringify(r.corpo));

  // 3e3. Kabum e loja pequena real fora do diretório, só pela camada de domínios.
  limparCache();
  simularFontes(
    {
      'search.brave.com': { erro: true },
      'www.bing.com': { erro: true },
      'lite.duckduckgo.com': { erro: true },
    },
    {
      dominios: {
        'kabum.com.br': { corpo: HOME_KABUM },
        'soldiersnutrition.com.br': { corpo: HOME_SOLDIERS },
      },
    },
  );
  r = await chamar({ termo: 'kabum' });
  ok(r.corpo.ok && r.corpo.candidatos[0]?.dominio === 'kabum.com.br' &&
    r.corpo.candidatos[0]?.fonte === 'dominio-provavel',
    'kabum só pela camada de domínios', JSON.stringify(r.corpo.candidatos));
  limparCache();
  r = await chamar({ termo: 'soldiers nutrition' });
  ok(r.corpo.ok && r.corpo.candidatos[0]?.dominio === 'soldiersnutrition.com.br' &&
    r.corpo.candidatos[0]?.fonte === 'dominio-provavel',
    'soldiers nutrition (fora do diretório) só pela camada de domínios',
    JSON.stringify(r.corpo.candidatos));

  // 3e4. Mescla: buscador e domínio provável acham a mesma loja -> um
  // candidato só, no topo, sem duplicar.
  limparCache();
  simularFontes(
    { 'search.brave.com': { corpo: HTML_BRAVE_GROWTH } },
    { dominios: { 'gsuplementos.com.br': { corpo: HOME_GSUPLEMENTOS } } },
  );
  r = await chamar({ termo: 'growth suplementos' });
  ok(r.corpo.ok && r.corpo.candidatos.length === 1 &&
    r.corpo.candidatos[0].dominio === 'gsuplementos.com.br' &&
    Boolean(r.corpo.candidatos[0].descricao),
    'mescla deduplica por domínio e preserva descrição', JSON.stringify(r.corpo.candidatos));

  // 3e5. Parked não vira candidato nem com buscador bloqueado.
  limparCache();
  simularFontes(
    {
      'search.brave.com': { status: 429, corpo: 'Too Many Requests' },
      'www.bing.com': { status: 403, corpo: 'Forbidden' },
      'lite.duckduckgo.com': { status: 202, corpo: '<html></html>' },
    },
    { dominios: { 'growthsuplementos.com.br': { corpo: HOME_PARKED } } },
  );
  r = await chamar({ termo: 'growth suplementos' });
  ok(r.status === 502 && r.corpo.erro.codigo === 'busca-indisponivel',
    'domínio parked descartado: sem candidato inventado', JSON.stringify(r.corpo));

  // 3e6. SSRF: DNS apontando para IP privado -> guarda recusa antes do fetch.
  limparCache();
  definirLookupParaTeste(async () => [{ address: '198.18.0.5', family: 4 }]);
  chamadas = simularFontes(
    { 'search.brave.com': { corpo: HTML_BRAVE_GROWTH } },
    { dominios: { 'gsuplementos.com.br': { corpo: HOME_GSUPLEMENTOS } } },
  );
  r = await chamar({ termo: 'growth suplementos' });
  ok(r.corpo.ok && r.corpo.candidatos[0]?.dominio === 'gsuplementos.com.br' &&
    !chamadas.some((c) => c.host === 'gsuplementos.com.br'),
    'DNS privado (198.18.0.0/15): domínio provável nem é buscado; buscador segue',
    chamadas.map((c) => c.host).join(','));
  definirLookupParaTeste(async () => [{ address: '93.184.216.34', family: 4 }]);

  // 3e7. SSRF: redirect da página inicial para IP privado é recusado.
  limparCache();
  chamadas = simularFontes(
    {
      'search.brave.com': { status: 429, corpo: 'Too Many Requests' },
      'www.bing.com': { status: 403, corpo: 'Forbidden' },
      'lite.duckduckgo.com': { status: 202, corpo: '<html></html>' },
    },
    {
      dominios: {
        'gsuplementos.com.br': {
          status: 302,
          headers: { location: 'https://127.0.0.1/admin' },
        },
      },
    },
  );
  r = await chamar({ termo: 'growth suplementos' });
  ok(r.status === 502 && !chamadas.some((c) => c.host === '127.0.0.1'),
    'redirect para 127.0.0.1 recusado antes de buscar', chamadas.map((c) => c.host).join(','));

  // 3e8. Diagnóstico estruturado no log, sem o termo digitado.
  limparCache();
  simularFontes(
    { 'search.brave.com': { status: 429, corpo: 'Too Many Requests' },
      'www.bing.com': { corpo: HTML_BING_GROWTH } },
    { dominios: { 'gsuplementos.com.br': { corpo: HOME_GSUPLEMENTOS } } },
  );
  const linhasLog = [];
  const logOriginal = console.log;
  console.log = (...args) => linhasLog.push(args.join(' '));
  try {
    r = await chamar({ termo: 'growth suplementos' });
  } finally {
    console.log = logOriginal;
  }
  const diagnosticos = linhasLog
    .filter((l) => l.startsWith('{'))
    .map((l) => JSON.parse(l))
    .filter((d) => d.evento === 'buscar-loja');
  ok(diagnosticos.some((d) => d.fonte === 'brave' && d.status === 'bloqueada' && d.motivo === 'http-429'),
    'log: brave bloqueada http-429 com resultados/candidatos', JSON.stringify(diagnosticos));
  ok(diagnosticos.some((d) => d.fonte === 'bing' && d.status === 'respondeu' && d.resultadosCrus >= 1),
    'log: bing respondeu com nº de resultados crus');
  ok(diagnosticos.some((d) => d.fonte === 'dominio-provavel' && d.dominio === 'gsuplementos.com.br' && d.status === 'candidato'),
    'log: domínio provável candidato registrado');
  ok(diagnosticos.some((d) => d.fonte === 'resumo' && d.candidatosFinais >= 1),
    'log: resumo da busca registrado');
  ok(diagnosticos.every((d) => !('termo' in d)),
    'log: termo digitado não é registrado');

  // 3e9. Bing SERP-isca: resultados sem token do termo = bloqueada
  // (serp-isca), não "respondeu vazio"; retry sem aspas também isca e as
  // outras fontes bloqueadas -> busca-indisponivel (não "não encontrei").
  limparCache();
  chamadas = simularFontes({
    'search.brave.com': { status: 429, corpo: 'Too Many Requests' },
    'www.bing.com': [{ corpo: HTML_BING_ISCA }, { corpo: HTML_BING_ISCA }],
    'lite.duckduckgo.com': { status: 202, corpo: '<html></html>' },
  });
  const linhasIsca = [];
  console.log = (...args) => linhasIsca.push(args.join(' '));
  try {
    r = await chamar({ termo: 'growth suplementos' });
  } finally {
    console.log = logOriginal;
  }
  ok(r.status === 502 && r.corpo.erro.codigo === 'busca-indisponivel',
    'Bing isca + demais bloqueadas: indisponível, não "não encontrei"', JSON.stringify(r.corpo));
  const chamadasBing = chamadas.filter((c) => c.host === 'www.bing.com');
  ok(chamadasBing.length === 2 &&
    decodeURIComponent(chamadasBing[0].url.replace(/\+/g, ' ')).includes('mkt=pt-BR') &&
    decodeURIComponent(chamadasBing[0].url.replace(/\+/g, ' ')).includes('"growth suplementos"') &&
    !decodeURIComponent(chamadasBing[1].url.replace(/\+/g, ' ')).includes('"growth suplementos"') &&
    decodeURIComponent(chamadasBing[1].url.replace(/\+/g, ' ')).includes('growth suplementos loja oficial'),
    'Bing: mkt=pt-BR e retry único sem aspas', chamadasBing.map((c) => c.url).join(' | '));
  ok(linhasIsca.some((l) => l.includes('"fonte":"bing"') && l.includes('"motivo":"serp-isca"')),
    'log: serp-isca registrada como bloqueada');

  // 3e10. Bing isca na 1ª, retry sem aspas acha a loja.
  limparCache();
  simularFontes({
    'search.brave.com': { status: 429, corpo: 'Too Many Requests' },
    'www.bing.com': [{ corpo: HTML_BING_ISCA }, { corpo: HTML_BING_GROWTH }],
  });
  r = await chamar({ termo: 'growth suplementos' });
  ok(r.corpo.ok && r.corpo.candidatos[0]?.dominio === 'gsuplementos.com.br',
    'retry sem aspas do Bing recupera a busca', JSON.stringify(r.corpo.candidatos));

  // 3e11. Bing responde vazio legítimo (0 resultados): conta como respondeu
  // -> ok:true [] (sem retry, sem gastar orçamento).
  limparCache();
  chamadas = simularFontes({
    'search.brave.com': { status: 429, corpo: 'Too Many Requests' },
    'www.bing.com': { corpo: '<html><body>nenhum resultado</body></html>' },
    'lite.duckduckgo.com': { status: 202, corpo: '<html></html>' },
  });
  r = await chamar({ termo: 'growth suplementos' });
  ok(r.status === 200 && r.corpo.ok && r.corpo.candidatos.length === 0 &&
    chamadas.filter((c) => c.host === 'www.bing.com').length === 1,
    'vazio legítimo do Bing: ok:true [] e sem retry', JSON.stringify(r.corpo));

  // 3e12. Buscador pendurado + domínio provável forte: responde com o
  // domínio após a graça curta, sem esperar o sub-orçamento da busca (7 s).
  limparCache();
  globalThis.fetch = async (url, opcoesFetch = {}) => {
    const host = new URL(url).hostname;
    if (host === 'gsuplementos.com.br') {
      return new Response(HOME_GSUPLEMENTOS, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }
    if (HOSTS_BUSCADORES.includes(host)) {
      // Pendura até o abort do timeout da fonte.
      return new Promise((_, rejeitar) => {
        opcoesFetch.signal?.addEventListener('abort', () => {
          const erro = new Error('abortado');
          erro.name = 'AbortError';
          rejeitar(erro);
        });
      });
    }
    const erro = new Error('conexão recusada (simulado)');
    erro.cause = { code: 'ECONNREFUSED' };
    throw erro;
  };
  const inicioPendurado = Date.now();
  r = await chamar({ termo: 'growth suplementos' });
  const duracaoPendurado = Date.now() - inicioPendurado;
  ok(r.corpo.ok && r.corpo.candidatos[0]?.dominio === 'gsuplementos.com.br' &&
    r.corpo.candidatos[0]?.fonte === 'dominio-provavel' && duracaoPendurado < 4000,
    `buscador pendurado não segura domínio forte (${duracaoPendurado} ms)`,
    JSON.stringify(r.corpo.candidatos));

  // 3f. Fontes respondem mas nada é loja provável -> ok:true, [] + aviso.
  limparCache();
  simularFontes({
    'search.brave.com': { corpo: '<html><body>nenhum resultado</body></html>' },
    'www.bing.com': { corpo: '<html><body><li class="b_algo"><h2><a href="https://g1.globo.com/">Notícias</a></h2><p>Dia.</p></li></body></html>' },
    'lite.duckduckgo.com': { corpo: '<html><body>nenhum resultado</body></html>' },
  });
  r = await chamar({ termo: 'loja inexistente xyzqw' });
  ok(r.status === 200 && r.corpo.ok === true && r.corpo.candidatos.length === 0 &&
    /cole o link/i.test(r.corpo.avisos.join(' ')),
    'sem resultado não é erro: ok:true, candidatos:[] e aviso', JSON.stringify(r.corpo));

  // 3g. Validações de entrada (sem tocar na rede).
  limparCache();
  chamadas = simularFontes({});
  r = await chamar({ termo: 'growth suplementos' }, { metodo: 'GET' });
  ok(r.status === 405 && r.corpo.erro.codigo === 'metodo-nao-permitido', 'GET recusado (405)');
  r = await chamar('não é json');
  ok(r.status === 400 && r.corpo.erro.codigo === 'pedido-invalido', 'JSON inválido (400)');
  r = await chamar({ termo: 'growth' }, { tipo: 'text/plain' });
  ok(r.status === 400 && r.corpo.erro.codigo === 'pedido-invalido', 'content-type errado (400)');
  r = await chamar('x'.repeat(5000));
  ok(r.status === 400 && r.corpo.erro.codigo === 'pedido-invalido', 'body acima do limite (400)');
  for (const termo of ['', 'a', '  ']) {
    r = await chamar({ termo });
    ok(r.status === 400 && r.corpo.erro.codigo === 'termo-invalido',
      `termo vazio/curto (400): ${JSON.stringify(termo)}`);
  }
  r = await chamar({});
  ok(r.status === 400 && r.corpo.erro.codigo === 'termo-invalido', 'sem campo termo (400)');
  ok(chamadas.length === 0, 'validação acontece antes de qualquer rede');

  // 3h. Domínio digitado: candidato direto, sem rede.
  r = await chamar({ termo: 'gsuplementos.com.br' });
  ok(r.corpo.ok && r.corpo.candidatos[0].dominio === 'gsuplementos.com.br' &&
    chamadas.length === 0,
    'domínio digitado responde sem buscar', JSON.stringify(r.corpo));

  // 3i. Termo só genérico não vira candidato inventado nem gasta rede.
  for (const termo of ['loja', 'brasil', 'shop', 'loja oficial']) {
    r = await chamar({ termo });
    ok(r.status === 400 && r.corpo.erro.codigo === 'termo-invalido' &&
      /genérico demais/.test(r.corpo.erro.mensagem),
      `termo só genérico recusado com orientação: ${termo}`, JSON.stringify(r.corpo));
  }
  ok(chamadas.length === 0, 'termo genérico não toca na rede');
  ok(gerarDominiosProvaveis('loja').length === 0 &&
    !avaliarPaginaInicial('loja', 'loja.com.br',
      paginaInicial('Loja de Variedades', 'Loja', null, '<p>Produtos</p>')).casa,
    'genérico: nenhum domínio derivado e página genérica não casa');

  // 3j. URL/e-mail digitado com credencial: candidato é o domínio limpo,
  // sem buscar e sem ecoar a credencial na resposta.
  r = await chamar({ termo: 'https://usuario:senha@gsuplementos.com.br/ofertas' });
  ok(r.corpo.ok && r.corpo.candidatos[0].dominio === 'gsuplementos.com.br' &&
    r.corpo.termo === 'gsuplementos.com.br' &&
    !JSON.stringify(r.corpo).includes('senha') && chamadas.length === 0,
    'credencial embutida é descartada (sem busca, sem eco)', JSON.stringify(r.corpo));
  r = await chamar({ termo: 'contato@gsuplementos.com.br' });
  ok(r.corpo.ok && r.corpo.candidatos[0].dominio === 'gsuplementos.com.br',
    'e-mail digitado vira candidato do domínio', JSON.stringify(r.corpo));

  // 3k. "Em breve" no título de loja real não é placeholder; página que é
  // só o aviso, sim.
  ok(avaliarPaginaInicial('kabum', 'kabum.com.br',
    paginaInicial('KaBuM! - Em breve: nova linha gamer', 'KaBuM!',
      'Hardware e games', '<p>Ofertas de hardware e games.</p>')).casa,
    '"em breve" em anúncio de loja real não descarta a página');
  ok(!avaliarPaginaInicial('kabum', 'kabum.com.br',
    paginaInicial('KaBuM! | Em breve', null, null, '<p>Aguarde.</p>')).casa,
    'página que é só "em breve" continua descartada');

  // 3l. Token curto só casa como prefixo do domínio.
  const curto = montarCandidatos([
    { url: 'https://www.zabumba.com.br/', titulo: 'Instrumentos musicais', descricao: null, nomeSite: null, posicao: 0 },
    { url: 'https://www.abcasa.com.br/', titulo: 'Casa e construção', descricao: null, nomeSite: null, posicao: 1 },
  ], 'ab');
  ok(curto.length === 1 && curto[0].dominio === 'abcasa.com.br',
    'token "ab": prefixo casa, meio do domínio não', JSON.stringify(curto));
} finally {
  globalThis.fetch = fetchReal;
  definirLookupParaTeste(null); // volta ao DNS real para o bloco seguinte
}

// ---------------------------------------------------------------------------
console.log('\n[4] Tentativa REAL (rede) — separada; bloqueio = inconclusivo');
// ---------------------------------------------------------------------------
if (process.env.SEM_REDE === '1') {
  inconclusivo('teste real pulado', 'SEM_REDE=1');
} else {
  // Nota: neste sandbox o DNS resolve para 198.18.0.0/15 (IP falso), então a
  // camada de domínios é recusada pela guarda SSRF (motivo dns-privado nos
  // logs de diagnóstico acima) e só o buscador pode responder. Em produção
  // (DNS real) as duas camadas rodam. Por isso o bloco real é inconclusivo
  // quando não acha, salvo EXIGIR_REAL=1 num ambiente com DNS de verdade.
  limparCache();
  const r = await chamar({ termo: 'growth suplementos' });
  console.log(`  HTTP ${r.status}  ${JSON.stringify(r.corpo, null, 2).replace(/\n/g, '\n  ')}`);
  const achou = r.corpo.ok &&
    r.corpo.candidatos.some((c) => c.dominio === 'gsuplementos.com.br');
  if (achou) {
    ok(true, 'busca real achou gsuplementos.com.br entre os candidatos');
    ok(r.corpo.candidatos[0].dominio === 'gsuplementos.com.br',
      'busca real: gsuplementos.com.br em primeiro',
      r.corpo.candidatos.map((c) => c.dominio).join(', '));
  } else if (process.env.EXIGIR_REAL === '1') {
    ok(false, 'busca real deveria achar a Growth (EXIGIR_REAL=1)',
      r.corpo.ok ? JSON.stringify(r.corpo.candidatos) : `${r.corpo.erro.codigo}: ${r.corpo.erro.mensagem}`);
  } else {
    inconclusivo('busca real não confirmou a Growth neste ambiente',
      r.corpo.ok
        ? `candidatos: ${r.corpo.candidatos.map((c) => c.dominio).join(', ') || '(nenhum)'}`
        : `${r.corpo.erro.codigo}: ${r.corpo.erro.mensagem}`);
  }
}

console.log(
  `\nResumo: ${passaram} passaram, ${falharam} falharam, ${inconclusivos} inconclusivos.`,
);
process.exit(falharam > 0 ? 1 : 0);

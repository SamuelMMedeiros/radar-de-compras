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
 * simulado e handler com fetch substituído (fontes simuladas). O último
 * bloco é a tentativa REAL separada e rotulada: se a fonte bloquear este
 * ambiente (403/429/captcha/sem rede), o resultado é INCONCLUSIVO — nunca
 * sucesso fingido nem falha do código.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const buscarLoja = require('../netlify/functions/buscar-loja.js');
const {
  handler, sanitizarTermo, candidatoDeDominioDigitado, dominioRegistravel,
  montarCandidatos, parseBrave, parseBing, parseDuckDuckGo, resolverRedirect,
  consulta, limparCache,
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

const HTML_DDG_GROWTH = `<html><body><table>
<tr><td><a rel="nofollow" href="//duckduckgo.com/l/?uddg=${encodeURIComponent('https://www.gsuplementos.com.br/')}&amp;rut=abc" class='result-link'>Growth Supplements | Loja Oficial</a></td></tr>
<tr><td class='result-snippet'>Suplementos direto do fabricante.</td></tr>
<tr><td><a rel="nofollow" href="//duckduckgo.com/l/?uddg=${encodeURIComponent('https://pt.wikipedia.org/wiki/Growth_Suplementos')}&amp;rut=def" class='result-link'>Growth Suplementos – Wikipédia</a></td></tr>
<tr><td class='result-snippet'>Enciclopédia.</td></tr>
</table></body></html>`;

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
console.log('\n[3] Handler com fontes simuladas (fetch substituído, sem rede)');
// ---------------------------------------------------------------------------
const fetchReal = globalThis.fetch;
function simularFontes(mapa) {
  const chamadas = [];
  globalThis.fetch = async (url, opcoes = {}) => {
    const host = new URL(url).hostname;
    chamadas.push({ host, url: String(url), headers: opcoes.headers || {} });
    const resposta = mapa[host];
    if (!resposta) throw new Error(`host inesperado no teste: ${host}`);
    if (resposta.erro) throw new Error('rede simulada fora do ar');
    return new Response(resposta.corpo ?? '', {
      status: resposta.status ?? 200,
      headers: { 'content-type': resposta.tipo ?? 'text/html; charset=utf-8' },
    });
  };
  return chamadas;
}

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
  ok(chamadas.length === 1 && chamadas[0].host === 'search.brave.com' &&
    /RadarDeCompras/.test(chamadas[0].headers['User-Agent'] || '') &&
    !('Cookie' in chamadas[0].headers) && !('Authorization' in chamadas[0].headers),
    'só host fixo da fonte, UA identificado, sem cookie/credencial');
  ok(decodeURIComponent(chamadas[0].url.replace(/\+/g, ' ')).includes('"growth suplementos" loja oficial'),
    'consulta enviada orientada a loja oficial', chamadas[0].url);

  // 3b. Cache: segunda chamada igual não bate na fonte de novo.
  r = await chamar({ termo: 'Growth Suplementos' });
  ok(r.corpo.ok && r.corpo.candidatos[0]?.dominio === 'gsuplementos.com.br' &&
    chamadas.length === 1,
    'cache por termo normalizado evita nova chamada à fonte');

  // 3c. Brave 429 -> Bing responde.
  limparCache();
  chamadas = simularFontes({
    'search.brave.com': { status: 429, corpo: 'Too Many Requests' },
    'www.bing.com': { corpo: HTML_BING_GROWTH },
  });
  r = await chamar({ termo: 'growth suplementos' });
  ok(r.corpo.ok && r.corpo.candidatos[0]?.dominio === 'gsuplementos.com.br' &&
    chamadas.map((c) => c.host).join(',') === 'search.brave.com,www.bing.com',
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

  // 3e. Todas bloqueadas (incl. 202 anti-robô) -> busca-indisponivel honesto.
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
    'todas as fontes bloqueadas: 502 busca-indisponivel c/ reserva de colar o link',
    JSON.stringify(r.corpo));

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
} finally {
  globalThis.fetch = fetchReal;
}

// ---------------------------------------------------------------------------
console.log('\n[4] Tentativa REAL (rede) — separada; bloqueio = inconclusivo');
// ---------------------------------------------------------------------------
if (process.env.SEM_REDE === '1') {
  inconclusivo('teste real pulado', 'SEM_REDE=1');
} else {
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

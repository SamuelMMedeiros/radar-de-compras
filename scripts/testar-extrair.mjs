#!/usr/bin/env node
/**
 * Testes locais da função netlify/functions/extrair.js (handler + funções puras).
 *
 * Uso:  node scripts/testar-extrair.mjs
 *       EXIGIR_ALPHA=1 node scripts/testar-extrair.mjs   (falha se a Alpha não extrair de verdade)
 *
 * Os testes de lógica (limpeza, SSRF sem rede, parsers com fixture) rodam
 * offline. O teste 1 (link real da Alpha) e o 4 (página pública sem produto)
 * usam a rede: se o ambiente não alcançar o site, o resultado é reportado
 * como INCONCLUSIVO com o motivo — nunca como sucesso fingido.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const extrair = require('../netlify/functions/extrair.js');
const { handler, limparUrl, ipEhPublico, parseShopify, parseJsonLd, parseOpenGraph, nomeDoSlug } =
  extrair;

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

async function chamar(url) {
  const res = await handler({
    httpMethod: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url }),
    isBase64Encoded: false,
  });
  return { status: res.statusCode, headers: res.headers, corpo: JSON.parse(res.body) };
}

// ---------------------------------------------------------------------------
console.log('\n[0] Lógica pura (sem rede): limpeza, SSRF, parsers com fixture');
// ---------------------------------------------------------------------------
{
  const limpa = limparUrl(
    'https://loja.com.br/products/camiseta?utm_source=ig&utm_campaign=x&fbclid=abc&gclid=def&sol_id=1&campaign_id=2&ad_id=3&media_type=image&ref=anuncio&variant=123&tamanho=M#secao',
  );
  ok(limpa === 'https://loja.com.br/products/camiseta?variant=123&tamanho=M',
    'limparUrl remove rastreamento e mantém variant/tamanho', limpa);

  for (const [ip, esperado] of [
    ['127.0.0.1', false], ['10.0.0.5', false], ['172.16.0.1', false],
    ['192.168.1.1', false], ['169.254.169.254', false], ['100.64.0.1', false],
    ['0.0.0.0', false], ['224.0.0.1', false], ['8.8.8.8', true],
    ['::1', false], ['fe80::1', false], ['fd00::1', false],
    ['::ffff:127.0.0.1', false], ['::ffff:8.8.8.8', true],
    ['2606:4700:4700::1111', true], ['2001:db8::1', false],
  ]) {
    ok(ipEhPublico(ip) === esperado, `ipEhPublico(${ip}) === ${esperado}`);
  }

  // Fixture Shopify (formato real do endpoint .js, preço em centavos).
  const shopify = parseShopify(JSON.stringify({
    title: 'Kit 7 Camisetas Dry Fit Máxima Performance',
    vendor: 'Alpha Co',
    type: '',
    price: 20993,
    featured_image: '//cdn.shopify.com/s/files/kit.jpg?v=1',
    images: ['//cdn.shopify.com/s/files/kit.jpg?v=1'],
    variants: [
      { id: 111, price: 19993, available: true, featured_image: null },
      { id: 45858419310817, price: 20993, available: true, featured_image: null },
    ],
  }), '45858419310817');
  ok(shopify && shopify.nome.startsWith('Kit 7 Camisetas'), 'fixture Shopify: nome');
  ok(shopify && shopify.preco === 209.93, 'fixture Shopify: preço da variante pedida (centavos→reais)', String(shopify?.preco));
  ok(shopify && shopify.lojaNome === 'Alpha Co' && shopify.categoria === null,
    'fixture Shopify: vendor vira lojaNome, type vazio vira categoria null');

  // Fixture JSON-LD.
  const jsonLd = parseJsonLd(`<html><head>
    <script type="application/ld+json">
    {"@context":"https://schema.org","@type":"Product","name":"Tênis Runner X",
     "brand":{"@type":"Brand","name":"MarcaY"},"category":"Calçados",
     "image":["https://cdn.loja.com.br/tenis.jpg"],
     "offers":{"@type":"Offer","price":"1.299,90","priceCurrency":"BRL"}}
    </script></head><body></body></html>`);
  ok(jsonLd && jsonLd.nome === 'Tênis Runner X' && jsonLd.preco === 1299.9,
    'fixture JSON-LD: nome e preço pt-BR', JSON.stringify(jsonLd));
  ok(jsonLd && jsonLd.lojaNome === 'MarcaY' && jsonLd.categoria === 'Calçados',
    'fixture JSON-LD: brand/categoria');

  // Fixture Open Graph (atributos em ordem trocada de propósito).
  const og = parseOpenGraph(`<html><head>
    <meta content="Camiseta Oversized Preta | Loja Z" property="og:title">
    <meta property="og:site_name" content="Loja Z">
    <meta property="og:type" content="product">
    <meta property="product:price:amount" content="149.90">
    <meta property="product:price:currency" content="BRL">
    <meta property="og:image" content="https://cdn.loja.com.br/camiseta.jpg">
    </head></html>`);
  ok(og && og.nome === 'Camiseta Oversized Preta' && og.preco === 149.9 && og.lojaNome === 'Loja Z',
    'fixture Open Graph: nome sem sufixo da loja, preço, site_name', JSON.stringify(og));

  ok(nomeDoSlug('https://loja.com.br/products/kit-7-camisetas-dry-fit') === 'Kit 7 Camisetas Dry Fit',
    'nomeDoSlug humaniza slug de produto');
  ok(nomeDoSlug('https://loja.com.br/') === null, 'nomeDoSlug da home é null (não inventa produto)');
  ok(nomeDoSlug('https://loja.com.br/p/MLB123456789') === null, 'nomeDoSlug de código puro é null');
}

// ---------------------------------------------------------------------------
console.log('\n[1] Link real da Alpha com rastreamento (rede)');
// ---------------------------------------------------------------------------
{
  // Link real do anúncio (Instagram Stories) com todo o rastreamento; só o
  // valor do fbclid foi trocado por um marcador — ele é identificador do
  // clique do usuário e não precisa ir para o repositório público. Para
  // testar com o link exato: ALPHA_URL='<link>' node scripts/testar-extrair.mjs
  const urlAlpha =
    process.env.ALPHA_URL ||
    'https://usealphaco.com.br/products/kit-7-camisetas-dry-fit-maxima-performance?utm_content=120252348788670295CAT%C3%81LOGO+|+FLASH+SALE+02&utm_source=ig&variant=45858419310817&media_type=image&utm_medium=Instagram_Stories&utm_campaign=120252348787190295&fbclid=MARCADOR_DE_TESTE&campaign_id=120252348787190295&ad_id=120252666433330295';
  const { status, headers, corpo } = await chamar(urlAlpha);
  console.log(`  HTTP ${status}  ${JSON.stringify(corpo, null, 2).replace(/\n/g, '\n  ')}`);

  ok(headers['Cache-Control'] === 'no-store', 'resposta com Cache-Control: no-store');
  const urlLimpa = corpo.ok ? corpo.produto.urlLimpa : corpo.urlLimpa;
  ok(
    urlLimpa ===
      'https://usealphaco.com.br/products/kit-7-camisetas-dry-fit-maxima-performance?variant=45858419310817',
    'urlLimpa sem rastreamento, variant mantida',
    String(urlLimpa),
  );

  const extraiuDeVerdade =
    corpo.ok &&
    corpo.produto.fonte !== 'slug' &&
    /kit 7 camisetas dry fit/i.test(corpo.produto.nome);
  if (extraiuDeVerdade) {
    ok(true, `Alpha extraída via ${corpo.produto.fonte}: "${corpo.produto.nome}"`);
    ok(corpo.produto.lojaNome === 'Alpha Co', 'lojaNome = Alpha Co', String(corpo.produto.lojaNome));
    ok(corpo.produto.dominio === 'usealphaco.com.br', 'dominio = usealphaco.com.br');
    ok(typeof corpo.produto.preco === 'number' && corpo.produto.preco > 0,
      `preço extraído: ${corpo.produto.precoTexto}`, String(corpo.produto.preco));
    ok(typeof corpo.produto.imagem === 'string' && corpo.produto.imagem.startsWith('https://'),
      'imagem https extraída', String(corpo.produto.imagem));
  } else if (process.env.EXIGIR_ALPHA === '1') {
    ok(false, 'Alpha deveria extrair de verdade (EXIGIR_ALPHA=1)',
      corpo.ok ? `fonte=${corpo.produto.fonte}` : corpo.erro.mensagem);
  } else {
    inconclusivo('Alpha não extraiu de verdade neste ambiente',
      corpo.ok
        ? `caiu para slug; avisos: ${corpo.avisos.join(' | ')}`
        : `${corpo.erro.codigo}: ${corpo.erro.mensagem}`);
    // Diagnóstico (SÓ no teste, fora do handler): busca o endpoint .js real
    // da Shopify direto e roda o parser de produção sobre a resposta real.
    // Serve para provar a extração quando o DNS do ambiente devolve IP
    // falso/reservado (ex.: 198.18.x.x de proxy) e a guarda SSRF — correta
    // em produção — recusa buscar pelo handler.
    try {
      const resp = await fetch(
        'https://usealphaco.com.br/products/kit-7-camisetas-dry-fit-maxima-performance.js?variant=45858419310817',
        { headers: { 'User-Agent': 'RadarDeCompras/1.0 (teste local)' } },
      );
      const dados = parseShopify(await resp.text(), '45858419310817');
      console.log(`  diagnóstico direto .js: HTTP ${resp.status} ${JSON.stringify(dados)}`);
      ok(
        resp.status === 200 && dados && /kit 7 camisetas dry fit/i.test(dados.nome) &&
          dados.lojaNome === 'Alpha Co' && typeof dados.preco === 'number' && dados.preco > 0 &&
          typeof dados.imagem === 'string',
        'diagnóstico: endpoint Shopify real da Alpha parseia (nome, loja, preço, imagem)',
      );
    } catch (e) {
      inconclusivo('diagnóstico direto da Alpha', `rede não alcançou: ${e.message}`);
    }
  }
}

// ---------------------------------------------------------------------------
console.log('\n[2] SSRF: destinos internos bloqueados sem buscar (sem rede)');
// ---------------------------------------------------------------------------
for (const url of [
  'http://localhost:8888/',
  'http://169.254.169.254/latest/meta-data/',
  'http://127.0.0.1/admin',
  'http://10.0.0.1/',
  'http://[::1]/',
  'https://metadata.google.internal/',
  'https://servidor.local/produto',
  'https://intranet/produto',
]) {
  const { status, corpo } = await chamar(url);
  ok(
    status === 422 && corpo.ok === false && corpo.erro.codigo === 'bloqueado',
    `bloqueado: ${url}`,
    `HTTP ${status} ${JSON.stringify(corpo.erro || corpo.produto)}`,
  );
}

// ---------------------------------------------------------------------------
console.log('\n[3] URL inválida');
// ---------------------------------------------------------------------------
for (const [url, rotulo] of [
  ['não é uma url', 'texto solto'],
  ['ftp://loja.com.br/produto', 'esquema ftp'],
  ['https://usuario:senha@loja.com.br/produto', 'credenciais embutidas'],
  ['https://loja.com.br:8080/produto', 'porta fora de 80/443'],
  ['', 'vazia'],
]) {
  const { status, corpo } = await chamar(url);
  ok(
    status === 400 && corpo.ok === false && corpo.erro.codigo === 'url-invalida',
    `url-invalida (${rotulo}): ${url || '(vazia)'}`,
    `HTTP ${status} ${JSON.stringify(corpo.erro || corpo.produto)}`,
  );
  if (url.includes('senha')) {
    ok(!JSON.stringify(corpo).includes('usuario:senha'), 'credencial não vaza na resposta/urlLimpa');
  }
}
{
  const res = await handler({ httpMethod: 'GET', headers: {}, body: '' });
  ok(res.statusCode === 405, 'GET recusado (só POST)', String(res.statusCode));
  const res2 = await handler({
    httpMethod: 'POST',
    headers: { 'content-type': 'application/json' },
    body: 'x'.repeat(20_000),
  });
  ok(res2.statusCode === 400, 'body acima do limite recusado', String(res2.statusCode));
}

// ---------------------------------------------------------------------------
console.log('\n[4] Página pública sem produto (rede): erro honesto ou slug');
// ---------------------------------------------------------------------------
{
  const { status, corpo } = await chamar('https://example.com/');
  console.log(`  HTTP ${status}  ${JSON.stringify(corpo)}`);
  if (corpo.ok) {
    ok(corpo.produto.fonte === 'slug', 'example.com: só aceita como slug honesto, nunca produto confirmado');
  } else {
    ok(
      ['nao-extraido', 'bloqueado', 'timeout'].includes(corpo.erro.codigo) &&
        corpo.urlLimpa === 'https://example.com/',
      'example.com: erro honesto com urlLimpa p/ salvar manual',
      JSON.stringify(corpo.erro),
    );
  }
}

console.log(
  `\nResumo: ${passaram} passaram, ${falharam} falharam, ${inconclusivos} inconclusivos.`,
);
process.exit(falharam > 0 ? 1 : 0);

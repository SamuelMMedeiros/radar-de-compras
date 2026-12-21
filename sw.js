// Radar de Compras — service worker (cache offline + resiliência).
//
// Contexto: incidente de cache em outro site do dono (HTML novo servido com
// CSS velho em cache quebrou o mobile). A defesa aqui é em camadas:
//   1. HTML e data/*.json são network-first — online, nunca vem versão velha.
//   2. Assets (CSS/JS/img) são pedidos com ?v=<versão> no HTML e a chave do
//      cache inclui a query inteira — HTML novo pede URL nova, que não
//      existe no cache velho, então nunca casa com asset de outra versão.
//   3. O fallback offline de navegação só vale para navegação; asset que
//      falha offline devolve erro honesto (504), nunca HTML no lugar dele
//      (HTML servido como CSS/JS é exatamente o que quebra a página).
//
// REGRA para quem mexer nos assets: alterou CSS/JS/img, suba o ?v= no HTML
// (convenção já usada no site). Quem alterar a lista de precache abaixo,
// suba também o VERSION — o activate apaga os caches das versões antigas.
//
// skipWaiting + clients.claim são seguros NESTE site porque nada servido do
// cache pode ficar incompatível com o que vem da rede: HTML/dados são
// network-first e asset versionado é imutável por URL. Um SW novo assumindo
// na hora não mistura versões; ele só troca a estratégia de cache.

const VERSION = 'v13';
const SHELL_CACHE = `radar-shell-${VERSION}`; // páginas HTML (casca)
const ASSETS_CACHE = `radar-assets-${VERSION}`; // CSS/JS/img/manifest/ícones
const DATA_CACHE = `radar-data-${VERSION}`; // data/*.json (última cópia vista)
const CURRENT_CACHES = [SHELL_CACHE, ASSETS_CACHE, DATA_CACHE];

// Versão dos assets precacheados — tem que ser a mesma do ?v= no index.html.
const ASSET_VERSION = '20261221d';
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/privacidade.html',
  '/termos.html',
  '/extensao.html',
  `/assets/css/styles.css?v=${ASSET_VERSION}`,
  `/assets/js/tema.js?v=${ASSET_VERSION}`,
  `/assets/js/config.js?v=${ASSET_VERSION}`,
  `/assets/js/app.js?v=${ASSET_VERSION}`,
  `/assets/js/trilhos.js?v=${ASSET_VERSION}`,
  `/assets/js/pwa.js?v=${ASSET_VERSION}`,
  `/assets/js/radar-recursos.js?v=${ASSET_VERSION}`,
  `/assets/js/recursos.js?v=${ASSET_VERSION}`,
  `/assets/js/botao-flutuante.js?v=${ASSET_VERSION}`,
  `/assets/img/favicon.svg?v=${ASSET_VERSION}`,
  `/assets/img/logo.svg?v=${ASSET_VERSION}`,
  `/assets/img/favicon-32.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/aliexpress.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/alpha-co.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/amazon-brasil.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/americanas.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/berzerk-oversized.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/black-dragon-esporte.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/casas-bahia.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/insider-store.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/kabum.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/lojas-renner.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/magalu.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/mercado-livre.svg?v=${ASSET_VERSION}`,
  `/assets/img/lojas/nike-brasil.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/pichau.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/reserva.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/samsung-brasil.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/shein-brasil.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/shopee.png?v=${ASSET_VERSION}`,
  `/assets/img/lojas/terabyte.png?v=${ASSET_VERSION}`,
  '/manifest.webmanifest',
  // Os ícones do manifest entram dinamicamente no install (lidos do próprio
  // manifest), para este arquivo não precisar adivinhar nome de ícone.
];

function cacheNameFor(url) {
  if (url.pathname.startsWith('/data/')) return DATA_CACHE;
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname === '/manifest.webmanifest'
  ) {
    return ASSETS_CACHE;
  }
  return SHELL_CACHE;
}

// Busca ignorando o cache HTTP (cache: 'reload') e guarda no cache certo.
// Lança em erro de rede/HTTP — quem chama decide (no precache, allSettled).
async function fetchAndCache(url) {
  const response = await fetch(url, { cache: 'reload' });
  if (!response.ok) {
    throw new Error(`precache ${url}: HTTP ${response.status}`);
  }
  const cache = await caches.open(cacheNameFor(new URL(url, self.location.origin)));
  await cache.put(url, response.clone());
  return response;
}

// ---------------------------------------------------------------------------
// install: precache da casca. Um item que falhar (ex.: manifest ainda não
// publicado, ícone renomeado) NÃO pode derrubar o install inteiro — por isso
// allSettled em tudo, nunca cache.addAll (que é tudo-ou-nada).
// ---------------------------------------------------------------------------
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const urls = [...PRECACHE_URLS];

      // Ícones: lê o manifest e precacheia os ícones que ele declarar
      // (só same-origin). Se o manifest falhar, segue sem ícones.
      try {
        const manifestResponse = await fetchAndCache('/manifest.webmanifest');
        const manifest = await manifestResponse.json();
        for (const icon of manifest.icons || []) {
          if (!icon || !icon.src) continue;
          const iconUrl = new URL(icon.src, self.location.origin);
          if (iconUrl.origin === self.location.origin) {
            urls.push(iconUrl.pathname + iconUrl.search);
          }
        }
      } catch {
        // Sem manifest/ícones por enquanto; o restante da casca entra igual.
      }

      await Promise.allSettled(urls.map((url) => fetchAndCache(url)));
      await self.skipWaiting();
    })(),
  );
});

// ---------------------------------------------------------------------------
// activate: apaga caches de versões anteriores (só os nossos, prefixo
// "radar-") e assume as abas abertas.
// ---------------------------------------------------------------------------
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith('radar-') && !CURRENT_CACHES.includes(name))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

// Permite à página pedir a troca imediata se um dia houver prompt de update.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// ---------------------------------------------------------------------------
// Estratégias por tipo de recurso
// ---------------------------------------------------------------------------

// Navegação/HTML: network-first. Online sempre a página atual; offline, a
// cópia cacheada daquela página ou, em último caso, a casca (/index.html).
// Só é chamada para request.mode === 'navigate' — nunca para asset/imagem.
async function handleNavigation(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(SHELL_CACHE);
      // Chave limpa (só origem + caminho): parâmetros de share
      // (title/text/url) e qualquer outra query nunca entram na chave
      // do Cache Storage — a página de privacidade promete isso.
      const urlLimpa = new URL(request.url);
      urlLimpa.search = '';
      urlLimpa.hash = '';
      // Não bloqueia a resposta esperando gravar no cache.
      cache.put(urlLimpa.toString(), response.clone()).catch(() => {});
    }
    return response;
  } catch {
    // ignoreSearch: /?utm=... offline ainda acha a casca cacheada.
    const cachedPage = await caches.match(request, { ignoreSearch: true });
    if (cachedPage) return cachedPage;
    const shell = await caches.match('/index.html');
    if (shell) return shell;
    return new Response('Você está offline e esta página ainda não foi salva.', {
      status: 504,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

// data/*.json: network-first (cupom/oferta velho aparecendo como válido é o
// pior erro possível aqui). Offline, devolve a última cópia vista — a UI já
// mostra a data de conferência, então o dado velho não se disfarça de novo.
async function handleData(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(DATA_CACHE);
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;
    return new Response(JSON.stringify({ erro: 'offline, sem cópia salva' }), {
      status: 504,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
}

async function fetchAndStoreAsset(request) {
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(ASSETS_CACHE);
    cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

function offlineAssetError() {
  // Erro honesto: nunca HTML no lugar de CSS/JS/imagem.
  return new Response('', { status: 504, statusText: 'Offline, sem cópia salva' });
}

// Asset versionado (?v=...): cache-first. A URL muda a cada versão do
// arquivo, então o que está no cache para aquela URL é, por definição, o
// arquivo certo — revalidar seria só gastar rede. Sem cópia e sem rede: 504.
async function handleVersionedAsset(request) {
  const cached = await caches.match(request); // chave inclui o ?v=
  if (cached) return cached;
  try {
    return await fetchAndStoreAsset(request);
  } catch {
    return offlineAssetError();
  }
}

// Asset sem versão (manifest, ícone pedido sem ?v=): stale-while-revalidate.
// Responde rápido do cache e atualiza em segundo plano; sem cópia, espera a
// rede; sem cópia e sem rede, 504 honesto.
async function handleUnversionedAsset(event) {
  const { request } = event;
  const cached = await caches.match(request);
  const network = fetchAndStoreAsset(request).catch(() => null);
  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  const response = await network;
  return response || offlineAssetError();
}

// ---------------------------------------------------------------------------
// fetch: intercepta o mínimo possível.
//
// NUNCA intercepta (retorna sem respondWith, o navegador trata sozinho):
//   - método diferente de GET (ex.: POST /.netlify/functions/extrair e /buscar-loja);
//   - cross-origin (foto de produto no CDN da loja, qualquer CDN/API);
//   - /.netlify/functions/* (função serverless, mesmo em GET futuro);
//   - esquemas que não são http/https (chrome-extension:, data:, blob:);
//   - o próprio /sw.js (atualização do SW nunca passa por cache);
//   - pedidos com Range (mídia parcial não combina com Cache API);
//   - qualquer outro GET same-origin fora das rotas conhecidas abaixo
//     (robots.txt etc. vão direto para a rede, sem cache nosso).
// ---------------------------------------------------------------------------
self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/.netlify/functions/')) return;
  if (url.pathname === '/sw.js') return;
  if (request.headers.has('range')) return;

  // 1) Navegação (HTML): network-first com fallback para a casca.
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  // 2) Dados que mudam todo dia: network-first com última cópia offline.
  if (url.pathname.startsWith('/data/') && url.pathname.endsWith('.json')) {
    event.respondWith(handleData(request));
    return;
  }

  // 3) Assets e manifest: cache-first se versionado, SWR se não.
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname === '/manifest.webmanifest'
  ) {
    if (url.searchParams.has('v')) {
      event.respondWith(handleVersionedAsset(request));
    } else {
      event.respondWith(handleUnversionedAsset(event));
    }
    return;
  }

  // 4) Todo o resto: sem respondWith, rede direta.
});

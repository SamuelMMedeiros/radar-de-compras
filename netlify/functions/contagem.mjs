// Radar de Compras — contagem anônima de uso (copiar cupom / lembrar).
//
// POST /.netlify/functions/contagem  {acao:"copiar"|"lembrar", origem:"<código>"}
// GET  /.netlify/functions/contagem  -> só os totais agregados
//
// Privacidade: guarda SOMENTE contadores agregados (ação × origem × dia).
// Sem IP, sem cookie, sem identificador de visitante, sem código do cupom,
// sem loja — não dá para saber quem fez o quê. A "origem" é o código do
// link de chegada (?origem= ou utm_source=, ex.: "compartilhar"), validado
// por regex e com teto de códigos distintos; qualquer outra coisa vira
// "direto". Dados em Netlify Blobs (store "contagem-uso", um blob JSON).
// Em rajada simultânea um evento pode se perder (read-modify-write simples,
// ok pro tráfego do site) — é contagem de uso, não registro contábil.

const MAX_DIAS = 60; // guarda no máximo 60 dias de série diária
const MAX_ORIGENS = 100; // teto de códigos de origem distintos
const ACOES = new Set(["copiar", "lembrar"]);
const RE_ORIGEM = /^[a-z0-9-]{1,32}$/;

export function dadosVazios() {
  return { total: { copiar: 0, lembrar: 0 }, origens: {}, dias: {}, atualizadoEm: null };
}

export function normalizarOrigem(valor) {
  const codigo = typeof valor === "string" ? valor.trim().toLowerCase() : "";
  return RE_ORIGEM.test(codigo) ? codigo : "direto";
}

// Aplica um evento já validado sobre o agregado. Pura (testável sem Blobs).
export function aplicarEvento(dados, evento, dia) {
  const d = dados && typeof dados === "object" ? dados : dadosVazios();
  d.total = d.total && typeof d.total === "object" ? d.total : { copiar: 0, lembrar: 0 };
  d.origens = d.origens && typeof d.origens === "object" ? d.origens : {};
  d.dias = d.dias && typeof d.dias === "object" ? d.dias : {};

  d.total[evento.acao] = (d.total[evento.acao] || 0) + 1;

  // Origem nova além do teto cai em "direto" (não cria código infinito).
  let origem = evento.origem;
  if (!Object.hasOwn(d.origens, origem) && Object.keys(d.origens).length >= MAX_ORIGENS) {
    origem = "direto";
  }
  const porOrigem = d.origens[origem] || (d.origens[origem] = { copiar: 0, lembrar: 0 });
  porOrigem[evento.acao] = (porOrigem[evento.acao] || 0) + 1;

  const hoje = d.dias[dia] || (d.dias[dia] = { copiar: 0, lembrar: 0 });
  hoje[evento.acao] = (hoje[evento.acao] || 0) + 1;

  const dias = Object.keys(d.dias).sort();
  while (dias.length > MAX_DIAS) delete d.dias[dias.shift()];

  d.atualizadoEm = new Date().toISOString();
  return d;
}

// Resumo agregado (é tudo o que existe: nenhum dado por pessoa).
export function resumir(dados) {
  const d = dados && typeof dados === "object" ? dados : dadosVazios();
  const dias = Object.keys(d.dias || {}).sort().slice(-14).map((dia) => ({
    dia,
    copiar: d.dias[dia].copiar || 0,
    lembrar: d.dias[dia].lembrar || 0,
  }));
  return {
    total: { copiar: (d.total && d.total.copiar) || 0, lembrar: (d.total && d.total.lembrar) || 0 },
    origens: d.origens || {},
    dias,
    atualizadoEm: d.atualizadoEm || null,
  };
}

function json(status, corpo) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

// get() devolve null se o blob ainda não existe. Erro de leitura PROPAGA:
// tratar erro como "vazio" faria o próximo POST zerar todo o histórico.
async function lerDados(store) {
  return (await store.get("dados.json", { type: "json" })) || dadosVazios();
}

export default async (req) => {
  const { getStore } = await import("@netlify/blobs");
  const store = getStore({ name: "contagem-uso", consistency: "strong" });

  if (req.method === "GET") {
    try { return json(200, resumir(await lerDados(store))); }
    catch { return json(500, { erro: "Erro ao ler a contagem." }); }
  }

  if (req.method !== "POST") return json(405, { erro: "Método não permitido." });

  const texto = await req.text();
  if (texto.length > 512) return json(413, { erro: "Payload grande demais." });
  let corpo;
  try { corpo = JSON.parse(texto); } catch { return json(400, { erro: "JSON inválido." }); }

  if (!corpo || !ACOES.has(corpo.acao)) return json(400, { erro: "Ação inválida." });
  const evento = { acao: corpo.acao, origem: normalizarOrigem(corpo.origem) };

  const dia = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  try {
    const dados = aplicarEvento(await lerDados(store), evento, dia);
    await store.setJSON("dados.json", dados);
  } catch {
    return json(500, { erro: "Erro ao registrar a contagem." });
  }
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
};

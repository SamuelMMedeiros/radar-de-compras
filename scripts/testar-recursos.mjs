/* Testes dos recursos do Radar: histórico de preço local, pedido
   assistido e bookmarklet "Botão na loja" (parse, casamento de loja,
   motor de teste e DOM simulado de produto + carrinho com campo de
   cupom). Rodar: node scripts/testar-recursos.mjs */
import assert from "node:assert";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const recursos = require("../assets/js/radar-recursos.js");
const bookmarklet = require("../assets/js/bookmarklet.js");

let passaram = 0;
function teste(nome, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { passaram += 1; console.log("ok -", nome); })
    .catch((e) => { console.error("FALHOU -", nome, "\n ", e.message); process.exitCode = 1; });
}

/* ---------- DOM simulado mínimo ----------
   Suporta os seletores que o bookmarklet usa: tag, .classe, #id,
   [attr], [attr='v'], [attr*='v' i], descendente, vírgula e :not(...). */
class El {
  constructor(tag, attrs = {}, texto = "") {
    this.tagName = tag.toUpperCase();
    this.attrs = { ...attrs };
    this.children = [];
    this.parentElement = null;
    this._texto = texto;
    this.value = attrs.value || "";
    this.disabled = false;
    this.type = attrs.type || (tag === "input" ? "text" : undefined);
    this.id = attrs.id || "";
    this.name = attrs.name || "";
    this.placeholder = attrs.placeholder || "";
    this.ownerDocument = null;
    this.clicado = 0;
  }
  get textContent() {
    return this._texto + this.children.map((c) => c.textContent).join("");
  }
  set textContent(v) { this._texto = String(v); this.children = []; }
  getAttribute(nome) { return nome in this.attrs ? this.attrs[nome] : null; }
  appendChild(filho) {
    filho.parentElement = this;
    filho.ownerDocument = this.ownerDocument;
    this.children.push(filho);
    return filho;
  }
  closest(seletor) {
    let no = this;
    while (no) {
      if (casaSimples(no, seletor)) return no;
      no = no.parentElement;
    }
    return null;
  }
  querySelectorAll(seletor) {
    const achados = [];
    const visitar = (no) => {
      no.children.forEach((filho) => {
        if (casaSeletor(filho, seletor)) achados.push(filho);
        visitar(filho);
      });
    };
    visitar(this);
    return achados;
  }
  querySelector(seletor) { return this.querySelectorAll(seletor)[0] || null; }
  click() { this.clicado += 1; if (this.onClick) this.onClick(); }
  dispatchEvent() { return true; }
}
function casaSimples(el, simples) {
  if (!el || !el.tagName) return false;
  let resto = simples.trim();
  const not = resto.match(/:not\(([^)]+)\)/);
  if (not) {
    if (casaSimples(el, not[1])) return false;
    resto = resto.replace(not[0], "");
  }
  const tag = resto.match(/^[a-zA-Z][\w-]*/);
  if (tag) {
    if (el.tagName !== tag[0].toUpperCase()) return false;
    resto = resto.slice(tag[0].length);
  }
  const partes = resto.match(/(#[\w-]+|\.[\w-]+|\[[^\]]+\])/g) || [];
  for (const parte of partes) {
    if (parte.startsWith("#")) {
      if (el.id !== parte.slice(1)) return false;
    } else if (parte.startsWith(".")) {
      const classes = String(el.attrs.class || "").split(/\s+/);
      if (!classes.includes(parte.slice(1))) return false;
    } else {
      const m = parte.match(/^\[([\w-]+)(?:(\*?=)'([^']*)'( i)?)?\]$/);
      if (!m) return false;
      const valor = m[1] === "id" ? el.id : m[1] === "name" ? el.name
        : m[1] === "type" ? el.type : m[1] === "placeholder" ? el.placeholder
        : el.attrs[m[1]];
      if (m[2] === undefined) {
        if (valor === undefined || valor === null || valor === "") return false;
      } else if (m[2] === "=") {
        if (String(valor) !== m[3]) return false;
      } else {
        const alvo = m[4] ? String(valor || "").toLowerCase() : String(valor || "");
        const trecho = m[4] ? m[3].toLowerCase() : m[3];
        if (!alvo.includes(trecho)) return false;
      }
    }
  }
  return true;
}
function casaSeletor(el, seletor) {
  return seletor.split(",").some((grupo) => {
    const partes = grupo.trim().split(/\s+/);
    if (!casaSimples(el, partes[partes.length - 1])) return false;
    let ancestral = el.parentElement;
    for (let i = partes.length - 2; i >= 0; i -= 1) {
      while (ancestral && !casaSimples(ancestral, partes[i])) ancestral = ancestral.parentElement;
      if (!ancestral) return false;
      ancestral = ancestral.parentElement;
    }
    return true;
  });
}
function documento(raiz) {
  const doc = new El("#document");
  doc.defaultView = null; // visivel() sem getComputedStyle: aceita
  raiz.ownerDocument = doc;
  doc.appendChild(raiz);
  return doc;
}
function el(tag, attrs, texto, filhos = []) {
  const no = new El(tag, attrs, texto);
  filhos.forEach((f) => no.appendChild(f));
  return no;
}

/* ---------- testes puros ---------- */
await teste("parsePrecoBR pt-BR", () => {
  assert.equal(bookmarklet.parsePrecoBR("R$ 1.299,90"), 1299.9);
  assert.equal(bookmarklet.parsePrecoBR("R$ 89"), 89);
  assert.equal(bookmarklet.parsePrecoBR("1.299"), 1299);
  assert.equal(bookmarklet.parsePrecoBR("1299.90"), 1299.9);
  assert.equal(bookmarklet.parsePrecoBR("Total: R$ 2.499,00"), 2499);
  assert.equal(bookmarklet.parsePrecoBR(""), null);
  assert.equal(bookmarklet.parsePrecoBR("sem preço"), null);
  assert.equal(bookmarklet.parsePrecoBR(49.9), 49.9);
});

await teste("lojaPorHost casa as 19 lojas e rejeita fora da base", () => {
  assert.equal(bookmarklet.LOJAS.length, 19);
  assert.equal(bookmarklet.lojaPorHost("produto.mercadolivre.com.br", "/MLB-1").id, "mercado-livre");
  assert.equal(bookmarklet.lojaPorHost("www.amazon.com.br", "/dp/X").id, "amazon-brasil");
  assert.equal(bookmarklet.lojaPorHost("www.samsung.com", "/br/tv").id, "samsung-brasil");
  assert.equal(bookmarklet.lojaPorHost("www.samsung.com", "/us/tv"), null);
  assert.equal(bookmarklet.lojaPorHost("br.shein.com", "/").id, "shein-brasil");
  assert.equal(bookmarklet.lojaPorHost("loja-desconhecida.com.br", "/"), null);
  assert.equal(bookmarklet.lojaPorHost("mercadolivre.com.br.evil.com", "/"), null);
});

await teste("ordenarCuponsParaTeste filtra e prioriza confirmado", () => {
  const lista = bookmarklet.ordenarCuponsParaTeste([
    { codigo: "CAND1", status: "candidato", validade: null },
    { codigo: "CONF1", status: "confirmado", validade: "2027-01-01" },
    { codigo: "VELHO", status: "expirado", validade: null },
    { codigo: "VENCIDO", status: "candidato", validade: "2020-01-01" },
    { codigo: null, status: "confirmado", validade: null },
    { codigo: "cand1", status: "candidato", validade: null }
  ], "2026-12-20");
  assert.deepEqual(lista.map((c) => c.codigo), ["CONF1", "CAND1"]);
});

await teste("motor: mantém o melhor, reaplica e mostra economia", async () => {
  const totais = { AAA: 180, BBB: 150, CCC: 190 };
  let totalAtual = 200;
  const aplicados = [];
  const r = await bookmarklet.executarTesteCupons({
    codigos: ["AAA", "BBB", "CCC"],
    delayMs: 0,
    aplicar: async (c) => { aplicados.push(c); totalAtual = totais[c]; },
    lerTotal: async () => totalAtual
  });
  assert.equal(r.ok, true);
  assert.equal(r.melhor.codigo, "BBB");
  assert.equal(r.melhor.economia, 50);
  assert.equal(r.totalFinal, 150);
  assert.deepEqual(aplicados, ["AAA", "BBB", "CCC", "BBB"]); // reaplicou o melhor
});

await teste("motor: parar, erro e total ilegível", async () => {
  let n = 0;
  const parado = await bookmarklet.executarTesteCupons({
    codigos: ["A", "B", "C"], delayMs: 0,
    aplicar: async () => { n += 1; },
    lerTotal: async () => 100,
    deveParar: () => n >= 1
  });
  assert.equal(parado.parado, true);
  assert.equal(parado.resultados.length, 1);

  const erro = await bookmarklet.executarTesteCupons({
    codigos: ["A"], delayMs: 0,
    aplicar: async () => { throw new Error("campo sumiu"); },
    lerTotal: async () => 100
  });
  assert.equal(erro.ok, false);

  const semTotal = await bookmarklet.executarTesteCupons({
    codigos: ["A"], delayMs: 0,
    aplicar: async () => { throw new Error("não deveria aplicar"); },
    lerTotal: async () => null
  });
  assert.equal(semTotal.ok, false);
  assert.equal(semTotal.resultados.length, 0);
});

await teste("afiliado ML só em domínio ML, com os dois parâmetros", () => {
  const url = bookmarklet.montarUrlAfiliadoML("https://produto.mercadolivre.com.br/MLB-1?x=1");
  assert.ok(url.includes("matt_word=") && url.includes("matt_tool=") && url.includes("x=1"));
  assert.equal(bookmarklet.montarUrlAfiliadoML("https://www.amazon.com.br/dp/X"), null);
});

await teste("histórico: registra, não duplica em janela curta, resume", () => {
  let h = recursos.registrarPonto([], 200, "2026-12-01T10:00:00.000Z");
  h = recursos.registrarPonto(h, 200, "2026-12-01T10:20:00.000Z");
  assert.equal(h.length, 1);
  h = recursos.registrarPonto(h, 170, "2026-12-10T10:00:00.000Z");
  h = recursos.registrarPonto(h, 180, "2026-12-20T10:00:00.000Z");
  const r = recursos.resumoHistorico(h);
  assert.equal(r.pontos, 3);
  assert.equal(r.menor.preco, 170);
  assert.equal(r.variacaoDesdePrimeiro, -20);
  assert.equal(r.variacaoPercentual, -10);
  assert.equal(r.movimentoUltimo, 10);
  assert.ok(recursos.pontosGrafico(h, 300, 72).split(" ").length === 3);
  assert.equal(recursos.resumoHistorico([]), null);
  assert.equal(recursos.registrarPonto(h, null).length, 3);
});

await teste("pedido assistido leva cupons e o combinado de parar antes de pagar", () => {
  const texto = recursos.montarPedidoAssistido({
    produtoNome: "Tênis X", lojaNome: "Loja Y", urlProduto: "https://loja.example/p",
    cupons: [
      { codigo: "ABC10", status: "candidato", desconto: "10% OFF", condicoes: "Acima de R$ 99.", validade: "31/12/2026" },
      { codigo: null, status: "confirmado" }
    ]
  });
  assert.ok(texto.includes("ABC10") && texto.includes("candidato não testado"));
  assert.ok(texto.includes("PARAR antes de pagar"));
  assert.ok(texto.includes("https://loja.example/p"));
});

/* ---------- DOM simulado: produto ML / Amazon ---------- */
await teste("DOM produto Mercado Livre: título e preço com centavos", () => {
  const pagina = el("body", {}, "", [
    el("h1", { class: "ui-pdp-title" }, "Fone Bluetooth X"),
    el("div", { class: "ui-pdp-price" }, "", [
      el("span", { class: "andes-money-amount andes-money-amount--previous" }, "", [
        el("span", { class: "andes-money-amount__fraction" }, "299")
      ]),
      el("div", { class: "ui-pdp-price__second-line" }, "", [
        el("span", { class: "andes-money-amount" }, "", [
          el("span", { class: "andes-money-amount__fraction" }, "1.149"),
          el("span", { class: "andes-money-amount__cents" }, "90")
        ])
      ])
    ])
  ]);
  const doc = documento(pagina);
  const produto = bookmarklet.detectarProduto(doc, "mercado-livre");
  assert.equal(produto.nome, "Fone Bluetooth X");
  assert.equal(produto.preco, 1149.9);
});

await teste("DOM produto Amazon: título e .a-offscreen", () => {
  const pagina = el("body", {}, "", [
    el("span", { id: "productTitle" }, "Livro Y"),
    el("div", { id: "corePrice_feature_div" }, "", [
      el("span", { class: "a-price" }, "", [
        el("span", { class: "a-offscreen" }, "R$ 59,90")
      ])
    ])
  ]);
  const produto = bookmarklet.detectarProduto(documento(pagina), "amazon-brasil");
  assert.equal(produto.nome, "Livro Y");
  assert.equal(produto.preco, 59.9);
});

await teste("DOM genérico: JSON-LD Product", () => {
  const pagina = el("body", {}, "", [
    el("script", { type: "application/ld+json" },
      JSON.stringify({ "@type": "Product", name: "Camiseta Z", offers: { price: "89.90" } }))
  ]);
  const produto = bookmarklet.detectarProduto(documento(pagina), "berzerk-oversized");
  assert.equal(produto.nome, "Camiseta Z");
  assert.equal(produto.preco, 89.9);
});

/* ---------- DOM simulado: carrinho com campo de cupom ---------- */
await teste("DOM carrinho genérico: acha campo, botão aplicar (nunca o de pagar) e total", async () => {
  const total = el("div", { class: "resumo" }, "Total R$ 200,00");
  const campo = el("input", { type: "text", placeholder: "Digite seu cupom" });
  const btnAplicar = el("button", {}, "Aplicar");
  const btnPagar = el("button", {}, "Finalizar compra");
  const pagina = el("body", {}, "", [
    el("form", {}, "", [campo, btnAplicar]),
    total,
    btnPagar
  ]);
  const doc = documento(pagina);
  // A loja "recalcula" o total conforme o código aplicado.
  btnAplicar.onClick = () => {
    const descontos = { BOM10: "Total R$ 180,00", MELHOR20: "Total R$ 160,00" };
    total.textContent = descontos[campo.value] || "Total R$ 200,00";
  };

  const campoAchado = bookmarklet.acharCampoCupom(doc, "kabum");
  assert.equal(campoAchado, campo);
  const botaoAchado = bookmarklet.acharBotaoAplicar(doc, "kabum", campoAchado);
  assert.equal(botaoAchado, btnAplicar);
  assert.equal(bookmarklet.lerTotalPagina(doc, "kabum"), 200);

  const r = await bookmarklet.executarTesteCupons({
    codigos: ["BOM10", "MELHOR20", "NAOEXISTE"],
    delayMs: 0,
    aplicar: async (codigo) => {
      campoAchado.value = codigo;
      botaoAchado.click();
    },
    lerTotal: async () => bookmarklet.lerTotalPagina(doc, "kabum")
  });
  assert.equal(r.melhor.codigo, "MELHOR20");
  assert.equal(r.melhor.economia, 40);
  assert.equal(campo.value, "MELHOR20"); // melhor ficou aplicado
  assert.equal(btnPagar.clicado, 0); // nunca compra
});

await teste("DOM carrinho Amazon: ppw-claimCode e grand-total-price", () => {
  const campo = el("input", { type: "text", name: "ppw-claimCode" });
  const botao = el("input", { type: "submit", name: "ppw-claimCodeApplyPressed", value: "Aplicar" });
  const pagina = el("body", {}, "", [
    el("form", {}, "", [campo, botao]),
    el("span", { class: "grand-total-price" }, "R$ 349,90")
  ]);
  const doc = documento(pagina);
  assert.equal(bookmarklet.acharCampoCupom(doc, "amazon-brasil"), campo);
  assert.equal(bookmarklet.acharBotaoAplicar(doc, "amazon-brasil", campo), botao);
  assert.equal(bookmarklet.lerTotalPagina(doc, "amazon-brasil"), 349.9);
});

await teste("DOM carrinho: \u201cAplicar cupom\u201d, aria-label e campo search com label", () => {
  const campo = el("input", { type: "search", id: "campo-codigo", placeholder: "Digite aqui" });
  const rotulo = el("label", { for: "campo-codigo" }, "Cupom de desconto");
  const btnAplicar = el("button", {}, "Aplicar cupom");
  const btnCarrinho = el("button", {}, "Adicionar ao carrinho");
  const btnPagar = el("button", {}, "Finalizar compra");
  const pagina = el("body", {}, "", [
    el("form", {}, "", [rotulo, campo, btnAplicar, btnCarrinho]),
    btnPagar
  ]);
  const doc = documento(pagina);
  assert.equal(bookmarklet.acharCampoCupom(doc, "kabum"), campo);
  assert.equal(bookmarklet.acharBotaoAplicar(doc, "kabum", campo), btnAplicar);

  const btnAria = el("button", { "aria-label": "Aplicar cupom" }, "");
  const pagina2 = el("body", {}, "", [
    el("form", {}, "", [el("input", { type: "text", placeholder: "Cupom" }), btnAria])
  ]);
  const doc2 = documento(pagina2);
  const campo2 = bookmarklet.acharCampoCupom(doc2, "kabum");
  assert.equal(bookmarklet.acharBotaoAplicar(doc2, "kabum", campo2), btnAria);
});

await teste("DOM carrinho: subtotal não é lido como total", () => {
  const pagina = el("body", {}, "", [
    el("div", { "data-testid": "total-subtotal" }, "Subtotal R$ 250,00"),
    el("div", { "data-testid": "total-geral" }, "Total R$ 200,00")
  ]);
  assert.equal(bookmarklet.lerTotalPagina(documento(pagina), "kabum"), 200);
});

await teste("afiliado ML não sobrescreve etiqueta de outra pessoa", () => {
  assert.equal(
    bookmarklet.montarUrlAfiliadoML(
      "https://produto.mercadolivre.com.br/MLB-1?matt_word=outra-pessoa&matt_tool=999"),
    null);
});

await teste("motor: parar antes de reaplicar o melhor não finge total final", async () => {
  let totalAtual = 200;
  const aplicados = [];
  const totais = { A: 150, B: 190 };
  const r = await bookmarklet.executarTesteCupons({
    codigos: ["A", "B", "C"], delayMs: 0,
    aplicar: async (c) => { aplicados.push(c); totalAtual = totais[c]; },
    lerTotal: async () => totalAtual,
    deveParar: () => aplicados.length >= 2
  });
  assert.equal(r.parado, true);
  assert.equal(r.melhor.codigo, "A");
  assert.equal(r.ultimoAplicado, "B");
  assert.equal(r.reaplicado, false);
  assert.equal(r.totalFinal, 190);
});

console.log(`\n${passaram} testes passaram${process.exitCode ? " (com falhas acima)" : ""}.`);

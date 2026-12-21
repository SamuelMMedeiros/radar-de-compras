/* Testes das setinhas dos trilhos da home (assets/js/trilhos.js):
   lógica pura de estado/destino/loop, matemática do peek (próximo card
   cortado na borda) e conferência estrutural de HTML/CSS/SW/versão.
   Rodar: node scripts/testar-trilhos.mjs */
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { estadoTrilho, destinoTrilho } = require("../assets/js/trilhos.js");

let passaram = 0;
function teste(nome, fn) {
  try {
    fn();
    passaram += 1;
    console.log("ok -", nome);
  } catch (e) {
    console.error("FALHOU -", nome, "\n ", e.message);
    process.exitCode = 1;
  }
}

/* ---------- estado: quando cada setinha aparece ---------- */

teste("tudo cabe: nenhuma setinha (sem rolagem)", () => {
  const e = estadoTrilho(0, 1000, 1088, 42);
  assert.equal(e.temRolagem, false);
  assert.equal(e.noFim, false);
});

teste("só o espaçador do fim transborda: continua sem setinha", () => {
  // Chips no desktop: itens cabem, o ::after de 42px é que passa.
  const e = estadoTrilho(0, 1117, 1088, 42);
  assert.equal(e.temRolagem, false);
});

teste("espaçador+gap transbordando com itens cabendo: sem setinha", () => {
  // Geometria real: ::after 41,6px + gap 13,6px = 55,2px (cards) e
  // 41,6 + 8 = 49,6px (chips); desconto no JS é 56/50 por trilho.
  assert.equal(estadoTrilho(0, 288 + 55, 288, 56).temRolagem, false);
  assert.equal(estadoTrilho(0, 288 + 50, 288, 50).temRolagem, false);
  // Conteúdo real passando do espaçador: aí sim tem rolagem.
  assert.equal(estadoTrilho(0, 288 + 55 + 20, 288, 56).temRolagem, true);
});

teste("início: esquerda some, direita aparece", () => {
  const e = estadoTrilho(0, 2000, 288, 42);
  assert.equal(e.temRolagem, true);
  assert.equal(e.noInicio, true);
  assert.equal(e.noFim, false);
});

teste("meio: as duas setinhas", () => {
  const e = estadoTrilho(500, 2000, 288, 42);
  assert.equal(e.noInicio, false);
  assert.equal(e.noFim, false);
});

teste("fim efetivo (último item visível, antes do espaçador): vira loop", () => {
  const maxEfetivo = 2000 - 288 - 42;
  const e = estadoTrilho(maxEfetivo, 2000, 288, 42);
  assert.equal(e.noFim, true);
  assert.equal(e.maximo, 2000 - 288);
});

/* ---------- destino: página, voltar e loop ---------- */

// Celular 320px: conteúdo 288px, card ~225px, passo ~239px.
const posCelular = [0, 211, 450, 689, 928, 1167, 1406, 1645];
teste("celular: setinha avança um card por toque", () => {
  const d = destinoTrilho(posCelular, 0, 288, 1700, 1, 1658);
  assert.equal(d.alvo, 211);
  assert.equal(d.loop, false);
});

teste("celular: voltar retorna um card e para no início", () => {
  assert.equal(destinoTrilho(posCelular, 450, 288, 1700, -1, 1658).alvo, 211);
  assert.equal(destinoTrilho(posCelular, 211, 288, 1700, -1, 1658).alvo, 0);
});

// Desktop: conteúdo 1088px, card ~317px, passo ~330px, 3 por página.
const posDesktop = [0, 302, 632, 962, 1292, 1622, 1952, 2282];
teste("desktop: setinha avança uma página de 3 cards", () => {
  const d = destinoTrilho(posDesktop, 0, 1088, 2400, 1, 2358);
  assert.equal(d.alvo, 962);
});

teste("perto do fim: destino trava no máximo, sem passar", () => {
  const d = destinoTrilho(posDesktop, 1952, 1088, 2400, 1, 2358);
  assert.equal(d.alvo, 2282);
  const d2 = destinoTrilho(posDesktop, 2282, 1088, 2400, 1, 2358);
  assert.equal(d2.alvo, 2400);
  assert.equal(d2.loop, false);
});

teste("no fim: setinha da direita volta ao início (loop)", () => {
  const d = destinoTrilho(posDesktop, 2358, 1088, 2400, 1, 2358);
  assert.deepEqual(d, { alvo: 0, loop: true });
});

teste("arrastou até o meio de um card: próxima encaixa no seguinte", () => {
  const d = destinoTrilho(posCelular, 320, 288, 1700, 1, 1658);
  assert.equal(d.alvo, 450);
});

teste("sem itens medidos: avança 85% da largura, com trava nas pontas", () => {
  assert.equal(destinoTrilho([], 0, 288, 1000, 1).alvo, 245);
  assert.equal(destinoTrilho([], 900, 288, 1000, 1).alvo, 1000);
  assert.equal(destinoTrilho([], 100, 288, 1000, -1).alvo, 0);
});

/* ---------- peek: próximo card cortado, nunca fechando exato ---------- */

function peek(conteudo, divisor, gap) {
  const card = (conteudo - gap) / divisor;
  const inteiros = Math.floor(divisor);
  const ocupado = inteiros * card + inteiros * gap;
  return { card, cortado: conteudo - ocupado };
}

teste("peek no celular (320px e 390px): corte visível e parcial", () => {
  for (const conteudo of [288, 358]) {
    const { card, cortado } = peek(conteudo, 1.22, 13.6);
    assert.ok(cortado > 24, `corte de ${cortado.toFixed(1)}px em ${conteudo}px`);
    assert.ok(cortado < card * 0.6, "não pode parecer um segundo card inteiro");
  }
});

teste("peek no tablet e no desktop: corte visível e parcial", () => {
  const tablet = peek(736, 2.35, 13.6);
  assert.ok(tablet.cortado > 40 && tablet.cortado < tablet.card * 0.6);
  const desktop = peek(1088, 3.35, 27.2);
  assert.ok(desktop.cortado > 40 && desktop.cortado < desktop.card * 0.6);
});

/* ---------- estrutura: HTML, CSS, SW e versão dos assets ---------- */

const raiz = new URL("..", import.meta.url);
const ler = (caminho) => readFileSync(new URL(caminho, raiz), "utf8");
const index = ler("index.html");
const css = ler("assets/css/styles.css");
const sw = ler("sw.js");
const app = ler("assets/js/app.js");

teste("home carrega trilhos.js versionado, depois do app.js", () => {
  const versaoCss = index.match(/styles\.css\?v=([a-z0-9]+)/)[1];
  const script = index.match(/assets\/js\/trilhos\.js\?v=([a-z0-9]+)" defer/);
  assert.ok(script, "script trilhos.js com defer na home");
  assert.equal(script[1], versaoCss);
  assert.ok(index.indexOf("app.js") < index.indexOf("trilhos.js"));
});

teste("versão dos assets é a mesma em HTML, app.js e service worker", () => {
  const versao = index.match(/styles\.css\?v=([a-z0-9]+)/)[1];
  for (const pagina of ["extensao.html", "privacidade.html", "termos.html"]) {
    assert.ok(ler(pagina).includes(`styles.css?v=${versao}`), pagina);
  }
  assert.ok(app.includes(`VERSAO_ASSETS = "${versao}"`));
  assert.ok(sw.includes(`ASSET_VERSION = '${versao}'`));
  assert.ok(sw.includes("/assets/js/trilhos.js?v=${ASSET_VERSION}"),
    "trilhos.js no precache do SW");
});

teste("barra de rolagem só some com JS (.com-setas), nos dois motores", () => {
  assert.ok(css.includes(".trilho-wrap.com-setas > .trilho"));
  assert.ok(css.includes("scrollbar-width: none"));
  assert.ok(css.includes("::-webkit-scrollbar"));
  // Sem JS a barra continua: regra base segue fina/visível.
  assert.ok(css.includes("scrollbar-width: thin"));
});

teste("snap suave sem prender e larguras com peek no CSS", () => {
  assert.ok(!css.includes("scroll-snap-type: x mandatory"));
  assert.ok(css.includes("calc((100% - 0.85rem) / 1.22)"));
  assert.ok(css.includes("calc((100% - 0.85rem) / 2.35)"));
  assert.ok(css.includes("calc((100% - 2 * 0.85rem) / 3.35)"));
});

teste("setinha: alvo de 44px, estado de loop e reduced-motion", () => {
  assert.ok(/\.trilho-seta \{[^}]*width: 44px; height: 44px/.test(css));
  assert.ok(css.includes(".trilho-seta.is-inicio"));
  assert.ok(css.includes(".trilho-seta[hidden] { display: none; }"));
  const js = ler("assets/js/trilhos.js");
  assert.ok(js.includes("prefers-reduced-motion: reduce"));
  assert.ok(js.includes("Voltar ao início dos destaques"));
  assert.ok(js.includes("espacadorPx: 50") && js.includes("espacadorPx: 56"),
    "desconto do espaçador inclui o gap, por trilho");
  assert.ok(css.includes("@media (hover: hover) and (pointer: fine)"),
    "hover preenchido não gruda no toque (não imita o estado loop)");
  assert.ok(js.includes("MutationObserver"));
  assert.ok(js.includes("ResizeObserver"));
});

console.log(`\n${passaram} teste(s) passaram.`);
if (process.exitCode) console.error("Houve falha(s) acima.");

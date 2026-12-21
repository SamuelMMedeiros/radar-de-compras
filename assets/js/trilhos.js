/* Radar de Compras — trilhos.js
   Setinhas nas extremidades dos trilhos horizontais da home (chips de
   categorias, Destaques do dia e Lojas em destaque), no lugar da barra
   de rolagem: a setinha mostra que ainda tem item para o lado, sem a
   pessoa precisar adivinhar. O próximo card também aparece cortado na
   borda (peek, larguras no styles.css).

   "Infinito" sem duplicar conteúdo: duplicar card focável quebraria
   teclado e leitor de tela (item repetido, foco em cópia escondida).
   Aqui, ao chegar no fim, a setinha da direita vira "Voltar ao início"
   (rótulo honesto, botão preenchido) e rola de volta ao começo. A da
   esquerda some no início. Se tudo cabe na tela (ex.: Lojas vira grade
   no desktop), nenhuma setinha aparece.

   A barra de rolagem só some quando este script roda (classe
   .com-setas no styles.css): sem JS, a barra continua lá e nada quebra.
   Rolagem por dedo, mouse e teclado (Tab pelos itens) segue normal. */
(function () {
  "use strict";

  var TOLERANCIA = 4; /* px: "no início"/"no fim" sem exigir o pixel exato */
  /* Respiro à esquerda do card encaixado, para a setinha não cobrir o
     conteúdo dele. Tem que casar com o scroll-padding-inline do CSS. */
  var RESPIRO_PX = 28;
  /* Espaçador no fim do trilho (::after de 2,6rem = 41,6px no CSS) para
     o último item parar antes da setinha. Ele não conta como conteúdo:
     se os itens cabem sem ele, nenhuma setinha aparece. O desconto é
     espaçador + gap do flex (o gap entra entre o último item e o
     ::after): 41,6 + 8 = ~50px nos chips, 41,6 + 13,6 = ~56px nos
     trilhos de cards — ver espacadorPx em cada config abaixo. Sem o
     gap, item que cabe com folga menor que ~9px ganhava setinha falsa
     e o "fim" só chegava ~13px depois do último item visível. */

  /* ---------- lógica pura (testável sem DOM) ---------- */

  function estadoTrilho(scrollLeft, scrollWidth, clientWidth, descontoFim) {
    var maximo = Math.max(0, scrollWidth - clientWidth);
    var maximoEfetivo = Math.max(0, maximo - (descontoFim || 0));
    return {
      maximo: maximo,
      maximoEfetivo: maximoEfetivo,
      temRolagem: maximoEfetivo > TOLERANCIA,
      noInicio: scrollLeft <= TOLERANCIA,
      noFim: maximoEfetivo > TOLERANCIA &&
        scrollLeft >= maximoEfetivo - TOLERANCIA
    };
  }

  /* posicoes: scrollLeft de encaixe de cada item (crescente, >= 0).
     Devolve { alvo, loop }: para onde rolar ao tocar na setinha.
     Avança uma "página" (quantos itens cabem inteiros na largura),
     no mínimo um item. No fim, a direita volta ao início (loop). */
  function destinoTrilho(posicoes, scrollLeft, clientWidth, maximo, direcao, limiteLoop) {
    var limite = typeof limiteLoop === "number" ? limiteLoop : maximo;
    if (direcao > 0 && limite > TOLERANCIA && scrollLeft >= limite - TOLERANCIA) {
      return { alvo: 0, loop: true };
    }
    if (!posicoes.length) {
      var pagina = Math.max(1, Math.round(clientWidth * 0.85));
      return {
        alvo: Math.min(maximo, Math.max(0, scrollLeft + direcao * pagina)),
        loop: false
      };
    }
    var passoMedio = posicoes.length > 1
      ? (posicoes[posicoes.length - 1] - posicoes[0]) / (posicoes.length - 1)
      : clientWidth;
    var porPagina = passoMedio > 0
      ? Math.max(1, Math.floor(clientWidth / passoMedio))
      : 1;
    var indice = -1;
    var i;
    if (direcao > 0) {
      for (i = 0; i < posicoes.length; i++) {
        if (posicoes[i] > scrollLeft + TOLERANCIA) { indice = i; break; }
      }
      if (indice === -1) return { alvo: maximo, loop: false };
      indice = Math.min(posicoes.length - 1, indice + porPagina - 1);
    } else {
      for (i = posicoes.length - 1; i >= 0; i--) {
        if (posicoes[i] < scrollLeft - TOLERANCIA) { indice = i; break; }
      }
      if (indice === -1) return { alvo: 0, loop: false };
      indice = Math.max(0, indice - (porPagina - 1));
    }
    return {
      alvo: Math.min(maximo, Math.max(0, posicoes[indice])),
      loop: false
    };
  }

  var api = { estadoTrilho: estadoTrilho, destinoTrilho: destinoTrilho };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.RadarTrilhos = api;
  if (typeof document === "undefined") return;

  /* ---------- DOM ---------- */

  var TRILHOS = [
    {
      id: "filtros-linha",
      espacadorPx: 50,
      voltar: "Voltar nas categorias",
      proximos: "Ver próximas categorias",
      inicio: "Voltar ao início das categorias"
    },
    {
      id: "trilho-destaques",
      espacadorPx: 56,
      voltar: "Voltar nos destaques",
      proximos: "Ver próximos destaques",
      inicio: "Voltar ao início dos destaques"
    },
    {
      id: "trilho-lojas",
      espacadorPx: 56,
      voltar: "Voltar nas lojas em destaque",
      proximos: "Ver próximas lojas em destaque",
      inicio: "Voltar ao início das lojas em destaque"
    }
  ];

  function criarSetinha(classe, caminhoSvg) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "trilho-seta " + classe;
    btn.hidden = true;
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      '<path d="' + caminhoSvg + '" fill="none" stroke="currentColor" ' +
      'stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"></path></svg>';
    return btn;
  }

  function posicoesDosItens(trilho) {
    var posicoes = [];
    for (var i = 0; i < trilho.children.length; i++) {
      var item = trilho.children[i];
      if (!item.offsetWidth) continue;
      var alvo = item.offsetLeft - trilho.offsetLeft - RESPIRO_PX;
      posicoes.push(Math.max(0, alvo));
    }
    return posicoes;
  }

  function montar(config) {
    var trilho = document.getElementById(config.id);
    if (!trilho || !trilho.parentNode) return;
    if (trilho.parentNode.classList.contains("trilho-wrap")) return;

    var wrap = document.createElement("div");
    wrap.className = "trilho-wrap com-setas";
    wrap.tabIndex = -1; /* só para resgatar o foco se as setinhas sumirem */
    trilho.parentNode.insertBefore(wrap, trilho);
    wrap.appendChild(trilho);

    var anterior = criarSetinha("trilho-seta-anterior", "M14.5 5.5 8 12l6.5 6.5");
    var proxima = criarSetinha("trilho-seta-proxima", "M9.5 5.5 16 12l-6.5 6.5");
    anterior.setAttribute("aria-controls", config.id);
    proxima.setAttribute("aria-controls", config.id);
    anterior.setAttribute("aria-label", config.voltar);
    anterior.title = config.voltar;
    proxima.setAttribute("aria-label", config.proximos);
    proxima.title = config.proximos;
    /* Ordem no DOM = ordem do Tab: voltar, itens do trilho, próximos.
       O posicionamento visual é absoluto (styles.css). */
    wrap.insertBefore(anterior, trilho);
    wrap.appendChild(proxima);

    var agendado = false;
    function atualizar() {
      agendado = false;
      var estado = estadoTrilho(
        trilho.scrollLeft, trilho.scrollWidth, trilho.clientWidth,
        config.espacadorPx);
      var mostrarAnterior = estado.temRolagem && !estado.noInicio;
      var mostrarProxima = estado.temRolagem;
      /* Se a setinha focada vai sumir, o foco vai para a outra (ou para
         o trilho), nunca cai no corpo da página sem aviso. */
      var focada = document.activeElement;
      if ((focada === anterior && !mostrarAnterior) ||
          (focada === proxima && !mostrarProxima)) {
        if (focada === anterior && mostrarProxima) proxima.focus();
        else if (focada === proxima && mostrarAnterior) anterior.focus();
        else wrap.focus();
      }
      anterior.hidden = !mostrarAnterior;
      proxima.hidden = !mostrarProxima;
      /* No fim, a da direita volta ao início: rótulo honesto e visual
         preenchido (.is-inicio), para não fingir que tem item novo. */
      var rotuloProxima = estado.noFim ? config.inicio : config.proximos;
      proxima.setAttribute("aria-label", rotuloProxima);
      proxima.title = rotuloProxima;
      proxima.classList.toggle("is-inicio", estado.noFim);
      wrap.classList.toggle("tem-anterior", mostrarAnterior);
      wrap.classList.toggle("tem-proximo", mostrarProxima && !estado.noFim);
    }
    function agendar() {
      if (agendado) return;
      agendado = true;
      window.requestAnimationFrame(atualizar);
    }

    function rolar(direcao) {
      var estado = estadoTrilho(
        trilho.scrollLeft, trilho.scrollWidth, trilho.clientWidth,
        config.espacadorPx);
      var destino = destinoTrilho(
        posicoesDosItens(trilho), trilho.scrollLeft,
        trilho.clientWidth, estado.maximo, direcao, estado.maximoEfetivo);
      var reduzirMovimento = window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      trilho.scrollTo({
        left: destino.alvo,
        behavior: reduzirMovimento ? "auto" : "smooth"
      });
      /* Sem rolagem animada o evento scroll já dispara; com animação,
         ele dispara durante o caminho. Agendar também cobre o caso de
         o destino ser igual à posição atual (sem evento). */
      agendar();
    }

    anterior.addEventListener("click", function () { rolar(-1); });
    proxima.addEventListener("click", function () { rolar(1); });
    trilho.addEventListener("scroll", agendar, { passive: true });
    window.addEventListener("resize", agendar);
    window.addEventListener("orientationchange", agendar);
    if (typeof ResizeObserver !== "undefined") {
      new ResizeObserver(agendar).observe(trilho);
    }
    /* Cards/chips são renderizados de novo pelo app.js (innerHTML):
       conteúdo novo = estados das setinhas recalculados. */
    if (typeof MutationObserver !== "undefined") {
      new MutationObserver(agendar).observe(trilho, { childList: true });
    }
    atualizar();
  }

  function iniciar() { TRILHOS.forEach(montar); }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", iniciar);
  } else {
    iniciar();
  }
})();

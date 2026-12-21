/* Radar de Compras — botão flutuante do site.
   Atalhos simples: ofertas e cupons, buscar loja, suas lojas e
   monitorar preço (opcional). Nada técnico, nada para instalar. */
(function () {
  "use strict";
  if (document.getElementById("radar-flutuante")) return;

  var naHome = !!document.getElementById("form-busca-loja");
  var prefixo = naHome ? "" : "index.html";

  var raiz = document.createElement("div");
  raiz.id = "radar-flutuante";
  raiz.className = "flutuante";

  var painel = document.createElement("nav");
  painel.className = "flutuante-painel";
  painel.id = "radar-flutuante-painel";
  painel.setAttribute("aria-label", "Atalhos rápidos do Radar");
  painel.hidden = true;

  var itens = [
    { rotulo: "Ofertas e cupons", href: prefixo + "#feed" },
    { rotulo: "Buscar uma loja", href: prefixo + "#buscar" },
    { rotulo: "Suas lojas", href: prefixo + "#suas-lojas" },
    { rotulo: "Monitorar preço (opcional)", href: prefixo + "#monitorar-preco", acao: "colar-link" }
  ];
  itens.forEach(function (item) {
    var a = document.createElement("a");
    a.className = "flutuante-item";
    a.href = item.href;
    a.textContent = item.rotulo;
    if (item.acao) a.setAttribute("data-flutuante-acao", item.acao);
    painel.appendChild(a);
  });

  var botao = document.createElement("button");
  botao.type = "button";
  botao.className = "flutuante-botao";
  botao.setAttribute("aria-expanded", "false");
  botao.setAttribute("aria-controls", "radar-flutuante-painel");
  botao.setAttribute("aria-label", "Abrir atalhos rápidos do Radar");
  botao.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<circle cx="12" cy="13" r="8" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.55"></circle>' +
    '<circle cx="12" cy="13" r="4.5" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.85"></circle>' +
    '<path d="M12 13 18 7" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round"></path>' +
    '<circle cx="12" cy="13" r="1.8" fill="currentColor"></circle></svg>' +
    "<span>Radar</span>";

  function fechar(devolverFoco) {
    var focoDentro = painel.contains(document.activeElement);
    painel.hidden = true;
    botao.setAttribute("aria-expanded", "false");
    botao.setAttribute("aria-label", "Abrir atalhos rápidos do Radar");
    /* Esconder o painel com o foco num item jogaria o foco para o corpo
       da página: devolve ao botão que abriu. */
    if (devolverFoco || focoDentro) botao.focus();
  }
  function alternar(viaTeclado) {
    var abrir = painel.hidden;
    painel.hidden = !abrir;
    botao.setAttribute("aria-expanded", abrir ? "true" : "false");
    botao.setAttribute("aria-label", abrir
      ? "Fechar atalhos rápidos do Radar" : "Abrir atalhos rápidos do Radar");
    /* Abrindo pelo teclado, o próximo passo natural é o 1º atalho —
       e ele já vem logo depois do botão na ordem de Tab. */
    if (abrir && viaTeclado) {
      var primeiro = painel.querySelector(".flutuante-item");
      if (primeiro) primeiro.focus();
    }
  }
  botao.addEventListener("click", function (e) {
    e.stopPropagation();
    /* Clique de teclado (Enter/Espaço) chega com detail === 0. */
    alternar(e.detail === 0);
  });
  painel.addEventListener("click", function (e) {
    var alvo = e.target.closest("[data-flutuante-acao='colar-link']");
    var link = e.target.closest("a.flutuante-item");
    fechar(false);
    /* Âncora na mesma página: rola e foca o título da seção, em vez de
       deixar o foco no item que acabou de sumir. Link para outra página
       segue o caminho normal do navegador. */
    if (link && !alvo) {
      var href = link.getAttribute("href") || "";
      if (href.charAt(0) === "#") {
        var secao = document.getElementById(href.slice(1));
        if (secao) {
          e.preventDefault();
          var reduzido2 = window.matchMedia &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          secao.scrollIntoView({ behavior: reduzido2 ? "auto" : "smooth", block: "start" });
          try { window.history.pushState(null, "", href); } catch (err) { /* sem histórico */ }
          var titulo = secao.querySelector("h1, h2");
          if (titulo) {
            if (!titulo.hasAttribute("tabindex")) titulo.setAttribute("tabindex", "-1");
            window.setTimeout(function () { titulo.focus({ preventScroll: true }); },
              reduzido2 ? 60 : 480);
          }
        }
      }
    }
    if (alvo && naHome) {
      var campo = document.getElementById("link-produto");
      if (campo) {
        e.preventDefault();
        var reduzido = window.matchMedia &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        campo.scrollIntoView({ behavior: reduzido ? "auto" : "smooth", block: "center" });
        window.setTimeout(function () { campo.focus(); }, 350);
      }
    }
  });
  document.addEventListener("click", function (e) {
    if (!painel.hidden && !raiz.contains(e.target)) fechar(false);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !painel.hidden) fechar(true);
  });

  /* Botão ANTES do painel no DOM: a ordem de Tab segue a ordem visual
     (botão -> atalhos). O painel aparece acima pelo CSS (column-reverse). */
  raiz.appendChild(botao);
  raiz.appendChild(painel);
  document.body.appendChild(raiz);
})();

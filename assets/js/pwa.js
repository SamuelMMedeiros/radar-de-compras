/* Radar de Compras — PWA: service worker, botão de instalação e
   recebimento de link compartilhado (share target: só pré-preenche o
   campo e pede o toque em "Acompanhar preço", nunca extrai sozinho).
   Carregado com defer DEPOIS do app.js no index.
   Nas páginas de texto (privacidade/termos) só registra o service
   worker: sem form e sem botão de instalação, o resto não faz nada. */
(function () {
  "use strict";

  /* ---------- service worker ---------- */
  function registrarServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    try {
      navigator.serviceWorker.register("/sw.js", { scope: "/" })
        .catch(function () { /* sem SW o site continua funcionando */ });
    } catch (e) { /* idem: nunca quebrar a página por causa do SW */ }
  }
  if (document.readyState === "complete") {
    registrarServiceWorker();
  } else {
    window.addEventListener("load", registrarServiceWorker, { once: true });
  }

  /* ---------- botão de instalação ---------- */
  var CHAVE_DISPENSA = "radar-instalar-dispensado";
  var installRow = document.getElementById("install-row");
  var installBtn = document.getElementById("install-app");
  var dismissBtn = document.getElementById("install-dismiss");
  var promptGuardado = null;

  function jaInstalado() {
    return (window.matchMedia &&
      window.matchMedia("(display-mode: standalone)").matches) ||
      navigator.standalone === true;
  }
  function dispensadoNestaSessao() {
    try { return window.sessionStorage.getItem(CHAVE_DISPENSA) === "1"; }
    catch (e) { return false; }
  }
  function guardarDispensa() {
    try { window.sessionStorage.setItem(CHAVE_DISPENSA, "1"); }
    catch (e) { /* sem storage, só esconde agora */ }
  }
  function esconderBotao() {
    if (installRow) installRow.hidden = true;
  }
  function mostrarBotaoSePuder() {
    if (!installRow || !promptGuardado) return;
    if (jaInstalado() || dispensadoNestaSessao()) { esconderBotao(); return; }
    installRow.hidden = false;
  }

  /* Só aparece se o navegador oferecer a instalação (beforeinstallprompt).
     Onde não há esse evento (ex.: iOS), o botão simplesmente não aparece:
     nada de prometer instalação que a página não pode disparar. */
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    promptGuardado = e;
    mostrarBotaoSePuder();
  });
  window.addEventListener("appinstalled", function () {
    promptGuardado = null;
    esconderBotao();
  });

  if (installBtn) {
    installBtn.addEventListener("click", function () {
      if (!promptGuardado) { esconderBotao(); return; }
      var evento = promptGuardado;
      promptGuardado = null; /* o evento só pode ser usado uma vez */
      installBtn.setAttribute("aria-disabled", "true");
      function encerrar(escolha) {
        installBtn.removeAttribute("aria-disabled");
        /* Aceitou: some (e o appinstalled confirma). Recusou no diálogo
           do navegador: some também e não insiste nesta sessão. */
        if (!escolha || escolha.outcome !== "accepted") guardarDispensa();
        esconderBotao();
        /* A linha some com o foco no botão: devolve ao título da página. */
        var titulo = document.getElementById("titulo-pagina");
        if (titulo) titulo.focus({ preventScroll: true });
      }
      try {
        var resultado = evento.prompt();
        var escolha = evento.userChoice;
        if (resultado && typeof resultado.catch === "function") {
          resultado.catch(function () { /* userChoice abaixo decide */ });
        }
        if (escolha && typeof escolha.then === "function") {
          escolha.then(encerrar, function () { encerrar(null); });
        } else {
          encerrar(null);
        }
      } catch (e) {
        encerrar(null);
      }
    });
  }
  if (dismissBtn) {
    dismissBtn.addEventListener("click", function () {
      guardarDispensa();
      esconderBotao();
      var titulo = document.getElementById("titulo-pagina");
      if (titulo) titulo.focus({ preventScroll: true });
    });
  }
  if (jaInstalado()) esconderBotao();

  /* ---------- compartilhar o Radar (origem marcada no link) ---------- */
  var compartilharBtn = document.getElementById("compartilhar-radar");
  if (compartilharBtn) {
    compartilharBtn.addEventListener("click", function () {
      var url = window.location.origin + window.location.pathname +
        "?utm_source=compartilhar&utm_medium=share";
      var dados = {
        title: "Radar de Compras",
        text: "Cupons e ofertas com condição e validade, para copiar com um toque e conferir o desconto antes de pagar:",
        url: url
      };
      function copiado() {
        var original = compartilharBtn.textContent;
        compartilharBtn.textContent = "Link copiado — é só colar e enviar";
        window.setTimeout(function () { compartilharBtn.textContent = original; }, 3200);
      }
      if (navigator.share) {
        navigator.share(dados).catch(function () { /* pessoa desistiu: nada a fazer */ });
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(dados.text + " " + url).then(copiado, function () {});
      }
    });
  }

  /* ---------- share target (só no index) ---------- */
  /* Remove pontuação final grudada pelo texto ao redor do link
     (ex.: "olha isso: https://loja.com/produto)."). Parêntese/colchete
     que fecha um que abriu dentro da própria URL é preservado. */
  function limparPontuacaoFinal(url) {
    var limpa = url;
    while (limpa.length > 0) {
      var ultimo = limpa.charAt(limpa.length - 1);
      if (".,;:!?…\"'»".indexOf(ultimo) >= 0) {
        limpa = limpa.slice(0, -1);
        continue;
      }
      var abertura = { ")": "(", "]": "[", "}": "{" }[ultimo];
      if (abertura) {
        var aberturas = limpa.split(abertura).length - 1;
        var fechamentos = limpa.split(ultimo).length - 1;
        if (fechamentos > aberturas) {
          limpa = limpa.slice(0, -1);
          continue;
        }
      }
      break;
    }
    return limpa;
  }

  function primeiraUrlValida(valor) {
    if (!valor) return null;
    var candidatos = String(valor).match(/https?:\/\/[^\s<>"']+/gi) || [];
    for (var i = 0; i < candidatos.length; i += 1) {
      var candidata = limparPontuacaoFinal(candidatos[i]);
      try {
        var u = new URL(candidata);
        if ((u.protocol === "http:" || u.protocol === "https:") &&
            u.hostname.indexOf(".") >= 0) {
          return candidata;
        }
      } catch (e) { /* tenta a próxima candidata */ }
    }
    return null;
  }

  function limparParametrosDeShare(params) {
    params.delete("title");
    params.delete("text");
    params.delete("url");
    var busca = params.toString();
    var novoEndereco = window.location.pathname +
      (busca ? "?" + busca : "") + window.location.hash;
    try {
      window.history.replaceState(null, "", novoEndereco);
    } catch (e) { /* se não der para limpar, o resto continua */ }
  }

  var shareTratado = false;
  function tratarShare() {
    if (shareTratado) return;
    shareTratado = true;

    var form = document.getElementById("form-link");
    var campo = document.getElementById("link-produto");
    if (!form || !campo) return; /* páginas de texto: nada a fazer */

    var params = new URLSearchParams(window.location.search);
    if (!params.has("title") && !params.has("text") && !params.has("url")) {
      return; /* visita normal: comportamento atual intacto */
    }

    /* Prioridade: url, depois text, depois title. Anúncio compartilhado
       costuma vir em text, com texto ao redor do endereço. */
    var compartilhada = primeiraUrlValida(params.get("url")) ||
      primeiraUrlValida(params.get("text")) ||
      primeiraUrlValida(params.get("title"));

    limparParametrosDeShare(params);

    if (!compartilhada) {
      var feedback = document.getElementById("feedback-link");
      if (feedback) {
        feedback.textContent =
          "O link compartilhado não veio com um endereço válido — cole o link do produto aqui.";
        feedback.classList.add("is-error");
      }
      return;
    }

    campo.value = compartilhada;
    /* Só pré-preenche: nada é enviado à função de extração sem a pessoa
       conferir o link e tocar em "Acompanhar preço". Link compartilhado
       pode ser de post/anúncio ou trazer dado que ela não quer mandar. */
    var feedback2 = document.getElementById("feedback-link");
    if (feedback2) {
      feedback2.textContent =
        "Link compartilhado recebido e já colocado no campo. Confira se é o produto certo e toque em “Acompanhar preço” para a gente ler a página.";
      feedback2.classList.remove("is-error");
    }
    var secao = document.getElementById("monitorar-preco");
    var reduzido = window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (secao) secao.scrollIntoView({ behavior: reduzido ? "auto" : "smooth", block: "start" });
    var botaoAcompanhar = document.getElementById("achar-cupons");
    window.setTimeout(function () {
      if (botaoAcompanhar) botaoAcompanhar.focus({ preventScroll: true });
    }, reduzido ? 60 : 480);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", tratarShare, { once: true });
  } else {
    tratarShare();
  }

  /* Páginas de texto (sem app.js): âncora na mesma página rola e foca o
     destino — o "Pular para o conteúdo" precisa pousar no <main>. */
  if (!document.getElementById("form-busca-loja")) {
    document.querySelectorAll('a[href^="#"]').forEach(function (link) {
      link.addEventListener("click", function (e) {
        var id = (link.getAttribute("href") || "").slice(1);
        var destino = id ? document.getElementById(id) : null;
        if (!destino) return;
        e.preventDefault();
        var reduzido = window.matchMedia &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        destino.scrollIntoView({ behavior: reduzido ? "auto" : "smooth", block: "start" });
        try { window.history.pushState(null, "", "#" + id); } catch (err) { /* sem histórico */ }
        var titulo = destino.querySelector ? destino.querySelector("h1, h2") : null;
        var alvo = titulo || destino;
        if (!alvo.hasAttribute("tabindex")) alvo.setAttribute("tabindex", "-1");
        window.setTimeout(function () { alvo.focus({ preventScroll: true }); },
          reduzido ? 60 : 480);
      });
    });
  }
})();

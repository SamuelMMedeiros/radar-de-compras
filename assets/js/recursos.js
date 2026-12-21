/* Radar de Compras — página "Testar cupons pra você" (extensao.html):
   monta o pedido em texto pronto para copiar, com os cupons da loja
   escolhida vindos da base pública do Radar. Nada para instalar. */
(function () {
  "use strict";

  /* ---------- pedido assistido ---------- */
  var seletorLoja = document.getElementById("pedido-loja");
  var campoProduto = document.getElementById("pedido-produto");
  var campoLink = document.getElementById("pedido-link");
  var areaPedido = document.getElementById("pedido-texto");
  var btnCopiarPedido = document.getElementById("pedido-copiar");
  var avisoPedido = document.getElementById("pedido-aviso");
  if (!seletorLoja || !areaPedido || !window.RadarRecursos) return;

  var lojas = [];
  var FONTES = ["data/meus-sites.json", "data/marketplaces.json", "data/anunciantes-instagram.json"];

  function cuponsDaLoja(loja) {
    var hoje = new Date().toISOString().slice(0, 10);
    return (loja.cupons || []).filter(function (c) {
      return c.codigo && c.status !== "expirado" &&
        !(c.validade && String(c.validade).slice(0, 10) < hoje);
    }).sort(function (a, b) {
      return (a.status === "confirmado" ? 0 : 1) - (b.status === "confirmado" ? 0 : 1);
    }).map(function (c) {
      var validade = null;
      if (c.validade) {
        var p = String(c.validade).slice(0, 10).split("-");
        if (p.length === 3) validade = p[2] + "/" + p[1] + "/" + p[0];
      }
      return {
        codigo: c.codigo, status: c.status, desconto: c.desconto,
        condicoes: c.condicoes, validade: validade
      };
    });
  }

  function atualizarPedido() {
    var loja = lojas.filter(function (l) { return l.id === seletorLoja.value; })[0] || null;
    areaPedido.value = window.RadarRecursos.montarPedidoAssistido({
      produtoNome: campoProduto ? campoProduto.value.trim() : "",
      lojaNome: loja ? loja.nome : "",
      urlProduto: campoLink ? campoLink.value.trim() : "",
      cupons: loja ? cuponsDaLoja(loja) : []
    });
  }

  Promise.allSettled(FONTES.map(function (url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(url);
      return r.json();
    });
  })).then(function (resultados) {
    resultados.forEach(function (resultado) {
      if (resultado.status === "fulfilled" && resultado.value &&
          Array.isArray(resultado.value.lojas)) {
        lojas = lojas.concat(resultado.value.lojas);
      }
    });
    lojas.sort(function (a, b) { return String(a.nome).localeCompare(String(b.nome), "pt-BR"); });
    seletorLoja.innerHTML = "";
    var vazia = document.createElement("option");
    vazia.value = "";
    vazia.textContent = lojas.length ? "Escolha a loja…" : "Não consegui carregar as lojas";
    seletorLoja.appendChild(vazia);
    lojas.forEach(function (loja) {
      var opcao = document.createElement("option");
      opcao.value = loja.id;
      opcao.textContent = loja.nome;
      seletorLoja.appendChild(opcao);
    });
    if (avisoPedido && !lojas.length) {
      avisoPedido.textContent = "Não consegui carregar a base de cupons agora; " +
        "o pedido sai sem a lista de cupons. Tente recarregar a página.";
    }
    atualizarPedido();
  });

  [seletorLoja, campoProduto, campoLink].forEach(function (campo) {
    if (campo) campo.addEventListener("input", atualizarPedido);
    if (campo) campo.addEventListener("change", atualizarPedido);
  });
  /* Cópia do pedido: clipboard quando houver; senão, seleciona a própria
     área do pedido (ou uma temporária) e usa o comando antigo. O feedback
     vai no aviso da página e no rótulo do botão, sem tirar o foco dele. */
  function copiar(textoCopiar, botao, mensagemSucesso, area) {
    var rotuloOriginal = botao ? botao.textContent : "";
    function avisar(mensagem, erro) {
      if (avisoPedido) {
        avisoPedido.textContent = mensagem;
        avisoPedido.classList.toggle("is-error", !!erro);
      }
      if (botao && !erro) {
        botao.textContent = mensagemSucesso;
        window.setTimeout(function () { botao.textContent = rotuloOriginal; }, 2200);
      }
    }
    function sucesso() { avisar(mensagemSucesso + ". Cole na conversa com quem vai testar pra você.", false); }
    function falha() {
      avisar("Não consegui copiar automaticamente. Toque no texto do pedido, selecione tudo e copie manualmente.", true);
      if (area) { area.focus(); area.select(); }
    }
    function fallback() {
      try {
        var alvo = area;
        if (!alvo) {
          alvo = document.createElement("textarea");
          alvo.value = textoCopiar;
          alvo.setAttribute("readonly", "");
          alvo.style.position = "fixed";
          alvo.style.opacity = "0";
          document.body.appendChild(alvo);
        }
        alvo.select();
        var ok = document.execCommand("copy");
        if (alvo !== area) document.body.removeChild(alvo);
        if (ok) sucesso(); else falha();
      } catch (e) { falha(); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(textoCopiar).then(sucesso, fallback);
    } else {
      fallback();
    }
  }
  if (btnCopiarPedido) {
    btnCopiarPedido.addEventListener("click", function () {
      copiar(areaPedido.value, btnCopiarPedido, "Pedido copiado", areaPedido);
    });
  }
  /* Enter num campo do pedido não pode recarregar a página e perder
     o que a pessoa montou: o pedido é só para copiar. */
  var formPedido = document.getElementById("form-pedido");
  if (formPedido) {
    formPedido.addEventListener("submit", function (e) { e.preventDefault(); });
  }
  atualizarPedido();
})();

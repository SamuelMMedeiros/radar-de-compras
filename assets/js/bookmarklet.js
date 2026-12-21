/* Radar de Compras — bookmarklet testador de cupons.
   Roda NA página da loja, só quando a pessoa clica no favorito que ela
   mesma salvou. Identifica a loja pelo domínio, busca os cupons na base
   pública do Radar e, só após clique explícito no botão do painel, tenta
   os códigos um a um no campo de cupom do carrinho dela.
   Nunca compra, nunca mexe em pagamento, nunca envia dado pessoal:
   a única rede é ler os JSONs públicos de cupons do Radar.
   Arquivo autossuficiente (sem dependências). As funções puras são
   exportadas para teste em Node pela guarda no fim. */
(function (global) {
  "use strict";

  var SITE_BASE = "https://radar-de-compras.netlify.app";
  var FONTES = [
    SITE_BASE + "/data/meus-sites.json",
    SITE_BASE + "/data/marketplaces.json",
    SITE_BASE + "/data/anunciantes-instagram.json"
  ];

  /* Diretório mínimo das 19 lojas da base (id + domínios). O casamento
     final com os cupons é pelo id nos JSONs públicos. */
  var LOJAS = [
    { id: "berzerk-oversized", nome: "Berzerk Oversized", dominios: ["berzerk.com.br"] },
    { id: "alpha-co", nome: "Alpha Co", dominios: ["usealphaco.com.br"] },
    { id: "black-dragon-esporte", nome: "Black Dragon Esporte", dominios: ["blackdragonesporte.com.br"] },
    { id: "mercado-livre", nome: "Mercado Livre", dominios: ["mercadolivre.com.br"] },
    { id: "shopee", nome: "Shopee", dominios: ["shopee.com.br"] },
    { id: "amazon-brasil", nome: "Amazon Brasil", dominios: ["amazon.com.br"] },
    { id: "magalu", nome: "Magalu", dominios: ["magazineluiza.com.br"] },
    { id: "americanas", nome: "Americanas", dominios: ["americanas.com.br"] },
    { id: "casas-bahia", nome: "Casas Bahia", dominios: ["casasbahia.com.br"] },
    { id: "aliexpress", nome: "AliExpress", dominios: ["pt.aliexpress.com", "www.aliexpress.com"] },
    { id: "kabum", nome: "KaBuM!", dominios: ["kabum.com.br"] },
    { id: "pichau", nome: "Pichau", dominios: ["pichau.com.br"] },
    { id: "terabyte", nome: "Terabyte", dominios: ["terabyteshop.com.br"] },
    { id: "samsung-brasil", nome: "Samsung Brasil", dominios: ["samsung.com"], caminho: "/br" },
    { id: "shein-brasil", nome: "SHEIN Brasil", dominios: ["br.shein.com"] },
    { id: "insider-store", nome: "Insider Store", dominios: ["insiderstore.com.br"] },
    { id: "lojas-renner", nome: "Lojas Renner", dominios: ["lojasrenner.com.br"] },
    { id: "reserva", nome: "Reserva", dominios: ["usereserva.com"] },
    { id: "nike-brasil", nome: "Nike Brasil", dominios: ["nike.com.br"] }
  ];

  function lojaPorHost(hostname, pathname) {
    if (!hostname) return null;
    var host = String(hostname).toLowerCase().replace(/\.$/, "");
    var caminho = pathname || "/";
    for (var i = 0; i < LOJAS.length; i++) {
      var loja = LOJAS[i];
      for (var j = 0; j < loja.dominios.length; j++) {
        var d = loja.dominios[j];
        if (host === d || host.endsWith("." + d)) {
          if (loja.caminho && caminho !== loja.caminho &&
              caminho.indexOf(loja.caminho + "/") !== 0) return null;
          return loja;
        }
      }
    }
    return null;
  }

  /* Parse de preço pt-BR: "R$ 1.299,90", "1.299", "1299.90", "R$ 89". */
  function parsePrecoBR(entrada) {
    if (entrada === null || entrada === undefined) return null;
    if (typeof entrada === "number") return isFinite(entrada) && entrada > 0 ? entrada : null;
    var texto = String(entrada).replace(/\u00a0/g, " ").trim();
    if (!texto) return null;
    var bruto = null;
    var comSimbolo = texto.match(/R\$\s*([\d.,]+)/);
    if (comSimbolo) bruto = comSimbolo[1];
    else {
      var solto = texto.match(/([\d][\d.,]*)/);
      if (solto) bruto = solto[1];
    }
    if (!bruto) return null;
    bruto = bruto.replace(/[.,]+$/, "");
    var valor;
    if (bruto.indexOf(",") !== -1) {
      valor = parseFloat(bruto.replace(/\./g, "").replace(",", "."));
    } else if (bruto.indexOf(".") !== -1) {
      var partes = bruto.split(".");
      if (partes.length > 2 || partes[partes.length - 1].length === 3) {
        valor = parseFloat(bruto.replace(/\./g, ""));
      } else {
        valor = parseFloat(bruto);
      }
    } else {
      valor = parseFloat(bruto);
    }
    return isFinite(valor) && valor > 0 ? Math.round(valor * 100) / 100 : null;
  }

  function formatarBRL(valor) {
    if (valor === null || valor === undefined || !isFinite(valor)) return "—";
    try {
      return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    } catch (e) {
      return "R$ " + valor.toFixed(2).replace(".", ",");
    }
  }

  /* Cupons testáveis: com código, não expirados, sem repetição;
     confirmados primeiro. */
  function ordenarCuponsParaTeste(cupons, hojeISO) {
    var hoje = hojeISO || new Date().toISOString().slice(0, 10);
    var vistos = {};
    var lista = (cupons || []).filter(function (c) {
      if (!c || !c.codigo) return false;
      var codigo = String(c.codigo).trim().toUpperCase();
      if (!codigo || vistos[codigo]) return false;
      if (c.status === "expirado") return false;
      if (c.validade && String(c.validade).slice(0, 10) < hoje) return false;
      vistos[codigo] = true;
      return true;
    });
    lista.sort(function (a, b) {
      return (a.status === "confirmado" ? 0 : 1) - (b.status === "confirmado" ? 0 : 1);
    });
    return lista;
  }

  function selecionarMelhorCupom(resultados, totalInicial) {
    if (totalInicial === null || !isFinite(totalInicial)) return null;
    var melhor = null;
    (resultados || []).forEach(function (r) {
      if (!r || r.total === null || !isFinite(r.total)) return;
      if (r.total < totalInicial - 0.005 && (!melhor || r.total < melhor.total - 0.005)) {
        melhor = {
          codigo: r.codigo, total: r.total,
          economia: Math.round((totalInicial - r.total) * 100) / 100
        };
      }
    });
    return melhor;
  }

  /* Motor com IO injetado (testável em Node com mocks).
     aplicar(codigo), lerTotal(), aguardar(ms), deveParar(), aoProgresso().
     Só aplica códigos e lê o total; reaplica o melhor no fim. */
  async function executarTesteCupons(opcoes) {
    var codigos = (opcoes.codigos || []).slice(0, opcoes.limite || 12);
    var delayMs = opcoes.delayMs === undefined ? 1800 : opcoes.delayMs;
    var aguardar = opcoes.aguardar || function (ms) {
      return new Promise(function (r) { setTimeout(r, ms); });
    };
    var deveParar = opcoes.deveParar || function () { return false; };
    var aoProgresso = opcoes.aoProgresso || function () {};

    var totalInicial = await opcoes.lerTotal();
    if (totalInicial === null || !isFinite(totalInicial)) {
      return { ok: false, motivo: "Não consegui ler o total do carrinho, então não testei nenhum cupom.", resultados: [] };
    }
    aoProgresso({ tipo: "inicio", totalInicial: totalInicial, total: codigos.length });

    var resultados = [];
    var ultimoAplicado = null;
    var parado = false;
    for (var i = 0; i < codigos.length; i++) {
      if (deveParar()) { parado = true; break; }
      var codigo = codigos[i];
      aoProgresso({ tipo: "tentando", codigo: codigo, indice: i, total: codigos.length });
      try {
        await opcoes.aplicar(codigo);
      } catch (e) {
        var msg = String((e && e.message) || e);
        aoProgresso({ tipo: "erro", codigo: codigo, mensagem: msg });
        return { ok: false, motivo: "Parei ao aplicar " + codigo + ": " + msg, resultados: resultados, totalInicial: totalInicial, ultimoAplicado: ultimoAplicado };
      }
      ultimoAplicado = codigo;
      await aguardar(delayMs);
      var total = await opcoes.lerTotal();
      resultados.push({ codigo: codigo, total: total });
      aoProgresso({ tipo: "resultado", codigo: codigo, total: total, indice: i });
    }

    var melhor = selecionarMelhorCupom(resultados, totalInicial);
    var totalFinal = resultados.length ? resultados[resultados.length - 1].total : totalInicial;
    var reaplicado = false;
    if (melhor && ultimoAplicado !== melhor.codigo && !deveParar()) {
      try {
        await opcoes.aplicar(melhor.codigo);
        ultimoAplicado = melhor.codigo;
        reaplicado = true;
        await aguardar(delayMs);
        var conferido = await opcoes.lerTotal();
        if (conferido !== null && isFinite(conferido)) totalFinal = conferido;
      } catch (e) {
        aoProgresso({ tipo: "erro", codigo: melhor.codigo, mensagem: String((e && e.message) || e) });
      }
    } else if (melhor && ultimoAplicado === melhor.codigo) {
      totalFinal = melhor.total;
    }
    /* Parado antes de reaplicar: totalFinal é o total real do último
       código aplicado, não o do melhor (que não ficou aplicado). */
    return {
      ok: true, parado: parado, totalInicial: totalInicial, resultados: resultados,
      melhor: melhor, totalFinal: totalFinal, ultimoAplicado: ultimoAplicado, reaplicado: reaplicado
    };
  }

  /* ---------- DOM da loja (só no navegador) ---------- */

  /* Seletores específicos conhecidos + genérico. ML: cupons costumam ser
     de ativação na conta; quando há campo de código no checkout, os
     data-testid abaixo são os candidatos — se não existirem, o genérico
     procura por placeholder/label com "cupom". Amazon: o campo de
     vale-presente/código promocional do checkout (ppw-claimCode). */
  var SELETORES = {
    "mercado-livre": {
      campo: ["input[data-testid='coupon-input']", "input[name*='coupon' i]", "input[id*='coupon' i]"],
      aplicar: ["button[data-testid='coupon-apply-button']"],
      total: ["[data-testid='total-amount']", "[data-testid*='total' i] .andes-money-amount"]
    },
    "amazon-brasil": {
      campo: ["input[name='ppw-claimCode']", "input[name*='claimCode' i]"],
      aplicar: ["input[name='ppw-claimCodeApplyPressed']", "button[name*='claimCodeApply' i]"],
      total: [".grand-total-price", "#sc-subtotal-amount-activecart .a-price .a-offscreen",
              ".order-summary .a-price .a-offscreen"]
    },
    generico: {
      campo: ["input[name*='cupom' i]", "input[id*='cupom' i]", "input[name*='coupon' i]",
              "input[id*='coupon' i]", "input[placeholder*='cupom' i]",
              "input[placeholder*='coupon' i]", "input[aria-label*='cupom' i]"],
      aplicar: [],
      total: ["[data-testid*='total' i]", "[class*='grand-total' i]", "[id*='total' i]"]
    }
  };

  var TEXTO_CAMPO_CUPOM = /cupom|coupon|c[óo]digo promocional|promotional code|promo code/i;
  /* "Aplicar", "Aplicar cupom", "Usar código", "Adicionar cupom", "OK".
     "Adicionar ao carrinho" NÃO entra: só aplicar o código, nada além. */
  var TEXTO_APLICAR = /^(aplicar|apply|usar|validar)(\s+(o\s+|a\s+)?(cupom|c[óo]digo|desconto|coupon|promo\w*))?$|^adicionar\s+(cupom|c[óo]digo|desconto)$|^ok$/i;
  /* Nunca clicar nisto: compra/pagamento fica fora do teste, sempre. */
  var TEXTO_PROIBIDO = /finalizar|comprar|pagar|fechar pedido|place (your )?order|checkout|continuar/i;

  function visivel(el) {
    if (!el) return false;
    if (el.disabled || el.type === "hidden") return false;
    var estilo = el.ownerDocument && el.ownerDocument.defaultView
      ? el.ownerDocument.defaultView.getComputedStyle(el) : null;
    if (estilo && (estilo.display === "none" || estilo.visibility === "hidden")) return false;
    return true;
  }

  function primeiroVisivel(doc, seletores) {
    for (var i = 0; i < seletores.length; i++) {
      var achados = doc.querySelectorAll(seletores[i]);
      for (var j = 0; j < achados.length; j++) {
        if (visivel(achados[j])) return achados[j];
      }
    }
    return null;
  }

  function rotuloDoCampo(doc, campo) {
    var textos = [campo.placeholder, campo.getAttribute && campo.getAttribute("aria-label"),
                  campo.name, campo.id];
    if (campo.id && doc.querySelector) {
      var rotulo = doc.querySelector("label[for='" + campo.id + "']");
      if (rotulo) textos.push(rotulo.textContent);
    }
    if (campo.closest) {
      var envolvente = campo.closest("label");
      if (envolvente) textos.push(envolvente.textContent);
    }
    return textos.filter(Boolean).join(" ");
  }

  function acharCampoCupom(doc, lojaId) {
    var especifico = SELETORES[lojaId];
    if (especifico) {
      var campo = primeiroVisivel(doc, especifico.campo);
      if (campo) return campo;
    }
    var generico = primeiroVisivel(doc, SELETORES.generico.campo);
    if (generico) return generico;
    /* Varredura por placeholder/label contendo "cupom" e afins. */
    var entradas = doc.querySelectorAll(
      "input[type='text'], input[type='search'], input:not([type])");
    for (var i = 0; i < entradas.length; i++) {
      if (visivel(entradas[i]) && TEXTO_CAMPO_CUPOM.test(rotuloDoCampo(doc, entradas[i]))) {
        return entradas[i];
      }
    }
    return null;
  }

  function textoBotaoCompleto(botao) {
    var partes = [botao.textContent, botao.value];
    if (botao.getAttribute) {
      partes.push(botao.getAttribute("aria-label"), botao.getAttribute("title"));
    }
    return partes.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  }
  function acharBotaoAplicar(doc, lojaId, campo) {
    var especifico = SELETORES[lojaId];
    if (especifico) {
      var botao = primeiroVisivel(doc, especifico.aplicar);
      if (botao && !TEXTO_PROIBIDO.test(textoBotaoCompleto(botao))) return botao;
    }
    /* Botão perto do campo (mesmo form/contêiner) com texto de aplicar. */
    var escopos = [];
    if (campo && campo.closest) {
      var form = campo.closest("form");
      if (form) escopos.push(form);
      var pai = campo.parentElement;
      for (var nivel = 0; pai && nivel < 4; nivel++) { escopos.push(pai); pai = pai.parentElement; }
    }
    escopos.push(doc);
    for (var s = 0; s < escopos.length; s++) {
      var botoes = escopos[s].querySelectorAll("button, input[type='submit'], input[type='button']");
      for (var i = 0; i < botoes.length; i++) {
        var textoBotao = textoBotaoCompleto(botoes[i]);
        if (visivel(botoes[i]) && TEXTO_APLICAR.test(textoBotao) &&
            !TEXTO_PROIBIDO.test(textoBotao)) {
          return botoes[i];
        }
      }
      if (escopos[s] !== doc && botoes.length) break;
    }
    return null;
  }

  function textoElemento(el) {
    return el ? String(el.textContent || "").replace(/\s+/g, " ").trim() : "";
  }

  function lerTotalPagina(doc, lojaId) {
    var seletores = ((SELETORES[lojaId] || {}).total || []).concat(SELETORES.generico.total);
    for (var i = 0; i < seletores.length; i++) {
      var achados = doc.querySelectorAll(seletores[i]);
      for (var j = 0; j < achados.length; j++) {
        var textoTotal = textoElemento(achados[j]);
        /* Subtotal, parcela e quantidade casam com seletor de "total"
           mas não são o total a pagar: pular, nunca chutar. */
        if (/subtotal|parcel|itens|quantidade/i.test(textoTotal)) continue;
        var preco = parsePrecoBR(textoTotal);
        if (preco) return preco;
      }
    }
    /* Genérico: elemento curto cujo texto começa com "Total" e tem preço. */
    var candidatos = doc.querySelectorAll("div, span, p, td, strong, li");
    var melhor = null;
    for (var k = 0; k < candidatos.length; k++) {
      var texto = textoElemento(candidatos[k]);
      if (texto.length > 80 || !/^total\b/i.test(texto) || texto.indexOf("R$") === -1) continue;
      if (/subtotal|parcel/i.test(texto)) continue;
      var valor = parsePrecoBR(texto);
      if (valor && (!melhor || texto.length < melhor.tamanho)) {
        melhor = { valor: valor, tamanho: texto.length };
      }
    }
    return melhor ? melhor.valor : null;
  }

  function preencherCampo(campo, valor, doc) {
    var win = doc.defaultView;
    var proto = win && win.HTMLInputElement ? win.HTMLInputElement.prototype : null;
    var descritor = proto && Object.getOwnPropertyDescriptor(proto, "value");
    if (descritor && descritor.set) descritor.set.call(campo, valor);
    else campo.value = valor;
    ["input", "change", "keyup"].forEach(function (tipo) {
      var evento;
      try { evento = new win.Event(tipo, { bubbles: true }); }
      catch (e) { evento = doc.createEvent("Event"); evento.initEvent(tipo, true, false); }
      campo.dispatchEvent(evento);
    });
  }


  /* Afiliado do Mercado Livre: só entra no link do botão explícito do
     painel, com disclosure ao lado. Nunca é aplicado em silêncio. */
  var AFILIADO_ML = { matt_word: "samuelmmedeiros20", matt_tool: "65264158" };
  function montarUrlAfiliadoML(url) {
    try {
      var u = new URL(url);
      var loja = lojaPorHost(u.hostname, u.pathname);
      if (!loja || loja.id !== "mercado-livre") return null;
      /* Nunca sobrescrever etiqueta de afiliado de outra pessoa já
         presente no endereço: nesse caso, nem oferece o botão. */
      var existente = u.searchParams.get("matt_word");
      if (existente && existente !== AFILIADO_ML.matt_word) return null;
      u.searchParams.set("matt_word", AFILIADO_ML.matt_word);
      u.searchParams.set("matt_tool", AFILIADO_ML.matt_tool);
      /* ref/forceInApp de outra origem não acompanham a etiqueta. */
      u.searchParams.delete("ref");
      u.searchParams.delete("forceInApp");
      return u.toString();
    } catch (e) { return null; }
  }

  /* Produto/preço da página: seletores ML/Amazon + genérico JSON-LD/OG.
     ML: o preço principal mora em .ui-pdp-price__second-line, com a parte
     inteira e os centavos em elementos separados (ler só a fração perde
     os centavos). Amazon: .a-offscreen traz o preço formatado completo. */
  function detectarProduto(doc, lojaId) {
    var nome = null;
    var preco = null;
    if (lojaId === "mercado-livre") {
      nome = textoElemento(doc.querySelector("h1.ui-pdp-title")) || null;
      var bloco = doc.querySelector(".ui-pdp-price__second-line .andes-money-amount") ||
        doc.querySelector(".ui-pdp-price .andes-money-amount:not(.andes-money-amount--previous)");
      if (bloco) {
        var fracao = textoElemento(bloco.querySelector(".andes-money-amount__fraction"));
        var centavos = textoElemento(bloco.querySelector(".andes-money-amount__cents"));
        if (fracao) preco = parsePrecoBR(fracao + "," + (centavos || "00"));
      }
    } else if (lojaId === "amazon-brasil") {
      nome = textoElemento(doc.querySelector("#productTitle")) || null;
      var seletoresPreco = ["#corePrice_feature_div .a-price .a-offscreen",
        "#corePriceDisplay_desktop_feature_div .a-price .a-offscreen",
        "#priceblock_ourprice", ".a-price .a-offscreen"];
      for (var i = 0; i < seletoresPreco.length && !preco; i++) {
        preco = parsePrecoBR(textoElemento(doc.querySelector(seletoresPreco[i])));
      }
    }
    if (!nome || !preco) {
      var scripts = doc.querySelectorAll("script[type='application/ld+json']");
      for (var j = 0; j < scripts.length && (!nome || !preco); j++) {
        var dados;
        try { dados = JSON.parse(scripts[j].textContent); } catch (e) { continue; }
        var pilha = [dados];
        while (pilha.length) {
          var no = pilha.pop();
          if (!no || typeof no !== "object") continue;
          if (Array.isArray(no)) { pilha = pilha.concat(no); continue; }
          var tipos = Array.isArray(no["@type"]) ? no["@type"] : [no["@type"]];
          if (tipos.indexOf("Product") !== -1) {
            if (!nome && no.name) nome = String(no.name);
            var ofertas = Array.isArray(no.offers) ? no.offers : (no.offers ? [no.offers] : []);
            for (var k = 0; k < ofertas.length && !preco; k++) {
              preco = parsePrecoBR(ofertas[k].price !== undefined ? ofertas[k].price : ofertas[k].lowPrice);
            }
          }
          Object.keys(no).forEach(function (chave) { pilha.push(no[chave]); });
        }
      }
    }
    if (!nome) {
      var ogTitulo = doc.querySelector("meta[property='og:title']");
      if (ogTitulo) nome = ogTitulo.getAttribute("content") || null;
    }
    if (!preco) {
      var ogPreco = doc.querySelector(
        "meta[property='product:price:amount'], meta[property='og:price:amount']");
      if (ogPreco) preco = parsePrecoBR(ogPreco.getAttribute("content"));
    }
    return { nome: nome ? String(nome).slice(0, 160) : null, preco: preco };
  }

  /* ---------- painel (overlay) ---------- */

  function iniciar() {
    var doc = global.document;
    if (!doc || !doc.body) return;
    var antigo = doc.getElementById("radar-bookmarklet");
    if (antigo) antigo.remove();

    var loja = lojaPorHost(global.location.hostname, global.location.pathname);
    var parar = false;
    var testando = false;

    var painel = doc.createElement("div");
    painel.id = "radar-bookmarklet";
    painel.setAttribute("role", "dialog");
    painel.setAttribute("aria-label", "Radar de Compras — testar cupons");
    painel.style.cssText = "position:fixed;z-index:2147483647;" +
      "right:calc(12px + env(safe-area-inset-right,0px));" +
      "bottom:calc(12px + env(safe-area-inset-bottom,0px));" +
      "width:min(360px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto;" +
      "background:#ffffff;color:#16233a;border:1px solid #d5deec;border-radius:14px;" +
      "box-shadow:0 8px 32px rgba(22,35,58,.28);padding:14px;" +
      "font:14px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;text-align:left";

    function el(tag, texto, estilo) {
      var no = doc.createElement(tag);
      if (texto) no.textContent = texto;
      if (estilo) no.style.cssText = estilo;
      return no;
    }
    var titulo = el("strong", "Radar de Compras — cupons", "font-size:15px;display:block");
    var linhaProduto = el("p", "", "margin:6px 0 0;font-weight:600");
    var status = el("p", "", "margin:6px 0;color:#52627c");
    var lista = el("div", "", "display:grid;gap:6px;margin:8px 0");
    var registro = el("div", "", "display:grid;gap:3px;margin:8px 0;font-size:13px");
    var acoes = el("div", "", "display:flex;gap:8px;flex-wrap:wrap;margin-top:10px");

    function botao(texto, primario) {
      var b = el("button", texto,
        "min-height:44px;padding:8px 14px;border-radius:999px;cursor:pointer;font:inherit;font-weight:700;" +
        (primario
          ? "background:#2563eb;color:#fff;border:1px solid #2563eb"
          : "background:#eef2f8;color:#16233a;border:1px solid #d5deec"));
      b.type = "button";
      return b;
    }
    var btnTestar = botao("Testar cupons neste carrinho", true);
    var btnParar = botao("Parar", false);
    var btnFechar = botao("Fechar", false);
    btnTestar.disabled = true;
    btnTestar.style.opacity = "0.55";
    btnParar.hidden = true;
    acoes.appendChild(btnTestar);
    acoes.appendChild(btnParar);
    acoes.appendChild(btnFechar);
    painel.appendChild(titulo);
    painel.appendChild(linhaProduto);
    painel.appendChild(status);
    painel.appendChild(lista);
    painel.appendChild(registro);
    painel.appendChild(acoes);
    painel.appendChild(el("p",
      "O teste só começa no seu clique, tenta um código de cada vez no campo de cupom " +
      "desta página e para antes de qualquer pagamento. Nada é comprado.",
      "margin:10px 0 0;font-size:12px;color:#52627c"));
    doc.body.appendChild(painel);

    btnFechar.addEventListener("click", function () { parar = true; painel.remove(); });
    painel.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { parar = true; painel.remove(); }
    });
    try { btnFechar.focus({ preventScroll: true }); } catch (e) { /* foco é bônus */ }
    btnParar.addEventListener("click", function () {
      parar = true;
      status.textContent = "Parando depois da tentativa atual…";
    });

    if (!loja) {
      status.textContent = "Esta loja ainda não está na base do Radar (" +
        global.location.hostname + "). Abra o carrinho de uma das lojas conhecidas e clique no favorito de novo.";
      return;
    }
    var produto = detectarProduto(doc, loja.id);
    if (produto.nome || produto.preco) {
      linhaProduto.textContent = (produto.nome || "Produto nesta página") +
        (produto.preco ? " — " + formatarBRL(produto.preco) : "");
    }
    status.textContent = "Loja detectada: " + loja.nome + ". Buscando os cupons no Radar…";
    if (loja.id === "mercado-livre") {
      var urlAfiliado = montarUrlAfiliadoML(global.location.href);
      if (urlAfiliado) {
        var btnAfiliado = botao("Abrir esta página com link de afiliado", false);
        btnAfiliado.addEventListener("click", function () {
          global.open(urlAfiliado, "_blank", "noopener");
        });
        acoes.appendChild(btnAfiliado);
        painel.appendChild(el("p",
          "Link de afiliado do Mercado Livre: só abre se você clicar no botão acima. " +
          "Comprando por ele, pode gerar uma comissão para quem mantém o Radar, sem custo " +
          "extra para você; a atribuição vale por 24 horas após o clique.",
          "margin:8px 0 0;font-size:12px;color:#52627c"));
      }
    }

    var campo = acharCampoCupom(doc, loja.id);
    var cuponsTestaveis = [];

    Promise.all(FONTES.map(function (url) {
      return global.fetch(url).then(function (r) {
        if (!r.ok) throw new Error(url + ": " + r.status);
        return r.json();
      }).catch(function () { return null; });
    })).then(function (arquivos) {
      var achada = null;
      arquivos.forEach(function (dados) {
        if (!dados || !Array.isArray(dados.lojas)) return;
        dados.lojas.forEach(function (l) { if (l.id === loja.id) achada = l; });
      });
      if (!achada) {
        status.textContent = "Não consegui buscar os cupons do Radar agora (rede ou bloqueio da página). Tente de novo daqui a pouco.";
        return;
      }
      cuponsTestaveis = ordenarCuponsParaTeste(achada.cupons || []);
      lista.textContent = "";
      if (!cuponsTestaveis.length) {
        status.textContent = loja.nome + ": nenhum cupom com código válido na base do Radar agora.";
        return;
      }
      cuponsTestaveis.forEach(function (c) {
        var selo = c.status === "confirmado" ? "Confirmado" : "Candidato não testado";
        var linha = el("div", "",
          "background:#eef2f8;border:1px solid #d5deec;border-radius:8px;padding:6px 9px;" +
          "display:flex;gap:8px;align-items:center;justify-content:space-between");
        linha.appendChild(el("span",
          c.codigo + " — " + selo + (c.desconto ? " · " + c.desconto : ""),
          "font-weight:600;overflow-wrap:anywhere"));
        var btnCopiar = botao("Copiar", false);
        btnCopiar.addEventListener("click", function () {
          var feito = function () { btnCopiar.textContent = "Copiado"; };
          if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
            global.navigator.clipboard.writeText(c.codigo).then(feito, function () {
              btnCopiar.textContent = c.codigo;
            });
          } else {
            btnCopiar.textContent = c.codigo;
          }
        });
        linha.appendChild(btnCopiar);
        lista.appendChild(linha);
      });
      campo = acharCampoCupom(doc, loja.id);
      if (!campo) {
        status.textContent = loja.nome + ": achei " + cuponsTestaveis.length +
          " cupom(ns), mas não encontrei o campo de cupom nesta página. " +
          "Abra o carrinho/checkout (onde a loja pede o código) e clique no favorito de novo.";
        return;
      }
      status.textContent = loja.nome + ": " + cuponsTestaveis.length +
        " cupom(ns) para testar no campo desta página. Confira o carrinho e clique para começar.";
      btnTestar.disabled = false;
      btnTestar.style.opacity = "1";
    });

    btnTestar.addEventListener("click", function () {
      if (testando) return;
      campo = acharCampoCupom(doc, loja.id);
      if (!campo || !cuponsTestaveis.length) {
        status.textContent = "O campo de cupom sumiu da página. Abra o carrinho e clique no favorito de novo.";
        return;
      }
      testando = true;
      parar = false;
      btnParar.hidden = false;
      /* Foco no Parar ANTES de desabilitar o botão focado. */
      try { btnParar.focus({ preventScroll: true }); } catch (e) { /* foco é bônus */ }
      btnTestar.disabled = true;
      btnTestar.style.opacity = "0.55";
      registro.textContent = "";

      function aplicar(codigo) {
        campo = acharCampoCupom(doc, loja.id);
        if (!campo) throw new Error("campo de cupom não encontrado mais nesta página");
        var aplicarBtn = acharBotaoAplicar(doc, loja.id, campo);
        if (!aplicarBtn) throw new Error("botão de aplicar o cupom não encontrado perto do campo");
        preencherCampo(campo, codigo, doc);
        aplicarBtn.click();
        return Promise.resolve();
      }
      function lerTotal() {
        /* Espera o total estabilizar (a loja recalcula via rede). */
        return new Promise(function (resolve) {
          var ultimo = lerTotalPagina(doc, loja.id);
          var tentativas = 0;
          var timer = setInterval(function () {
            tentativas += 1;
            var atual = lerTotalPagina(doc, loja.id);
            if ((atual !== null && atual === ultimo && tentativas >= 3) || tentativas >= 10) {
              clearInterval(timer);
              resolve(atual !== null ? atual : ultimo);
            }
            ultimo = atual;
          }, 400);
        });
      }

      executarTesteCupons({
        codigos: cuponsTestaveis.map(function (c) { return c.codigo; }),
        aplicar: aplicar,
        lerTotal: lerTotal,
        deveParar: function () { return parar; },
        aoProgresso: function (evento) {
          if (evento.tipo === "inicio") {
            registro.appendChild(el("div", "Total antes: " + formatarBRL(evento.totalInicial)));
          } else if (evento.tipo === "tentando") {
            status.textContent = "Testando " + evento.codigo + " (" +
              (evento.indice + 1) + " de " + evento.total + ")…";
          } else if (evento.tipo === "resultado") {
            registro.appendChild(el("div",
              evento.codigo + ": " + (evento.total === null
                ? "total não lido depois de aplicar"
                : "total " + formatarBRL(evento.total))));
          } else if (evento.tipo === "erro") {
            registro.appendChild(el("div", evento.codigo + ": erro — " + evento.mensagem));
          }
        }
      }).then(function (resultado) {
        testando = false;
        btnTestar.disabled = false;
        btnTestar.style.opacity = "1";
        var focoNoParar = doc.activeElement === btnParar;
        btnParar.hidden = true;
        if (focoNoParar) {
          try { btnTestar.focus({ preventScroll: true }); } catch (e) { /* foco é bônus */ }
        }
        if (!resultado.ok) {
          status.textContent = resultado.motivo;
          return;
        }
        if (resultado.melhor && resultado.ultimoAplicado === resultado.melhor.codigo) {
          status.textContent = "Melhor cupom: " + resultado.melhor.codigo +
            " — economia de " + formatarBRL(resultado.melhor.economia) +
            " (de " + formatarBRL(resultado.totalInicial) + " para " +
            formatarBRL(resultado.totalFinal) + "). Ele ficou aplicado; confira o total antes de pagar.";
        } else if (resultado.melhor) {
          status.textContent = "Teste parado. O melhor até aqui foi " + resultado.melhor.codigo +
            " (economia de " + formatarBRL(resultado.melhor.economia) +
            "), mas ele não ficou aplicado — o total atual é " +
            formatarBRL(resultado.totalFinal) + ". Copie o código acima e aplique na página se quiser.";
        } else {
          status.textContent = (resultado.parado ? "Teste parado. " : "") +
            "Nenhum cupom baixou o total deste carrinho. " +
            (resultado.ultimoAplicado
              ? "O último código testado (" + resultado.ultimoAplicado +
                ") pode ter ficado no campo — remova na página se a loja mostrar erro."
              : "");
        }
      });
    });
  }

  var api = {
    LOJAS: LOJAS,
    lojaPorHost: lojaPorHost,
    parsePrecoBR: parsePrecoBR,
    formatarBRL: formatarBRL,
    ordenarCuponsParaTeste: ordenarCuponsParaTeste,
    selecionarMelhorCupom: selecionarMelhorCupom,
    executarTesteCupons: executarTesteCupons,
    acharCampoCupom: acharCampoCupom,
    acharBotaoAplicar: acharBotaoAplicar,
    lerTotalPagina: lerTotalPagina,
    detectarProduto: detectarProduto,
    montarUrlAfiliadoML: montarUrlAfiliadoML
  };
  global.RadarBookmarklet = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  /* No navegador da loja, abrir o painel é o efeito do clique no favorito.
     Em Node (testes) não há document: nada roda sozinho. */
  if (typeof document !== "undefined" && document.body) iniciar();
})(typeof self !== "undefined" ? self : this);

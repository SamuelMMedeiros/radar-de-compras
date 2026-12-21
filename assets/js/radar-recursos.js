/* Radar de Compras — recursos puros (histórico de preço local e pedido
   assistido de teste de cupons). Sem DOM e sem rede: o app.js e a página
   de recursos usam estas funções, e os testes em Node importam o mesmo
   arquivo (guarda CommonJS no fim). */
(function (global) {
  "use strict";

  /* ---------- histórico de preço (só neste aparelho) ----------
     Pontos {data: ISO, preco: número}. O histórico começa quando a pessoa
     cola o link do produto e só ganha ponto novo quando ela cola de novo
     ou toca em "Conferir preço agora" — não há monitoramento 24h. */

  function pontoValido(p) {
    return !!p && typeof p.preco === "number" && isFinite(p.preco) && p.preco > 0 &&
      typeof p.data === "string" && !isNaN(Date.parse(p.data));
  }

  function normalizarHistorico(bruto, limite) {
    var max = limite || 120;
    var lista = (Array.isArray(bruto) ? bruto : []).filter(pontoValido)
      .map(function (p) { return { data: p.data, preco: Math.round(p.preco * 100) / 100 }; })
      .sort(function (a, b) { return Date.parse(a.data) - Date.parse(b.data); });
    return lista.length > max ? lista.slice(lista.length - max) : lista;
  }

  /* Anexa um ponto. Mesmo preço em janela curta (< 1h) não duplica, para
     colar o mesmo link duas vezes seguidas não inflar o gráfico. */
  function registrarPonto(historico, preco, dataISO) {
    var lista = normalizarHistorico(historico);
    if (typeof preco !== "number" || !isFinite(preco) || preco <= 0) return lista;
    var data = dataISO && !isNaN(Date.parse(dataISO)) ? dataISO : new Date().toISOString();
    var ultimo = lista[lista.length - 1];
    var precoArredondado = Math.round(preco * 100) / 100;
    if (ultimo && ultimo.preco === precoArredondado &&
        Date.parse(data) - Date.parse(ultimo.data) < 60 * 60 * 1000) {
      return lista;
    }
    lista.push({ data: data, preco: precoArredondado });
    return normalizarHistorico(lista);
  }

  /* Resumo para o card: primeiro, último, menor, variação desde o primeiro
     e movimento vs. a conferência anterior (queda/alta). */
  function resumoHistorico(historico) {
    var lista = normalizarHistorico(historico);
    if (!lista.length) return null;
    var primeiro = lista[0];
    var ultimo = lista[lista.length - 1];
    var anterior = lista.length > 1 ? lista[lista.length - 2] : null;
    var menor = lista.reduce(function (m, p) { return p.preco < m.preco ? p : m; }, lista[0]);
    var variacao = Math.round((ultimo.preco - primeiro.preco) * 100) / 100;
    return {
      pontos: lista.length,
      primeiro: primeiro,
      ultimo: ultimo,
      anterior: anterior,
      menor: menor,
      variacaoDesdePrimeiro: variacao,
      variacaoPercentual: primeiro.preco > 0
        ? Math.round((variacao / primeiro.preco) * 1000) / 10 : 0,
      movimentoUltimo: anterior
        ? Math.round((ultimo.preco - anterior.preco) * 100) / 100 : null
    };
  }

  /* Pontos "x,y x,y ..." para a polyline do gráfico SVG do card. */
  function pontosGrafico(historico, largura, altura, margem) {
    var lista = normalizarHistorico(historico);
    if (lista.length < 2) return "";
    var precos = lista.map(function (p) { return p.preco; });
    var min = Math.min.apply(null, precos);
    var max = Math.max.apply(null, precos);
    if (max === min) max = min + 1;
    var m = margem === undefined ? 6 : margem;
    var t0 = Date.parse(lista[0].data);
    var t1 = Date.parse(lista[lista.length - 1].data);
    return lista.map(function (p, i) {
      /* Eixo x pelo tempo quando há distância; senão, pelo índice. */
      var fracao = t1 > t0
        ? (Date.parse(p.data) - t0) / (t1 - t0)
        : i / (lista.length - 1);
      var x = m + fracao * (largura - 2 * m);
      var y = altura - m - ((p.preco - min) / (max - min)) * (altura - 2 * m);
      return x.toFixed(1) + "," + y.toFixed(1);
    }).join(" ");
  }

  /* ---------- pedido assistido "Testar cupons pra mim" ----------
     Texto pronto para a pessoa copiar e enviar a quem vai testar no
     navegador com login e aprovação dela, parando antes de pagar.
     cupons: [{codigo, status, desconto, condicoes, validade}] já filtrados
     (sem expirados); só entram os que têm código. */
  function montarPedidoAssistido(dados) {
    dados = dados || {};
    var linhas = [];
    linhas.push("Testar cupons pra mim — Radar de Compras");
    if (dados.produtoNome) linhas.push("Produto: " + dados.produtoNome);
    if (dados.lojaNome) linhas.push("Loja: " + dados.lojaNome);
    if (dados.urlProduto) linhas.push("Link do produto: " + dados.urlProduto);
    var comCodigo = (Array.isArray(dados.cupons) ? dados.cupons : [])
      .filter(function (c) { return c && c.codigo; });
    if (comCodigo.length) {
      linhas.push("");
      linhas.push("Cupons para testar no carrinho (um de cada vez):");
      comCodigo.forEach(function (c) {
        var selo = c.status === "confirmado" ? "confirmado na loja" : "não testado ainda";
        var linha = "- " + c.codigo + " (" + selo + (c.desconto ? ", " + c.desconto : "") + ")";
        if (c.validade) linha += " — validade: " + c.validade;
        linhas.push(linha);
        if (c.condicoes) linhas.push("  Condição: " + c.condicoes);
      });
    } else {
      linhas.push("");
      linhas.push("Sem cupom com código na base do Radar para esta loja — confira se há cupom na página oficial da loja.");
    }
    linhas.push("");
    linhas.push("Combinado: testar só no carrinho, com o meu login e a minha aprovação, " +
      "anotar o total antes e depois de cada cupom, manter o melhor e PARAR antes de pagar. " +
      "Não finalizar a compra nem mexer em pagamento.");
    return linhas.join("\n");
  }

  var api = {
    normalizarHistorico: normalizarHistorico,
    registrarPonto: registrarPonto,
    resumoHistorico: resumoHistorico,
    pontosGrafico: pontosGrafico,
    montarPedidoAssistido: montarPedidoAssistido
  };
  global.RadarRecursos = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : this);

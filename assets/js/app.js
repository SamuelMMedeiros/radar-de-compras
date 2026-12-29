/* Radar de Compras — app.js
   Home rica estilo Pelando/Méliuz: destaques do dia, feed de ofertas e
   cupons e lojas em destaque, tudo dos dados reais de data/*.json.
   Buscar loja pelo nome e salvar com um toque continua; o Mercado
   Livre é fixo com link de afiliado; colar link só aparece na seção
   discreta e opcional "Monitorar preço", no fim da página.
   Linguagem simples na tela: confirmado na loja / não testado ainda /
   já venceu. Sem framework. */
(function () {
  "use strict";

  var CONFIG = window.RADAR_CONFIG || {};
  var FONTES = [
    { url: "data/meus-sites.json", tipoPadrao: "meu-site" },
    { url: "data/marketplaces.json", tipoPadrao: "marketplace" },
    { url: "data/anunciantes-instagram.json", tipoPadrao: "anunciante-instagram" }
  ];
  /* Favoritas no conceito novo: [{nome, dominio, url, urlCupons?,
     diretorioId?, origem: "diretorio"|"busca"|"manual", adicionadoEm}] —
     mais cuponsLocais/descricao quando vieram da migração de itens
     manuais antigos (para não perder cupom guardado pela pessoa). */
  var LS_FAVORITAS = "radar_lojas_favoritas_v1";
  /* Chaves do conceito antigo, só para migração na primeira carga.
     Não são apagadas: ficam como reserva e a migração roda uma vez só
     (a existência da chave nova, mesmo vazia, marca que já migrou). */
  var LS_FAVORITOS_ANTIGOS = "radar_favoritos_v1";
  var LS_LOCAIS_ANTIGOS = "radar_itens_locais_v1";
  var LS_TEMA = "radar_tema_v1";
  /* Produtos colados na barra de link: chave própria, só neste aparelho. */
  var LS_PRODUTOS = "radar-produtos";
  var FUNCAO_EXTRAIR = "/.netlify/functions/extrair";
  var FUNCAO_BUSCAR_LOJA = "/.netlify/functions/buscar-loja";
  var ID_MERCADO_LIVRE = "mercado-livre";

  var SELOS = {
    "confirmado": "Confirmado na loja",
    "candidato": "Não testado ainda",
    "expirado": "Já venceu",
    "sem-cupom": "Sem cupom valendo"
  };
  /* Significado curto de cada selo, mostrado junto ao cupom (card e modal).
     Nada aqui promete teste em checkout. */
  var SIGNIFICADO_SELO = {
    "confirmado": "visto na página oficial da loja",
    "candidato": "achado fora da loja; pode não funcionar",
    "expirado": "não tente usar",
    "sem-cupom": "nenhum cupom valendo na última conferência"
  };
  var TIPOS = {
    "meu-site": "Loja",
    "marketplace": "Marketplace",
    "anunciante-instagram": "Loja"
  };

  var estado = {
    diretorio: [],
    atualizacoes: [],
    favoritas: [],
    produtos: lerJSON(LS_PRODUTOS, []),
    dadosCarregados: false,
    dadosFalharam: false,
    /* Migração adiada (dados não carregaram): favoritas em memória sem
       gravar a chave nova, para tentar de novo na próxima visita. */
    migracaoAdiada: false,
    candidatos: [],
    filtroFeed: "tudo",
    buscaFeed: "",
    feedLimite: 18,
    ultimoFoco: null
  };
  if (!Array.isArray(estado.produtos)) estado.produtos = [];

  var el = {};
  ["form-busca-loja", "termo-loja", "buscar-loja-btn", "feedback-busca",
   "resultados-busca", "manual-toggle", "form-manual", "manual-url",
   "manual-nome", "feedback-manual",
   "grade-favoritas", "suas-lojas-vazio", "vazio-buscar", "card-mercado-livre",
   "atualizado-em", "modal-backdrop", "modal", "modal-conteudo",
   "modal-fechar", "toast", "disclosure-afiliado",
   "form-link", "link-produto", "colar-link", "achar-cupons", "feedback-link",
   "reserva-manual", "reserva-nome", "reserva-salvar", "reserva-cancelar",
   "seus-produtos", "grade-produtos", "titulo-produtos",
   "destaques", "trilho-destaques", "grade-feed", "feed-resumo",
   "feed-vazio", "feed-vazio-texto", "feed-limpar", "feed-mais",
   "feed-expirados", "trilho-lojas", "filtros-linha",
   "stat-lojas", "stat-cupons", "stat-ofertas"].forEach(function (id) {
    el[id] = document.getElementById(id);
  });

  /* ---------- utilidades ---------- */
  function lerJSON(chave, padrao) {
    try {
      var bruto = window.localStorage.getItem(chave);
      return bruto ? JSON.parse(bruto) : padrao;
    } catch (e) { return padrao; }
  }
  function chaveExiste(chave) {
    try { return window.localStorage.getItem(chave) !== null; } catch (e) { return false; }
  }
  function salvarJSON(chave, valor) {
    try { window.localStorage.setItem(chave, JSON.stringify(valor)); } catch (e) { /* sem espaço/permissão: segue sem salvar */ }
  }
  function esc(valor) {
    return String(valor == null ? "" : valor)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function texto(valor) { return typeof valor === "string" ? valor.trim() : ""; }
  function lista(valor) { return Array.isArray(valor) ? valor : []; }
  /* Só https e sem usuário/senha embutidos na URL (userinfo disfarça o
     domínio real: https://loja.com@site-ruim.com). */
  function urlSegura(valor) {
    var u = texto(valor);
    if (!/^https:\/\//i.test(u)) return "";
    try {
      var parsed = new URL(u);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
          !parsed.hostname) return "";
    } catch (e) { return ""; }
    return u;
  }
  function formatarData(valor) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto(valor));
    return m ? m[3] + "/" + m[2] + "/" + m[1] : "";
  }
  function hojeISO() {
    var d = new Date();
    var mes = String(d.getMonth() + 1).padStart(2, "0");
    var dia = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + mes + "-" + dia;
  }
  /* Sem acento e sem caixa: "Renner", "rênner" e "RENNER" casam igual. */
  function normalizar(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  function afiliadoAtivo() { return !!urlSegura(CONFIG.mercadoLivreAfiliadoUrl); }
  function dominioDeUrl(url) {
    try {
      return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    } catch (e) { return ""; }
  }

  function toast(mensagem) {
    if (!el.toast) return;
    el.toast.textContent = mensagem;
    el.toast.hidden = false;
    window.clearTimeout(toast._t);
    toast._t = window.setTimeout(function () { el.toast.hidden = true; }, 3200);
  }

  /* ---------- tema ---------- */
  function aplicarTema(tema, salvar) {
    document.documentElement.setAttribute("data-theme", tema);
    document.querySelectorAll(".theme-toggle-btn").forEach(function (botao) {
      botao.setAttribute("aria-pressed", tema === "dark" ? "true" : "false");
      /* Nome acessível começa pelo texto visível (label-in-name). */
      botao.setAttribute("aria-label",
        (tema === "dark" ? "Tema claro" : "Tema escuro") +
        ": alternar tema claro e escuro");
    });
    document.querySelectorAll(".theme-toggle-label").forEach(function (rotulo) {
      rotulo.textContent = tema === "dark" ? "Tema claro" : "Tema escuro";
    });
    if (salvar) salvarJSON(LS_TEMA, tema);
  }
  function temaInicial() {
    var salvo = lerJSON(LS_TEMA, "");
    if (salvo === "dark" || salvo === "light") return salvo;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  aplicarTema(temaInicial(), false);
  document.querySelectorAll(".theme-toggle-btn").forEach(function (botao) {
    botao.addEventListener("click", function () {
      var atual = document.documentElement.getAttribute("data-theme");
      aplicarTema(atual === "dark" ? "light" : "dark", true);
    });
  });

  function movimentoReduzido() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  function rolarPara(elemento) {
    if (!elemento) return;
    elemento.scrollIntoView({ behavior: movimentoReduzido() ? "auto" : "smooth", block: "start" });
  }
  function focarDepois(elemento) {
    window.setTimeout(function () {
      if (elemento) elemento.focus({ preventScroll: true });
    }, movimentoReduzido() ? 60 : 480);
  }
  /* Foco após re-render: o elemento clicado some do DOM e o foco cairia
     no corpo da página. Estas ajudas devolvem o foco ao equivalente que
     ficou (mesma loja/produto) ou ao título da seção. */
  function focarAgora(elemento) {
    if (elemento && elemento.isConnected) {
      elemento.focus({ preventScroll: true });
      return true;
    }
    return false;
  }
  function focarTituloSecao(idSecao) {
    var secao = document.getElementById(idSecao);
    var titulo = secao ? secao.querySelector("h1, h2") : null;
    if (titulo && !titulo.hasAttribute("tabindex")) titulo.setAttribute("tabindex", "-1");
    return focarAgora(titulo);
  }
  function focarEquivalente(raiz, seletor, idSecaoReserva) {
    var alvo = raiz ? raiz.querySelector(seletor) : null;
    if (focarAgora(alvo)) return true;
    return idSecaoReserva ? focarTituloSecao(idSecaoReserva) : false;
  }

  /* ---------- normalização dos dados do diretório ---------- */
  function normalizarCupom(c) {
    c = c || {};
    var status = ["confirmado", "candidato", "expirado"].indexOf(c.status) >= 0 ? c.status : "candidato";
    return {
      codigo: texto(c.codigo) || null,
      titulo: texto(c.titulo) || "Cupom",
      desconto: texto(c.desconto) || null,
      condicoes: texto(c.condicoes),
      status: status,
      fonte_nome: texto(c.fonte_nome),
      fonte_url: urlSegura(c.fonte_url),
      conferido_em: texto(c.conferido_em),
      validade: texto(c.validade) || null,
      url_destino: urlSegura(c.url_destino) || null
    };
  }
  function normalizarOferta(o) {
    o = o || {};
    return {
      titulo: texto(o.titulo) || "Promoção",
      detalhe: texto(o.detalhe),
      fonte_nome: texto(o.fonte_nome),
      fonte_url: urlSegura(o.fonte_url),
      conferido_em: texto(o.conferido_em)
    };
  }
  function normalizarLoja(l, tipoPadrao) {
    l = l || {};
    var tipo = TIPOS[l.tipo] ? l.tipo : (TIPOS[tipoPadrao] ? tipoPadrao : "meu-site");
    return {
      id: texto(l.id) || ("loja-" + normalizar(l.nome).replace(/[^a-z0-9]+/g, "-")),
      nome: texto(l.nome) || "Loja sem nome",
      tipo: tipo,
      categorias: lista(l.categorias).map(texto).filter(Boolean),
      url: urlSegura(l.url),
      url_cupons: urlSegura(l.url_cupons) || null,
      instagram: texto(l.instagram) || null,
      descricao: texto(l.descricao),
      ofertas: lista(l.ofertas).map(normalizarOferta),
      cupons: lista(l.cupons).map(normalizarCupom),
      observacao: texto(l.observacao) || null
    };
  }

  var ROTULOS_CATEGORIA = {
    "eletronicos": "Eletrônicos", "eletrônicos": "Eletrônicos",
    "roupas": "Roupas", "esporte": "Esporte",
    "marketplace": "Marketplace", "outros": "Outros"
  };
  function rotuloCategoria(c) { return ROTULOS_CATEGORIA[normalizar(c)] || c; }

  function diasAteValidade(cupom) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto(cupom && cupom.validade));
    if (!m) return null;
    var validade = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    var hoje = hojeISO().split("-");
    var hojeUTC = Date.UTC(Number(hoje[0]), Number(hoje[1]) - 1, Number(hoje[2]));
    return Math.round((validade - hojeUTC) / 86400000);
  }
  function statusEfetivo(cupom) {
    var dias = diasAteValidade(cupom);
    if (dias !== null && dias < 0) return "expirado";
    return cupom.status;
  }
  function statusDaLoja(loja) {
    var tem = { confirmado: false, candidato: false, expirado: false };
    loja.cupons.forEach(function (c) { tem[statusEfetivo(c)] = true; });
    if (tem.confirmado) return "confirmado";
    if (tem.candidato) return "candidato";
    if (tem.expirado) return "expirado";
    return "sem-cupom";
  }
  var ORDEM_STATUS = { confirmado: 0, candidato: 1, expirado: 2 };
  function compararCupons(a, b) {
    var d = ORDEM_STATUS[statusEfetivo(a)] - ORDEM_STATUS[statusEfetivo(b)];
    if (d !== 0) return d;
    /* Dentro do mesmo selo: validade mais próxima primeiro; sem validade
       informada vai para o fim, sem sumir da lista. */
    var da = diasAteValidade(a);
    var db = diasAteValidade(b);
    if (da !== null && db !== null && da !== db) return da - db;
    if (da !== null && db === null) return -1;
    if (da === null && db !== null) return 1;
    if (a.conferido_em !== b.conferido_em) return a.conferido_em < b.conferido_em ? 1 : -1;
    return (b.codigo ? 1 : 0) - (a.codigo ? 1 : 0);
  }
  function cuponsOrdenados(loja) { return loja.cupons.slice().sort(compararCupons); }
  function melhorCupom(loja) { return cuponsOrdenados(loja)[0] || null; }
  function cuponsValidos(loja) {
    return cuponsOrdenados(loja).filter(function (c) { return statusEfetivo(c) !== "expirado"; });
  }
  function ultimaConferencia(loja) {
    var datas = loja.cupons.concat(loja.ofertas)
      .map(function (i) { return i.conferido_em; }).filter(Boolean).sort();
    return datas.length ? datas[datas.length - 1] : "";
  }

  /* Destino dos botões: todo link do Mercado Livre sai com o código de
     afiliado de quem mantém o site junto (matt_word = etiqueta, matt_tool
     = ferramenta, guardados em config.js), preservando a página de
     destino (cupons, produto, loja). Sem etiqueta configurada, cai para
     a vitrine de afiliado e, sem ela, para a página pública. */
  function ehMercadoLivre(url) {
    try {
      var host = new URL(url).hostname.toLowerCase();
      return host === "mercadolivre.com.br" || host.endsWith(".mercadolivre.com.br") ||
        host === "mercadolibre.com" || host.endsWith(".mercadolibre.com");
    } catch (e) { return false; }
  }
  function ehDominioMercadoLivre(dominio) {
    var d = texto(dominio).toLowerCase().replace(/^www\./, "");
    return d === "mercadolivre.com.br" || d.endsWith(".mercadolivre.com.br") ||
      d === "mercadolibre.com" || d.endsWith(".mercadolibre.com");
  }
  function comCodigoAfiliado(url) {
    var destino = urlSegura(url);
    if (!destino || !ehMercadoLivre(destino)) return { url: destino, afiliado: false };
    var etiqueta = texto(CONFIG.mercadoLivreAfiliadoEtiqueta);
    var ferramenta = texto(CONFIG.mercadoLivreAfiliadoTool);
    if (!etiqueta || !ferramenta) {
      return afiliadoAtivo()
        ? { url: urlSegura(CONFIG.mercadoLivreAfiliadoUrl), afiliado: true }
        : { url: destino, afiliado: false };
    }
    try {
      var u = new URL(destino);
      /* Link que já traz etiqueta de outra pessoa não é sobrescrito:
         o afiliado do site só entra onde não há um anterior. */
      var existente = u.searchParams.get("matt_word");
      if (existente && existente !== etiqueta) return { url: destino, afiliado: false };
      u.searchParams.set("matt_word", etiqueta);
      u.searchParams.set("matt_tool", ferramenta);
      /* ref e forceInApp vêm do próprio link de afiliado configurado
         (config.js), sem inventar parâmetro: é o formato que o Mercado
         Livre gerou para quem mantém o site, inclusive abrir no app. */
      var vitrine = urlSegura(CONFIG.mercadoLivreAfiliadoUrl);
      var paramsVitrine = vitrine ? new URL(vitrine).searchParams : null;
      ["ref", "forceInApp"].forEach(function (chave) {
        var valor = paramsVitrine ? paramsVitrine.get(chave) : null;
        /* Substituir/remover o que já veio no destino: ref/forceInApp de
           outra origem não pode acompanhar a etiqueta do site. (Etiqueta
           de terceiro, acima, continua intocada e sem afiliado nosso.) */
        if (valor) u.searchParams.set(chave, valor);
        else u.searchParams.delete(chave);
      });
      return { url: u.toString(), afiliado: true };
    } catch (e) { return { url: destino, afiliado: false }; }
  }
  function destinoCupom(loja, cupom) {
    var url = (cupom && cupom.url_destino) || loja.url_cupons || loja.url;
    if (loja.id === ID_MERCADO_LIVRE && !url) url = urlSegura(CONFIG.mercadoLivreCuponsUrl);
    return comCodigoAfiliado(url);
  }
  function destinoLoja(loja) { return comCodigoAfiliado(loja.url); }
  function destinoCuponsLoja(loja) { return comCodigoAfiliado(loja.url_cupons); }
  function relDe(destino) { return destino.afiliado ? "sponsored nofollow noopener noreferrer" : "noopener noreferrer"; }
  function textoDisclosure() {
    return afiliadoAtivo()
      ? "Link de afiliado: comprar por ele pode gerar comissão para quem mantém o site, sem custo extra para você. " +
        "A atribuição vale por 24 horas após o clique; depois disso, clique de novo pelo Radar."
      : "Se o link de afiliado do Mercado Livre estiver ativo, comprar por ele pode gerar comissão para quem mantém o site, sem custo extra para você.";
  }

  /* ---------- ícones SVG (sem emoji) ---------- */
  var ICONE_ESTRELA = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"></path></svg>';
  var ICONE_COPIAR = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="2"></rect><path d="M5 15V6a2 2 0 0 1 2-2h9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path></svg>';
  var ICONE_EXTERNO = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14 4h6v6M20 4L11 13M9 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path></svg>';
  var ICONE_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m4.5 12.5 5 5 10-11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"></path></svg>';

  function seloHTML(status) {
    return '<span class="seal seal-' + esc(status) + '">' + esc(SELOS[status] || status) + "</span>";
  }
  function seloComSignificadoHTML(status) {
    return '<span class="seal-row">' + seloHTML(status) +
      '<span class="seal-meaning">' + esc(SIGNIFICADO_SELO[status] || "") + "</span></span>";
  }
  /* Conferência e validade de um cupom, sempre visíveis e honestas:
     sem validade na fonte, diz isso em vez de inventar prazo. */
  function cupomMetaHTML(cupom) {
    var conferido = formatarData(cupom.conferido_em);
    var dias = diasAteValidade(cupom);
    var validade;
    if (cupom.validade && dias !== null) {
      var data = formatarData(cupom.validade);
      if (dias < 0) validade = '<span class="validade-vencida">Validade: até ' + esc(data) + " (já vencida)</span>";
      else if (dias === 0) validade = '<span class="validade-alerta">Validade: até hoje, ' + esc(data) + "</span>";
      else if (dias === 1) validade = '<span class="validade-alerta">Validade: até amanhã, ' + esc(data) + "</span>";
      else if (dias <= 7) validade = '<span class="validade-alerta">Validade: até ' + esc(data) + " (faltam " + dias + " dias)</span>";
      else validade = "<span><strong>Validade:</strong> até " + esc(data) + "</span>";
    } else if (cupom.validade) {
      validade = "<span><strong>Validade:</strong> " + esc(cupom.validade) + "</span>";
    } else {
      validade = "<span><strong>Validade:</strong> não informada pela fonte</span>";
    }
    return '<span class="cupom-meta">' +
      (conferido
        ? "<span><strong>Conferido em:</strong> " + esc(conferido) + "</span>"
        : "<span><strong>Conferido em:</strong> data não informada</span>") +
      validade + "</span>";
  }

  /* ---------- lembrete de calendário (antes de vencer) ----------
     Mesmo padrão do Radar de Jogos Grátis, tudo no navegador: o botão
     baixa um .ics e o link ao lado abre o Google Agenda preenchido.
     Validade aqui é só a data (último dia): o alarme toca na véspera
     às 19h de Brasília; vencendo hoje, 2h antes do fim do dia. Sem
     conta, sem servidor e sem dado pessoal saindo daqui. */
  var ICONE_SINO = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"></path><path d="M10 21a2.2 2.2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path></svg>';
  function fimValidadeMs(cupom) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto(cupom && cupom.validade));
    if (!m) return null;
    /* 23:59 em Brasília (UTC-3) = 02:59 UTC do dia seguinte. */
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 26, 59);
  }
  function alarmeValidadeMs(cupom, agoraMs) {
    var fim = fimValidadeMs(cupom);
    var dias = diasAteValidade(cupom);
    if (fim === null || dias === null || dias < 0) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto(cupom.validade));
    /* Véspera às 19h de Brasília = 22h UTC do dia anterior. */
    var alarme = dias === 0 ? fim - 2 * 60 * 60 * 1000
      : Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) - 1, 22, 0);
    /* Se o horário do alarme já passou (ex.: vence amanhã e já são
       20h), avisa quase já em vez de criar lembrete no passado. */
    if (alarme <= agoraMs) alarme = Math.min(agoraMs + 60 * 1000, fim - 60 * 1000);
    return alarme > agoraMs ? alarme : null;
  }
  function dataUtcIcs(ms) {
    return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  }
  function escaparIcs(valor) {
    return String(valor || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;")
      .replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");
  }
  /* Linhas do .ics têm no máximo 75 octetos; continuação começa com espaço. */
  function dobrarLinhaIcs(linha) {
    var codificador = new TextEncoder();
    if (codificador.encode(linha).length <= 75) return linha;
    var partes = [], atual = "", bytesAtual = 0;
    for (var i = 0; i < linha.length; i++) {
      var caractere = linha[i];
      var bytes = codificador.encode(caractere).length;
      var limite = partes.length === 0 ? 75 : 74;
      if (bytesAtual + bytes > limite) { partes.push(atual); atual = caractere; bytesAtual = bytes; }
      else { atual += caractere; bytesAtual += bytes; }
    }
    partes.push(atual);
    return partes.join("\r\n ");
  }
  function dadosLembrete(loja, cupom) {
    var destino = destinoCupom(loja, cupom);
    return {
      loja: loja.nome, titulo: cupom.titulo, codigo: cupom.codigo || "",
      desconto: cupom.desconto || "", validade: cupom.validade,
      candidato: statusEfetivo(cupom) === "candidato",
      url: destino.url || ""
    };
  }
  function tituloLembrete(d) {
    return "Usar cupom " + (d.codigo ? d.codigo + " " : "") + "da " + d.loja +
      " antes de vencer (" + formatarData(d.validade) + ")";
  }
  function descricaoLembrete(d) {
    return [
      d.titulo + (d.desconto ? " — " + d.desconto : "") + " na " + d.loja + ".",
      d.codigo ? "Código: " + d.codigo : "Sem código: o desconto é aplicado na página da loja.",
      d.candidato ? "Cupom não testado ainda: confira o desconto antes de pagar." : "",
      "Validade: até " + formatarData(d.validade) + " (horário de Brasília). Confira as condições na loja.",
      d.url ? "Link: " + d.url : "",
      "Lembrete criado pelo Radar de Compras."
    ].filter(Boolean).join("\n");
  }
  function montarIcsCupom(d, agoraMs) {
    var fim = fimValidadeMs(d);
    var alarme = alarmeValidadeMs(d, agoraMs);
    if (fim === null || alarme === null) return null;
    var alarmeMin = Math.max(1, Math.round((fim - alarme) / 60000));
    var linhas = [
      "BEGIN:VCALENDAR", "VERSION:2.0",
      "PRODID:-//Radar de Compras//Lembrete//PT-BR",
      "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT",
      "UID:cupom-" + normalizar(d.loja + "-" + (d.codigo || d.titulo)).replace(/[^a-z0-9]+/g, "-") +
        "-" + d.validade + "@radar-de-compras",
      "DTSTAMP:" + dataUtcIcs(agoraMs),
      "DTSTART:" + dataUtcIcs(fim),
      "DTEND:" + dataUtcIcs(fim + 15 * 60 * 1000),
      "SUMMARY:" + escaparIcs(tituloLembrete(d)),
      "DESCRIPTION:" + escaparIcs(descricaoLembrete(d))
    ];
    if (d.url) linhas.push("URL:" + d.url);
    linhas.push("BEGIN:VALARM", "ACTION:DISPLAY",
      "DESCRIPTION:" + escaparIcs(tituloLembrete(d)),
      "TRIGGER:-PT" + alarmeMin + "M", "END:VALARM", "END:VEVENT", "END:VCALENDAR");
    return linhas.map(dobrarLinhaIcs).join("\r\n") + "\r\n";
  }
  function baixarIcsCupom(d) {
    var conteudo = montarIcsCupom(d, Date.now());
    if (!conteudo) { toast("Esse cupom já venceu ou está sem validade."); return; }
    var url = URL.createObjectURL(new Blob([conteudo], { type: "text/calendar;charset=utf-8" }));
    var link = document.createElement("a");
    link.href = url;
    link.download = "lembrete-cupom-" +
      (normalizar(d.loja + "-" + (d.codigo || d.titulo)).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "cupom") + ".ics";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    toast("Lembrete baixado. Abra o arquivo para adicionar ao seu calendário.");
  }
  function urlGoogleAgendaCupom(d, agoraMs) {
    var alarme = alarmeValidadeMs(d, agoraMs);
    if (alarme === null) return "";
    var parametros = new URLSearchParams({
      action: "TEMPLATE", text: tituloLembrete(d),
      dates: dataUtcIcs(alarme) + "/" + dataUtcIcs(alarme + 15 * 60 * 1000),
      details: descricaoLembrete(d)
    });
    return "https://calendar.google.com/calendar/render?" + parametros.toString();
  }
  /* Botão + Google Agenda, só em cupom com validade futura. Os dados
     vão em data-lembrete (JSON escapado) para o clique montar o .ics. */
  function lembreteCupomHTML(loja, cupom) {
    if (statusEfetivo(cupom) === "expirado") return "";
    var d = dadosLembrete(loja, cupom);
    var google = urlGoogleAgendaCupom(d, Date.now());
    if (!google) return "";
    var rotulo = "Lembrar antes de vencer o cupom " + (d.codigo || d.titulo) + " da " + d.loja;
    return '<span class="lembrete-cupom">' +
      '<button type="button" class="btn btn-small" data-lembrete="' + esc(JSON.stringify(d)) +
      '" aria-label="Baixar lembrete de calendário: ' + esc(rotulo) + '">' +
      ICONE_SINO + "Lembrar antes de vencer</button>" +
      '<a class="lembrete-google" href="' + esc(google) + '" target="_blank" rel="noopener noreferrer" ' +
      'aria-label="Adicionar no Google Agenda: ' + esc(rotulo) + ' (abre em nova aba)">ou no Google Agenda</a></span>';
  }

  /* ---------- condição de uso do cupom (card e modal) ----------
     Resumo e chips saem SÓ do texto de `condicoes` gravado nos JSONs:
     nada é inferido do título, do desconto ou da loja. O texto completo
     continua no modal; no card vai um resumo honesto (frase inicial ou
     truncamento com reticências) para decidir sem abrir os detalhes. */
  var ICONES_CHIP = {
    minimo: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3v18M16.5 6.2c-.8-1-2.4-1.5-4.5-1.5-2.8 0-4.5 1.3-4.5 3.2 0 4.4 9.3 2.3 9.3 6.4 0 2-2 3.2-4.8 3.2-2.2 0-4-.8-4.8-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path></svg>',
    primeira: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"></path><path d="M18.5 15.5l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"></path></svg>',
    app: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="7" y="3" width="10" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"></rect><path d="M11 18h2" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path></svg>',
    pix: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.5 20.5 12 12 20.5 3.5 12Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"></path><circle cx="12" cy="12" r="2.2" fill="none" stroke="currentColor" stroke-width="1.8"></circle></svg>',
    frete: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"></path><circle cx="7" cy="18" r="1.8" fill="none" stroke="currentColor" stroke-width="1.8"></circle><circle cx="17" cy="18" r="1.8" fill="none" stroke="currentColor" stroke-width="1.8"></circle></svg>',
    uso: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="3.6" fill="none" stroke="currentColor" stroke-width="2"></circle><path d="M5 20c1.2-3.2 3.8-4.8 7-4.8s5.8 1.6 7 4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path></svg>',
    cumulativo: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"></circle><path d="M6 6l12 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path></svg>',
    maximo: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 17l5-6 4 3 6-8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path><path d="M15 6h4v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path></svg>',
    selecionados: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 6h11M9 12h11M9 18h11" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path><path d="M4 6h.01M4 12h.01M4 18h.01" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"></path></svg>',
    especial: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"></path></svg>'
  };

  /* Chips: só restrições escritas nas condições, no máximo 3 por cupom,
     nesta ordem de importância para decidir a compra. */
  function chipsCondicao(condicoes) {
    var t = normalizar(condicoes);
    var chips = [];
    function adicionar(tipo, rotulo) {
      if (chips.length < 3 && !chips.some(function (c) { return c.rotulo === rotulo; })) {
        chips.push({ tipo: tipo, rotulo: rotulo });
      }
    }
    var m;
    /* Valor mínimo — nunca quando o texto diz que não há mínimo ou que
       ele não foi informado ("valor mínimo não informado" não é chip). */
    if (/sem (?:pedido|compra) minim[oa]/.test(t)) {
      adicionar("minimo", "Sem pedido mínimo");
    } else if (!/sem compra minima|valor minimo nao informado/.test(t)) {
      if ((m = /compra minima de r\$\s*([\d.]+(?:,\d{2})?)/.exec(t))) {
        adicionar("minimo", "Compra mínima R$ " + m[1]);
      } else if ((m = /(acima|a partir) de r\$\s*([\d.]+(?:,\d{2})?)/.exec(t))) {
        adicionar("minimo", (m[1] === "acima" ? "Acima de R$ " : "A partir de R$ ") + m[2]);
      } else if ((m = /r\$\s*([\d.]+(?:,\d{2})?) ou mais/.exec(t))) {
        adicionar("minimo", "A partir de R$ " + m[1]);
      }
    }
    if ((m = /primeir[oa] (compra|pedido)/.exec(t))) {
      adicionar("primeira", m[1] === "pedido" ? "Primeiro pedido" : "Primeira compra");
    }
    /* App: "site ou app" não é restrição de app, então fica sem chip. */
    if (!/site ou app|site e app/.test(t)) {
      if (/(somente|exclusiv[oa])[^.;]*(aplicativo|\bapp\b)/.test(t) || /\bso (?:no|pelo|para o) (?:aplicativo|app)\b/.test(t)) adicionar("app", "Só no app");
      else if (/(no|pelo|para o) (aplicativo|app)\b/.test(t)) adicionar("app", "No app");
    }
    if (/\bpix\b/.test(t)) {
      adicionar("pix", /(somente|exclusiv[oa])[^.;]*\bpix\b/.test(t) || /\bso (?:no|pelo) pix\b/.test(t) ? "Só no Pix" : "No Pix");
    }
    if (/frete gratis/.test(t)) adicionar("frete", "Frete grátis");
    if ((m = /(?:1|um) uso por (cpf|conta)/.exec(t))) {
      adicionar("uso", "1 uso por " + (m[1] === "cpf" ? "CPF" : "conta"));
    } else if ((m = /uso unico por (cpf|conta)/.exec(t))) {
      adicionar("uso", "Uso único por " + (m[1] === "cpf" ? "CPF" : "conta"));
    } else if (/(?:1|um) cupom por compra/.test(t)) {
      adicionar("uso", "1 cupom por compra");
    }
    if (/nao cumulativ|nao acumulativ|sem somar com outras/.test(t)) {
      adicionar("cumulativo", "Não cumulativo");
    } else if (/cumulativ/.test(t)) {
      adicionar("cumulativo", "Cumulativo");
    }
    if ((m = /maximo de r\$\s*([\d.]+(?:,\d{2})?)/.exec(t))) {
      adicionar("maximo", "Desconto máx. R$ " + m[1]);
    }
    if (/exclusivo prime/.test(t)) adicionar("especial", "Exclusivo Prime");
    if (/codigo do vendedor/.test(t)) adicionar("especial", "Código do vendedor");
    if (/cadastr\w* (?:o )?e-?mail/.test(t)) adicionar("especial", "Cadastrar e-mail");
    if (/itens nao promocionais/.test(t)) adicionar("selecionados", "Itens não promocionais");
    if (/somente produtos proprios/.test(t)) adicionar("selecionados", "Só produtos próprios");
    /* "categoria e valor mínimo não informados" não é categoria: sem chip. */
    if ((m = /categoria (?!e\b|nao\b)([a-z][a-z0-9]+)/.exec(t))) {
      adicionar("selecionados", "Categoria: " +
        (m[1] === "iphones" ? "iPhones" : m[1].charAt(0).toUpperCase() + m[1].slice(1)));
    } else if (/produtos participantes/.test(t)) {
      adicionar("selecionados", "Produtos participantes");
    } else if (/elegive/.test(t)) {
      adicionar("selecionados", "Itens elegíveis");
    } else if (/selecionad/.test(t)) {
      adicionar("selecionados", "Itens selecionados");
    } else if (/produtos listados/.test(t)) {
      adicionar("selecionados", "Produtos listados");
    } else if (/lista oficial/.test(t)) {
      adicionar("selecionados", "Produtos da lista oficial");
    } else if (/produtos da pagina oficial/.test(t)) {
      adicionar("selecionados", "Produtos da página oficial");
    } else if (/toda a selecao|selecao da campanha|produtos da selecao/.test(t)) {
      adicionar("selecionados", "Itens da seleção");
    }
    return chips;
  }

  /* Resumo honesto: tira só o ruído de fonte/teste ("segundo a fonte em…",
     "não testado em checkout" — o selo já diz isso) e, se ainda for longo,
     fica com a primeira frase ou trunca com reticências. Condição só
     genérica (cupom de criador/fora da loja, sem regra de uso escrita)
     vira "não informada", sem inventar regra. */
  function resumoCondicoes(condicoes) {
    var original = texto(condicoes);
    if (!original) return { texto: "Condição não informada — confira na loja antes de pagar", vazia: true, generica: false, truncado: false };
    var limpo = original.replace(/\s+/g, " ")
      .replace(/,?\s*segundo (?:a fonte|o tecnoblog|fonte)[^.;]*/gi, "")
      .replace(/,?\s*conforme (?:condições|exceções) da campanha/gi, "")
      .replace(/;?\s*a própria fonte declara código ainda não testado\.?/gi, "")
      .replace(/candidato (?:divulgado fora da loja, )?não testado(?: em checkout)?[.;]?/gi, "")
      .replace(/\s*não testado em checkout\.?/gi, "")
      .replace(/divulgado fora da loja[.,;]?/gi, "")
      .replace(/\s+([,.;])/g, "$1")
      .replace(/([,;])\s*([.;])/g, "$2")
      .replace(/^[\s,;.]+|[\s,;]+$/g, "")
      .trim();
    /* Curto mas com regra escrita (ex.: "Primeira compra.") não é genérico.
       Texto que declara "condição não informada" sem nenhuma regra escrita
       (Berzerk, Alpha 3IRMAOS) vira o genérico honesto, sem repetir desconto. */
    if (!chipsCondicao(original).length &&
        (limpo.length < 25 || /^(conferir no carrinho|cupom de criador)/i.test(limpo) ||
         /condição não informada/i.test(original))) {
      return {
        texto: "Condição não informada — confira na loja antes de pagar",
        vazia: false, generica: true, truncado: false
      };
    }
    limpo = limpo.charAt(0).toUpperCase() + limpo.slice(1);
    if (limpo.length <= 150) return { texto: limpo, vazia: false, generica: false, truncado: false };
    var primeiraFrase = limpo.split(/\.\s+/)[0];
    if (primeiraFrase.length <= 150) {
      return { texto: primeiraFrase.replace(/\.+$/, "") + "…", vazia: false, generica: false, truncado: true };
    }
    var corte = limpo.slice(0, 147);
    corte = corte.slice(0, corte.lastIndexOf(" ")).replace(/[\s,;]+$/, "");
    return { texto: corte + "…", vazia: false, generica: false, truncado: true };
  }

  function condicaoHTML(cupom, noCard) {
    var resumo = resumoCondicoes(cupom.condicoes);
    var chips = resumo.vazia || resumo.generica ? [] : chipsCondicao(cupom.condicoes);
    var chipsHTML = chips.length
      ? '<span class="condicao-chips">' + chips.map(function (chip) {
          return '<span class="chip">' + (ICONES_CHIP[chip.tipo] || "") + esc(chip.rotulo) + "</span>";
        }).join("") + "</span>"
      : "";
    return '<div class="condicao">' +
      '<span class="condicao-label">Condição de uso</span>' +
      '<span class="condicao-texto' + (resumo.vazia || resumo.generica ? " is-discreta" : "") + '">' +
        esc(resumo.texto) + "</span>" +
      chipsHTML +
      (noCard && resumo.truncado
        ? '<span class="condicao-hint">Texto completo em “Ver detalhes”.</span>' : "") +
      "</div>";
  }

  /* Texto da fonte em linguagem simples na tela (o dado guardado não
     muda): "candidato" vira "não testado ainda". */
  function textoSimples(valor) {
    return texto(valor)
      .replace(/\bcandidatos? não testados?( em checkout)?/gi, "não testado ainda")
      .replace(/\bcandidato divulgado fora da loja/gi, "divulgado fora da loja")
      .replace(/\bcandidatos?\b/gi, "não testado ainda");
  }

  function fonteHTML(item, nomeLoja) {
    if (!item.fonte_nome && !item.fonte_url) return "";
    var nome = esc(item.fonte_nome || "Fonte");
    var destinoFonte = comCodigoAfiliado(item.fonte_url);
    var link = destinoFonte.url
      ? ' <a href="' + esc(destinoFonte.url) + '" target="_blank" rel="' + relDe(destinoFonte) + '"' +
        (nomeLoja ? ' aria-label="ver fonte de ' + esc(nomeLoja) + '"' : "") + ">ver fonte</a>"
      : "";
    return "Fonte: <strong>" + nome + "</strong>" + link;
  }
  /* Validade da oferta: ela não tem campo próprio; se o detalhe/título
     traz prazo, não negar dizendo "não informada". */
  function validadeOfertaTexto(oferta) {
    var textoOferta = (oferta.titulo || "") + " " + (oferta.detalhe || "");
    if (/(válid[oa] até|até \d{1,2}\/\d{1,2}|de \d{1,2} a \d{1,2}\/\d{1,2}|campanha de \d)/i.test(textoOferta)) {
      return "veja o prazo no detalhe acima e confirme na loja";
    }
    return "não informada pela fonte";
  }


  /* ---------- diretório interno (lojas conhecidas do Radar) ---------- */
  /* Domínios que são a mesma loja com endereços diferentes. */
  var DOMINIOS_ALIAS = [
    /* Sem "amazon.com": produto da Amazon EUA não recebe cupom brasileiro. */
    ["shein.com.br", "br.shein.com"],
    ["mercadolivre.com.br", "mercadolibre.com"]
  ];
  function mesmoDominio(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.endsWith("." + b) || b.endsWith("." + a)) return true;
    return DOMINIOS_ALIAS.some(function (grupo) {
      function noGrupo(d) {
        return grupo.some(function (membro) { return d === membro || d.endsWith("." + membro); });
      }
      return noGrupo(a) && noGrupo(b);
    });
  }
  function lojaDiretorioPorId(id) {
    return estado.diretorio.filter(function (l) { return l.id === id; })[0] || null;
  }
  /* Casa um domínio com uma loja do diretório (subdomínio conta:
     especiais.loja.com.br casa com loja.com.br). Desempate: domínio
     exato primeiro, depois mais cupons não expirados. É este casamento
     que faz uma favorita de fora passar a mostrar cupons se a loja
     entrar no diretório depois. */
  function lojaDiretorioPorDominio(dominio) {
    var alvo = texto(dominio).toLowerCase().replace(/^www\./, "");
    if (!alvo) return null;
    var melhor = null;
    var melhorPontos = -1;
    estado.diretorio.forEach(function (loja) {
      var pontos = -1;
      [loja.url, loja.url_cupons].forEach(function (url) {
        var d = dominioDeUrl(url);
        if (!d || !mesmoDominio(alvo, d)) return;
        pontos = Math.max(pontos, d === alvo ? 2 : 1);
      });
      if (pontos < 0) return;
      var total = pontos * 100 + cuponsValidos(loja).length;
      if (total > melhorPontos) { melhorPontos = total; melhor = loja; }
    });
    return melhor;
  }
  function mercadoLivreDiretorio() { return lojaDiretorioPorId(ID_MERCADO_LIVRE); }

  /* ---------- favoritas ("Suas lojas") ---------- */
  /* Domínios genéricos (rede social etc.): várias lojas diferentes podem
     morar neles, então a identidade é a URL inteira, não o domínio. */
  var DOMINIOS_GENERICOS = ["instagram.com", "facebook.com", "fb.com",
    "tiktok.com", "youtube.com", "youtu.be", "x.com", "twitter.com",
    "linktr.ee", "wa.me", "whatsapp.com"];
  function ehDominioGenerico(dominio) {
    return DOMINIOS_GENERICOS.some(function (g) {
      return dominio === g || dominio.endsWith("." + g);
    });
  }
  function normalizarFavorita(bruta) {
    bruta = bruta || {};
    var url = urlSegura(bruta.url);
    if (!url) return null;
    /* Domínio derivado da própria URL, nunca só do campo gravado. */
    var dominio = dominioDeUrl(url);
    if (!dominio) return null;
    var origem = ["diretorio", "busca", "manual"].indexOf(bruta.origem) >= 0
      ? bruta.origem : "manual";
    var favorita = {
      nome: texto(bruta.nome) || dominio,
      dominio: dominio,
      url: url,
      origem: origem,
      adicionadoEm: texto(bruta.adicionadoEm) || hojeISO()
    };
    var urlCupons = urlSegura(bruta.urlCupons);
    if (urlCupons) favorita.urlCupons = urlCupons;
    if (texto(bruta.diretorioId)) favorita.diretorioId = texto(bruta.diretorioId);
    var cuponsLocais = lista(bruta.cuponsLocais).map(normalizarCupom)
      .filter(function (c) { return c.codigo || c.titulo !== "Cupom"; });
    if (cuponsLocais.length) favorita.cuponsLocais = cuponsLocais;
    if (texto(bruta.descricao)) favorita.descricao = texto(bruta.descricao);
    return favorita;
  }
  function ehMercadoLivreFavorita(favorita) {
    return !!favorita && (favorita.diretorioId === ID_MERCADO_LIVRE ||
      ehDominioMercadoLivre(favorita.dominio));
  }
  /* Mesma loja? Por id do diretório, por domínio (fora os genéricos) ou
     pela URL exata. É o que impede duplicar ao favoritar de novo. */
  function mesmaLoja(a, b) {
    if (!a || !b) return false;
    if (a.diretorioId && b.diretorioId && a.diretorioId === b.diretorioId) return true;
    if (a.dominio && b.dominio && !ehDominioGenerico(a.dominio) &&
        mesmoDominio(a.dominio, b.dominio)) return true;
    return a.url === b.url;
  }
  function favoritaExistente(nova) {
    return estado.favoritas.filter(function (f) { return mesmaLoja(f, nova); })[0] || null;
  }
  function salvarFavoritas() {
    salvarJSON(LS_FAVORITAS, estado.favoritas);
    estado.migracaoAdiada = false;
  }
  /* Adiciona sem duplicar. Devolve {resultado: "adicionada"|"ja-estava"|
     "mercado-livre", favorita}. Mercado Livre nunca entra na lista: ele
     já tem o card fixo. Se a loja já estava e a nova traz id do
     diretório que faltava, completa o cadastro existente. */
  function adicionarFavorita(bruta) {
    var nova = normalizarFavorita(bruta);
    if (!nova) return { resultado: "invalida", favorita: null };
    if (ehMercadoLivreFavorita(nova)) return { resultado: "mercado-livre", favorita: null };
    var existente = favoritaExistente(nova);
    if (existente) {
      var mudou = false;
      if (!existente.diretorioId && nova.diretorioId) { existente.diretorioId = nova.diretorioId; mudou = true; }
      if (!existente.urlCupons && nova.urlCupons) { existente.urlCupons = nova.urlCupons; mudou = true; }
      if (mudou) { salvarFavoritas(); renderizarFavoritas(); }
      return { resultado: "ja-estava", favorita: existente };
    }
    estado.favoritas.unshift(nova);
    salvarFavoritas();
    renderizarFavoritas();
    renderizarProdutos();
    return { resultado: "adicionada", favorita: nova };
  }
  function removerFavorita(alvo) {
    var antes = estado.favoritas.length;
    estado.favoritas = estado.favoritas.filter(function (f) { return !mesmaLoja(f, alvo); });
    if (estado.favoritas.length === antes) return false;
    salvarFavoritas();
    renderizarFavoritas();
    renderizarProdutos();
    return true;
  }
  function favoritaDoDiretorio(loja, origem) {
    return {
      nome: loja.nome,
      dominio: dominioDeUrl(loja.url),
      url: loja.url,
      urlCupons: loja.url_cupons || undefined,
      diretorioId: loja.id,
      origem: origem || "diretorio",
      adicionadoEm: hojeISO()
    };
  }

  /* Migração do conceito antigo, uma vez só: favoritos por id
     (radar_favoritos_v1) e itens manuais (radar_itens_locais_v1) viram
     favoritas. As chaves antigas NÃO são apagadas (reserva), e a chave
     nova existir — mesmo vazia — marca que já migrou, para uma favorita
     removida não ressuscitar na próxima visita. Se os dados do
     diretório não carregaram e há ids antigos para resolver, a migração
     fica só em memória e tenta de novo na próxima visita, em vez de
     gravar uma lista incompleta. */
  function migrarFavoritasAntigas() {
    if (chaveExiste(LS_FAVORITAS)) {
      estado.favoritas = lista(lerJSON(LS_FAVORITAS, []))
        .map(normalizarFavorita).filter(Boolean)
        .filter(function (f) { return !ehMercadoLivreFavorita(f); });
      return;
    }
    var idsAntigos = lista(lerJSON(LS_FAVORITOS_ANTIGOS, [])).map(texto).filter(Boolean);
    var locaisAntigos = lista(lerJSON(LS_LOCAIS_ANTIGOS, []));
    var migradas = [];
    var naoResolvidos = 0;
    idsAntigos.forEach(function (id) {
      if (id === ID_MERCADO_LIVRE) return; /* já é o card fixo */
      var loja = lojaDiretorioPorId(id);
      if (!loja) { naoResolvidos += 1; return; }
      migradas.push(favoritaDoDiretorio(loja, "diretorio"));
    });
    locaisAntigos.forEach(function (item) {
      item = item || {};
      var url = urlSegura(item.url);
      if (!url) return;
      var doDiretorio = lojaDiretorioPorDominio(dominioDeUrl(url));
      migradas.push({
        nome: texto(item.nome) || dominioDeUrl(url),
        dominio: dominioDeUrl(url),
        url: url,
        urlCupons: urlSegura(item.url_cupons) || undefined,
        diretorioId: doDiretorio ? doDiretorio.id : undefined,
        origem: "manual",
        adicionadoEm: hojeISO(),
        cuponsLocais: lista(item.cupons),
        descricao: texto(item.descricao) || undefined
      });
    });
    /* Dedupe entre migradas (ex.: favorita antiga + item manual da
       mesma loja) e fora o Mercado Livre. Na duplicada, cupons guardados
       pela pessoa e descrição são fundidos na que fica — dedupe não pode
       apagar cupom manual. */
    estado.favoritas = [];
    migradas.map(normalizarFavorita).filter(Boolean).forEach(function (f) {
      if (ehMercadoLivreFavorita(f)) return;
      var existente = favoritaExistente(f);
      if (!existente) { estado.favoritas.push(f); return; }
      lista(f.cuponsLocais).forEach(function (c) {
        var jaTem = lista(existente.cuponsLocais).some(function (outro) {
          return outro.codigo && c.codigo &&
            normalizar(outro.codigo) === normalizar(c.codigo);
        });
        if (!jaTem) {
          existente.cuponsLocais = lista(existente.cuponsLocais).concat([c]);
        }
      });
      if (!existente.descricao && f.descricao) existente.descricao = f.descricao;
      if (!existente.diretorioId && f.diretorioId) existente.diretorioId = f.diretorioId;
      if (!existente.urlCupons && f.urlCupons) existente.urlCupons = f.urlCupons;
    });
    if (naoResolvidos > 0 && !estado.dadosCarregados) {
      estado.migracaoAdiada = true;
      return;
    }
    if (naoResolvidos > 0 && estado.dadosFalharam) {
      /* Parte do diretório não carregou: não grava ainda, tenta depois. */
      estado.migracaoAdiada = true;
      return;
    }
    salvarFavoritas();
  }

  /* Loja "montada" para renderizar card/modal: favorita + cupons do
     diretório casados por diretorioId ou domínio + cupons guardados
     pela pessoa na migração. */
  function lojaDaFavorita(favorita) {
    var diretorio = (favorita.diretorioId && lojaDiretorioPorId(favorita.diretorioId)) ||
      lojaDiretorioPorDominio(favorita.dominio);
    var cupons = [];
    if (diretorio) cupons = cupons.concat(diretorio.cupons);
    lista(favorita.cuponsLocais).forEach(function (c) {
      var jaTem = cupons.some(function (outro) {
        return outro.codigo && c.codigo &&
          normalizar(outro.codigo) === normalizar(c.codigo);
      });
      if (!jaTem) cupons.push(c);
    });
    return {
      id: diretorio ? diretorio.id : "favorita-" + favorita.dominio,
      nome: favorita.nome,
      tipo: diretorio ? diretorio.tipo : null,
      categorias: diretorio ? diretorio.categorias : [],
      url: favorita.url,
      url_cupons: favorita.urlCupons || (diretorio ? diretorio.url_cupons : null),
      instagram: diretorio ? diretorio.instagram : null,
      descricao: favorita.descricao || (diretorio ? diretorio.descricao : ""),
      ofertas: diretorio ? diretorio.ofertas : [],
      cupons: cupons,
      observacao: diretorio ? diretorio.observacao : null,
      diretorio: diretorio,
      favorita: favorita
    };
  }

  /* ---------- card de loja (favorita e Mercado Livre fixo) ---------- */
  function destaqueCupomHTML(loja) {
    /* Mercado Livre: nada de cupom individual não verificado. O caminho
       é a central oficial de cupons (com afiliado), onde os cupons da
       conta da pessoa aparecem lá dentro. */
    if (loja.id === ID_MERCADO_LIVRE) {
      var central = destinoCuponsLoja(loja);
      return '<div class="best">' +
        '<span class="best-label">Central de cupons</span>' +
        '<span class="best-title">Cupons direto na central oficial do Mercado Livre</span>' +
        '<span class="best-meta">Os cupons disponíveis aparecem lá dentro, conforme a sua conta. ' +
        "Toque para abrir — pode abrir no app do Mercado Livre.</span>" +
        (central.url
          ? '<a class="btn btn-small btn-primary" href="' + esc(central.url) +
            '" target="_blank" rel="' + relDe(central) + '">' + ICONE_EXTERNO +
            "Abrir central de cupons do Mercado Livre</a>"
          : "") +
        "</div>";
    }
    var cupom = melhorCupom(loja);
    var oferta = loja.ofertas[0] || null;
    if (cupom) {
      var dc = destinoCupom(loja, cupom);
      var statusCupom = statusEfetivo(cupom);
      var validos = cuponsValidos(loja).length;
      return '<div class="best">' +
        '<span class="best-label">' + (statusCupom === "expirado" ? "Cupom que já venceu" : "Melhor cupom") + "</span>" +
        '<span class="best-title">' + esc(cupom.titulo) + (cupom.desconto ? " — " + esc(cupom.desconto) : "") + "</span>" +
        seloComSignificadoHTML(statusCupom) +
        (cupom.codigo
          ? '<span class="best-code-row"><span class="code">' + esc(cupom.codigo) + "</span>" +
            /* Expirado é só histórico: sem botão de copiar nem de usar. */
            (statusCupom !== "expirado"
              ? '<button type="button" class="btn btn-small" data-copiar="' + esc(cupom.codigo) +
                '" aria-label="Copiar cupom de ' + esc(loja.nome) + '">' + ICONE_COPIAR + "Copiar cupom</button>"
              : "") + "</span>"
          : '<span class="best-meta">Sem código: o desconto é aplicado na página da loja.</span>') +
        condicaoHTML(cupom, true) +
        cupomMetaHTML(cupom) +
        (validos > 1
          ? '<span class="best-meta">Tem mais cupons em “Ver detalhes”.</span>' : "") +
        (dc.url && statusCupom !== "expirado" ? '<a class="btn btn-small btn-primary" href="' + esc(dc.url) + '" target="_blank" rel="' + relDe(dc) + '" aria-label="Usar na loja: ' + esc(loja.nome) + '">' + ICONE_EXTERNO + "Usar na loja</a>" : "") +
        lembreteCupomHTML(loja, cupom) +
        (statusCupom === "expirado" ? '<span class="best-meta">Esse cupom já venceu; fica aqui só para você ver.</span>' : "") +
        "</div>";
    }
    if (oferta) {
      return '<div class="best"><span class="best-label">Promoção</span>' +
        '<span class="best-title">' + esc(oferta.titulo) + "</span>" +
        (oferta.detalhe ? '<span class="best-meta">' + esc(oferta.detalhe) + "</span>" : "") +
        (formatarData(oferta.conferido_em)
          ? '<span class="cupom-meta"><span><strong>Conferido em:</strong> ' + esc(formatarData(oferta.conferido_em)) + "</span>" +
            "<span><strong>Validade:</strong> " + esc(validadeOfertaTexto(oferta)) + "</span></span>"
          : "") +
        "</div>";
    }
    return "";
  }

  function cardLojaHTML(loja, opcoes) {
    opcoes = opcoes || {};
    var destino = destinoLoja(loja);
    /* Página de cupons da loja, quando conhecida: no Mercado Livre já
       sai com o código de afiliado, mesmo sem copiar cupom. */
    var destinoCupons = loja.url_cupons ? destinoCuponsLoja(loja) : null;
    var dominio = dominioDeUrl(loja.url);
    var tags = "";
    if (opcoes.fixo) tags += '<span class="tag tag-fixo">Sempre no Radar</span>';
    if (loja.diretorio || (opcoes.fixo && !estado.dadosFalharam)) {
      tags += '<span class="tag">Cupons no Radar</span>';
    } else if (estado.dadosCarregados) {
      tags += '<span class="tag tag-local">Ainda sem cupons aqui</span>';
    }
    loja.categorias.slice(0, 2).forEach(function (c) {
      tags += '<span class="tag">' + esc(rotuloCategoria(c)) + "</span>";
    });

    var corpo = destaqueCupomHTML(loja);
    if (!corpo && !opcoes.fixo && estado.dadosCarregados && !loja.diretorio) {
      corpo = '<div class="best"><span class="best-label">Cupons</span>' +
        '<span class="best-meta">Ainda não achamos cupons desta loja. ' +
        "Quando aparecer um, ele entra aqui sozinho.</span>" +
        '<button type="button" class="btn btn-small" data-colar-link-loja="' + esc(loja.nome) + '">Monitorar preço de um produto dela</button></div>';
    } else if (!corpo && estado.dadosFalharam && !loja.diretorio) {
      /* Dados não carregaram: nada de "carregando" eterno nem de fingir
         conferência — os links da loja seguem funcionando. */
      corpo = '<div class="best"><span class="best-label">Cupons</span>' +
        '<span class="best-meta">Não consegui carregar os cupons do Radar agora. ' +
        "Os links da loja aqui embaixo continuam funcionando.</span></div>";
    } else if (!corpo && estado.dadosCarregados) {
      var conferido = formatarData(ultimaConferencia(loja));
      corpo = '<div class="best"><span class="best-label">Cupons</span>' +
        '<span class="best-meta">Nenhum cupom valendo na última conferência' +
        (conferido ? " (" + esc(conferido) + ")" : "") + ".</span></div>";
    } else if (!corpo) {
      corpo = '<div class="best"><span class="best-meta">Carregando os cupons do Radar…</span></div>';
    }

    return '<article class="card' + (opcoes.fixo ? " card-ml" : "") + '" data-card-loja="' + esc(loja.id) + '">' +
      '<div class="card-head">' + avatarLojaHTML(loja) + "<h3>" + esc(loja.nome) + "</h3>" +
      (opcoes.fixo ? "" :
        '<span class="fav-marca" aria-hidden="true">' + ICONE_ESTRELA + "</span>") +
      "</div>" +
      (dominio ? '<p class="card-dominio">' + esc(dominio) + "</p>" : "") +
      (tags ? '<div class="card-tags">' + tags + "</div>" : "") +
      (loja.descricao ? '<p class="card-desc">' + esc(loja.descricao) + "</p>" : "") +
      corpo +
      (opcoes.fixo ? '<p class="disclosure">' + esc(textoDisclosure()) + "</p>" : "") +
      '<div class="card-foot">' +
        '<button type="button" class="btn" data-detalhes="' + esc(loja.id) +
          '" aria-label="Ver detalhes de ' + esc(loja.nome) + '">Ver detalhes</button>' +
        (destinoCupons && destinoCupons.url
          ? '<a class="btn btn-cupons" href="' + esc(destinoCupons.url) + '" target="_blank" rel="' + relDe(destinoCupons) + '" ' +
            (opcoes.fixo
              ? 'aria-label="Ver cupons no app: abrir a central de cupons do Mercado Livre">' + ICONE_EXTERNO + "Ver cupons no app</a>"
              : 'aria-label="Ver cupons de ' + esc(loja.nome) + '">' + ICONE_EXTERNO + "Ver cupons</a>")
          : "") +
        (destino.url ? '<a class="btn" href="' + esc(destino.url) + '" target="_blank" rel="' + relDe(destino) + '" ' +
          'aria-label="Ir para a loja: ' + esc(loja.nome) + '">' + ICONE_EXTERNO + "Ir para a loja</a>" : "") +
        (opcoes.fixo ? "" :
          '<button type="button" class="btn btn-danger" data-remover-favorita="' + esc(loja.favorita.url) + '" ' +
          'aria-label="Remover ' + esc(loja.nome) + ' das suas lojas">Remover</button>') +
      "</div></article>";
  }

  function renderizarFavoritas() {
    if (!el["grade-favoritas"]) return;
    var lojas = estado.favoritas.map(lojaDaFavorita);
    el["grade-favoritas"].innerHTML = lojas.map(function (loja) {
      return cardLojaHTML(loja, {});
    }).join("");
    if (el["suas-lojas-vazio"]) el["suas-lojas-vazio"].hidden = lojas.length > 0;
    /* Salvar/remover loja muda o filtro "Suas lojas" e os botões
       "Salvar" do feed: a home acompanha na hora. */
    renderizarHome();
  }

  /* Card fixo do Mercado Livre: sempre visível, mesmo se os dados do
     diretório falharem (aí entram só os links do config, com afiliado). */
  function lojaMercadoLivre() {
    var diretorio = mercadoLivreDiretorio();
    if (diretorio) {
      var loja = normalizarLoja(diretorio, "marketplace");
      loja.diretorio = diretorio;
      loja.favorita = null;
      return loja;
    }
    return {
      id: ID_MERCADO_LIVRE,
      nome: "Mercado Livre",
      tipo: "marketplace",
      categorias: [],
      url: "https://www.mercadolivre.com.br/",
      url_cupons: urlSegura(CONFIG.mercadoLivreCuponsUrl) || "https://www.mercadolivre.com.br/ofertas/cupons",
      instagram: null,
      descricao: "",
      ofertas: [],
      cupons: [],
      observacao: null,
      diretorio: null,
      favorita: null
    };
  }
  function renderizarMercadoLivre() {
    if (!el["card-mercado-livre"]) return;
    el["card-mercado-livre"].innerHTML = cardLojaHTML(lojaMercadoLivre(), { fixo: true });
  }

  /* ---------- modal de detalhes ---------- */
  function lojaParaDetalhes(id) {
    if (id === ID_MERCADO_LIVRE) return lojaMercadoLivre();
    var favorita = estado.favoritas.filter(function (f) {
      return lojaDaFavorita(f).id === id;
    })[0];
    if (favorita) return lojaDaFavorita(favorita);
    var diretorio = lojaDiretorioPorId(id);
    if (diretorio) {
      var loja = normalizarLoja(diretorio, diretorio.tipo);
      loja.diretorio = diretorio;
      loja.favorita = null;
      return loja;
    }
    return null;
  }

  function abrirDetalhes(id) {
    var loja = lojaParaDetalhes(id);
    if (!loja || !el["modal-conteudo"]) return;
    var destino = destinoLoja(loja);
    var destinoCupons = loja.url_cupons ? destinoCuponsLoja(loja) : null;
    var dominio = dominioDeUrl(loja.url);
    var ehML = loja.id === ID_MERCADO_LIVRE;
    var html = '<div class="modal-cabeca">' + avatarLojaHTML(loja) +
      "<h2 id=\"modal-titulo\">" + esc(loja.nome) + "</h2></div>" +
      (dominio ? '<p class="card-dominio">' + esc(dominio) + "</p>" : "") +
      '<div class="card-tags">' +
      (ehML ? '<span class="tag tag-fixo">Sempre no Radar</span>' : "") +
      loja.categorias.map(function (c) { return '<span class="tag">' + esc(rotuloCategoria(c)) + "</span>"; }).join("") +
      (loja.tipo && TIPOS[loja.tipo] ? '<span class="tag">' + esc(TIPOS[loja.tipo]) + "</span>" : "") +
      "</div>" +
      (loja.descricao ? '<p class="card-desc">' + esc(loja.descricao) + "</p>" : "") +
      (loja.cupons.length ? "<p>" + seloComSignificadoHTML(statusDaLoja(loja)) + "</p>" : "") +
      '<div class="detail-actions">' +
      (destino.url ? '<a class="btn btn-primary" href="' + esc(destino.url) + '" target="_blank" rel="' + relDe(destino) + '" aria-label="Ir para a loja: ' + esc(loja.nome) + '">' + ICONE_EXTERNO + "Ir para a loja</a>" : "") +
      (destinoCupons && destinoCupons.url
        ? '<a class="btn btn-cupons" href="' + esc(destinoCupons.url) + '" target="_blank" rel="' + relDe(destinoCupons) + '" ' +
          (ehML
            ? 'aria-label="Abrir central de cupons do Mercado Livre">' + ICONE_EXTERNO + "Abrir central de cupons do Mercado Livre</a>"
            : 'aria-label="Página de cupons da loja: ' + esc(loja.nome) + '">' + ICONE_EXTERNO + "Página de cupons da loja</a>")
        : "") +
      (loja.instagram ? '<span class="detail-meta">Instagram: <strong>' + esc(loja.instagram) + "</strong></span>" : "") +
      (loja.favorita
        ? '<button type="button" class="btn btn-danger" data-remover-favorita="' + esc(loja.favorita.url) +
          '" aria-label="Remover das suas lojas: ' + esc(loja.nome) + '">Remover das suas lojas</button>'
        : loja.diretorio && !ehML && !lojaEstaSalva(loja)
          ? '<button type="button" class="btn btn-primary" data-favoritar-loja="' + esc(loja.id) +
            '" aria-label="Salvar nas suas lojas: ' + esc(loja.nome) + '">' + ICONE_ESTRELA + "Salvar nas suas lojas</button>"
          : "") +
      "</div>" +
      (ehML ? '<p class="disclosure">' + esc(textoDisclosure()) + "</p>" : "");

    html += "<h3>Cupons</h3>";
    if (ehML) {
      html += '<p class="modal-note">Os cupons do Mercado Livre ficam na central oficial: ' +
        "os disponíveis para a sua conta aparecem lá dentro. O Radar não lista código " +
        "individual do Mercado Livre sem verificar na própria loja.</p>";
    } else if (loja.cupons.length) {
      html += cuponsOrdenados(loja).map(function (c) { return cupomDetalheHTML(loja, c); }).join("");
    } else if (!estado.dadosCarregados && estado.dadosFalharam) {
      html += '<p class="modal-note">Não consegui carregar os cupons do Radar agora. Os links da loja acima continuam funcionando.</p>';
    } else if (!estado.dadosCarregados) {
      html += '<p class="modal-note">Carregando os cupons do Radar…</p>';
    } else if (loja.diretorio || ehML) {
      html += '<p class="modal-note">Nenhum cupom valendo na última conferência. Se aparecer um, ele entra aqui com a data em que foi conferido.</p>';
    } else {
      html += '<p class="modal-note">Ainda não achamos cupons desta loja. ' +
        "Quando aparecer um, ele entra aqui sozinho.</p>" +
        '<div class="detail-actions"><button type="button" class="btn" data-colar-link-loja="' +
        esc(loja.nome) + '">Monitorar preço de um produto dela</button></div>';
    }

    if (loja.ofertas.length) {
      html += "<h3>Promoções</h3>" + loja.ofertas.map(function (oferta) {
        var fonte = fonteHTML(oferta, loja.nome);
        return '<div class="detail-item"><h4>' + esc(oferta.titulo) + "</h4>" +
          (oferta.detalhe ? '<p class="detail-meta">' + esc(oferta.detalhe) + "</p>" : "") +
          (oferta.conferido_em ? '<p class="detail-meta"><strong>Conferido em:</strong> ' + esc(formatarData(oferta.conferido_em)) + "</p>" +
            '<p class="detail-meta"><strong>Validade:</strong> ' + esc(validadeOfertaTexto(oferta)) + "</p>" : "") +
          (fonte ? '<p class="detail-meta">' + fonte + "</p>" : "") + "</div>";
      }).join("");
    }
    if (loja.observacao) {
      html += '<h3>Observação</h3><p class="modal-note">' + esc(textoSimples(loja.observacao)) + "</p>";
    }
    el["modal-conteudo"].innerHTML = html;
    /* Nome acessível do diálogo vem do h2#modal-titulo (aria-labelledby). */
    estado.ultimoFoco = document.activeElement;
    el["modal-backdrop"].hidden = false;
    document.body.style.overflow = "hidden";
    el["modal-fechar"].focus();
  }

  function fecharModal(focoReserva) {
    el["modal-backdrop"].hidden = true;
    document.body.style.overflow = "";
    if (estado.ultimoFoco && estado.ultimoFoco.isConnected) {
      estado.ultimoFoco.focus();
    } else if (typeof focoReserva === "function") {
      focoReserva();
    } else {
      focarTituloSecao("suas-lojas");
    }
    estado.ultimoFoco = null;
  }

  if (el["modal-fechar"]) el["modal-fechar"].addEventListener("click", fecharModal);
  if (el["modal-backdrop"]) {
    el["modal-backdrop"].addEventListener("click", function (e) {
      if (e.target === el["modal-backdrop"]) fecharModal();
    });
  }
  document.addEventListener("keydown", function (e) {
    if (!el["modal-backdrop"] || el["modal-backdrop"].hidden) return;
    if (e.key === "Escape") { fecharModal(); return; }
    if (e.key === "Tab") {
      var focaveis = el.modal.querySelectorAll(
        'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])');
      if (!focaveis.length) return;
      var primeiro = focaveis[0];
      var ultimo = focaveis[focaveis.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    }
  });

  function cupomDetalheHTML(loja, cupom) {
    var destino = destinoCupom(loja, cupom);
    var status = statusEfetivo(cupom);
    var partes = ['<div class="detail-item">',
      "<h4>" + esc(cupom.titulo) + (cupom.desconto ? " — " + esc(cupom.desconto) : "") + "</h4>",
      "<p>" + seloComSignificadoHTML(status) + "</p>"];
    if (cupom.codigo) {
      partes.push('<span class="best-code-row"><span class="code">' + esc(cupom.codigo) + "</span>" +
        /* Expirado é só histórico: sem botão de copiar nem de usar. */
        (status !== "expirado"
          ? '<button type="button" class="btn btn-small" data-copiar="' + esc(cupom.codigo) +
            '" aria-label="Copiar cupom de ' + esc(loja.nome) + '">' + ICONE_COPIAR + "Copiar cupom</button>"
          : "") + "</span>");
    } else {
      partes.push('<p class="detail-meta">Sem código: o desconto é aplicado na página da loja.</p>');
    }
    partes.push(condicaoHTML(cupom, false));
    /* Texto completo da fonte, quando o resumo encurtou ou generalizou;
       se o resumo já é o texto inteiro, não repete a mesma frase. */
    var resumoModal = resumoCondicoes(cupom.condicoes);
    if (cupom.condicoes &&
        normalizar(resumoModal.texto.replace(/[.…\s]+$/, "")) !==
          normalizar(cupom.condicoes.replace(/[.\s]+$/, ""))) {
      partes.push('<p class="detail-meta"><strong>Condições (texto completo da fonte):</strong> ' +
        esc(textoSimples(cupom.condicoes)) + "</p>");
    }
    partes.push(cupomMetaHTML(cupom));
    var fonte = fonteHTML(cupom, loja.nome);
    if (fonte) partes.push('<p class="detail-meta">' + fonte + "</p>");
    if (status === "candidato") {
      partes.push('<p class="detail-meta">Esse cupom foi achado fora da loja e <strong>ainda não foi testado</strong>. Pode não funcionar — confira o desconto antes de pagar.</p>');
    }
    if (status === "expirado") {
      partes.push('<p class="detail-meta">Esse cupom já venceu — não tente usar.</p>');
    }
    if (status !== "expirado") {
      partes.push('<div class="detail-actions">' +
        (destino.url ? '<a class="btn btn-small btn-primary" href="' + esc(destino.url) +
          '" target="_blank" rel="' + relDe(destino) + '" aria-label="Usar na loja: ' + esc(loja.nome) + '">' + ICONE_EXTERNO + "Usar na loja</a>" : "") +
        lembreteCupomHTML(loja, cupom) + "</div>");
    }
    if (loja.id === "mercado-livre") {
      partes.push('<p class="disclosure">' + esc(textoDisclosure()) + "</p>");
    }
    partes.push("</div>");
    return partes.join("");
  }

  /* ---------- contagem anônima de uso (copiar / lembrar) ----------
     Só o total agregado por origem do link (?origem= ou utm_source=,
     ex.: "compartilhar"; sem código = "direto"). Não vai código do
     cupom, loja, cookie nem identificador nenhum — ver
     netlify/functions/contagem.mjs e privacidade.html. Se a função
     falhar, o site segue normal: contar nunca bloqueia o uso. */
  var ORIGEM_USO = (function () {
    var codigo = "";
    try {
      var params = new URLSearchParams(window.location.search);
      codigo = (params.get("origem") || params.get("utm_source") || "").trim().toLowerCase();
      if (/^[a-z0-9-]{1,32}$/.test(codigo)) {
        try { window.sessionStorage.setItem("radar-origem-uso", codigo); } catch (e) { /* sem storage, vale só nesta página */ }
        return codigo;
      }
      codigo = window.sessionStorage.getItem("radar-origem-uso") || "";
    } catch (e) { codigo = ""; }
    return /^[a-z0-9-]{1,32}$/.test(codigo) ? codigo : "direto";
  })();
  function contarUso(acao) {
    try {
      var corpo = JSON.stringify({ acao: acao, origem: ORIGEM_USO });
      if (navigator.sendBeacon) {
        navigator.sendBeacon("/.netlify/functions/contagem",
          new Blob([corpo], { type: "application/json" }));
      } else {
        fetch("/.netlify/functions/contagem", {
          method: "POST", body: corpo, keepalive: true,
          headers: { "content-type": "application/json" }
        }).catch(function () { /* contagem nunca quebra o site */ });
      }
    } catch (e) { /* idem */ }
  }
  /* Um listener só, no documento: pega copiar/lembrar em card, trilho e
     modal, sem contar duas vezes (cada botão é de um tipo só). Conta o
     clique no botão; o link do Google Agenda segue o caminho normal. */
  document.addEventListener("click", function (e) {
    if (!e.target || !e.target.closest) return;
    if (e.target.closest("[data-copiar]")) contarUso("copiar");
    else if (e.target.closest("[data-lembrete], .lembrete-google")) contarUso("lembrar");
  }, true);

  /* ---------- copiar cupom ---------- */
  function copiarTexto(textoCopiar) {
    function sucesso() { toast("Cupom " + textoCopiar + " copiado."); }
    function falha() { toast("Não consegui copiar. Anote o código: " + textoCopiar); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(textoCopiar).then(sucesso, function () { copiarFallback(textoCopiar, sucesso, falha); });
    } else {
      copiarFallback(textoCopiar, sucesso, falha);
    }
  }
  function copiarTextoGenerico(textoCopiar, mensagemSucesso) {
    function sucesso() { toast(mensagemSucesso); }
    function falha() { toast("Não consegui copiar automaticamente. Selecione o texto e copie manualmente."); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(textoCopiar).then(sucesso, function () { copiarFallback(textoCopiar, sucesso, falha); });
    } else {
      copiarFallback(textoCopiar, sucesso, falha);
    }
  }
  function copiarFallback(textoCopiar, sucesso, falha) {
    try {
      var area = document.createElement("textarea");
      area.value = textoCopiar;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(area);
      if (ok) sucesso(); else falha();
    } catch (e) { falha(); }
  }


  /* ---------- busca de loja pelo nome ----------
     1) Casa no diretório interno (nome, apelido, domínio, Instagram),
        sem acento/caixa. Candidato do diretório já traz os cupons.
     2) Candidatos externos vêm da função buscar-loja. Se houve casamento
        exato no diretório, a função NÃO é chamada de cara: aparece um
        botão "Ver outras opções na web" (sob demanda). Sem casamento
        exato, chama direto. Domínio já mostrado nunca se repete. */
  var APELIDOS = {
    "mercado-livre": ["mercado livre", "mercadolivre"],
    "magalu": ["magazine luiza", "magalu"],
    "alpha-co": ["alpha"],
    "lojas-renner": ["renner"],
    "nike-brasil": ["nike"],
    "berzerk-oversized": ["berzerk"],
    "casas-bahia": ["casas bahia"],
    "amazon-brasil": ["amazon"],
    "shein-brasil": ["shein"],
    "samsung-brasil": ["samsung"],
    "insider-store": ["insider"],
    "black-dragon-esporte": ["black dragon"]
  };
  function tokensDe(s) {
    return normalizar(s).split(/[^a-z0-9]+/).filter(Boolean);
  }
  function pontuarDiretorio(loja, termoNorm) {
    var nome = normalizar(loja.nome);
    var idEspacos = normalizar(loja.id).replace(/-/g, " ");
    var dominio = dominioDeUrl(loja.url);
    var baseDominio = dominio.split(".")[0];
    var apelidos = APELIDOS[loja.id] || [];
    if (termoNorm === nome || termoNorm === idEspacos ||
        termoNorm === dominio || termoNorm === baseDominio ||
        apelidos.indexOf(termoNorm) >= 0) return 100;
    var tokensNome = tokensDe(loja.nome);
    var tokensTermo = tokensDe(termoNorm);
    if (tokensTermo.length === 1 && tokensNome.indexOf(tokensTermo[0]) >= 0) return 85;
    if (tokensTermo.length > 1 &&
        tokensTermo.every(function (t) { return tokensNome.indexOf(t) >= 0; })) return 85;
    var instagram = normalizar(loja.instagram || "").replace(/^@/, "");
    if (instagram && termoNorm === instagram) return 85;
    if (nome.indexOf(termoNorm) === 0 || baseDominio.indexOf(termoNorm.replace(/\s+/g, "")) === 0) return 60;
    if (nome.indexOf(termoNorm) >= 0 || dominio.indexOf(termoNorm.replace(/\s+/g, "")) >= 0) return 40;
    return 0;
  }
  function buscarNoDiretorio(termo) {
    var termoNorm = normalizar(termo).replace(/\s+/g, " ").trim();
    if (!termoNorm) return [];
    return estado.diretorio
      .map(function (loja) { return { loja: loja, pontos: pontuarDiretorio(loja, termoNorm) }; })
      .filter(function (r) { return r.pontos >= 40; })
      .sort(function (a, b) {
        return b.pontos - a.pontos || a.loja.nome.localeCompare(b.loja.nome, "pt-BR");
      })
      .slice(0, 5);
  }

  var buscaSeq = 0;
  var buscandoExterno = false;
  function feedbackBusca(mensagem, erro) {
    if (!el["feedback-busca"]) return;
    el["feedback-busca"].textContent = mensagem;
    el["feedback-busca"].classList.toggle("is-error", !!erro);
  }
  function candidatoDoDiretorio(resultado) {
    var loja = resultado.loja;
    return {
      nome: loja.nome,
      dominio: dominioDeUrl(loja.url),
      url: loja.url,
      titulo: "",
      descricao: loja.descricao || "",
      fonte: "diretorio",
      diretorioId: loja.id,
      pontos: resultado.pontos,
      cuponsValidos: cuponsValidos(loja).length
    };
  }
  function candidatoExterno(bruto) {
    bruto = bruto || {};
    var url = urlSegura(bruto.url);
    if (!url) return null;
    /* Domínio derivado da URL do candidato, não do campo solto. */
    var dominio = dominioDeUrl(url);
    if (!dominio) return null;
    return {
      nome: texto(bruto.nome) || dominio,
      dominio: dominio,
      url: url,
      titulo: texto(bruto.titulo).slice(0, 140),
      descricao: texto(bruto.descricao).slice(0, 220),
      /* "dominio-provavel": a função derivou o domínio do nome e confirmou
         que a página inicial casa com ele. Continua sugestão a confirmar —
         nunca selo de oficial/verificado. Qualquer outro valor vira busca. */
      fonte: bruto.fonte === "dominio-provavel" ? "dominio-provavel" : "busca",
      diretorioId: null,
      pontos: 0,
      cuponsValidos: 0
    };
  }
  function candidatoJaSalvo(candidato) {
    if (candidato.diretorioId === ID_MERCADO_LIVRE ||
        ehDominioMercadoLivre(candidato.dominio)) return "mercado-livre";
    var comoFavorita = normalizarFavorita({
      nome: candidato.nome, url: candidato.url,
      diretorioId: candidato.diretorioId || undefined, origem: "busca"
    });
    return favoritaExistente(comoFavorita) ? "suas-lojas" : "";
  }
  function candidatoHTML(candidato, indice) {
    var destino = comCodigoAfiliado(candidato.url);
    var salvo = candidatoJaSalvo(candidato);
    var seloFonte = candidato.fonte === "diretorio"
      ? '<span class="tag tag-conhecida">Já está no Radar</span>' +
        (candidato.cuponsValidos > 0
          ? '<span class="tag">' + candidato.cuponsValidos + (candidato.cuponsValidos === 1 ? " cupom aqui" : " cupons aqui") + "</span>"
          : '<span class="tag">Sem cupom valendo agora</span>')
      : candidato.fonte === "dominio-provavel"
        ? '<span class="tag tag-local">Endereço provável — confira</span>'
        : '<span class="tag tag-local">Sugestão da busca — confira</span>';
    var acao;
    if (salvo === "mercado-livre") {
      acao = '<button type="button" class="btn btn-primary" data-ir-mercado-livre="1">Ver no card do Mercado Livre</button>';
    } else if (salvo === "suas-lojas") {
      acao = '<span class="candidato-salvo">' + ICONE_CHECK + "Já está nas suas lojas</span>";
    } else {
      acao = '<button type="button" class="btn btn-primary" data-confirmar-candidato="' + indice +
        '" aria-label="Salvar esta loja: ' + esc(candidato.nome) + '">Salvar esta loja</button>';
    }
    return '<article class="candidato">' +
      '<div class="candidato-head">' +
      avatarLojaHTML({ id: candidato.diretorioId || "", nome: candidato.nome, url: candidato.url }) +
      "<h3>" + esc(candidato.nome) + "</h3>" + seloFonte + "</div>" +
      '<p class="card-dominio">' + esc(candidato.dominio) + "</p>" +
      (candidato.titulo && normalizar(candidato.titulo) !== normalizar(candidato.nome)
        ? '<p class="candidato-titulo">' + esc(candidato.titulo) + "</p>" : "") +
      (candidato.descricao ? '<p class="candidato-desc">' + esc(candidato.descricao) + "</p>" : "") +
      '<div class="candidato-acoes">' + acao +
      (destino.url
        ? '<a class="btn" href="' + esc(destino.url) + '" target="_blank" rel="' + relDe(destino) + '" ' +
          'aria-label="Abrir para conferir: ' + esc(candidato.nome) + '">' +
          ICONE_EXTERNO + "Abrir para conferir</a>" : "") +
      "</div>" +
      (destino.afiliado ? '<p class="disclosure">' + esc(textoDisclosure()) + "</p>" : "") +
      "</article>";
  }
  /* estadoBusca: {termo, candidatos, fase: "diretorio"|"buscando"|
     "pronto"|"erro", mensagemExtra, mostrarOutras} */
  function renderizarResultados(estadoBusca) {
    var caixa = el["resultados-busca"];
    if (!caixa) return;
    estado.candidatos = estadoBusca.candidatos;
    caixa.hidden = false;
    var html = '<h2 class="resultados-titulo" tabindex="-1">É alguma destas?</h2>';
    if (estadoBusca.candidatos.length) {
      html += '<p class="resultados-nota">Confira o endereço de cada uma antes de salvar. ' +
        "Sugestão da busca pode não ser a loja oficial.</p>" +
        estadoBusca.candidatos.map(candidatoHTML).join("");
    }
    if (estadoBusca.fase === "buscando") {
      html += '<p class="resultados-nota" role="status">Procurando outras opções na web…</p>';
    }
    if (estadoBusca.mostrarOutras) {
      html += '<p class="resultados-outras"><button type="button" class="btn" id="ver-outras-opcoes">' +
        "Não é essa? Ver outras opções na web</button></p>";
    }
    if (estadoBusca.mensagemExtra) {
      html += '<p class="resultados-nota">' + esc(estadoBusca.mensagemExtra) + "</p>";
    }
    caixa.innerHTML = html;
    var outras = document.getElementById("ver-outras-opcoes");
    if (outras) {
      outras.addEventListener("click", function () {
        buscarExternos(estadoBusca.termo, estadoBusca.candidatos);
      });
    }
  }
  function esconderResultados() {
    if (el["resultados-busca"]) {
      el["resultados-busca"].hidden = true;
      el["resultados-busca"].innerHTML = "";
    }
    estado.candidatos = [];
  }

  function buscarExternos(termo, candidatosDiretorio) {
    var seq = ++buscaSeq;
    buscandoExterno = true;
    if (el["buscar-loja-btn"]) {
      el["buscar-loja-btn"].setAttribute("aria-disabled", "true");
      el["buscar-loja-btn"].textContent = "Buscando…";
    }
    if (el["form-busca-loja"]) el["form-busca-loja"].setAttribute("aria-busy", "true");
    renderizarResultados({
      termo: termo, candidatos: candidatosDiretorio, fase: "buscando"
    });

    var opcoes = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ termo: termo })
    };
    var controlador = null;
    if ("AbortController" in window) {
      controlador = new AbortController();
      opcoes.signal = controlador.signal;
      window.setTimeout(function () { controlador.abort(); }, 25000);
    }
    fetch(FUNCAO_BUSCAR_LOJA, opcoes).then(function (resposta) {
      return resposta.json().catch(function () { return null; }).then(function (dados) {
        return { status: resposta.status, dados: dados };
      });
    }).then(function (resultado) {
      if (seq !== buscaSeq) return;
      var dados = resultado.dados;
      if (!dados || !dados.ok) {
        var erro = (dados && dados.erro) || {};
        var mensagem = texto(erro.mensagem) ||
          "Não consegui buscar agora. Confira o nome da loja e tente de novo.";
        if (candidatosDiretorio.length) {
          feedbackBusca("Achei a loja aqui, mas não consegui procurar outras opções agora.", false);
          renderizarResultados({
            termo: termo, candidatos: candidatosDiretorio, fase: "erro",
            mensagemExtra: mensagem
          });
        } else {
          feedbackBusca(mensagem, true);
          esconderResultados();
          abrirManual(true);
        }
        return;
      }
      var dominiosMostrados = {};
      candidatosDiretorio.forEach(function (c) { dominiosMostrados[c.dominio] = true; });
      var externos = [];
      lista(dados.candidatos).forEach(function (bruto) {
        var candidato = candidatoExterno(bruto);
        if (!candidato || externos.length >= 6) return;
        /* Nunca duplicar domínio já mostrado (diretório ou busca). */
        var duplicado = Object.keys(dominiosMostrados).some(function (d) {
          return mesmoDominio(d, candidato.dominio);
        });
        if (duplicado) return;
        dominiosMostrados[candidato.dominio] = true;
        externos.push(candidato);
      });
      var todos = candidatosDiretorio.concat(externos);
      var avisos = lista(dados.avisos).map(texto).filter(Boolean);
      if (!todos.length) {
        feedbackBusca("Não achei nenhuma loja com esse nome. Confira a escrita ou salve pelo endereço da loja aqui embaixo.", true);
        esconderResultados();
        abrirManual(true);
        return;
      }
      feedbackBusca(
        todos.length === 1
          ? "Achei 1 opção. Confira se é a loja certa e toque em “Salvar esta loja”."
          : "Achei " + todos.length + " opções. Confira o endereço e toque em “Salvar esta loja”.",
        false);
      renderizarResultados({
        termo: termo, candidatos: todos, fase: "pronto",
        mensagemExtra: avisos.join(" ")
      });
    }).catch(function () {
      if (seq !== buscaSeq) return;
      if (candidatosDiretorio.length) {
        feedbackBusca("Achei no Radar, mas a busca na web falhou agora.", false);
        renderizarResultados({
          termo: termo, candidatos: candidatosDiretorio, fase: "erro",
          mensagemExtra: "Não consegui falar com a busca. Se não for nenhuma destas, tente de novo daqui a pouco."
        });
      } else {
        feedbackBusca("Não consegui falar com a busca. Confira sua conexão e tente de novo.", true);
        esconderResultados();
        abrirManual(true);
      }
    }).then(function () {
      if (seq !== buscaSeq) return;
      buscandoExterno = false;
      if (el["buscar-loja-btn"]) {
        el["buscar-loja-btn"].removeAttribute("aria-disabled");
        el["buscar-loja-btn"].textContent = "Buscar";
      }
      if (el["form-busca-loja"]) el["form-busca-loja"].removeAttribute("aria-busy");
    });
  }

  function buscarLoja(termoBruto) {
    var termo = texto(termoBruto).replace(/\s+/g, " ");
    if (termo.length < 2) {
      feedbackBusca("Digite o nome da loja para buscar.", true);
      if (el["termo-loja"]) el["termo-loja"].focus();
      return;
    }
    if (buscandoExterno) buscaSeq += 1; /* ignora a resposta anterior */
    var doDiretorio = buscarNoDiretorio(termo).map(candidatoDoDiretorio);
    var exato = doDiretorio.some(function (c) { return c.pontos >= 85; });
    if (exato) {
      /* Casamento exato no diretório: mostra já, sem gastar a busca
         externa. Outras opções ficam sob demanda. */
      feedbackBusca("Achei a loja aqui. Confira se é a certa e toque em “Salvar esta loja”.", false);
      renderizarResultados({
        termo: termo, candidatos: doDiretorio, fase: "pronto", mostrarOutras: true
      });
      return;
    }
    feedbackBusca("Procurando “" + termo + "”…", false);
    buscarExternos(termo, doDiretorio);
  }
  if (el["form-busca-loja"]) {
    el["form-busca-loja"].addEventListener("submit", function (e) {
      e.preventDefault();
      /* Botão em aria-disabled durante a busca: clique nele não repete.
         Enter no campo continua podendo trocar a busca em andamento. */
      if (e.submitter && e.submitter === el["buscar-loja-btn"] &&
          el["buscar-loja-btn"].getAttribute("aria-disabled") === "true") return;
      buscarLoja(el["termo-loja"] ? el["termo-loja"].value : "");
    });
  }
  if (el["vazio-buscar"]) {
    el["vazio-buscar"].addEventListener("click", function () {
      rolarPara(document.getElementById("buscar"));
      focarDepois(el["termo-loja"]);
    });
  }

  function confirmarCandidato(indice) {
    var candidato = estado.candidatos[indice];
    if (!candidato) return;
    var bruta;
    if (candidato.fonte === "diretorio") {
      var loja = lojaDiretorioPorId(candidato.diretorioId);
      bruta = loja ? favoritaDoDiretorio(loja, "diretorio") : null;
    } else {
      var doDiretorio = lojaDiretorioPorDominio(candidato.dominio);
      bruta = {
        nome: candidato.nome,
        dominio: candidato.dominio,
        url: candidato.url,
        urlCupons: doDiretorio ? doDiretorio.url_cupons || undefined : undefined,
        diretorioId: doDiretorio ? doDiretorio.id : undefined,
        origem: "busca",
        adicionadoEm: hojeISO()
      };
    }
    if (!bruta) return;
    var resultado = adicionarFavorita(bruta);
    if (resultado.resultado === "mercado-livre") {
      irParaMercadoLivre();
      return;
    }
    if (resultado.resultado === "ja-estava") {
      feedbackBusca(candidato.nome + " já está nas suas lojas.", false);
      toast(candidato.nome + " já está nas suas lojas.");
    } else if (resultado.resultado === "adicionada") {
      feedbackBusca(candidato.nome + " salva em “Suas lojas”.", false);
      toast(candidato.nome + " salva em “Suas lojas”.");
    }
    /* Atualiza os botões dos candidatos (salvo vira "já está") e devolve
       o foco ao card confirmado (o botão clicado vira texto). */
    if (el["resultados-busca"] && !el["resultados-busca"].hidden) {
      var termo = el["termo-loja"] ? texto(el["termo-loja"].value) : "";
      renderizarResultados({ termo: termo, candidatos: estado.candidatos, fase: "pronto" });
      var cartao = el["resultados-busca"].querySelectorAll(".candidato")[indice];
      if (!focarEquivalente(cartao, "a.btn, button", null) &&
          !focarEquivalente(el["resultados-busca"], "[data-confirmar-candidato]", null)) {
        focarAgora(el["resultados-busca"].querySelector(".resultados-titulo"));
      }
    }
  }

  /* ---------- reserva manual: colar o link da loja ---------- */
  function abrirManual(focar) {
    if (el["form-manual"]) el["form-manual"].hidden = false;
    if (el["manual-toggle"]) el["manual-toggle"].setAttribute("aria-expanded", "true");
    if (focar) focarDepois(el["manual-url"]);
  }
  function fecharManual() {
    if (el["form-manual"]) el["form-manual"].hidden = true;
    if (el["manual-toggle"]) el["manual-toggle"].setAttribute("aria-expanded", "false");
  }
  if (el["manual-toggle"]) {
    el["manual-toggle"].addEventListener("click", function () {
      if (el["form-manual"] && el["form-manual"].hidden) abrirManual(true);
      else fecharManual();
    });
  }
  function feedbackManual(mensagem, erro) {
    if (!el["feedback-manual"]) return;
    el["feedback-manual"].textContent = mensagem;
    el["feedback-manual"].classList.toggle("is-error", !!erro);
  }
  if (el["form-manual"]) {
    el["form-manual"].addEventListener("submit", function (e) {
      e.preventDefault();
      var url = normalizarLinkColado(el["manual-url"] ? el["manual-url"].value : "");
      if (!url) {
        feedbackManual("Cole um link válido da loja, começando com https:// (ou tipo loja.com.br).", true);
        if (el["manual-url"]) el["manual-url"].focus();
        return;
      }
      var dominio = dominioDeUrl(url);
      var nome = texto(el["manual-nome"] ? el["manual-nome"].value : "") || dominio;
      var doDiretorio = lojaDiretorioPorDominio(dominio);
      var resultado = adicionarFavorita({
        nome: doDiretorio ? doDiretorio.nome : nome,
        dominio: dominio,
        url: doDiretorio ? doDiretorio.url : url,
        urlCupons: doDiretorio ? doDiretorio.url_cupons || undefined : undefined,
        diretorioId: doDiretorio ? doDiretorio.id : undefined,
        origem: "manual",
        adicionadoEm: hojeISO()
      });
      if (resultado.resultado === "mercado-livre") {
        feedbackManual("O Mercado Livre já está sempre no Radar, no card dele aqui embaixo.", false);
        irParaMercadoLivre();
        return;
      }
      if (resultado.resultado === "ja-estava") {
        feedbackManual(resultado.favorita.nome + " já está nas suas lojas.", false);
        toast(resultado.favorita.nome + " já está nas suas lojas.");
        return;
      }
      var mensagem = doDiretorio
        ? doDiretorio.nome + " salva em “Suas lojas”, já com os cupons dela."
        : nome + " salva em “Suas lojas”. Ainda não achamos cupons dela.";
      feedbackManual(mensagem, false);
      toast(nome + " salva em “Suas lojas”.");
      el["form-manual"].reset();
      rolarPara(document.getElementById("suas-lojas"));
      focarDepois(document.getElementById("titulo-suas-lojas"));
    });
  }

  function irParaMercadoLivre() {
    feedbackBusca("O Mercado Livre já está sempre no Radar — está no card dele aqui embaixo.", false);
    toast("O Mercado Livre já está no card fixo do Radar.");
    rolarPara(document.getElementById("mercado-livre"));
    focarDepois(document.getElementById("titulo-mercado-livre"));
  }
  /* Monitorar preço é a única parte que usa link, e fica discreta no
     fim da página: só rola até lá quando a pessoa pede. */
  function focarBarraLink() {
    rolarPara(document.getElementById("monitorar-preco"));
    focarDepois(el["link-produto"]);
  }

  /* ---------- cliques (cards, candidatos, modal, produtos) ---------- */
  function tratarClique(e) {
    var copiar = e.target.closest("[data-copiar]");
    if (copiar) { e.stopPropagation(); copiarTexto(copiar.getAttribute("data-copiar")); return; }
    var lembrete = e.target.closest("[data-lembrete]");
    if (lembrete) {
      e.stopPropagation();
      try { baixarIcsCupom(JSON.parse(lembrete.getAttribute("data-lembrete"))); }
      catch (err) { toast("Não consegui montar o lembrete desse cupom."); }
      return;
    }
    var favoritar = e.target.closest("[data-favoritar-loja]");
    if (favoritar) {
      e.stopPropagation();
      var idFavoritar = favoritar.getAttribute("data-favoritar-loja");
      var modalAbertoFav = !el["modal-backdrop"].hidden;
      favoritarLojaDiretorio(idFavoritar, favoritar, modalAbertoFav);
      if (modalAbertoFav) {
        fecharModal(function () {
          focarEquivalente(document, '[data-detalhes="' + idFavoritar + '"]', "feed");
        });
      }
      return;
    }
    if (e.target.closest("[data-recarregar]")) { window.location.reload(); return; }
    var confirmar = e.target.closest("[data-confirmar-candidato]");
    if (confirmar) {
      confirmarCandidato(Number(confirmar.getAttribute("data-confirmar-candidato")));
      return;
    }
    if (e.target.closest("[data-ir-mercado-livre]")) { irParaMercadoLivre(); return; }
    var colarLoja = e.target.closest("[data-colar-link-loja]");
    if (colarLoja) {
      if (!el["modal-backdrop"].hidden) fecharModal();
      feedbackLink("Cole o link do produto da " +
        colarLoja.getAttribute("data-colar-link-loja") + " para acompanhar o preço.", false);
      focarBarraLink();
      return;
    }
    var removerFav = e.target.closest("[data-remover-favorita]");
    if (removerFav) {
      e.stopPropagation();
      var urlFav = removerFav.getAttribute("data-remover-favorita");
      var alvo = estado.favoritas.filter(function (f) { return f.url === urlFav; })[0];
      var modalAbertoRem = !el["modal-backdrop"].hidden;
      if (alvo && removerFavorita(alvo)) {
        toast(alvo.nome + " removida das suas lojas.");
        if (el["resultados-busca"] && !el["resultados-busca"].hidden) {
          renderizarResultados({
            termo: el["termo-loja"] ? texto(el["termo-loja"].value) : "",
            candidatos: estado.candidatos, fase: "pronto"
          });
        }
        /* O card removido some: foco no próximo card ou no estado vazio. */
        var focarSuasLojas = function () {
          focarEquivalente(document.getElementById("suas-lojas"),
            ".card [data-detalhes], #vazio-buscar", "suas-lojas");
        };
        if (modalAbertoRem) fecharModal(focarSuasLojas);
        else focarSuasLojas();
      }
      return;
    }
    var removerProduto = e.target.closest("[data-remover-produto]");
    if (removerProduto) {
      e.stopPropagation();
      removerProdutoSalvo(removerProduto.getAttribute("data-remover-produto"));
      return;
    }
    var conferir = e.target.closest("[data-conferir-preco]");
    if (conferir) {
      e.stopPropagation();
      conferirPrecoProduto(conferir.getAttribute("data-conferir-preco"), conferir);
      return;
    }
    var testarPraMim = e.target.closest("[data-testar-pra-mim]");
    if (testarPraMim) {
      e.stopPropagation();
      copiarPedidoAssistido(testarPraMim.getAttribute("data-testar-pra-mim"));
      return;
    }
    var salvarLoja = e.target.closest("[data-salvar-loja-produto]");
    if (salvarLoja) {
      e.stopPropagation();
      salvarLojaDoProduto(salvarLoja.getAttribute("data-salvar-loja-produto"));
      return;
    }
    var detalhes = e.target.closest("[data-detalhes]");
    if (detalhes) { abrirDetalhes(detalhes.getAttribute("data-detalhes")); return; }
    var card = e.target.closest(".card");
    if (card && !e.target.closest("a, button")) {
      abrirDetalhes(card.getAttribute("data-card-loja"));
    }
  }
  ["grade-favoritas", "card-mercado-livre", "resultados-busca",
   "modal-conteudo", "grade-produtos", "grade-feed", "trilho-destaques",
   "trilho-lojas", "feed-expirados"].forEach(function (id) {
    if (el[id]) el[id].addEventListener("click", tratarClique);
  });

  /* ---------- navegação (topo e barra inferior) ---------- */
  function marcarNavAtual(nome) {
    document.querySelectorAll("[data-nav]").forEach(function (item) {
      if (item.getAttribute("data-nav") === nome) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    });
  }
  document.querySelectorAll("[data-nav]").forEach(function (item) {
    item.addEventListener("click", function (e) {
      var nome = item.getAttribute("data-nav");
      if (nome === "produtos" && (!el["seus-produtos"] || el["seus-produtos"].hidden)) {
        e.preventDefault();
        toast("Você ainda não acompanha nenhum preço. Se quiser, cole o link de um produto em “Monitorar preço”.");
        focarBarraLink();
        return;
      }
      e.preventDefault();
      marcarNavAtual(nome);
      var destino = document.getElementById(
        nome === "produtos" ? "seus-produtos" : nome);
      rolarPara(destino);
      try { window.history.pushState(null, "", "#" + (destino ? destino.id : nome)); }
      catch (err) { /* file:// sem histórico */ }
      var tituloDestino = destino ? destino.querySelector("h1, h2") : null;
      if (tituloDestino) focarDepois(tituloDestino);
    });
  });
  /* Âncoras comuns (rodapé, pular para o conteúdo): rolar e focar o
     título da seção, para teclado/leitor de tela acompanharem o salto. */
  document.querySelectorAll('a[href^="#"]:not([data-nav])').forEach(function (link) {
    link.addEventListener("click", function (e) {
      var id = (link.getAttribute("href") || "").slice(1);
      var destino = id ? document.getElementById(id) : null;
      if (!destino) return;
      e.preventDefault();
      rolarPara(destino);
      try { window.history.pushState(null, "", "#" + id); } catch (err) { /* sem histórico */ }
      var titulo = destino.querySelector ? destino.querySelector("h1, h2") : null;
      focarDepois(titulo || destino);
    });
  });
  if ("IntersectionObserver" in window) {
    var observador = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (entrada) {
        if (!entrada.isIntersecting) return;
        marcarNavAtual(entrada.target.id === "seus-produtos" ? "produtos" : entrada.target.id);
      });
    }, { rootMargin: "-35% 0px -55% 0px" });
    ["buscar", "feed", "lojas", "suas-lojas", "mercado-livre", "seus-produtos"].forEach(function (id) {
      var secao = document.getElementById(id);
      if (secao) observador.observe(secao);
    });
  }


  /* ---------- home: destaques, feed de ofertas/cupons e lojas ----------
     A vitrine volta a pedido do dono: feed estilo Pelando/Méliuz com os
     dados reais de data/*.json (nada inventado), mantendo buscar loja
     pelo nome + salvar com um toque, Mercado Livre fixo e, bem discreto
     no fim da página, monitorar preço pelo link (opcional).
     Ordenação do feed: confirmado na loja primeiro; dentro do mesmo
     selo, quem vence logo; depois maior desconto informado pela fonte.
     Cupom que já venceu sai do feed e fica num bloco de histórico. */
  var FEED_PAGINA = 18;

  /* Desconto comparável só para ordenar: % vale o número; valor em R$
     entra numa escala menor (R$ 100 ≈ 20) para não passar na frente de
     qualquer percentual. Sem desconto informado, zero — nunca inventa. */
  function valorDesconto(textoDesconto, soPercentual) {
    var t = normalizar(textoDesconto);
    if (!t) return 0;
    var pct = t.match(/(\d+(?:[.,]\d+)?)\s*%/g);
    if (pct && pct.length) {
      return Math.max.apply(null, pct.map(function (p) {
        return parseFloat(p.replace("%", "").replace(",", "."));
      }));
    }
    if (soPercentual) return 0;
    var reais = /r\$\s*([\d.]+(?:,\d{2})?)/.exec(t);
    if (reais) {
      var valor = parseFloat(reais[1].replace(/\./g, "").replace(",", "."));
      return isFinite(valor) ? Math.min(valor / 5, 60) : 0;
    }
    return 0;
  }

  function itensDoFeed() {
    var itens = [];
    estado.diretorio.forEach(function (loja) {
      loja.cupons.forEach(function (cupom) {
        itens.push({ tipo: "cupom", loja: loja, cupom: cupom, oferta: null });
      });
      loja.ofertas.forEach(function (oferta) {
        itens.push({ tipo: "oferta", loja: loja, cupom: null, oferta: oferta });
      });
    });
    function selo(item) {
      return item.tipo === "cupom" ? statusEfetivo(item.cupom) : "oferta";
    }
    function ordem(item) {
      var s = selo(item);
      return s === "confirmado" ? 0 : s === "expirado" ? 3 : 1;
    }
    function dias(item) {
      if (item.tipo !== "cupom") return 9999;
      var d = diasAteValidade(item.cupom);
      return d === null ? 9999 : d;
    }
    function desconto(item) {
      return item.tipo === "cupom"
        ? valorDesconto(item.cupom.desconto, false)
        : valorDesconto(item.oferta.titulo, true);
    }
    function conferido(item) {
      return (item.cupom || item.oferta).conferido_em || "";
    }
    itens.sort(function (a, b) {
      return ordem(a) - ordem(b) ||
        dias(a) - dias(b) ||
        desconto(b) - desconto(a) ||
        (conferido(a) < conferido(b) ? 1 : conferido(a) > conferido(b) ? -1 : 0) ||
        a.loja.nome.localeCompare(b.loja.nome, "pt-BR");
    });
    return itens;
  }

  function lojaEstaSalva(loja) {
    if (!loja || loja.id === ID_MERCADO_LIVRE) return false;
    var comoFavorita = normalizarFavorita(favoritaDoDiretorio(loja, "diretorio"));
    return !!comoFavorita && !!favoritaExistente(comoFavorita);
  }

  function itemPassaFiltro(item) {
    var filtro = estado.filtroFeed;
    var loja = item.loja;
    if (filtro === "confirmados") {
      if (!(item.tipo === "cupom" && statusEfetivo(item.cupom) === "confirmado")) return false;
    } else if (filtro === "vencendo") {
      if (item.tipo !== "cupom") return false;
      var dias = diasAteValidade(item.cupom);
      if (dias === null || dias < 0 || dias > 7) return false;
    } else if (filtro === "suas-lojas") {
      if (!lojaEstaSalva(loja)) return false;
    } else if (filtro !== "tudo") {
      var categorias = loja.categorias.map(normalizar);
      if (categorias.indexOf(filtro) < 0) return false;
    }
    var termo = normalizar(estado.buscaFeed).trim();
    if (!termo) return true;
    var partes = [loja.nome, dominioDeUrl(loja.url),
      loja.categorias.map(rotuloCategoria).join(" ")];
    if (item.tipo === "cupom") {
      partes.push(item.cupom.titulo, item.cupom.codigo || "",
        item.cupom.desconto || "", item.cupom.condicoes);
    } else {
      partes.push(item.oferta.titulo, item.oferta.detalhe);
    }
    var textoItem = normalizar(partes.join(" "));
    return termo.split(/\s+/).every(function (palavra) {
      return textoItem.indexOf(palavra) >= 0;
    });
  }

  function inicialLoja(nome) {
    var letra = texto(nome).charAt(0).toUpperCase();
    return letra || "L";
  }
  /* Cor da loja: paleta própria (classes marca-cor-0..7 no CSS, todas
     com texto branco em contraste AA), escolhida de forma determinística
     pelo id — a mesma loja tem sempre a mesma cor, sem fingir que é a
     cor oficial da marca dela. Mercado Livre, fixo no Radar, usa o
     amarelo conhecido com texto escuro. Sem style inline (CSP). */
  function classeCorLoja(loja) {
    if (loja.id === ID_MERCADO_LIVRE) return "marca-cor-ml";
    var chave = texto(loja.id) || texto(loja.nome);
    var soma = 0;
    for (var i = 0; i < chave.length; i++) soma += chave.charCodeAt(i) * (i + 1);
    return "marca-cor-" + (soma % 8);
  }
  /* Logo oficial da loja: arquivo local versionado (assets/img/lojas/,
     baixado uma vez do site oficial) para as lojas do diretório. Loja
     salva pela pessoa ou nova no diretório, sem logo local, tenta o
     favicon do próprio domínio dela; se não carregar, fica a letra
     (reserva atrás da imagem, ver handler de erro de imagem). */
  var VERSAO_ASSETS = "20261229c";
  var LOGOS_LOJAS = {
    "aliexpress": "aliexpress.png", "alpha-co": "alpha-co.png",
    "amazon-brasil": "amazon-brasil.png", "americanas": "americanas.png",
    "berzerk-oversized": "berzerk-oversized.png",
    "black-dragon-esporte": "black-dragon-esporte.png",
    "casas-bahia": "casas-bahia.png", "insider-store": "insider-store.png",
    "kabum": "kabum.png", "lojas-renner": "lojas-renner.png",
    "magalu": "magalu.png", "mercado-livre": "mercado-livre.svg",
    "nike-brasil": "nike-brasil.png", "pichau": "pichau.png",
    "reserva": "reserva.png", "samsung-brasil": "samsung-brasil.png",
    "shein-brasil": "shein-brasil.png", "shopee": "shopee.png",
    "terabyte": "terabyte.png"
  };
  function logoDaLoja(loja) {
    if (loja && LOGOS_LOJAS[loja.id]) {
      return "assets/img/lojas/" + LOGOS_LOJAS[loja.id] + "?v=" + VERSAO_ASSETS;
    }
    var dominio = dominioDeUrl(loja && loja.url);
    if (dominio && !ehDominioGenerico(dominio)) {
      return "https://" + dominio + "/favicon.ico";
    }
    return "";
  }
  function imgLogoHTML(loja, classe) {
    var src = logoDaLoja(loja);
    if (!src) return "";
    /* Decorativo: o nome da loja está em texto ao lado. */
    return '<img class="loja-logo-img' + (classe ? " " + classe : "") +
      '" src="' + esc(src) + '" alt="" aria-hidden="true" loading="lazy" ' +
      'referrerpolicy="no-referrer">';
  }
  function avatarLojaHTML(loja) {
    return '<span class="loja-avatar ' + classeCorLoja(loja) + '" aria-hidden="true">' +
      esc(inicialLoja(loja.nome)) + imgLogoHTML(loja) + "</span>";
  }
  /* Arte do card sem foto inventada: inicial grande da loja sobre a cor
     dela, com anéis de radar desenhados em CSS. Decorativa (aria-hidden):
     o nome da loja já está em texto no card. */
  function marcaLojaHTML(loja, classeExtra) {
    var logo = imgLogoHTML(loja);
    return '<span class="marca-loja ' + classeCorLoja(loja) +
      (classeExtra ? " " + classeExtra : "") + '" aria-hidden="true">' +
      '<span class="marca-loja-inicial">' + esc(inicialLoja(loja.nome)) + "</span>" +
      (logo ? '<span class="marca-loja-logo-caixa">' + logo + "</span>" : "") +
      '<span class="marca-loja-nome">' + esc(loja.nome) + "</span></span>";
  }
  /* Linha da loja no card: nome (abre detalhes) + salvar com um toque. */
  function lojaLinhaHTML(loja) {
    var salva = lojaEstaSalva(loja);
    var ehML = loja.id === ID_MERCADO_LIVRE;
    return '<div class="feed-loja">' + avatarLojaHTML(loja) +
      '<button type="button" class="feed-loja-nome" data-detalhes="' + esc(loja.id) + '">' +
        esc(loja.nome) + "</button>" +
      (loja.categorias.length
        ? '<span class="tag">' + esc(rotuloCategoria(loja.categorias[0])) + "</span>" : "") +
      (ehML ? '<span class="tag tag-fixo">Sempre no Radar</span>'
        : salva
          ? '<span class="feed-salva">' + ICONE_CHECK + "Nas suas lojas</span>"
          : '<button type="button" class="btn btn-small feed-salvar" data-favoritar-loja="' +
            esc(loja.id) + '" aria-label="Salvar ' + esc(loja.nome) + ' nas suas lojas">' +
            ICONE_ESTRELA + "Salvar</button>") +
      "</div>";
  }
  /* Botões de saída do card. Mercado Livre sempre pelo link de afiliado
     (comCodigoAfiliado) e com rel sponsored quando o afiliado entra. */
  function botoesSaidaHTML(loja, opcoes) {
    opcoes = opcoes || {};
    var destino = destinoLoja(loja);
    var destinoCupons = loja.url_cupons ? destinoCuponsLoja(loja) : null;
    var html = "";
    if (destinoCupons && destinoCupons.url && !opcoes.semVerCupons) {
      html += '<a class="btn btn-small btn-cupons" href="' + esc(destinoCupons.url) +
        '" target="_blank" rel="' + relDe(destinoCupons) + '" ' +
        (loja.id === ID_MERCADO_LIVRE
          ? 'aria-label="Ver cupons no app: abrir a central de cupons do Mercado Livre">' + ICONE_EXTERNO + "Ver cupons no app</a>"
          : 'aria-label="Ver cupons de ' + esc(loja.nome) + '">' + ICONE_EXTERNO + "Ver cupons</a>");
    }
    if (destino.url) {
      html += '<a class="btn btn-small" href="' + esc(destino.url) +
        '" target="_blank" rel="' + relDe(destino) + '" aria-label="Ir para a loja: ' +
        esc(loja.nome) + '">' + ICONE_EXTERNO + "Ir para a loja</a>";
    }
    html += '<button type="button" class="btn btn-small" data-detalhes="' + esc(loja.id) +
      '" aria-label="Detalhes de ' + esc(loja.nome) + '">Detalhes</button>';
    return html;
  }
  function codigoCupomHTML(cupom, status, loja) {
    if (!cupom.codigo) {
      return '<span class="best-meta">Sem código para copiar: o desconto é aplicado na página da loja.</span>';
    }
    return '<span class="best-code-row"><span class="code">' + esc(cupom.codigo) + "</span>" +
      (status !== "expirado"
        ? '<button type="button" class="btn btn-small btn-primary" data-copiar="' +
          esc(cupom.codigo) + '" aria-label="Copiar cupom de ' + esc(loja ? loja.nome : "loja") + '">' +
          ICONE_COPIAR + "Copiar cupom</button>"
        : "") + "</span>";
  }

  function cardFeedCupomHTML(item) {
    var loja = item.loja;
    var cupom = item.cupom;
    var status = statusEfetivo(cupom);
    var destino = destinoCupom(loja, cupom);
    var fonte = fonteHTML(cupom, loja.nome);
    return '<article class="feed-card' + (status === "expirado" ? " is-expirado" : "") + '">' +
      '<div class="feed-topo">' +
        '<div class="feed-desconto' + (cupom.desconto ? "" : " is-sem-desconto") + '">' +
          '<span class="feed-desconto-valor">' + esc(cupom.desconto || "Cupom") + "</span>" +
          (cupom.desconto ? '<span class="feed-desconto-rotulo">de desconto</span>' : "") +
        "</div>" +
        '<div class="feed-cabeca">' + lojaLinhaHTML(loja) +
          "<h3>" + esc(cupom.titulo) + "</h3>" +
          seloComSignificadoHTML(status) +
        "</div>" +
      "</div>" +
      codigoCupomHTML(cupom, status, loja) +
      condicaoHTML(cupom, true) +
      cupomMetaHTML(cupom) +
      (fonte ? '<p class="feed-fonte">' + fonte + "</p>" : "") +
      (loja.id === ID_MERCADO_LIVRE
        ? '<p class="disclosure">' + esc(textoDisclosure()) + "</p>" : "") +
      '<div class="feed-acoes">' +
        (destino.url && status !== "expirado"
          ? '<a class="btn btn-small btn-primary" href="' + esc(destino.url) +
            '" target="_blank" rel="' + relDe(destino) + '" aria-label="Usar na loja: ' + esc(loja.nome) + '">' + ICONE_EXTERNO + "Usar na loja</a>"
          : "") +
        lembreteCupomHTML(loja, cupom) +
        botoesSaidaHTML(loja, {}) +
      "</div></article>";
  }

  function cardFeedOfertaHTML(item) {
    var loja = item.loja;
    var oferta = item.oferta;
    var fonte = fonteHTML(oferta, loja.nome);
    return '<article class="feed-card">' +
      '<div class="feed-topo">' +
        '<div class="feed-media">' + marcaLojaHTML(loja, "marca-loja-pequena") + "</div>" +
        '<div class="feed-cabeca">' + lojaLinhaHTML(loja) +
          "<h3>" + esc(oferta.titulo) + "</h3>" +
          '<span class="seal-row"><span class="seal seal-oferta">Promoção</span>' +
          '<span class="seal-meaning">confira preço e condições na loja</span></span>' +
        "</div>" +
      "</div>" +
      (oferta.detalhe ? '<p class="feed-detalhe">' + esc(oferta.detalhe) + "</p>" : "") +
      '<span class="cupom-meta"><span><strong>Conferido em:</strong> ' +
        esc(formatarData(oferta.conferido_em) || "data não informada") + "</span>" +
        "<span><strong>Validade:</strong> " + esc(validadeOfertaTexto(oferta)) + "</span></span>" +
      (fonte ? '<p class="feed-fonte">' + fonte + "</p>" : "") +
      (loja.id === ID_MERCADO_LIVRE
        ? '<p class="disclosure">' + esc(textoDisclosure()) + "</p>" : "") +
      '<div class="feed-acoes">' + botoesSaidaHTML(loja, {}) + "</div></article>";
  }

  function cardDestaqueHTML(item) {
    var loja = item.loja;
    if (item.tipo === "oferta") {
      return '<article class="destaque-card">' +
        '<div class="destaque-media">' + marcaLojaHTML(loja) +
          '<span class="destaque-badge">Promoção</span></div>' +
        '<div class="destaque-corpo">' + lojaLinhaHTML(loja) +
          "<h3>" + esc(item.oferta.titulo) + "</h3>" +
          (item.oferta.detalhe ? '<p class="feed-detalhe">' + esc(item.oferta.detalhe) + "</p>" : "") +
          '<div class="feed-acoes">' + botoesSaidaHTML(loja, {}) + "</div>" +
        "</div></article>";
    }
    var cupom = item.cupom;
    var status = statusEfetivo(cupom);
    var destino = destinoCupom(loja, cupom);
    return '<article class="destaque-card">' +
      '<div class="destaque-media">' + marcaLojaHTML(loja) +
        (cupom.desconto
          ? '<span class="destaque-badge">' + esc(cupom.desconto) + "</span>" : "") +
      "</div>" +
      '<div class="destaque-corpo">' + lojaLinhaHTML(loja) +
        "<h3>" + esc(cupom.titulo) + "</h3>" +
        seloComSignificadoHTML(status) +
        codigoCupomHTML(cupom, status, loja) +
        condicaoHTML(cupom, true) +
        cupomMetaHTML(cupom) +
        (loja.id === ID_MERCADO_LIVRE
          ? '<p class="disclosure">' + esc(textoDisclosure()) + "</p>" : "") +
        '<div class="feed-acoes">' +
          (destino.url && status !== "expirado"
            ? '<a class="btn btn-small btn-primary" href="' + esc(destino.url) +
              '" target="_blank" rel="' + relDe(destino) + '" aria-label="Usar na loja: ' + esc(loja.nome) + '">' + ICONE_EXTERNO + "Usar na loja</a>"
            : "") +
          lembreteCupomHTML(loja, cupom) +
          botoesSaidaHTML(loja, {}) +
        "</div>" +
      "</div></article>";
  }

  function cardLojaDestaqueHTML(loja) {
    var validos = cuponsValidos(loja);
    var melhor = validos[0] || null;
    var salva = lojaEstaSalva(loja);
    return '<article class="loja-card">' +
      '<div class="loja-card-topo"><span class="loja-avatar loja-avatar-grande ' +
        classeCorLoja(loja) + '" aria-hidden="true">' +
        esc(inicialLoja(loja.nome)) + imgLogoHTML(loja) + "</span>" +
        '<div class="loja-card-nome"><h3>' + esc(loja.nome) + "</h3>" +
        '<p class="card-dominio">' + esc(dominioDeUrl(loja.url)) + "</p></div></div>" +
      (loja.categorias.length
        ? '<div class="card-tags">' + loja.categorias.slice(0, 2).map(function (c) {
            return '<span class="tag">' + esc(rotuloCategoria(c)) + "</span>";
          }).join("") + "</div>" : "") +
      '<p class="loja-card-meta">' +
        (validos.length
          ? validos.length + (validos.length === 1 ? " cupom valendo" : " cupons valendo") +
            (melhor && melhor.desconto ? " · melhor: " + esc(melhor.desconto) : "")
          : "Sem cupom valendo na última conferência") +
        (loja.ofertas.length
          ? " · " + loja.ofertas.length + (loja.ofertas.length === 1 ? " oferta" : " ofertas")
          : "") + "</p>" +
      (melhor ? seloHTML(statusEfetivo(melhor)) : "") +
      '<div class="feed-acoes">' +
        (salva
          ? '<span class="feed-salva">' + ICONE_CHECK + "Nas suas lojas</span>"
          : '<button type="button" class="btn btn-small btn-primary" data-favoritar-loja="' +
            esc(loja.id) + '" aria-label="Salvar ' + esc(loja.nome) + ' nas suas lojas">' +
            ICONE_ESTRELA + "Salvar</button>") +
        botoesSaidaHTML(loja, {}) +
      "</div></article>";
  }

  function favoritarLojaDiretorio(id, origem, semFoco) {
    var loja = lojaDiretorioPorId(id);
    if (!loja) return;
    var secaoOrigem = origem && origem.closest ? origem.closest("section") : null;
    var resultado = adicionarFavorita(favoritaDoDiretorio(loja, "diretorio"));
    if (resultado.resultado === "mercado-livre") { irParaMercadoLivre(); return; }
    if (resultado.resultado === "ja-estava") {
      toast(loja.nome + " já está nas suas lojas.");
    } else if (resultado.resultado === "adicionada") {
      toast(loja.nome + " salva em “Suas lojas”.");
    }
    renderizarHome();
    /* O botão "Salvar" vira "Nas suas lojas" (texto): foco no Detalhes
       da mesma loja, na mesma seção de onde a pessoa clicou. */
    if (!semFoco) {
      focarEquivalente(secaoOrigem || document,
        '[data-detalhes="' + id + '"]',
        secaoOrigem ? secaoOrigem.id : "feed");
    }
  }

  function atualizarStats() {
    var cuponsValendo = 0;
    var ofertas = 0;
    estado.diretorio.forEach(function (loja) {
      cuponsValendo += cuponsValidos(loja).length;
      ofertas += loja.ofertas.length;
    });
    if (el["stat-lojas"]) el["stat-lojas"].textContent = estado.dadosCarregados ? String(estado.diretorio.length) : "–";
    if (el["stat-cupons"]) el["stat-cupons"].textContent = estado.dadosCarregados ? String(cuponsValendo) : "–";
    if (el["stat-ofertas"]) el["stat-ofertas"].textContent = estado.dadosCarregados ? String(ofertas) : "–";
  }

  function renderizarHome() {
    if (!el["grade-feed"]) return;
    atualizarStats();
    var filtrando = estado.filtroFeed !== "tudo" || !!texto(estado.buscaFeed);
    if (el.destaques) el.destaques.hidden = filtrando;

    if (!estado.dadosCarregados) {
      var falhou = estado.dadosFalharam;
      var aviso = falhou
        ? '<div class="estado"><h3>Não consegui carregar as ofertas agora</h3>' +
          "<p>Confira sua conexão e tente de novo. Suas lojas salvas continuam aqui neste aparelho.</p>" +
          '<p><button type="button" class="btn btn-primary" data-recarregar="1">Tentar de novo</button></p></div>'
        : '<p class="carregando" role="status">Carregando…</p>';
      if (el["trilho-destaques"]) el["trilho-destaques"].innerHTML = aviso;
      if (el["trilho-lojas"]) el["trilho-lojas"].innerHTML = aviso;
      el["grade-feed"].innerHTML = falhou ? aviso : "";
      if (el["feed-resumo"]) {
        el["feed-resumo"].textContent = falhou
          ? "As ofertas não carregaram agora."
          : "Carregando ofertas e cupons…";
      }
      if (el["feed-vazio"]) el["feed-vazio"].hidden = true;
      if (el["feed-mais"]) el["feed-mais"].hidden = true;
      if (el["feed-expirados"]) el["feed-expirados"].innerHTML = "";
      return;
    }

    var itens = itensDoFeed();
    var valendo = itens.filter(function (item) {
      return !(item.tipo === "cupom" && statusEfetivo(item.cupom) === "expirado");
    });
    var vencidos = itens.filter(function (item) {
      return item.tipo === "cupom" && statusEfetivo(item.cupom) === "expirado";
    });

    /* Destaques: confirmados na loja, vencendo primeiro (a ordenação do
       feed já faz isso). Se um dia houver poucos, completa com ofertas. */
    if (!filtrando && el["trilho-destaques"]) {
      var destaques = valendo.filter(function (item) {
        return item.tipo === "cupom" && statusEfetivo(item.cupom) === "confirmado";
      }).slice(0, 8);
      if (destaques.length < 3) {
        destaques = destaques.concat(valendo.filter(function (item) {
          return item.tipo === "oferta";
        }).slice(0, 3 - destaques.length));
      }
      el["trilho-destaques"].innerHTML = destaques.length
        ? destaques.map(cardDestaqueHTML).join("")
        : '<p class="carregando">Nenhum cupom confirmado na loja na última conferência. Veja o feed aqui embaixo.</p>';
      if (el.destaques) el.destaques.hidden = !destaques.length;
    }

    var filtrados = valendo.filter(itemPassaFiltro);
    var visiveis = filtrados.slice(0, estado.feedLimite);
    el["grade-feed"].innerHTML = visiveis.map(function (item) {
      return item.tipo === "cupom" ? cardFeedCupomHTML(item) : cardFeedOfertaHTML(item);
    }).join("");

    if (el["feed-resumo"]) {
      var rotulosFiltro = {
        "roupas": "de roupas", "eletronicos": "de eletrônicos",
        "esporte": "de esporte", "marketplace": "de marketplaces",
        "confirmados": "confirmados na loja", "vencendo": "vencendo em até 7 dias",
        "suas-lojas": "das suas lojas"
      };
      var total = filtrados.length;
      el["feed-resumo"].textContent =
        total + (total === 1 ? " oferta ou cupom" : " ofertas e cupons") +
        (rotulosFiltro[estado.filtroFeed] ? " " + rotulosFiltro[estado.filtroFeed] : "") +
        (texto(estado.buscaFeed) ? " para “" + texto(estado.buscaFeed) + "”" : "") +
        ". Confirmado na loja primeiro; depois, quem vence logo. " +
        "Cupom “não testado ainda” pode não funcionar — confira na loja.";
    }

    if (el["feed-vazio"]) {
      el["feed-vazio"].hidden = filtrados.length > 0;
      if (!filtrados.length && el["feed-vazio-texto"]) {
        el["feed-vazio-texto"].textContent =
          estado.filtroFeed === "suas-lojas" && !estado.favoritas.length
            ? "Você ainda não salvou nenhuma loja. Toque em “Salvar” numa loja em destaque ou busque pelo nome lá em cima."
            : estado.filtroFeed === "vencendo"
              ? "Nenhum cupom com validade nos próximos 7 dias na última conferência."
              : texto(estado.buscaFeed)
                ? "Nada com “" + texto(estado.buscaFeed) + "” por aqui. Confira a escrita ou veja tudo."
                : "Tente outra categoria ou veja tudo de novo.";
      }
    }
    if (el["feed-mais"]) {
      var faltam = filtrados.length - visiveis.length;
      el["feed-mais"].hidden = faltam <= 0;
      if (faltam > 0) {
        el["feed-mais"].textContent = "Mostrar mais ofertas (faltam " + faltam + ")";
      }
    }

    var vencidosFiltrados = vencidos.filter(itemPassaFiltro);
    if (el["feed-expirados"]) {
      el["feed-expirados"].innerHTML = vencidosFiltrados.length
        ? '<details class="expirados"><summary>Cupons que já venceram (' +
          vencidosFiltrados.length + ") — só para você não perder tempo tentando</summary>" +
          '<div class="feed-grid expirados-grid">' +
          vencidosFiltrados.map(cardFeedCupomHTML).join("") + "</div></details>"
        : "";
    }

    /* Lojas em destaque: no máximo 10 (o Mercado Livre já tem o card
       fixo dele); o resto a pessoa acha buscando pelo nome. */
    if (el["trilho-lojas"]) {
      var lojasDestaque = estado.diretorio
        .filter(function (loja) { return loja.id !== ID_MERCADO_LIVRE; })
        .slice()
        .sort(function (a, b) {
          function confirmados(loja) {
            return loja.cupons.filter(function (c) {
              return statusEfetivo(c) === "confirmado";
            }).length;
          }
          return confirmados(b) - confirmados(a) ||
            cuponsValidos(b).length - cuponsValidos(a).length ||
            b.ofertas.length - a.ofertas.length ||
            a.nome.localeCompare(b.nome, "pt-BR");
        })
        .slice(0, 10);
      el["trilho-lojas"].innerHTML = lojasDestaque.length
        ? lojasDestaque.map(cardLojaDestaqueHTML).join("")
        : '<p class="carregando">Nenhuma loja para mostrar agora.</p>';
    }
  }

  if (el["filtros-linha"]) {
    el["filtros-linha"].addEventListener("click", function (e) {
      var chip = e.target.closest("[data-filtro]");
      if (!chip) return;
      estado.filtroFeed = chip.getAttribute("data-filtro");
      estado.feedLimite = FEED_PAGINA;
      el["filtros-linha"].querySelectorAll("[data-filtro]").forEach(function (outro) {
        outro.setAttribute("aria-pressed", outro === chip ? "true" : "false");
      });
      renderizarHome();
    });
  }
  if (el["feed-mais"]) {
    el["feed-mais"].addEventListener("click", function () {
      var antes = el["grade-feed"] ? el["grade-feed"].children.length : 0;
      estado.feedLimite += FEED_PAGINA;
      renderizarHome();
      if (el["feed-mais"].hidden) {
        /* Acabou: o botão some; foco no primeiro card novo. */
        var novo = el["grade-feed"] ? el["grade-feed"].children[antes] : null;
        if (!focarEquivalente(novo, "a.btn, button", null)) focarTituloSecao("feed");
      } else {
        focarAgora(el["feed-mais"]);
      }
    });
  }
  function limparFiltrosFeed() {
    estado.filtroFeed = "tudo";
    estado.buscaFeed = "";
    estado.feedLimite = FEED_PAGINA;
    if (el["termo-loja"]) el["termo-loja"].value = "";
    if (el["filtros-linha"]) {
      el["filtros-linha"].querySelectorAll("[data-filtro]").forEach(function (chip) {
        chip.setAttribute("aria-pressed",
          chip.getAttribute("data-filtro") === "tudo" ? "true" : "false");
      });
    }
    renderizarHome();
    /* O "Ver tudo" some junto do estado vazio: foco no título do feed. */
    focarTituloSecao("feed");
  }
  if (el["feed-limpar"]) el["feed-limpar"].addEventListener("click", limparFiltrosFeed);
  /* Digitar na busca já filtra o feed; o botão Buscar continua sendo o
     caminho de procurar a loja pelo nome e salvar com um toque. */
  if (el["termo-loja"]) {
    var buscaFeedTimer = null;
    el["termo-loja"].addEventListener("input", function () {
      window.clearTimeout(buscaFeedTimer);
      buscaFeedTimer = window.setTimeout(function () {
        estado.buscaFeed = texto(el["termo-loja"].value);
        estado.feedLimite = FEED_PAGINA;
        renderizarHome();
      }, 160);
    });
  }

  /* ---------- monitorar preço (opcional) e preços acompanhados ----------
     O link colado vai à função do próprio site (POST /.netlify/functions/
     extrair), que lê a página do produto e devolve nome, loja, preço etc.
     O produto encontrado fica salvo só neste aparelho (localStorage,
     chave "radar-produtos"). Os cupons do card são os já verificados no
     Radar para aquela loja (casamento pelo domínio no diretório),
     confirmados primeiro — não é conferência em tempo real na loja. */
  var ROTULOS_FONTE_PRODUTO = {
    "shopify": "Dados lidos da página do produto.",
    "json-ld": "Dados lidos da página do produto.",
    "open-graph": "Dados lidos da página do produto.",
    "slug": "Nome deduzido do próprio link, sem confirmação da página.",
    "manual": "Salvo manualmente por você, só com o link."
  };

  function lojaDoProduto(produto) {
    var dominio = dominioDeUrl(produto && produto.urlLimpa);
    return dominio ? lojaDiretorioPorDominio(dominio) : null;
  }
  function favoritaDoProduto(produto) {
    var dominio = dominioDeUrl(produto && produto.urlLimpa);
    if (!dominio) return null;
    return estado.favoritas.filter(function (f) {
      return mesmoDominio(f.dominio, dominio);
    })[0] || null;
  }

  function normalizarProduto(bruto) {
    bruto = bruto || {};
    var urlLimpa = urlSegura(bruto.urlLimpa);
    if (!urlLimpa) return null;
    var preco = typeof bruto.preco === "number" && isFinite(bruto.preco) && bruto.preco > 0
      ? bruto.preco : null;
    return {
      nome: texto(bruto.nome) || "Produto sem nome",
      lojaNome: texto(bruto.lojaNome) || null,
      /* Domínio derivado da própria urlLimpa, nunca do campo "dominio"
         da resposta: resposta adulterada não casa cupom de outra loja. */
      dominio: dominioDeUrl(urlLimpa),
      preco: preco,
      precoTexto: texto(bruto.precoTexto) || null,
      moeda: /^[A-Za-z]{3}$/.test(texto(bruto.moeda)) ? texto(bruto.moeda).toUpperCase() : "BRL",
      /* Foto só https (CSP img-src https:; http viraria placeholder). */
      imagem: /^https:\/\//i.test(texto(bruto.imagem)) ? texto(bruto.imagem) : null,
      categoria: texto(bruto.categoria) || null,
      urlLimpa: urlLimpa,
      fonte: ROTULOS_FONTE_PRODUTO[bruto.fonte] ? bruto.fonte : "slug",
      avisos: lista(bruto.avisos).map(texto).filter(Boolean).slice(0, 3),
      /* Histórico de preço local: pontos {data, preco} gravados quando a
         pessoa cola o link ou confere de novo. Começa do primeiro
         registro dela — sem monitoramento em segundo plano. */
      historico: window.RadarRecursos
        ? window.RadarRecursos.normalizarHistorico(bruto.historico) : [],
      salvoEm: texto(bruto.salvoEm) || hojeISO()
    };
  }
  function chaveProduto(urlLimpa) {
    try {
      var u = new URL(urlLimpa);
      return u.hostname.toLowerCase() + u.pathname.replace(/\/+$/, "") + u.search;
    } catch (e) { return String(urlLimpa || ""); }
  }
  /* Mesmo link limpo não duplica: atualiza o existente e traz para o topo. */
  function salvarProduto(produto) {
    var chave = chaveProduto(produto.urlLimpa);
    var anterior = estado.produtos.map(normalizarProduto).filter(Boolean)
      .filter(function (p) { return chaveProduto(p.urlLimpa) === chave; })[0];
    var existia = !!anterior;
    if (window.RadarRecursos) {
      var historico = anterior ? anterior.historico : produto.historico;
      produto.historico = produto.preco
        ? window.RadarRecursos.registrarPonto(historico, produto.preco, new Date().toISOString())
        : window.RadarRecursos.normalizarHistorico(historico);
    }
    estado.produtos = estado.produtos.filter(function (p) { return chaveProduto(p.urlLimpa) !== chave; });
    estado.produtos.unshift(produto);
    estado.produtos = estado.produtos.slice(0, 60);
    salvarJSON(LS_PRODUTOS, estado.produtos);
    renderizarProdutos();
    return existia;
  }
  function focarBotaoProduto(atributo, urlLimpa) {
    var botoes = el["grade-produtos"]
      ? el["grade-produtos"].querySelectorAll("[" + atributo + "]") : [];
    for (var i = 0; i < botoes.length; i += 1) {
      if (botoes[i].getAttribute(atributo) === urlLimpa) return focarAgora(botoes[i]);
    }
    return false;
  }
  function removerProdutoSalvo(urlLimpa) {
    var chave = chaveProduto(urlLimpa);
    estado.produtos = estado.produtos.filter(function (p) { return chaveProduto(p.urlLimpa) !== chave; });
    salvarJSON(LS_PRODUTOS, estado.produtos);
    renderizarProdutos();
    toast("Produto removido deste aparelho.");
    if (!focarEquivalente(el["grade-produtos"], "[data-remover-produto]", null)) {
      focarTituloSecao("monitorar-preco");
    }
  }
  function formatarPreco(produto) {
    /* Vale o preço numérico formatado aqui; precoTexto da resposta é só
       texto e não pode divergir do número (nem inventar preço sem número). */
    if (!produto.preco) return "";
    try {
      return new Intl.NumberFormat("pt-BR", { style: "currency", currency: produto.moeda }).format(produto.preco);
    } catch (e) {
      return "R$ " + produto.preco.toFixed(2).replace(".", ",");
    }
  }

  var ICONE_SACOLA = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5.5 8h13l-1.1 11a2 2 0 0 1-2 1.8H8.6a2 2 0 0 1-2-1.8Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"></path><path d="M8.5 10V6.5a3.5 3.5 0 0 1 7 0V10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path></svg>';

  /* Cupom dentro do card do produto: reaproveita selo, condição, validade
     e destino (com afiliado no Mercado Livre) do render das lojas. */
  function cupomProdutoHTML(loja, cupom) {
    var destino = destinoCupom(loja, cupom);
    var status = statusEfetivo(cupom);
    return '<div class="produto-cupom">' +
      '<span class="best-title">' + esc(cupom.titulo) + (cupom.desconto ? " — " + esc(cupom.desconto) : "") + "</span>" +
      seloComSignificadoHTML(status) +
      (cupom.codigo
        ? '<span class="best-code-row"><span class="code">' + esc(cupom.codigo) + "</span>" +
          '<button type="button" class="btn btn-small" data-copiar="' + esc(cupom.codigo) +
          '" aria-label="Copiar cupom de ' + esc(loja.nome) + '">' + ICONE_COPIAR + "Copiar cupom</button></span>"
        : '<span class="best-meta">Sem código: o desconto é aplicado na página da loja.</span>') +
      condicaoHTML(cupom, true) +
      cupomMetaHTML(cupom) +
      (destino.url ? '<a class="btn btn-small btn-primary" href="' + esc(destino.url) + '" target="_blank" rel="' + relDe(destino) + '" aria-label="Usar na loja: ' + esc(loja.nome) + '">' + ICONE_EXTERNO + "Usar na loja</a>" : "") +
      lembreteCupomHTML(loja, cupom) +
      "</div>";
  }


  function formatarDataHora(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    function dois(n) { return String(n).padStart(2, "0"); }
    return dois(d.getDate()) + "/" + dois(d.getMonth() + 1) + "/" + d.getFullYear() +
      " às " + dois(d.getHours()) + ":" + dois(d.getMinutes());
  }
  function formatarValor(valor, moeda) {
    try {
      return new Intl.NumberFormat("pt-BR", { style: "currency", currency: moeda || "BRL" }).format(valor);
    } catch (e) {
      return "R$ " + valor.toFixed(2).replace(".", ",");
    }
  }

  /* Histórico de preço do card: gráfico SVG próprio, menor preço, variação
     desde o primeiro registro e alerta de queda/alta vs. a conferência
     anterior. Honesto: começa quando a pessoa cola o link e só atualiza
     quando ela confere — não é monitoramento 24h. */
  function historicoHTML(produto) {
    if (!window.RadarRecursos) return "";
    var resumo = window.RadarRecursos.resumoHistorico(produto.historico);
    if (!resumo) {
      return '<div class="produto-historico"><h4 class="produto-cupons-titulo">Histórico de preço</h4>' +
        '<p class="produto-nota">Ainda sem preço registrado. Quando a leitura do link trouxer o preço, ' +
        "ele fica anotado aqui neste aparelho e o histórico começa a contar.</p></div>";
    }
    var moeda = produto.moeda;
    var partes = ['<div class="produto-historico"><h4 class="produto-cupons-titulo">Histórico de preço neste aparelho</h4>'];
    if (resumo.movimentoUltimo !== null && resumo.movimentoUltimo < -0.005) {
      partes.push('<p class="historico-alerta historico-queda">Caiu ' +
        esc(formatarValor(Math.abs(resumo.movimentoUltimo), moeda)) +
        " desde a última conferência.</p>");
    } else if (resumo.movimentoUltimo !== null && resumo.movimentoUltimo > 0.005) {
      partes.push('<p class="historico-alerta historico-alta">Subiu ' +
        esc(formatarValor(resumo.movimentoUltimo, moeda)) +
        " desde a última conferência.</p>");
    }
    if (resumo.pontos >= 2) {
      var pontos = window.RadarRecursos.pontosGrafico(produto.historico, 300, 72, 8);
      partes.push('<svg class="historico-grafico" viewBox="0 0 300 72" role="img" ' +
        'aria-label="Gráfico do preço: de ' + esc(formatarValor(resumo.primeiro.preco, moeda)) +
        " para " + esc(formatarValor(resumo.ultimo.preco, moeda)) + ', menor ' +
        esc(formatarValor(resumo.menor.preco, moeda)) + '">' +
        '<polyline points="' + esc(pontos) + '" fill="none" stroke="currentColor" ' +
        'stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"></polyline></svg>');
      var sinal = resumo.variacaoDesdePrimeiro > 0 ? "+" : "";
      partes.push('<p class="produto-nota">Primeiro registro: ' +
        esc(formatarValor(resumo.primeiro.preco, moeda)) + " em " + esc(formatarDataHora(resumo.primeiro.data)) +
        " · agora: " + esc(formatarValor(resumo.ultimo.preco, moeda)) +
        " · variação: " + sinal + esc(formatarValor(resumo.variacaoDesdePrimeiro, moeda)) +
        " (" + sinal + String(resumo.variacaoPercentual).replace(".", ",") + "%)" +
        " · menor preço visto: " + esc(formatarValor(resumo.menor.preco, moeda)) +
        " em " + esc(formatarDataHora(resumo.menor.data)) + ".</p>");
    } else {
      partes.push('<p class="produto-nota">Primeiro registro: ' +
        esc(formatarValor(resumo.primeiro.preco, moeda)) + " em " +
        esc(formatarDataHora(resumo.primeiro.data)) +
        ". Toque em “Conferir preço agora” outro dia para ver se subiu ou desceu.</p>");
    }
    partes.push('<p class="produto-nota">O histórico começa quando você cola o link e só ganha ' +
      "registro novo quando você confere aqui — não é acompanhamento o dia todo.</p></div>");
    return partes.join("");
  }

  /* "Conferir preço agora": re-extrai pela mesma função do link colado e
     anexa o ponto ao histórico local. */
  var conferindoPreco = {};
  function conferirPrecoProduto(urlLimpa, botao) {
    var chave = chaveProduto(urlLimpa);
    if (conferindoPreco[chave]) return;
    var atual = estado.produtos.map(normalizarProduto).filter(Boolean)
      .filter(function (p) { return chaveProduto(p.urlLimpa) === chave; })[0];
    if (!atual) return;
    conferindoPreco[chave] = true;
    if (botao) { botao.setAttribute("aria-disabled", "true"); botao.textContent = "Conferindo…"; }
    fetch(FUNCAO_EXTRAIR, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: atual.urlLimpa })
    }).then(function (resposta) {
      return resposta.json().catch(function () { return null; });
    }).then(function (dados) {
      if (dados && dados.ok && dados.produto) {
        var produto = normalizarProduto(dados.produto);
        if (produto) {
          /* Mantém os dados antigos se a releitura vier mais pobre
             (sem preço, nome só deduzido do link, sem foto): conferir
             de novo nunca apaga o que já estava salvo. */
          if (!produto.imagem) produto.imagem = atual.imagem;
          if (!produto.preco && atual.preco) produto.preco = atual.preco;
          if (produto.fonte === "slug" && atual.fonte !== "slug") produto.nome = atual.nome;
          if (!produto.lojaNome) produto.lojaNome = atual.lojaNome;
          if (!produto.categoria) produto.categoria = atual.categoria;
          var resumoAntes = window.RadarRecursos
            ? window.RadarRecursos.resumoHistorico(atual.historico) : null;
          salvarProduto(produto);
          focarBotaoProduto("data-conferir-preco", produto.urlLimpa);
          if (produto.preco && resumoAntes && produto.preco < resumoAntes.ultimo.preco - 0.005) {
            toast("Preço caiu: de " + formatarValor(resumoAntes.ultimo.preco, produto.moeda) +
              " para " + formatarValor(produto.preco, produto.moeda) + ".");
          } else if (produto.preco) {
            toast("Preço conferido: " + formatarValor(produto.preco, produto.moeda) + ".");
          } else {
            toast("Conferi, mas a página não mostrou o preço desta vez.");
          }
          return;
        }
      }
      toast("Não consegui reler essa página agora. O histórico continua como estava.");
      renderizarProdutos();
      focarBotaoProduto("data-conferir-preco", atual.urlLimpa);
    }).catch(function () {
      toast("Não consegui falar com a função que lê o link. Confira sua conexão e tente de novo.");
      renderizarProdutos();
      focarBotaoProduto("data-conferir-preco", atual.urlLimpa);
    }).then(function () { delete conferindoPreco[chave]; });
  }

  /* "Testar cupons pra mim": monta o pedido em texto (produto + cupons da
     loja) para copiar e enviar a quem testa no navegador com login e
     aprovação da pessoa, parando antes de pagar. */
  function copiarPedidoAssistido(urlLimpa) {
    var chave = chaveProduto(urlLimpa);
    var produto = estado.produtos.map(normalizarProduto).filter(Boolean)
      .filter(function (p) { return chaveProduto(p.urlLimpa) === chave; })[0];
    if (!produto || !window.RadarRecursos) return;
    var loja = estado.dadosCarregados ? lojaDoProduto(produto) : null;
    var cupons = loja ? cuponsValidos(loja).map(function (c) {
      return {
        codigo: c.codigo, status: statusEfetivo(c), desconto: c.desconto,
        condicoes: c.condicoes, validade: c.validade ? formatarData(c.validade) : null
      };
    }) : [];
    var pedido = window.RadarRecursos.montarPedidoAssistido({
      produtoNome: produto.nome,
      lojaNome: (loja && loja.nome) || produto.lojaNome || produto.dominio,
      urlProduto: produto.urlLimpa,
      cupons: cupons
    });
    copiarTextoGenerico(pedido, "Pedido copiado. Cole na conversa com quem vai testar pra você.");
  }

  function produtoCardHTML(bruto) {
    var produto = normalizarProduto(bruto);
    if (!produto) return "";
    var loja = estado.dadosCarregados ? lojaDoProduto(produto) : null;
    var favorita = favoritaDoProduto(produto);
    var nomeLoja = (loja && loja.nome) || produto.lojaNome || produto.dominio;
    var preco = formatarPreco(produto);
    /* Link do produto (e qualquer link do Mercado Livre do card) sai por
       comCodigoAfiliado, preservando o caminho do produto. */
    var destinoProduto = comCodigoAfiliado(produto.urlLimpa);
    var destinoCupons = loja && loja.url_cupons ? destinoCuponsLoja(loja) : null;
    var temAfiliado = destinoProduto.afiliado || (destinoCupons && destinoCupons.afiliado);

    var linhaLoja = esc(nomeLoja);
    if (produto.categoria && normalizar(produto.categoria) !== normalizar(nomeLoja)) {
      linhaLoja += " · " + esc(produto.categoria);
    }
    if (produto.dominio && nomeLoja !== produto.dominio) {
      linhaLoja += ' <span class="produto-dominio">(' + esc(produto.dominio) + ")</span>";
    }

    var cuponsHTML = "";
    if (!estado.dadosCarregados) {
      cuponsHTML = '<p class="produto-nota">Carregando os cupons do Radar…</p>';
    } else if (loja) {
      var validos = cuponsValidos(loja);
      cuponsHTML = '<div class="produto-cupons"><h4 class="produto-cupons-titulo">Cupons da ' + esc(loja.nome) + " no Radar</h4>";
      if (validos.length) {
        cuponsHTML += validos.slice(0, 4).map(function (c) { return cupomProdutoHTML(loja, c); }).join("");
        if (validos.length > 4) {
          cuponsHTML += '<p class="produto-nota">Tem mais cupons em “Detalhes da loja”.</p>';
        }
        cuponsHTML += '<p class="produto-nota">São os cupons que o Radar já achou para esta loja, ' +
          "confirmados na loja primeiro. Confira o desconto antes de pagar.</p>";
      } else {
        cuponsHTML += '<p class="produto-nota">Nenhum cupom valendo desta loja na última conferência' +
          (loja.cupons.length ? " (os que havia já expiraram)" : "") + ".</p>";
      }
      cuponsHTML += "</div>";
    } else if (favorita) {
      cuponsHTML = '<p class="produto-nota">A <strong>' + esc(favorita.nome) + "</strong> já está nas suas lojas, " +
        "mas ainda não achamos cupons dela.</p>";
    } else {
      cuponsHTML = '<p class="produto-nota">Ainda não achamos cupons da <strong>' + esc(nomeLoja) +
        "</strong> no Radar. Você pode salvar a loja nas suas lojas para acompanhar.</p>";
    }

    var avisoPreco = "";
    if (produto.fonte === "slug" && preco) {
      avisoPreco = "Preço deduzido do link, sem confirmação da página — confira na loja.";
    } else if (!preco && produto.fonte !== "manual") {
      avisoPreco = "Preço não confirmado — confira na loja.";
    }

    /* Estilo lista: miniatura quadrada arredondada à esquerda; à direita
       nome em destaque (até 2 linhas), loja · categoria em texto
       secundário e preço em destaque. Cupons, avisos e ações abaixo. */
    return '<article class="produto-card" data-produto-url="' + esc(produto.urlLimpa) + '">' +
      '<div class="produto-linha">' +
        '<div class="produto-media">' +
          '<div class="produto-placeholder" aria-hidden="true">' + ICONE_SACOLA + "<span>Sem foto do produto</span></div>" +
          (produto.imagem
            ? '<img class="produto-foto" src="' + esc(produto.imagem) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
            : "") +
        "</div>" +
        '<div class="produto-info">' +
          "<h3>" + esc(produto.nome) + "</h3>" +
          '<p class="produto-loja">' + linhaLoja + "</p>" +
          (preco ? '<p class="produto-preco">' + esc(preco) + "</p>" : "") +
          (avisoPreco ? '<p class="produto-aviso">' + esc(avisoPreco) + "</p>" : "") +
          '<div class="card-tags"><span class="tag tag-local">Salvo neste aparelho</span></div>' +
        "</div>" +
      "</div>" +
      '<p class="produto-fonte">' + esc(ROTULOS_FONTE_PRODUTO[produto.fonte]) + "</p>" +
      produto.avisos.filter(function (aviso) {
        if (avisoPreco && /^preço não confirmado/i.test(aviso)) return false;
        if (!produto.imagem && /^imagem não confirmada/i.test(aviso)) return false;
        return true;
      }).map(function (aviso) {
        return '<p class="produto-nota">' + esc(aviso) + "</p>";
      }).join("") +
      cuponsHTML +
      historicoHTML(produto) +
      '<div class="produto-acoes">' +
        (destinoProduto.url
          ? '<a class="btn btn-primary" href="' + esc(destinoProduto.url) + '" target="_blank" rel="' + relDe(destinoProduto) + '" aria-label="Ver produto: ' + esc(produto.nome) + '">' + ICONE_EXTERNO + "Ver produto</a>" : "") +
        (destinoCupons && destinoCupons.url
          ? '<a class="btn btn-cupons" href="' + esc(destinoCupons.url) + '" target="_blank" rel="' + relDe(destinoCupons) + '" ' +
            (loja.id === ID_MERCADO_LIVRE
              ? 'aria-label="Ver cupons no app: abrir a central de cupons do Mercado Livre">' + ICONE_EXTERNO + "Ver cupons no app</a>"
              : 'aria-label="Ver cupons de ' + esc(loja.nome) + '">' + ICONE_EXTERNO + "Ver cupons</a>")
          : "") +
        (loja ? '<button type="button" class="btn" data-detalhes="' + esc(loja.id) +
          '" aria-label="Detalhes da loja: ' + esc(loja.nome) + '">Detalhes da loja</button>' : "") +
        '<button type="button" class="btn" data-conferir-preco="' + esc(produto.urlLimpa) +
          '" aria-label="Conferir preço agora: ' + esc(produto.nome) + '">Conferir preço agora</button>' +
        '<button type="button" class="btn" data-testar-pra-mim="' + esc(produto.urlLimpa) +
          '" aria-label="Testar cupons pra mim: ' + esc(produto.nome) + '">Testar cupons pra mim</button>' +
        (!loja && !favorita && estado.dadosCarregados
          ? '<button type="button" class="btn" data-salvar-loja-produto="' + esc(produto.urlLimpa) +
            '" aria-label="Salvar loja nas suas lojas: ' + esc(nomeLoja) + '">Salvar loja nas suas lojas</button>' : "") +
        '<button type="button" class="btn btn-danger" data-remover-produto="' + esc(produto.urlLimpa) +
          '" aria-label="Remover produto: ' + esc(produto.nome) + '">Remover produto</button>' +
      "</div>" +
      (temAfiliado ? '<p class="disclosure">' + esc(textoDisclosure()) + "</p>" : "") +
      "</article>";
  }

  function renderizarProdutos() {
    if (!el["seus-produtos"] || !el["grade-produtos"]) return;
    var produtos = estado.produtos.map(normalizarProduto).filter(Boolean);
    el["seus-produtos"].hidden = produtos.length === 0;
    el["grade-produtos"].innerHTML = produtos.map(produtoCardHTML).join("");
  }
  /* Foto que não carrega sai e fica o placeholder desenhado atrás dela.
     Erro de imagem não borbulha: escuta na fase de captura. */
  document.addEventListener("error", function (e) {
    var alvo = e.target;
    if (alvo && alvo.classList && alvo.classList.contains("produto-foto")) alvo.remove();
    if (alvo && alvo.classList && alvo.classList.contains("loja-logo-img")) {
      var caixa = alvo.closest(".marca-loja-logo-caixa");
      if (caixa) caixa.remove(); else alvo.remove();
    }
  }, true);

  /* Loja do produto fora do diretório: salva direto nas favoritas. */
  function salvarLojaDoProduto(urlLimpa) {
    var chave = chaveProduto(urlLimpa);
    var produto = estado.produtos.map(normalizarProduto).filter(Boolean)
      .filter(function (p) { return chaveProduto(p.urlLimpa) === chave; })[0];
    if (!produto || !produto.dominio) return;
    var resultado = adicionarFavorita({
      nome: produto.lojaNome || produto.dominio,
      dominio: produto.dominio,
      url: "https://" + produto.dominio + "/",
      origem: "manual",
      adicionadoEm: hojeISO()
    });
    if (resultado.resultado === "mercado-livre") { irParaMercadoLivre(); return; }
    if (resultado.resultado === "ja-estava") {
      toast(resultado.favorita.nome + " já está nas suas lojas.");
    } else if (resultado.resultado === "adicionada") {
      toast(resultado.favorita.nome + " salva em “Suas lojas”.");
    }
    renderizarProdutos();
    /* O botão "Salvar loja" some do card: foco numa ação do mesmo produto. */
    if (!focarBotaoProduto("data-remover-produto", produto.urlLimpa)) {
      focarTituloSecao("seus-produtos");
    }
  }

  /* ---------- fluxo da barra de link ---------- */
  var enviandoLink = false;
  var reservaAtual = null; /* { urlLimpa } aguardando salvamento manual */

  function feedbackLink(mensagem, erro) {
    if (!el["feedback-link"]) return;
    el["feedback-link"].textContent = mensagem;
    el["feedback-link"].classList.toggle("is-error", !!erro);
  }
  function normalizarLinkColado(valor) {
    var bruto = texto(valor).replace(/\s+/g, "");
    if (!bruto) return "";
    if (!/^https?:\/\//i.test(bruto)) {
      if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#].*)?$/i.test(bruto)) bruto = "https://" + bruto;
      else return "";
    }
    try {
      var u = new URL(bruto);
      if (u.protocol !== "http:" && u.protocol !== "https:") return "";
      if (u.username || u.password) return "";
      if (u.hostname.indexOf(".") < 0) return "";
      u.protocol = "https:";
      return u.toString();
    } catch (e) { return ""; }
  }
  function nomeDoSlug(url) {
    try {
      var partes = new URL(url).pathname.split("/").filter(Boolean);
      for (var i = partes.length - 1; i >= 0; i -= 1) {
        var parte = decodeURIComponent(partes[i])
          .replace(/\.(html?|php|aspx?)$/i, "")
          .replace(/[-_]+/g, " ").trim();
        if (parte.length >= 3 && /[a-zà-ÿ]/i.test(parte)) {
          return (parte.charAt(0).toUpperCase() + parte.slice(1)).slice(0, 120);
        }
      }
    } catch (e) { /* cai no domínio abaixo */ }
    return dominioDeUrl(url) || "Produto salvo pelo link";
  }
  function mostrarReserva(urlLimpa) {
    reservaAtual = { urlLimpa: urlLimpa };
    if (el["reserva-nome"]) el["reserva-nome"].value = nomeDoSlug(urlLimpa);
    if (el["reserva-manual"]) el["reserva-manual"].hidden = false;
  }
  function esconderReserva() {
    reservaAtual = null;
    if (el["reserva-manual"]) el["reserva-manual"].hidden = true;
  }
  function irParaProdutos() {
    rolarPara(el["seus-produtos"]);
    focarDepois(el["titulo-produtos"]);
  }
  function mensagemSucesso(produto, atualizado) {
    var base = atualizado ? "Preço atualizado em “Preços que acompanho”. " : "Produto salvo em “Preços que acompanho”. ";
    if (!estado.dadosCarregados) return base;
    var loja = lojaDoProduto(produto);
    if (!loja) return base + "Ainda não achamos cupons dessa loja.";
    var validos = cuponsValidos(loja).length;
    if (!validos) return base + "A " + loja.nome + " está no Radar, mas sem cupom valendo na última conferência.";
    return base + (validos === 1
      ? "Achamos 1 cupom da " + loja.nome + " no Radar, junto do produto."
      : "Achamos " + validos + " cupons da " + loja.nome + " no Radar, junto do produto.");
  }

  function enviarLink() {
    if (enviandoLink || !el["link-produto"]) return;
    var url = normalizarLinkColado(el["link-produto"].value);
    if (!url) {
      feedbackLink("Cole um link válido do produto, começando com https:// (ou o endereço da loja, tipo loja.com.br/produto).", true);
      el["link-produto"].focus();
      return;
    }
    enviandoLink = true;
    esconderReserva();
    feedbackLink("Abrindo a página do produto para anotar o preço e achar os cupons da loja…", false);
    if (el["form-link"]) el["form-link"].setAttribute("aria-busy", "true");
    if (el["achar-cupons"]) {
      el["achar-cupons"].setAttribute("aria-disabled", "true");
      el["achar-cupons"].textContent = "Procurando…";
    }
    if (el["colar-link"]) el["colar-link"].setAttribute("aria-disabled", "true");

    var opcoes = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: url })
    };
    var controlador = null;
    if ("AbortController" in window) {
      controlador = new AbortController();
      opcoes.signal = controlador.signal;
      window.setTimeout(function () { controlador.abort(); }, 25000);
    }

    fetch(FUNCAO_EXTRAIR, opcoes).then(function (resposta) {
      return resposta.json().catch(function () { return null; }).then(function (dados) {
        return { status: resposta.status, dados: dados };
      });
    }).then(function (resultado) {
      var dados = resultado.dados;
      if (dados && dados.ok && dados.produto) {
        var produto = normalizarProduto(dados.produto);
        if (produto) {
          produto.avisos = produto.avisos.concat(
            lista(dados.avisos).map(texto).filter(Boolean)).slice(0, 3);
          var atualizado = salvarProduto(produto);
          feedbackLink(mensagemSucesso(produto, atualizado), false);
          el["link-produto"].value = "";
          irParaProdutos();
          return;
        }
      }
      var erro = (dados && dados.erro) || {};
      var mensagem = texto(erro.mensagem) ||
        "Não consegui ler essa página agora. Confira se o link é da página do produto e tente de novo.";
      feedbackLink(mensagem, true);
      mostrarReserva(urlSegura(dados && dados.urlLimpa) || url);
    }).catch(function () {
      feedbackLink("Não consegui falar com a função que lê o link. Confira sua conexão e tente de novo — ou salve só o link aqui embaixo.", true);
      mostrarReserva(url);
    }).then(function () {
      enviandoLink = false;
      if (el["form-link"]) el["form-link"].removeAttribute("aria-busy");
      if (el["achar-cupons"]) {
        el["achar-cupons"].removeAttribute("aria-disabled");
        el["achar-cupons"].textContent = "Acompanhar preço";
      }
      if (el["colar-link"]) el["colar-link"].removeAttribute("aria-disabled");
    });
  }

  if (el["form-link"]) {
    el["form-link"].addEventListener("submit", function (e) {
      e.preventDefault();
      if (e.submitter && e.submitter === el["achar-cupons"] &&
          el["achar-cupons"].getAttribute("aria-disabled") === "true") return;
      enviarLink();
    });
  }
  /* Colar da área de transferência só no clique (nunca na abertura da
     página). Se o navegador não deixar ler, orienta a colar manualmente. */
  if (el["colar-link"]) {
    el["colar-link"].addEventListener("click", function () {
      if (el["colar-link"].getAttribute("aria-disabled") === "true" || enviandoLink) return;
      function manual() {
        feedbackLink("O navegador não deixou ler a área de transferência. Toque no campo e cole o link manualmente (pressionar e segurar, depois “Colar”).", true);
        if (el["link-produto"]) el["link-produto"].focus();
      }
      if (!navigator.clipboard || !navigator.clipboard.readText) { manual(); return; }
      navigator.clipboard.readText().then(function (colado) {
        var valor = texto(colado);
        if (!valor) {
          feedbackLink("Não achei nenhum link copiado. Copie o link do produto e toque em “Colar” de novo.", true);
          return;
        }
        el["link-produto"].value = valor;
        if (normalizarLinkColado(valor)) enviarLink();
        else feedbackLink("Colei o texto, mas ele não parece um link de produto. Confira o campo e ajuste.", true);
      }, manual);
    });
  }
  if (el["reserva-salvar"]) {
    el["reserva-salvar"].addEventListener("click", function () {
      if (!reservaAtual) return;
      var nome = texto(el["reserva-nome"] && el["reserva-nome"].value) || nomeDoSlug(reservaAtual.urlLimpa);
      var produto = normalizarProduto({
        nome: nome, lojaNome: null, dominio: dominioDeUrl(reservaAtual.urlLimpa),
        preco: null, precoTexto: null, moeda: "BRL", imagem: null, categoria: null,
        urlLimpa: reservaAtual.urlLimpa, fonte: "manual", avisos: []
      });
      if (!produto) return;
      var atualizado = salvarProduto(produto);
      esconderReserva();
      if (el["link-produto"]) el["link-produto"].value = "";
      feedbackLink(mensagemSucesso(produto, atualizado), false);
      irParaProdutos();
    });
  }
  if (el["reserva-cancelar"]) {
    el["reserva-cancelar"].addEventListener("click", function () {
      esconderReserva();
      feedbackLink("", false);
      if (el["link-produto"]) el["link-produto"].focus();
    });
  }

  /* ---------- disclosure do rodapé ---------- */
  if (el["disclosure-afiliado"] && afiliadoAtivo()) {
    el["disclosure-afiliado"].textContent =
      "Links de afiliado: os botões do Mercado Livre usam o link de afiliado do site. " +
      "Comprar por ele pode gerar uma comissão, sem custo extra para você. " +
      "A atribuição vale por 24 horas após o clique: sair e voltar dentro desse prazo, " +
      "sem clicar em outro link de afiliado, mantém a atribuição; depois disso, clique de novo pelo Radar.";
  }

  /* ---------- carregamento do diretório ---------- */
  function renderizarTudo() {
    renderizarFavoritas();
    renderizarMercadoLivre();
    renderizarProdutos();
    renderizarHome();
  }
  function carregar() {
    var pedidos = FONTES.map(function (fonte) {
      return fetch(fonte.url, { cache: "no-cache" }).then(function (resposta) {
        if (!resposta.ok) throw new Error(fonte.url + ": " + resposta.status);
        return resposta.json();
      }).then(function (dados) { return { dados: dados, tipoPadrao: fonte.tipoPadrao }; });
    });
    Promise.allSettled(pedidos).then(function (resultados) {
      var lojas = [];
      var atualizacoes = [];
      var falhas = 0;
      resultados.forEach(function (resultado) {
        if (resultado.status === "fulfilled" && resultado.value) {
          var dados = resultado.value.dados || {};
          lista(dados.lojas).forEach(function (l) {
            lojas.push(normalizarLoja(l, resultado.value.tipoPadrao));
          });
          if (texto(dados.atualizado_em)) atualizacoes.push(texto(dados.atualizado_em));
        } else {
          falhas += 1;
        }
      });
      /* IDs repetidos entre arquivos ganham sufixo para o modal e o
         casamento por diretorioId não confundirem as lojas. */
      var idsVistos = {};
      lojas.forEach(function (loja) {
        if (idsVistos[loja.id]) {
          var n = 2;
          while (idsVistos[loja.id + "-" + n]) n += 1;
          loja.id = loja.id + "-" + n;
        }
        idsVistos[loja.id] = true;
      });
      estado.diretorio = lojas;
      estado.dadosFalharam = falhas > 0;
      estado.dadosCarregados = lojas.length > 0;
      atualizacoes.sort();
      var maisRecente = atualizacoes[atualizacoes.length - 1];
      if (el["atualizado-em"]) {
        el["atualizado-em"].textContent = !estado.dadosCarregados
          ? "Não consegui carregar as ofertas agora. Suas lojas continuam salvas neste aparelho."
          : maisRecente
            ? "Ofertas e cupons conferidos até " + formatarData(maisRecente) + ". Cada cupom mostra a própria data."
            : "Cada cupom mostra a própria data de conferência.";
      }
      migrarFavoritasAntigas();
      renderizarTudo();
      if (falhas > 0 && estado.dadosCarregados) {
        toast("Parte dos dados não carregou; mostrando o que deu certo.");
      }
    });
  }

  /* Antes dos dados chegarem: favoritas da chave nova e o card fixo já
     aparecem (cupons entram quando o diretório carregar). */
  if (chaveExiste(LS_FAVORITAS)) migrarFavoritasAntigas();
  renderizarTudo();
  carregar();
  /* Chegando de outra página com âncora (ex.: index.html#feed): o
     navegador rola, mas o foco ficaria no corpo. Rola de novo (o layout
     já assentou) e foca o título da seção. */
  if (window.location.hash && window.location.hash.length > 1) {
    var destinoAncora = document.getElementById(window.location.hash.slice(1));
    if (destinoAncora) {
      rolarPara(destinoAncora);
      var tituloAncora = destinoAncora.querySelector
        ? destinoAncora.querySelector("h1, h2") : null;
      focarDepois(tituloAncora || destinoAncora);
    }
  }
})();

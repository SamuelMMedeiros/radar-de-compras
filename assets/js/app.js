/* Radar de Compras — app.js
   Carrega data/meus-sites.json, data/marketplaces.json e
   data/anunciantes-instagram.json. Favoritos e itens adicionados pelo
   usuário ficam só no localStorage deste aparelho. Sem framework. */
(function () {
  "use strict";

  var CONFIG = window.RADAR_CONFIG || {};
  var FONTES = [
    { url: "data/meus-sites.json", tipoPadrao: "meu-site" },
    { url: "data/marketplaces.json", tipoPadrao: "marketplace" },
    { url: "data/anunciantes-instagram.json", tipoPadrao: "anunciante-instagram" }
  ];
  var LS_FAVORITOS = "radar_favoritos_v1";
  var LS_LOCAIS = "radar_itens_locais_v1";
  var LS_TEMA = "radar_tema_v1";
  /* Produtos colados na barra de link: chave própria, só neste aparelho. */
  var LS_PRODUTOS = "radar-produtos";
  var FUNCAO_EXTRAIR = "/.netlify/functions/extrair";

  var SELOS = {
    "confirmado": "Confirmado",
    "candidato": "Candidato não testado",
    "expirado": "Expirado",
    "sem-cupom": "Sem cupom confiável"
  };
  /* Significado curto de cada selo, mostrado junto ao cupom (card e modal).
     Nada aqui promete teste em checkout. */
  var SIGNIFICADO_SELO = {
    "confirmado": "visto na página oficial da loja na data da conferência",
    "candidato": "fonte externa, não testado em checkout",
    "expirado": "validade vencida; mantido só como histórico",
    "sem-cupom": "nenhum cupom confiável na última conferência"
  };
  var TIPOS = {
    "meu-site": "Meu site",
    "marketplace": "Marketplace",
    "anunciante-instagram": "Anunciante do Instagram"
  };

  var estado = {
    lojas: [],
    atualizacoes: [],
    aba: "todos",
    busca: "",
    categoria: "",
    status: "",
    ordenacao: "relevancia",
    favoritos: lerJSON(LS_FAVORITOS, []),
    locais: lerJSON(LS_LOCAIS, []),
    produtos: lerJSON(LS_PRODUTOS, []),
    dadosCarregados: false,
    ultimoFoco: null
  };
  if (!Array.isArray(estado.favoritos)) estado.favoritos = [];
  if (!Array.isArray(estado.locais)) estado.locais = [];
  if (!Array.isArray(estado.produtos)) estado.produtos = [];

  var el = {};
  ["grade", "estado", "contador", "atualizado-em", "busca", "filtro-categoria",
   "filtro-status", "filtro-ordenacao", "limpar-filtros", "modal-backdrop", "modal",
   "modal-conteudo", "modal-fechar", "toast",
   "form-adicionar", "form-instagram", "feedback-adicionar", "feedback-instagram",
   "disclosure-afiliado", "add-menu", "bottom-add-btn", "add-sheet-backdrop",
   "add-sheet", "add-sheet-fechar",
   "form-link", "link-produto", "colar-link", "achar-cupons", "feedback-link",
   "reserva-manual", "reserva-nome", "reserva-salvar", "reserva-cancelar",
   "seus-produtos", "grade-produtos", "titulo-produtos"].forEach(function (id) {
    el[id] = document.getElementById(id);
  });

  /* ---------- utilidades ---------- */
  function lerJSON(chave, padrao) {
    try {
      var bruto = window.localStorage.getItem(chave);
      return bruto ? JSON.parse(bruto) : padrao;
    } catch (e) { return padrao; }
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
  function urlSegura(valor) {
    var u = texto(valor);
    return /^https?:\/\//i.test(u) ? u : "";
  }
  function formatarData(valor) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto(valor));
    return m ? m[3] + "/" + m[2] + "/" + m[1] : "";
  }
  function normalizar(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  function afiliadoAtivo() { return !!urlSegura(CONFIG.mercadoLivreAfiliadoUrl); }

  function toast(mensagem) {
    if (!el.toast) return;
    el.toast.textContent = mensagem;
    el.toast.hidden = false;
    window.clearTimeout(toast._t);
    toast._t = window.setTimeout(function () { el.toast.hidden = true; }, 2600);
  }

  /* ---------- tema ---------- */
  function aplicarTema(tema, salvar) {
    document.documentElement.setAttribute("data-theme", tema);
    document.querySelectorAll(".theme-toggle-btn").forEach(function (botao) {
      botao.setAttribute("aria-pressed", tema === "dark" ? "true" : "false");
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

  /* ---------- normalização dos dados ---------- */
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
  function normalizarLoja(l, local, tipoPadrao) {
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
      favorito_padrao: !!l.favorito_padrao,
      ofertas: lista(l.ofertas).map(normalizarOferta),
      cupons: lista(l.cupons).map(normalizarCupom),
      observacao: texto(l.observacao) || null,
      local: !!local
    };
  }

  var ROTULOS_CATEGORIA = {
    "eletronicos": "Eletrônicos", "eletrônicos": "Eletrônicos",
    "roupas": "Roupas", "esporte": "Esporte",
    "marketplace": "Marketplace", "outros": "Outros"
  };
  function rotuloCategoria(c) { return ROTULOS_CATEGORIA[normalizar(c)] || c; }

  function todasAsLojas() {
    return estado.lojas.concat(estado.locais.map(function (l) { return normalizarLoja(l, true); }));
  }
  function ehFavorito(loja) {
    return estado.favoritos.indexOf(loja.id) >= 0;
  }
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
  function ultimaConferencia(loja) {
    var datas = loja.cupons.concat(loja.ofertas)
      .map(function (i) { return i.conferido_em; }).filter(Boolean).sort();
    return datas.length ? datas[datas.length - 1] : "";
  }

  /* Destino dos botões: todo link do Mercado Livre sai com o código de
     afiliado de quem mantém o site junto (matt_word = etiqueta, matt_tool = ferramenta,
     tirados do link que ele enviou e guardados em config.js), preservando
     a página de destino (cupons, produto, loja). Sem etiqueta configurada,
     cai para a vitrine de afiliado e, sem ela, para a página pública. */
  function ehMercadoLivre(url) {
    try {
      var host = new URL(url).hostname.toLowerCase();
      return host === "mercadolivre.com.br" || host.endsWith(".mercadolivre.com.br") ||
        host === "mercadolibre.com" || host.endsWith(".mercadolibre.com");
    } catch (e) { return false; }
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
      u.searchParams.set("matt_word", etiqueta);
      u.searchParams.set("matt_tool", ferramenta);
      return { url: u.toString(), afiliado: true };
    } catch (e) { return { url: destino, afiliado: false }; }
  }
  function destinoCupom(loja, cupom) {
    var url = (cupom && cupom.url_destino) || loja.url_cupons || loja.url;
    if (loja.id === "mercado-livre" && !url) url = urlSegura(CONFIG.mercadoLivreCuponsUrl);
    return comCodigoAfiliado(url);
  }
  function destinoLoja(loja) {
    return comCodigoAfiliado(loja.url);
  }
  function destinoCuponsLoja(loja) {
    return comCodigoAfiliado(loja.url_cupons);
  }
  function relDe(destino) { return destino.afiliado ? "sponsored nofollow noopener noreferrer" : "noopener"; }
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
    if (!original) return { texto: "Condição não informada pela fonte", vazia: true, generica: false, truncado: false };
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
        texto: "Condição não informada pela fonte (cupom divulgado fora da loja, não testado)",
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

  function fonteHTML(item) {
    if (!item.fonte_nome && !item.fonte_url) return "";
    var nome = esc(item.fonte_nome || "Fonte");
    var destinoFonte = comCodigoAfiliado(item.fonte_url);
    var link = destinoFonte.url
      ? ' <a href="' + esc(destinoFonte.url) + '" target="_blank" rel="' + relDe(destinoFonte) + '">ver fonte</a>'
      : "";
    return "Fonte: <strong>" + nome + "</strong>" + link;
  }

  /* ---------- renderização dos cards ---------- */
  function cardHTML(loja) {
    var status = statusDaLoja(loja);
    var cupom = melhorCupom(loja);
    var oferta = loja.ofertas[0] || null;
    var conferido = formatarData(ultimaConferencia(loja));
    var destino = destinoLoja(loja);
    /* Página de cupons da loja, quando existe: mesmo caminho do modal
       (destinoCuponsLoja -> comCodigoAfiliado), então o Mercado Livre já
       sai com o código de afiliado mesmo sem copiar cupom. Sem
       url_cupons, nenhum botão é renderizado. */
    var destinoCupons = loja.url_cupons ? destinoCuponsLoja(loja) : null;
    var favorito = ehFavorito(loja);

    var tags = loja.categorias.map(function (c) {
      return '<span class="tag">' + esc(rotuloCategoria(c)) + "</span>";
    }).join("");
    tags += '<span class="tag">' + esc(TIPOS[loja.tipo]) + "</span>";
    if (loja.local) tags += '<span class="tag tag-local">Adicionado por você (neste aparelho)</span>';

    var destaque = "";
    if (cupom) {
      var dc = destinoCupom(loja, cupom);
      var statusCupom = statusEfetivo(cupom);
      destaque =
        '<div class="best">' +
          '<span class="best-label">' + (statusCupom === "expirado" ? "Último cupom visto" : "Melhor cupom") + "</span>" +
          '<span class="best-title">' + esc(cupom.titulo) + (cupom.desconto ? " — " + esc(cupom.desconto) : "") + "</span>" +
          seloComSignificadoHTML(statusCupom) +
          (cupom.codigo
            ? '<span class="best-code-row"><span class="code">' + esc(cupom.codigo) + "</span>" +
              /* Expirado é só histórico: sem botão de copiar nem de usar. */
              (statusCupom !== "expirado"
                ? '<button type="button" class="btn btn-small" data-copiar="' + esc(cupom.codigo) + '">' + ICONE_COPIAR + "Copiar cupom</button>"
                : "") + "</span>"
            : '<span class="best-meta">Sem código: o desconto é aplicado na página da loja.</span>') +
          condicaoHTML(cupom, true) +
          cupomMetaHTML(cupom) +
          (dc.url && statusCupom !== "expirado" ? '<a class="btn btn-small btn-primary" href="' + esc(dc.url) + '" target="_blank" rel="' + relDe(dc) + '">' + ICONE_EXTERNO + "Usar na loja</a>" : "") +
          (statusCupom === "expirado" ? '<span class="best-meta">Cupom encerrado, mantido só como histórico.</span>' : "") +
          (loja.id === "mercado-livre" ? '<p class="disclosure">' + esc(textoDisclosure()) + "</p>" : "") +
        "</div>";
    } else if (oferta) {
      destaque =
        '<div class="best"><span class="best-label">Promoção em destaque</span>' +
        '<span class="best-title">' + esc(oferta.titulo) + "</span>" +
        (oferta.detalhe ? '<span class="best-meta">' + esc(oferta.detalhe) + "</span>" : "") +
        (formatarData(oferta.conferido_em)
          ? '<span class="cupom-meta"><span><strong>Conferido em:</strong> ' + esc(formatarData(oferta.conferido_em)) + "</span>" +
            "<span><strong>Validade:</strong> não informada pela fonte</span></span>"
          : "") +
        "</div>";
    } else {
      destaque = '<div class="best"><span class="best-label">Cupons</span>' +
        '<span class="best-meta">Nenhum cupom confiável encontrado na última conferência.</span></div>';
    }

    return '<article class="card" data-loja-id="' + esc(loja.id) + '">' +
      '<div class="card-head"><h3>' + esc(loja.nome) + "</h3>" +
      '<button type="button" class="fav-btn" data-favorito="' + esc(loja.id) + '" aria-pressed="' + (favorito ? "true" : "false") + '" ' +
      'aria-label="' + (favorito ? "Remover " : "Favoritar ") + esc(loja.nome) + '">' + ICONE_ESTRELA + "</button></div>" +
      '<div class="card-tags">' + tags + "</div>" +
      (loja.descricao ? '<p class="card-desc">' + esc(loja.descricao) + "</p>" : "") +
      destaque +
      (cupom ? "" :
        '<div class="best-meta">' + seloHTML(status) +
          (conferido ? ' <span>Conferido em ' + esc(conferido) + "</span>" : "") + "</div>") +
      '<div class="card-foot">' +
        '<button type="button" class="btn" data-detalhes="' + esc(loja.id) + '">Ver detalhes</button>' +
        (destinoCupons && destinoCupons.url
          ? '<a class="btn btn-cupons" href="' + esc(destinoCupons.url) + '" target="_blank" rel="' + relDe(destinoCupons) + '" ' +
            'aria-label="Ver página de cupons de ' + esc(loja.nome) + '">' + ICONE_EXTERNO + "Ver cupons</a>" : "") +
        (destino.url ? '<a class="btn" href="' + esc(destino.url) + '" target="_blank" rel="' + relDe(destino) + '">' + ICONE_EXTERNO + "Ir para a loja</a>" : "") +
        (loja.local ? '<button type="button" class="btn btn-danger" data-remover-local="' + esc(loja.id) + '">Remover</button>' : "") +
      "</div></article>";
  }

  function aplicarFiltros(lojas) {
    var busca = normalizar(estado.busca);
    return lojas.filter(function (loja) {
      if (estado.aba === "favoritos" && !ehFavorito(loja)) return false;
      if (estado.aba !== "todos" && estado.aba !== "favoritos" && loja.tipo !== estado.aba) return false;
      if (estado.categoria && loja.categorias.map(normalizar).indexOf(normalizar(estado.categoria)) < 0) return false;
      if (estado.status === "sem-cupom" && loja.cupons.length > 0) return false;
      if (estado.status && estado.status !== "sem-cupom" &&
          !loja.cupons.some(function (c) { return statusEfetivo(c) === estado.status; })) return false;
      if (busca) {
        var alvo = normalizar([loja.nome, loja.descricao, loja.instagram || "", loja.categorias.join(" "),
          TIPOS[loja.tipo],
          loja.cupons.map(function (c) {
            return (c.codigo || "") + " " + c.titulo + " " + c.condicoes + " " +
              chipsCondicao(c.condicoes).map(function (chip) { return chip.rotulo; }).join(" ");
          }).join(" "),
          loja.ofertas.map(function (o) { return o.titulo; }).join(" ")
        ].join(" "));
        if (alvo.indexOf(busca) < 0) return false;
      }
      return true;
    });
  }

  function ordenarLojas(lojas) {
    var ordemLoja = { confirmado: 0, candidato: 1, "sem-cupom": 2, expirado: 3 };
    function validadeProxima(loja) {
      var dias = loja.cupons
        .filter(function (c) { return statusEfetivo(c) !== "expirado"; })
        .map(diasAteValidade).filter(function (d) { return d !== null; })
        .sort(function (a, b) { return a - b; });
      return dias.length ? dias[0] : null;
    }
    return lojas.slice().sort(function (a, b) {
      var va = validadeProxima(a);
      var vb = validadeProxima(b);
      if (estado.ordenacao === "nome") return a.nome.localeCompare(b.nome, "pt-BR");
      if (estado.ordenacao === "conferencia") {
        var ca = ultimaConferencia(a);
        var cb = ultimaConferencia(b);
        if (ca !== cb) return ca < cb ? 1 : -1;
        return a.nome.localeCompare(b.nome, "pt-BR");
      }
      if (estado.ordenacao === "validade") {
        if (va !== null && vb !== null && va !== vb) return va - vb;
        if (va !== null && vb === null) return -1;
        if (va === null && vb !== null) return 1;
      }
      /* Relevância (padrão): confirmado primeiro, candidato continua
         visível logo depois, sem cupom e só-expirado por último;
         desempate pela validade mais próxima e pelo nome. */
      var d = ordemLoja[statusDaLoja(a)] - ordemLoja[statusDaLoja(b)];
      if (d !== 0) return d;
      if (va !== null && vb !== null && va !== vb) return va - vb;
      if (va !== null && vb === null) return -1;
      if (va === null && vb !== null) return 1;
      return a.nome.localeCompare(b.nome, "pt-BR");
    });
  }

  function renderizar() {
    var todas = todasAsLojas();
    var visiveis = ordenarLojas(aplicarFiltros(todas));
    if (el.contador) {
      el.contador.textContent = visiveis.length === 1
        ? "1 loja encontrada"
        : visiveis.length + " lojas encontradas";
    }
    if (!visiveis.length) {
      el.grade.innerHTML = "";
      el.estado.hidden = false;
      el.estado.innerHTML = estado.aba === "favoritos"
        ? "<h3>Nenhum favorito ainda</h3><p>Toque na estrela de uma loja para ela aparecer aqui. Os favoritos ficam salvos neste aparelho.</p>"
        : "<h3>Nada por aqui com esses filtros</h3><p>Tente outra busca ou limpe os filtros para ver todas as lojas.</p>";
      return;
    }
    el.estado.hidden = true;
    el.grade.innerHTML = visiveis.map(cardHTML).join("");
  }

  function preencherCategorias() {
    if (!el["filtro-categoria"]) return;
    var vistas = {};
    todasAsLojas().forEach(function (loja) {
      loja.categorias.forEach(function (c) { vistas[c] = true; });
    });
    var atual = el["filtro-categoria"].value;
    var opcoes = Object.keys(vistas).sort(function (a, b) { return a.localeCompare(b, "pt-BR"); });
    el["filtro-categoria"].innerHTML = '<option value="">Todas as categorias</option>' +
      opcoes.map(function (c) { return '<option value="' + esc(c) + '">' + esc(rotuloCategoria(c)) + "</option>"; }).join("");
    el["filtro-categoria"].value = opcoes.indexOf(atual) >= 0 ? atual : "";
    if (el["filtro-categoria"].value !== estado.categoria) estado.categoria = el["filtro-categoria"].value;
  }

  /* ---------- modal de detalhes ---------- */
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
          ? '<button type="button" class="btn btn-small" data-copiar="' + esc(cupom.codigo) + '">' + ICONE_COPIAR + "Copiar cupom</button>"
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
        esc(cupom.condicoes) + "</p>");
    }
    partes.push(cupomMetaHTML(cupom));
    var fonte = fonteHTML(cupom);
    if (fonte) partes.push('<p class="detail-meta">' + fonte + "</p>");
    if (status === "candidato") {
      partes.push('<p class="detail-meta">Cupom candidato: encontrado fora da loja e <strong>não testado</strong>. Pode não funcionar — confira o desconto antes de pagar.</p>');
    }
    if (status === "expirado") {
      partes.push('<p class="detail-meta">Cupom encerrado, mantido só como histórico — não tente usar.</p>');
    }
    if (destino.url && status !== "expirado") {
      partes.push('<div class="detail-actions"><a class="btn btn-small btn-primary" href="' + esc(destino.url) +
        '" target="_blank" rel="' + relDe(destino) + '">' + ICONE_EXTERNO + "Usar na loja</a></div>");
    }
    if (loja.id === "mercado-livre") {
      partes.push('<p class="disclosure">' + esc(textoDisclosure()) + "</p>");
    }
    partes.push("</div>");
    return partes.join("");
  }

  function abrirDetalhes(id) {
    var loja = todasAsLojas().filter(function (l) { return l.id === id; })[0];
    if (!loja || !el["modal-conteudo"]) return;
    var destino = destinoLoja(loja);
    var destinoCupons = loja.url_cupons ? destinoCuponsLoja(loja) : null;
    var favorito = ehFavorito(loja);
    var html = "<h2 id=\"modal-titulo\">" + esc(loja.nome) + "</h2>" +
      '<div class="card-tags">' +
      loja.categorias.map(function (c) { return '<span class="tag">' + esc(rotuloCategoria(c)) + "</span>"; }).join("") +
      '<span class="tag">' + esc(TIPOS[loja.tipo]) + "</span>" +
      (loja.local ? '<span class="tag tag-local">Adicionado por você (neste aparelho)</span>' : "") +
      "</div>" +
      (loja.descricao ? '<p class="card-desc">' + esc(loja.descricao) + "</p>" : "") +
      "<p>" + seloComSignificadoHTML(statusDaLoja(loja)) + "</p>" +
      '<div class="detail-actions">' +
      (destino.url ? '<a class="btn btn-primary" href="' + esc(destino.url) + '" target="_blank" rel="' + relDe(destino) + '">' + ICONE_EXTERNO + "Ir para a loja</a>" : "") +
      (destinoCupons && destinoCupons.url
        ? '<a class="btn btn-cupons" href="' + esc(destinoCupons.url) + '" target="_blank" rel="' + relDe(destinoCupons) + '" ' +
          'aria-label="Ver página de cupons de ' + esc(loja.nome) + '">' + ICONE_EXTERNO + "Página de cupons da loja</a>" : "") +
      (loja.instagram ? '<span class="detail-meta">Instagram: <strong>' + esc(loja.instagram) + "</strong></span>" : "") +
      '<button type="button" class="btn" data-favorito="' + esc(loja.id) + '" aria-pressed="' + (favorito ? "true" : "false") + '">' +
        ICONE_ESTRELA + (favorito ? "Favoritado" : "Favoritar") + "</button>" +
      (loja.local ? '<button type="button" class="btn btn-danger" data-remover-local="' + esc(loja.id) + '">Remover do meu aparelho</button>' : "") +
      "</div>";

    html += "<h3>Cupons</h3>";
    html += loja.cupons.length
      ? cuponsOrdenados(loja).map(function (c) { return cupomDetalheHTML(loja, c); }).join("")
      : '<p class="modal-note">Nenhum cupom confiável encontrado na última conferência. Se aparecer um, ele entra aqui com fonte e data.</p>';

    if (loja.ofertas.length) {
      html += "<h3>Promoções</h3>" + loja.ofertas.map(function (oferta) {
        var fonte = fonteHTML(oferta);
        return '<div class="detail-item"><h4>' + esc(oferta.titulo) + "</h4>" +
          (oferta.detalhe ? '<p class="detail-meta">' + esc(oferta.detalhe) + "</p>" : "") +
          (oferta.conferido_em ? '<p class="detail-meta"><strong>Conferido em:</strong> ' + esc(formatarData(oferta.conferido_em)) + "</p>" +
            '<p class="detail-meta"><strong>Validade:</strong> não informada pela fonte</p>' : "") +
          (fonte ? '<p class="detail-meta">' + fonte + "</p>" : "") + "</div>";
      }).join("");
    }
    if (loja.observacao) {
      html += '<h3>Observação</h3><p class="modal-note">' + esc(loja.observacao) + "</p>";
    }
    el["modal-conteudo"].innerHTML = html;
    /* Nome acessível do diálogo vem do h2#modal-titulo (aria-labelledby). */
    estado.ultimoFoco = document.activeElement;
    el["modal-backdrop"].hidden = false;
    document.body.style.overflow = "hidden";
    el["modal-fechar"].focus();
  }

  function fecharModal() {
    el["modal-backdrop"].hidden = true;
    document.body.style.overflow = "";
    if (estado.ultimoFoco && estado.ultimoFoco.focus) estado.ultimoFoco.focus();
  }

  if (el["modal-fechar"]) el["modal-fechar"].addEventListener("click", fecharModal);
  if (el["modal-backdrop"]) {
    el["modal-backdrop"].addEventListener("click", function (e) {
      if (e.target === el["modal-backdrop"]) fecharModal();
    });
  }
  document.addEventListener("keydown", function (e) {
    if (el["modal-backdrop"].hidden) return;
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

  /* ---------- interações da grade e do modal ---------- */
  function tratarClique(e) {
    var copiar = e.target.closest("[data-copiar]");
    if (copiar) { e.stopPropagation(); copiarTexto(copiar.getAttribute("data-copiar")); return; }
    var fav = e.target.closest("[data-favorito]");
    if (fav) {
      e.stopPropagation();
      var idFav = fav.getAttribute("data-favorito");
      var pos = estado.favoritos.indexOf(idFav);
      if (pos >= 0) { estado.favoritos.splice(pos, 1); toast("Removido dos favoritos."); }
      else { estado.favoritos.push(idFav); toast("Adicionado aos favoritos."); }
      salvarJSON(LS_FAVORITOS, estado.favoritos);
      renderizar();
      if (!el["modal-backdrop"].hidden) abrirDetalhes(idFav);
      return;
    }
    var remover = e.target.closest("[data-remover-local]");
    if (remover) {
      e.stopPropagation();
      var idRemover = remover.getAttribute("data-remover-local");
      estado.locais = estado.locais.filter(function (l) { return l.id !== idRemover; });
      salvarJSON(LS_LOCAIS, estado.locais);
      if (!el["modal-backdrop"].hidden) fecharModal();
      preencherCategorias();
      renderizar();
      renderizarProdutos();
      toast("Item removido deste aparelho.");
      return;
    }
    var removerProduto = e.target.closest("[data-remover-produto]");
    if (removerProduto) {
      e.stopPropagation();
      removerProdutoSalvo(removerProduto.getAttribute("data-remover-produto"));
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
    if (card && !e.target.closest("a, button")) abrirDetalhes(card.getAttribute("data-loja-id"));
  }
  el.grade.addEventListener("click", tratarClique);
  el["modal-conteudo"].addEventListener("click", tratarClique);
  if (el["grade-produtos"]) el["grade-produtos"].addEventListener("click", tratarClique);

  /* ---------- abas, navegação e atalhos de adicionar ---------- */
  var secaoAtual = "lojas";
  function atualizarNavAtual() {
    var emAdicionar = secaoAtual === "adicionar";
    document.querySelectorAll("[data-nav-tab]").forEach(function (item) {
      if (!emAdicionar && item.getAttribute("data-nav-tab") === estado.aba) {
        item.setAttribute("aria-current", "page");
      } else {
        item.removeAttribute("aria-current");
      }
    });
    if (el["bottom-add-btn"]) {
      if (emAdicionar) el["bottom-add-btn"].setAttribute("aria-current", "page");
      else el["bottom-add-btn"].removeAttribute("aria-current");
    }
    var resumo = el["add-menu"] ? el["add-menu"].querySelector("summary") : null;
    if (resumo) {
      resumo.classList.toggle("is-current", emAdicionar);
      if (emAdicionar) resumo.setAttribute("aria-current", "page");
      else resumo.removeAttribute("aria-current");
    }
  }
  function selecionarAba(nome) {
    estado.aba = nome;
    document.querySelectorAll(".tab").forEach(function (outra) {
      var ativa = outra.getAttribute("data-tab") === nome;
      outra.classList.toggle("is-active", ativa);
      outra.setAttribute("aria-pressed", ativa ? "true" : "false");
    });
    atualizarNavAtual();
  }

  /* Barra inferior (celular) e topnav (desktop) trocam a aba e rolam
     para a lista, sem recarregar a página. */
  document.querySelectorAll("[data-nav-tab]").forEach(function (item) {
    item.addEventListener("click", function (e) {
      e.preventDefault();
      secaoAtual = "lojas";
      selecionarAba(item.getAttribute("data-nav-tab"));
      renderizar();
      rolarPara(document.getElementById("lojas"));
      try { window.history.pushState(null, "", "#lojas"); } catch (err) { /* file:// sem histórico */ }
    });
  });

  /* Atalhos de adicionar: cada um cai no formulário e no campo certo,
     com destaque temporário do formulário. Loja e cupom dividem o
     form-adicionar (nome/link são obrigatórios também para o cupom). */
  var ATALHOS_ADICIONAR = {
    loja: { formulario: "form-adicionar", campo: "add-nome" },
    cupom: { formulario: "form-adicionar", campo: "add-cupom",
             dica: "Cole o código do cupom aqui e preencha também o nome e o link da loja acima." },
    instagram: { formulario: "form-instagram", campo: "ig-link" }
  };
  var destaqueTimer = null;
  function irParaAdicionar(tipo) {
    var atalho = ATALHOS_ADICIONAR[tipo] || ATALHOS_ADICIONAR.loja;
    fecharFolhaAdicionar(false);
    if (el["add-menu"]) el["add-menu"].removeAttribute("open");
    secaoAtual = "adicionar";
    atualizarNavAtual();
    var formulario = document.getElementById(atalho.formulario);
    var campo = document.getElementById(atalho.campo);
    rolarPara(formulario);
    if (formulario) {
      formulario.classList.add("is-highlight");
      window.clearTimeout(destaqueTimer);
      destaqueTimer = window.setTimeout(function () {
        formulario.classList.remove("is-highlight");
      }, 2600);
    }
    if (atalho.dica && el["feedback-adicionar"]) {
      el["feedback-adicionar"].textContent = atalho.dica;
      el["feedback-adicionar"].classList.remove("is-error");
    }
    try { window.history.pushState(null, "", "#adicionar"); } catch (err) { /* file:// sem histórico */ }
    window.setTimeout(function () {
      if (campo) campo.focus({ preventScroll: true });
    }, movimentoReduzido() ? 60 : 480);
  }
  document.querySelectorAll("[data-add-target]").forEach(function (item) {
    item.addEventListener("click", function (e) {
      e.preventDefault();
      irParaAdicionar(item.getAttribute("data-add-target"));
    });
  });

  /* Folha de opções do botão Adicionar da barra inferior. */
  var focoAntesFolha = null;
  function abrirFolhaAdicionar() {
    if (!el["add-sheet-backdrop"]) return;
    focoAntesFolha = document.activeElement;
    el["add-sheet-backdrop"].hidden = false;
    if (el["bottom-add-btn"]) el["bottom-add-btn"].setAttribute("aria-expanded", "true");
    var primeira = el["add-sheet"].querySelector(".add-sheet-option");
    if (primeira) primeira.focus();
  }
  function fecharFolhaAdicionar(devolverFoco) {
    if (!el["add-sheet-backdrop"] || el["add-sheet-backdrop"].hidden) return;
    el["add-sheet-backdrop"].hidden = true;
    if (el["bottom-add-btn"]) el["bottom-add-btn"].setAttribute("aria-expanded", "false");
    if (devolverFoco && focoAntesFolha && focoAntesFolha.focus) focoAntesFolha.focus();
  }
  if (el["bottom-add-btn"]) el["bottom-add-btn"].addEventListener("click", abrirFolhaAdicionar);
  if (el["add-sheet-fechar"]) {
    el["add-sheet-fechar"].addEventListener("click", function () { fecharFolhaAdicionar(true); });
  }
  if (el["add-sheet-backdrop"]) {
    el["add-sheet-backdrop"].addEventListener("click", function (e) {
      if (e.target === el["add-sheet-backdrop"]) fecharFolhaAdicionar(true);
    });
  }
  document.addEventListener("keydown", function (e) {
    if (el["add-sheet-backdrop"] && !el["add-sheet-backdrop"].hidden) {
      if (e.key === "Escape") { fecharFolhaAdicionar(true); return; }
      if (e.key === "Tab") {
        var focaveis = el["add-sheet"].querySelectorAll("button:not([disabled])");
        if (!focaveis.length) return;
        var primeiro = focaveis[0];
        var ultimo = focaveis[focaveis.length - 1];
        if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
        else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
      }
      return;
    }
    if (e.key === "Escape" && el["add-menu"] && el["add-menu"].hasAttribute("open")) {
      el["add-menu"].removeAttribute("open");
      var resumo = el["add-menu"].querySelector("summary");
      if (resumo) resumo.focus();
    }
  });
  document.addEventListener("click", function (e) {
    if (el["add-menu"] && el["add-menu"].hasAttribute("open") && !el["add-menu"].contains(e.target)) {
      el["add-menu"].removeAttribute("open");
    }
  });

  /* Estado ativo da navegação conforme a seção visível. */
  if ("IntersectionObserver" in window) {
    var observador = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (entrada) {
        if (!entrada.isIntersecting) return;
        secaoAtual = entrada.target.id === "adicionar" ? "adicionar" : "lojas";
        atualizarNavAtual();
      });
    }, { rootMargin: "-35% 0px -55% 0px" });
    ["lojas", "adicionar"].forEach(function (id) {
      var secao = document.getElementById(id);
      if (secao) observador.observe(secao);
    });
  }
  atualizarNavAtual();
  document.querySelectorAll(".tab").forEach(function (aba) {
    aba.addEventListener("click", function () {
      selecionarAba(aba.getAttribute("data-tab"));
      renderizar();
    });
  });
  if (el.busca) el.busca.addEventListener("input", function () { estado.busca = el.busca.value; renderizar(); });
  if (el["filtro-categoria"]) el["filtro-categoria"].addEventListener("change", function () {
    estado.categoria = el["filtro-categoria"].value; renderizar();
  });
  if (el["filtro-status"]) el["filtro-status"].addEventListener("change", function () {
    estado.status = el["filtro-status"].value; renderizar();
  });
  if (el["filtro-ordenacao"]) el["filtro-ordenacao"].addEventListener("change", function () {
    estado.ordenacao = el["filtro-ordenacao"].value; renderizar();
  });
  if (el["limpar-filtros"]) el["limpar-filtros"].addEventListener("click", function () {
    estado.busca = ""; estado.categoria = ""; estado.status = ""; estado.ordenacao = "relevancia";
    el.busca.value = ""; el["filtro-categoria"].value = ""; el["filtro-status"].value = "";
    if (el["filtro-ordenacao"]) el["filtro-ordenacao"].value = "relevancia";
    renderizar();
  });

  /* ---------- adicionar (localStorage) ---------- */
  function hojeISO() {
    var d = new Date();
    var mes = String(d.getMonth() + 1).padStart(2, "0");
    var dia = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + mes + "-" + dia;
  }
  function salvarItemLocal(item, feedbackEl, mensagem) {
    estado.locais.unshift(item);
    salvarJSON(LS_LOCAIS, estado.locais);
    selecionarAba("todos");
    estado.busca = ""; estado.categoria = ""; estado.status = "";
    if (el.busca) el.busca.value = "";
    if (el["filtro-status"]) el["filtro-status"].value = "";
    preencherCategorias();
    if (el["filtro-categoria"]) el["filtro-categoria"].value = "";
    renderizar();
    renderizarProdutos();
    feedbackEl.textContent = mensagem;
    feedbackEl.classList.remove("is-error");
    toast(mensagem);
    secaoAtual = "lojas";
    atualizarNavAtual();
    rolarPara(document.getElementById("lojas"));
  }
  function erroFormulario(feedbackEl, mensagem) {
    feedbackEl.textContent = mensagem;
    feedbackEl.classList.add("is-error");
  }

  if (el["form-adicionar"]) {
    el["form-adicionar"].addEventListener("submit", function (e) {
      e.preventDefault();
      var nome = texto(document.getElementById("add-nome").value);
      var url = urlSegura(document.getElementById("add-url").value);
      var categoria = document.getElementById("add-categoria").value;
      var codigo = texto(document.getElementById("add-cupom").value);
      var condicoes = texto(document.getElementById("add-condicoes").value);
      if (!nome || !url) {
        erroFormulario(el["feedback-adicionar"], "Preencha o nome e um link válido começando com https://");
        return;
      }
      salvarItemLocal({
        id: "local-" + Date.now(),
        nome: nome,
        tipo: categoria === "marketplace" ? "marketplace" : "meu-site",
        categorias: [categoria],
        url: url,
        url_cupons: null,
        instagram: null,
        descricao: condicoes || "Adicionado por você neste aparelho.",
        favorito_padrao: false,
        ofertas: [],
        cupons: codigo ? [{
          codigo: codigo, titulo: "Cupom adicionado por você", desconto: null,
          condicoes: condicoes, status: "candidato",
          fonte_nome: "Adicionado por você (neste aparelho)", fonte_url: url,
          conferido_em: hojeISO(), validade: null, url_destino: url
        }] : [],
        observacao: "Item salvo só neste aparelho. Para ele entrar na lista oficial do site, peça para incluir na próxima conferência."
      }, el["feedback-adicionar"], nome + " salvo neste aparelho.");
      el["form-adicionar"].reset();
    });
  }

  if (el["form-instagram"]) {
    el["form-instagram"].addEventListener("submit", function (e) {
      e.preventDefault();
      var link = urlSegura(document.getElementById("ig-link").value);
      var lojaNome = texto(document.getElementById("ig-loja").value);
      var codigo = texto(document.getElementById("ig-cupom").value);
      var categoria = document.getElementById("ig-categoria").value;
      if (!link || !lojaNome) {
        erroFormulario(el["feedback-instagram"], "Cole o link do anúncio e o nome da loja.");
        return;
      }
      salvarItemLocal({
        id: "local-ig-" + Date.now(),
        nome: lojaNome,
        tipo: "anunciante-instagram",
        categorias: [categoria],
        url: link,
        url_cupons: null,
        instagram: null,
        descricao: "Anúncio do Instagram guardado por você neste aparelho.",
        favorito_padrao: false,
        ofertas: [],
        cupons: codigo ? [{
          codigo: codigo, titulo: "Cupom visto no anúncio", desconto: null,
          condicoes: "Visto num anúncio do Instagram; confira as condições na loja.",
          status: "candidato",
          fonte_nome: "Anúncio que você guardou (neste aparelho)", fonte_url: link,
          conferido_em: hojeISO(), validade: null, url_destino: link
        }] : [],
        observacao: "Este site não captura anúncios automaticamente da sua conta: este item foi guardado manualmente por você, só neste aparelho."
      }, el["feedback-instagram"], "Anúncio de " + lojaNome + " guardado neste aparelho.");
      el["form-instagram"].reset();
    });
  }

  /* ---------- barra de link e "Seus produtos" ----------
     O link colado vai à função do próprio site (POST /.netlify/functions/
     extrair), que lê a página do produto e devolve nome, loja, preço etc.
     O produto encontrado fica salvo só neste aparelho (localStorage,
     chave "radar-produtos") e aparece na seção "Seus produtos", logo
     abaixo do hero. Os cupons do card são os já cadastrados no Radar
     para aquela loja (casamento pelo domínio), confirmados primeiro —
     não é uma conferência em tempo real dentro da loja. */
  var ROTULOS_FONTE_PRODUTO = {
    "shopify": "Dados lidos da página do produto.",
    "json-ld": "Dados lidos da página do produto.",
    "open-graph": "Dados lidos da página do produto.",
    "slug": "Nome deduzido do próprio link, sem confirmação da página.",
    "manual": "Salvo manualmente por você, só com o link."
  };
  /* Domínios que são a mesma loja com endereços diferentes. */
  var DOMINIOS_ALIAS = [
    /* Sem "amazon.com": produto da Amazon EUA não recebe cupom brasileiro
       (docs/extracao-link-produto.md). */
    ["shein.com.br", "br.shein.com"],
    ["mercadolivre.com.br", "mercadolibre.com"]
  ];

  function dominioDeUrl(url) {
    try {
      return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    } catch (e) { return ""; }
  }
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
  /* Casa o produto com uma loja do Radar pelo domínio de url/url_cupons
     (subdomínio conta: especiais.loja.com.br casa com loja.com.br).
     Desempate: domínio exato primeiro, depois mais cupons não expirados;
     lojas oficiais vêm antes das locais na lista. */
  function lojaDoProduto(produto) {
    var dominio = texto(produto && produto.dominio).toLowerCase().replace(/^www\./, "") ||
      dominioDeUrl(produto && produto.urlLimpa);
    if (!dominio) return null;
    var melhor = null;
    var melhorPontos = -1;
    todasAsLojas().forEach(function (loja) {
      var pontos = -1;
      [loja.url, loja.url_cupons].forEach(function (url) {
        var d = dominioDeUrl(url);
        if (!d || !mesmoDominio(dominio, d)) return;
        pontos = Math.max(pontos, d === dominio ? 2 : 1);
      });
      if (pontos < 0) return;
      var validos = loja.cupons.filter(function (c) { return statusEfetivo(c) !== "expirado"; }).length;
      var total = pontos * 100 + validos;
      if (total > melhorPontos) { melhorPontos = total; melhor = loja; }
    });
    return melhor;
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
         da resposta: resposta adulterada não casa cupom de outra loja
         (ex.: url de site qualquer com dominio "mercadolivre.com.br"). */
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
    var existia = estado.produtos.some(function (p) { return chaveProduto(p.urlLimpa) === chave; });
    estado.produtos = estado.produtos.filter(function (p) { return chaveProduto(p.urlLimpa) !== chave; });
    estado.produtos.unshift(produto);
    estado.produtos = estado.produtos.slice(0, 60);
    salvarJSON(LS_PRODUTOS, estado.produtos);
    renderizarProdutos();
    return existia;
  }
  function removerProdutoSalvo(urlLimpa) {
    var chave = chaveProduto(urlLimpa);
    estado.produtos = estado.produtos.filter(function (p) { return chaveProduto(p.urlLimpa) !== chave; });
    salvarJSON(LS_PRODUTOS, estado.produtos);
    renderizarProdutos();
    toast("Produto removido deste aparelho.");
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
          '<button type="button" class="btn btn-small" data-copiar="' + esc(cupom.codigo) + '">' + ICONE_COPIAR + "Copiar cupom</button></span>"
        : '<span class="best-meta">Sem código: o desconto é aplicado na página da loja.</span>') +
      condicaoHTML(cupom, true) +
      cupomMetaHTML(cupom) +
      (destino.url ? '<a class="btn btn-small btn-primary" href="' + esc(destino.url) + '" target="_blank" rel="' + relDe(destino) + '">' + ICONE_EXTERNO + "Usar na loja</a>" : "") +
      "</div>";
  }

  function produtoCardHTML(bruto) {
    var produto = normalizarProduto(bruto);
    if (!produto) return "";
    var loja = estado.dadosCarregados ? lojaDoProduto(produto) : null;
    var nomeLoja = (loja && loja.nome) || produto.lojaNome || produto.dominio;
    var preco = formatarPreco(produto);
    /* Link do produto (e qualquer link do Mercado Livre do card) sai por
       comCodigoAfiliado, preservando o caminho do produto. */
    var destinoProduto = comCodigoAfiliado(produto.urlLimpa);
    var destinoCupons = loja && loja.url_cupons ? destinoCuponsLoja(loja) : null;
    var temAfiliado = destinoProduto.afiliado || (destinoCupons && destinoCupons.afiliado);

    /* Linha secundária do estilo lista: loja · categoria (quando houver),
       com o domínio ao lado quando difere do nome da loja. */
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
      var validos = cuponsOrdenados(loja).filter(function (c) { return statusEfetivo(c) !== "expirado"; });
      cuponsHTML = '<div class="produto-cupons"><h4 class="produto-cupons-titulo">Cupons da ' + esc(loja.nome) + " no Radar</h4>";
      if (validos.length) {
        cuponsHTML += validos.slice(0, 4).map(function (c) { return cupomProdutoHTML(loja, c); }).join("");
        if (validos.length > 4) {
          cuponsHTML += '<p class="produto-nota">E mais ' + (validos.length - 4) +
            " cupom(ns) no card da loja, em “Ver detalhes da loja”.</p>";
        }
        cuponsHTML += '<p class="produto-nota">São os cupons já verificados no Radar para esta loja, ' +
          "confirmados primeiro — não é uma conferência em tempo real dentro da loja.</p>";
      } else {
        cuponsHTML += '<p class="produto-nota">Nenhum cupom confiável desta loja na última conferência do Radar' +
          (loja.cupons.length ? " (os que havia já expiraram)" : "") + ".</p>";
      }
      cuponsHTML += "</div>";
    } else {
      cuponsHTML = '<p class="produto-nota">A loja <strong>' + esc(nomeLoja) + "</strong> ainda não está no Radar, " +
        "então não tenho cupons dela para mostrar. Você pode salvar a loja neste aparelho e guardar um cupom dela aqui.</p>";
    }

    var avisoPreco = "";
    if (produto.fonte === "slug" && preco) {
      avisoPreco = "Preço deduzido do link, sem confirmação da página — confira na loja.";
    } else if (!preco && produto.fonte !== "manual") {
      avisoPreco = "Preço não confirmado — confira na loja.";
    }

    /* Estilo lista (pedido de quem mantém o site, 2026-12-20): miniatura quadrada
       arredondada à esquerda; à direita nome em destaque (até 2 linhas),
       loja · categoria em texto secundário e preço em destaque. Cupons,
       avisos e ações ficam abaixo da linha, no mesmo item. */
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
      /* Avisos da função, sem repetir o que o card já diz (preço não
         confirmado e placeholder de foto). */
      produto.avisos.filter(function (aviso) {
        if (avisoPreco && /^preço não confirmado/i.test(aviso)) return false;
        if (!produto.imagem && /^imagem não confirmada/i.test(aviso)) return false;
        return true;
      }).map(function (aviso) {
        return '<p class="produto-nota">' + esc(aviso) + "</p>";
      }).join("") +
      cuponsHTML +
      '<div class="produto-acoes">' +
        (destinoProduto.url
          ? '<a class="btn btn-primary" href="' + esc(destinoProduto.url) + '" target="_blank" rel="' + relDe(destinoProduto) + '">' + ICONE_EXTERNO + "Ver produto</a>" : "") +
        (destinoCupons && destinoCupons.url
          ? '<a class="btn btn-cupons" href="' + esc(destinoCupons.url) + '" target="_blank" rel="' + relDe(destinoCupons) + '" ' +
            'aria-label="Ver página de cupons de ' + esc(loja.nome) + '">' + ICONE_EXTERNO + "Ver cupons</a>" : "") +
        (loja ? '<button type="button" class="btn" data-detalhes="' + esc(loja.id) + '">Ver detalhes da loja</button>' : "") +
        (!loja && estado.dadosCarregados
          ? '<button type="button" class="btn" data-salvar-loja-produto="' + esc(produto.urlLimpa) + '">Salvar loja neste aparelho</button>' : "") +
        '<button type="button" class="btn btn-danger" data-remover-produto="' + esc(produto.urlLimpa) + '">Remover produto</button>' +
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
  /* Foto que não carrega (loja bloqueou, link morreu) sai e fica o
     placeholder desenhado atrás dela. Erro de imagem não borbulha:
     escuta na fase de captura. */
  document.addEventListener("error", function (e) {
    var alvo = e.target;
    if (alvo && alvo.classList && alvo.classList.contains("produto-foto")) alvo.remove();
  }, true);

  /* Loja fora do Radar: reaproveita o formulário de adicionar, já
     preenchido com nome e endereço da loja do produto. */
  function salvarLojaDoProduto(urlLimpa) {
    var chave = chaveProduto(urlLimpa);
    var produto = estado.produtos.map(normalizarProduto).filter(Boolean)
      .filter(function (p) { return chaveProduto(p.urlLimpa) === chave; })[0];
    if (!produto) return;
    var campoNome = document.getElementById("add-nome");
    var campoUrl = document.getElementById("add-url");
    if (campoNome) campoNome.value = produto.lojaNome || produto.dominio;
    if (campoUrl) campoUrl.value = produto.dominio ? "https://" + produto.dominio + "/" : produto.urlLimpa;
    if (el["feedback-adicionar"]) {
      el["feedback-adicionar"].textContent =
        "Confira o nome e o link da loja e salve. Se você tiver um cupom dela, cole o código no campo de cupom.";
      el["feedback-adicionar"].classList.remove("is-error");
    }
    irParaAdicionar("loja");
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
      if (u.hostname.indexOf(".") < 0) return "";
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
    window.setTimeout(function () {
      if (el["titulo-produtos"]) el["titulo-produtos"].focus({ preventScroll: true });
    }, movimentoReduzido() ? 60 : 480);
  }
  function mensagemSucesso(produto, atualizado) {
    var base = atualizado ? "Produto atualizado em “Seus produtos”. " : "Produto salvo em “Seus produtos”. ";
    if (!estado.dadosCarregados) return base;
    var loja = lojaDoProduto(produto);
    if (!loja) return base + "Essa loja ainda não está no Radar, então não há cupons dela para mostrar.";
    var validos = loja.cupons.filter(function (c) { return statusEfetivo(c) !== "expirado"; }).length;
    if (!validos) return base + "A " + loja.nome + " está no Radar, mas sem cupom confiável na última conferência.";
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
    feedbackLink("Lendo a página do produto para identificar a loja e os cupons…", false);
    if (el["form-link"]) el["form-link"].setAttribute("aria-busy", "true");
    if (el["achar-cupons"]) {
      el["achar-cupons"].disabled = true;
      el["achar-cupons"].textContent = "Procurando…";
    }
    if (el["colar-link"]) el["colar-link"].disabled = true;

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
        el["achar-cupons"].disabled = false;
        el["achar-cupons"].textContent = "Achar cupons";
      }
      if (el["colar-link"]) el["colar-link"].disabled = false;
    });
  }

  if (el["form-link"]) {
    el["form-link"].addEventListener("submit", function (e) {
      e.preventDefault();
      enviarLink();
    });
  }
  /* Colar da área de transferência só no clique (nunca na abertura da
     página). Se o navegador não deixar ler, orienta a colar manualmente. */
  if (el["colar-link"]) {
    el["colar-link"].addEventListener("click", function () {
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
  renderizarProdutos();

  /* ---------- disclosure do rodapé ---------- */
  if (el["disclosure-afiliado"] && afiliadoAtivo()) {
    el["disclosure-afiliado"].textContent =
      "Links de afiliado: os botões do Mercado Livre usam o link de afiliado do site. " +
      "Comprar por ele pode gerar uma comissão, sem custo extra para você. " +
      "A atribuição vale por 24 horas após o clique: sair e voltar dentro desse prazo, " +
      "sem clicar em outro link de afiliado, mantém a atribuição; depois disso, clique de novo pelo Radar.";
  }

  /* ---------- carregamento dos dados ---------- */
  function mostrarErro() {
    el.grade.innerHTML = "";
    el.estado.hidden = false;
    el.estado.innerHTML = "<h3>Não consegui carregar as lojas agora</h3>" +
      "<p>Pode ser a conexão ou os dados ainda não foram publicados. " +
      "Os itens que você adicionou neste aparelho continuam salvos — recarregue a página para tentar de novo.</p>" +
      '<p><button type="button" class="btn" id="tentar-novamente">Tentar de novo</button></p>';
    var btn = document.getElementById("tentar-novamente");
    if (btn) btn.addEventListener("click", carregar);
    if (el.contador) el.contador.textContent = "";
    if (el["atualizado-em"]) el["atualizado-em"].textContent = "Dados indisponíveis no momento.";
    estado.dadosCarregados = true;
    renderizarProdutos();
    /* Mesmo sem os JSONs, mostra o que o usuário guardou localmente. */
    if (estado.locais.length) {
      el.estado.hidden = true;
      preencherCategorias();
      renderizar();
      toast("Mostrando só os itens deste aparelho: os dados do site não carregaram.");
    }
  }

  function carregar() {
    el.estado.hidden = false;
    el.estado.innerHTML = "<h3>Carregando lojas e cupons…</h3><p>Um instante.</p>";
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
            lojas.push(normalizarLoja(l, false, resultado.value.tipoPadrao));
          });
          if (texto(dados.atualizado_em)) atualizacoes.push(texto(dados.atualizado_em));
        } else {
          falhas += 1;
        }
      });
      if (!lojas.length && falhas === FONTES.length) { mostrarErro(); return; }
      /* IDs repetidos entre arquivos (ex.: mesma loja em duas seções)
         ganham sufixo para favorito/modal não confundirem os cards. */
      var idsVistos = {};
      lojas.forEach(function (loja) {
        if (idsVistos[loja.id]) {
          var n = 2;
          while (idsVistos[loja.id + "-" + n]) n += 1;
          loja.id = loja.id + "-" + n;
        }
        idsVistos[loja.id] = true;
      });
      estado.lojas = lojas;
      /* Favoritos padrão dos dados entram na primeira visita. */
      if (!lerJSON(LS_FAVORITOS, null)) {
        estado.favoritos = lojas.filter(function (l) { return l.favorito_padrao; })
          .map(function (l) { return l.id; });
        salvarJSON(LS_FAVORITOS, estado.favoritos);
      }
      atualizacoes.sort();
      var maisRecente = atualizacoes[atualizacoes.length - 1];
      if (el["atualizado-em"]) {
        el["atualizado-em"].textContent = maisRecente
          ? "Dados atualizados em " + formatarData(maisRecente) + ". Cada cupom mostra a própria data de conferência."
          : "Cada cupom mostra a própria data de conferência.";
      }
      estado.dadosCarregados = true;
      preencherCategorias();
      renderizar();
      renderizarProdutos();
      if (falhas > 0) toast("Parte dos dados não carregou; mostrando o que deu certo.");
    });
  }

  carregar();
})();

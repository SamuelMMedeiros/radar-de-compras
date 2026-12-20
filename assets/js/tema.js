/* Aplica o tema salvo antes da pintura (evita flash e mantem a escolha
   nas paginas de texto, que nao carregam o app.js). Sem escolha salva,
   nao mexe: vale o tema do sistema via CSS. */
(function () {
  "use strict";
  try {
    var salvo = JSON.parse(window.localStorage.getItem("radar_tema_v1") || '""');
    if (salvo === "dark" || salvo === "light") {
      document.documentElement.setAttribute("data-theme", salvo);
    }
  } catch (e) { /* localStorage indisponivel: tema do sistema */ }
})();

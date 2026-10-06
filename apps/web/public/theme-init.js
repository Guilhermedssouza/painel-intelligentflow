// Aplica o tema salvo antes do React montar (evita piscar claro→escuro).
// Arquivo externo (e não inline) para funcionar com a CSP do netlify.toml.
(function () {
  var tema = 'dark';
  try {
    var salvo = localStorage.getItem('if-tema');
    if (salvo === 'light' || salvo === 'dark') tema = salvo;
  } catch (e) {}
  document.documentElement.classList.toggle('dark', tema === 'dark');
})();

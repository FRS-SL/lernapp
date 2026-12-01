/* Farbschema vor dem ersten Zeichnen setzen (gespeicherte Wahl, sonst Systemeinstellung). */
(function () {
  var t = null;
  try { t = localStorage.getItem('pruefungstrainer:theme'); } catch (e) { t = null; }
  if (t !== 'light' && t !== 'dark') {
    t = (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', t);
})();

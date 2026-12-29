// A small safety net, loaded before everything else. If the app cannot start (for example because a
// file did not arrive on a weak signal), it starts again by itself, once. After that it shows a button.
(function () {
  var started = false, leaving = false;
  window.kiswahiliStarted = function () {
    started = true;
    try { sessionStorage.removeItem('again'); } catch (e) { /* fine */ }
  };
  // Says whether it is starting again. Never twice in a row, so it cannot go round in circles.
  window.kiswahiliAgain = function () {
    if (leaving) return true;                    // two files can fail at the same moment
    try { if (sessionStorage.getItem('again')) return false; sessionStorage.setItem('again', '1'); } catch (e) { return false; }
    leaving = true;
    location.reload();
    return true;
  };
  function help(why) {
    var box = document.getElementById('app');
    if (started || !box || document.getElementById('retry')) return;
    if (window.console) console.warn('Start-up trouble:', why);
    if (why !== 'slow' && window.kiswahiliAgain()) return;
    box.innerHTML = '<div class="trouble"><h1>Not loaded yet</h1><p>Something did not load. Your progress is safe on this phone.</p><button id="retry" class="primary">Try again</button></div>';
    document.getElementById('retry').addEventListener('click', function () { location.reload(); });
  }
  window.addEventListener('error', function (e) {
    var file = e.target && (e.target.tagName === 'SCRIPT' || e.target.rel === 'stylesheet');
    if (file || e.error) setTimeout(function () { help(e.message || 'file'); }, 500);
  }, true);
  document.addEventListener('kiswahili-trouble', function (e) { help(e.detail); });
  setTimeout(function () { help('slow'); }, 20000);
})();

document.querySelectorAll('.copy').forEach(function (btn) {
  btn.addEventListener('click', function () {
    var el = document.getElementById(btn.getAttribute('data-target'));
    if (!el) return;
    var text = el.innerText;
    function done() {
      btn.textContent = 'Copied';
      setTimeout(function () { btn.textContent = 'Copy prompt'; }, 2000);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallback(); });
    } else { fallback(); }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { btn.textContent = 'Select and copy'; }
      document.body.removeChild(ta);
    }
  });
});

// Gallery videos: hover to play on desktop, click toggles.
document.querySelectorAll('.shot video').forEach(function (v) {
  v.addEventListener('mouseenter', function () { v.play().catch(function () {}); });
  v.addEventListener('mouseleave', function () { v.pause(); });
});

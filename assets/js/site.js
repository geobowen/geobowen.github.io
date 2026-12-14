/* Bowen Gao — site interactions (no dependencies) */
(function () {
  'use strict';
  var doc = document.documentElement;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Theme toggle ---------- */
  var toggle = document.querySelector('.theme-toggle');
  if (toggle) {
    toggle.addEventListener('click', function () {
      var next = doc.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      doc.setAttribute('data-theme', next);
      try { localStorage.setItem('theme', next); } catch (e) {}
    });
  }

  /* ---------- Reveal on scroll ---------- */
  var reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && !reduceMotion) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('is-visible'); io.unobserve(en.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add('is-visible'); });
  }

  /* ---------- Count-up stats ---------- */
  var counters = document.querySelectorAll('[data-count]');
  function runCounter(el) {
    var target = parseFloat(el.getAttribute('data-count')) || 0;
    var suffix = el.getAttribute('data-suffix') || '';
    if (reduceMotion) { el.textContent = target + suffix; return; }
    var start = null, dur = 1400;
    function step(ts) {
      if (!start) start = ts;
      var p = Math.min((ts - start) / dur, 1);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * eased) + suffix;
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  if (counters.length && 'IntersectionObserver' in window) {
    var co = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { runCounter(en.target); co.unobserve(en.target); }
      });
    }, { threshold: 0.4 });
    counters.forEach(function (el) { co.observe(el); });
  }

  /* ---------- Project filters ---------- */
  var filters = document.querySelectorAll('.filter[data-filter]');
  var cards = document.querySelectorAll('.pgrid .pcard[data-category]');
  function applyFilter(key) {
    filters.forEach(function (f) {
      var on = f.getAttribute('data-filter') === key;
      f.classList.toggle('is-active', on);
      f.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    cards.forEach(function (c) {
      c.classList.toggle('is-hidden', key !== 'all' && c.getAttribute('data-category') !== key);
      c.classList.add('is-visible');
    });
  }
  filters.forEach(function (f) {
    f.addEventListener('click', function () { applyFilter(f.getAttribute('data-filter')); });
  });
  // Deep link: /projects/#id highlights the card
  if (cards.length && location.hash) {
    var target = document.getElementById(location.hash.slice(1));
    if (target && target.classList.contains('pcard')) {
      target.classList.add('is-target', 'is-visible');
      setTimeout(function () { target.classList.remove('is-target'); }, 2600);
    }
  }

  /* ---------- Copy citation ---------- */
  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.js-cite') : null;
    if (!btn) return;
    var text = btn.getAttribute('data-cite');
    var label = btn.querySelector('span');
    function done(ok) {
      btn.classList.add('is-done');
      if (label) label.textContent = ok ? 'Copied!' : 'Press Ctrl+C';
      setTimeout(function () { btn.classList.remove('is-done'); if (label) label.textContent = 'Cite'; }, 1800);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { window.prompt('Copy citation:', text); done(false); });
    } else { window.prompt('Copy citation:', text); done(false); }
  });

  /* ---------- Hero: "satellite scan" canvas ----------
     A graticule over drifting topographic contours. A scan line sweeps across;
     clustered points (think herds, or landforms) get a detection box and a
     confidence score as it passes, then fade. */
  var canvas = document.querySelector('.hero__canvas');
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  var W = 0, H = 0, DPR = Math.min(window.devicePixelRatio || 1, 2);
  var points = [], contours = [], running = true, last = 0, scanX = -0.1;
  var SCAN_PERIOD = 9000; // ms per sweep

  function rand(a, b) { return a + Math.random() * (b - a); }

  // Colours follow the theme: glowing mint on the night hero, teal ink on the daylight hero
  function palette() {
    if (doc.getAttribute('data-theme') === 'light') {
      return { grid: 'rgba(15, 23, 42, 0.055)', contour: '13, 148, 136', contourA: 0.20, scan: '13, 148, 136', scanA: 0.09,
               line: 'rgba(13, 148, 136, 0.6)', point: '51, 65, 85', pointA: 0.35, box: '13, 148, 136', label: '15, 118, 110' };
    }
    return { grid: 'rgba(148, 197, 255, 0.05)', contour: '94, 234, 212', contourA: 0.10, scan: '45, 212, 191', scanA: 0.10,
             line: 'rgba(94, 234, 212, 0.55)', point: '203, 213, 225', pointA: 0.35, box: '94, 234, 212', label: '167, 243, 208' };
  }
  var P = palette();

  function build() {
    var rect = canvas.getBoundingClientRect();
    W = rect.width; H = rect.height;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    // clustered "targets"
    points = [];
    var clusters = Math.max(5, Math.round(W / 190));
    for (var c = 0; c < clusters; c++) {
      var cx = rand(0.05, 0.98) * W, cy = rand(0.08, 0.92) * H, n = Math.round(rand(4, 11)), spread = rand(18, 46);
      for (var i = 0; i < n; i++) {
        points.push({ x: cx + rand(-spread, spread), y: cy + rand(-spread, spread) * 0.7, vx: rand(-4, 4), vy: rand(-2, 2), hit: -1e9, conf: rand(0.82, 0.99) });
      }
    }
    // contour families: concentric wobbly rings around a few centres
    contours = [];
    for (var k = 0; k < 4; k++) {
      contours.push({ x: rand(0.1, 0.95) * W, y: rand(0.1, 0.95) * H, rings: Math.round(rand(5, 9)), base: rand(28, 60), seed: rand(0, 100), drift: rand(-0.00004, 0.00004) });
    }
  }

  function drawGrid() {
    ctx.strokeStyle = P.grid; ctx.lineWidth = 1;
    var step = 56;
    ctx.beginPath();
    for (var x = 0; x < W; x += step) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
    for (var y = 0; y < H; y += step) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
    ctx.stroke();
  }

  function drawContours(t) {
    ctx.lineWidth = 1;
    contours.forEach(function (c) {
      for (var r = 1; r <= c.rings; r++) {
        ctx.strokeStyle = 'rgba(' + P.contour + ',' + Math.max(P.contourA - r * P.contourA * 0.08, 0.01).toFixed(3) + ')';
        ctx.beginPath();
        var R = c.base * r * 0.55;
        for (var a = 0; a <= Math.PI * 2 + 0.01; a += Math.PI / 48) {
          var wob = 1 + 0.18 * Math.sin(a * 3 + c.seed + r * 0.6 + t * 0.00012) + 0.09 * Math.sin(a * 5 - c.seed + t * 0.0002);
          var px = c.x + Math.cos(a) * R * wob * 1.25, py = c.y + Math.sin(a) * R * wob * 0.8;
          if (a === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      c.x += c.drift * W;
    });
  }

  function drawScan(sx) {
    var g = ctx.createLinearGradient(sx - 140, 0, sx, 0);
    g.addColorStop(0, 'rgba(' + P.scan + ', 0)');
    g.addColorStop(1, 'rgba(' + P.scan + ',' + P.scanA + ')');
    ctx.fillStyle = g; ctx.fillRect(sx - 140, 0, 140, H);
    ctx.strokeStyle = P.line; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(sx + 0.5, 0); ctx.lineTo(sx + 0.5, H); ctx.stroke();
  }

  function bracket(x, y, s, alpha) {
    var l = s * 0.4;
    ctx.strokeStyle = 'rgba(' + P.box + ',' + alpha + ')'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x - s, y - s + l); ctx.lineTo(x - s, y - s); ctx.lineTo(x - s + l, y - s);
    ctx.moveTo(x + s - l, y - s); ctx.lineTo(x + s, y - s); ctx.lineTo(x + s, y - s + l);
    ctx.moveTo(x + s, y + s - l); ctx.lineTo(x + s, y + s); ctx.lineTo(x + s - l, y + s);
    ctx.moveTo(x - s + l, y + s); ctx.lineTo(x - s, y + s); ctx.lineTo(x - s, y + s - l);
    ctx.stroke();
  }

  function drawPoints(now, sx, prevSx, dt, staticAll) {
    ctx.font = '500 9px "JetBrains Mono", monospace';
    points.forEach(function (p) {
      if (!staticAll) {
        p.x += p.vx * dt / 1000; p.y += p.vy * dt / 1000;
        if (p.x < -20) p.x = W + 20; if (p.x > W + 20) p.x = -20;
        if (p.y < -20) p.y = H + 20; if (p.y > H + 20) p.y = -20;
        if (prevSx <= p.x && sx > p.x) p.hit = now;
      }
      var age = staticAll ? 400 : now - p.hit;
      var glow = age < 2600 ? 1 - age / 2600 : 0;
      ctx.fillStyle = 'rgba(' + P.point + ',' + (P.pointA + glow * 0.6).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(p.x, p.y, 1.6 + glow * 0.8, 0, Math.PI * 2); ctx.fill();
      if (glow > 0) {
        bracket(p.x, p.y, 7, (glow * 0.9).toFixed(3));
        if (glow > 0.35) {
          ctx.fillStyle = 'rgba(' + P.label + ',' + ((glow - 0.35) * 1.4).toFixed(3) + ')';
          ctx.fillText(p.conf.toFixed(2), p.x + 9, p.y - 8);
        }
      }
    });
  }

  function frame(now) {
    if (!running) return;
    var dt = last ? Math.min(now - last, 64) : 16; last = now;
    var prevSx = scanX * W;
    scanX += dt / SCAN_PERIOD * 1.2;
    if (scanX > 1.1) { scanX = -0.1; prevSx = -1e9; }
    var sx = scanX * W;
    ctx.clearRect(0, 0, W, H);
    drawGrid(); drawContours(now); drawScan(sx); drawPoints(now, sx, prevSx, dt, false);
    requestAnimationFrame(frame);
  }

  function drawStatic() { ctx.clearRect(0, 0, W, H); drawGrid(); drawContours(0); drawPoints(0, 0, 0, 0, true); }
  // re-colour when the theme toggle flips data-theme
  new MutationObserver(function () { P = palette(); if (reduceMotion) drawStatic(); })
    .observe(doc, { attributes: true, attributeFilter: ['data-theme'] });

  build();
  if (reduceMotion) {
    drawGrid(); drawContours(0); drawPoints(0, 0, 0, 0, true);
  } else {
    requestAnimationFrame(frame);
    // pause when the hero is off-screen
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) {
        var vis = en[0].isIntersecting;
        if (vis && !running) { running = true; last = 0; requestAnimationFrame(frame); }
        else if (!vis) { running = false; }
      }).observe(canvas);
    }
  }
  var rt;
  window.addEventListener('resize', function () {
    clearTimeout(rt);
    rt = setTimeout(function () { build(); if (reduceMotion) { drawGrid(); drawContours(0); drawPoints(0, 0, 0, 0, true); } }, 200);
  });
})();

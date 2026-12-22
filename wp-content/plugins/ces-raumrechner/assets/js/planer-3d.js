/**
 * CES Grundriss-Planer — 3D-Ansicht (v1.6, 21.12.2026: Hinspringen per Tipp in der Übersicht, Hinsetzen auf einen Stuhl; v1.5 08.12.2026: Bühnenaufbau, Deckenlicht, Präsentationsmodus, Sonderformen)
 *
 * Wird erst beim Klick auf «In 3D ansehen» geladen (zusammen mit three.js r128).
 * Baut aus dem Planer-Zustand (alles in cm) einen begehbaren Raum.
 * Plan-Koordinaten: x -> Welt X, y -> Welt Z, Hoehe -> Welt Y. Einheit in der Szene: Meter.
 * Drehung: SVG rotate(a) entspricht rotation.y = -a.
 *
 * v1.1: Tueren und Fenster (Zonen `door`/`window` mit `wall` top|bottom|left|right),
 *       Tischtuecher mit Faltenwurf, Gedecke, Stuhlformen je Stuhltyp, Holzmaserung.
 *
 * v1.2 (02.12.2026): Knopf «Raum» — Boden (room.floor) und Waende (room.wall) waehlbar,
 *       inkl. Rasen, Zeltboden, Zeltplane und «Im Freien» (ohne Waende und Decke).
 *       Die Wahl geht ueber plan.onStyle({floor, wall}) zurueck an den Planer.
 * v1.3 (02.12.2026): Art je Oeffnung (item.style) — Tuer: holz | glas | offen,
 *       Fenster: normal | bodentief | front (Fensterfront bis unter die Decke).
 *
 * Aufruf: window.CES_PLANER_3D.open({ room:{w,h,z,floor,wall}, chairKey, items:[...], onStyle }, returnFocusEl)
 * Jedes Tisch-Item kann `docked` (lokale Seiten ohne Stuehle) und `bank` (Baenke statt Stuehle) tragen.
 */
(function () {
  'use strict';

  var CM = 0.01;
  var EYE = 1.65;          // Augenhoehe
  var EYE_SIT = 1.18;      // Augenhoehe sitzend
  var BODY = 0.25;         // Koerper-Radius fuer Kollisionen
  var TABLE_H = 0.75;
  var SEAT_GAP = 0.30;     // Stuhlmitte ab Tischkante
  var DOOR_H = 2.10, WIN_SILL = 0.90, WIN_TOP = 2.20;
  var current = null;

  function mk(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }

  var CSS = '' +
    '#cp3d{position:fixed;inset:0;z-index:2147483647;background:#cfe1ee;touch-action:none;font-family:inherit;color:#1f2a23}' +
    '#cp3d canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab;outline:none}' +
    '#cp3d canvas.drag{cursor:grabbing}' +
    '#cp3d .cp3d-bar{position:absolute;top:12px;left:12px;right:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;pointer-events:none}' +
    '#cp3d .cp3d-bar>*{pointer-events:auto}' +
    '#cp3d .cp3d-title{background:#1e3a2b;color:#fff;font-weight:800;font-size:15px;padding:9px 16px;border-radius:999px;margin-right:auto}' +
    '#cp3d button{font:inherit;font-size:14px;font-weight:700;line-height:1.2;border:0;border-radius:999px;padding:9px 16px;margin:0;min-height:0;cursor:pointer;background:#fff;color:#1f2a23;box-shadow:0 2px 10px rgba(0,0,0,.15);text-transform:none;letter-spacing:0}' +
    '#cp3d button[aria-pressed="true"]{background:#17B14B;color:#fff}' +
    '#cp3d button.cp3d-close{background:#1f2a23;color:#fff}' +
    '#cp3d .cp3d-hint{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);background:rgba(31,42,35,.82);color:#fff;font-size:13px;line-height:1.4;padding:8px 16px;border-radius:14px;max-width:calc(100vw - 24px);text-align:center;pointer-events:none}' +
    '#cp3d .cp3d-hint small{display:block;opacity:.75;font-size:11.5px}' +
    '#cp3d .cp3d-stick{position:absolute;left:22px;bottom:70px;width:110px;height:110px;border-radius:50%;background:rgba(255,255,255,.35);border:2px solid rgba(255,255,255,.8);pointer-events:none;display:none}' +
    '#cp3d .cp3d-stick i{position:absolute;left:50%;top:50%;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;background:rgba(23,177,75,.9)}' +
    '#cp3d.touch.walk .cp3d-stick{display:block}' +
    '#cp3d .cp3d-panel{position:absolute;top:64px;right:12px;width:330px;max-width:calc(100vw - 24px);max-height:calc(100vh - 150px);overflow:auto;background:#fff;border-radius:16px;padding:14px 14px 4px;box-shadow:0 8px 30px rgba(0,0,0,.22);touch-action:pan-y}' +
    '#cp3d .cp3d-panel[hidden]{display:none}' +
    '#cp3d .cp3d-h{font-size:13px;font-weight:800;line-height:1.3;margin:0 0 8px;color:#1f2a23}' +
    '#cp3d .cp3d-sws{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}' +
    '#cp3d button.cp3d-sw{display:inline-flex;align-items:center;gap:7px;padding:6px 12px 6px 7px;font-size:13px;font-weight:600;background:#f1f4f0;box-shadow:none}' +
    '#cp3d button.cp3d-sw[aria-pressed="true"]{background:#17B14B;color:#fff}' +
    '#cp3d button.cp3d-sw i{width:18px;height:18px;border-radius:50%;border:1px solid rgba(0,0,0,.2);flex:none}' +
    '#cp3d.tour .cp3d-bar,#cp3d.tour .cp3d-hint,#cp3d.tour .cp3d-panel,#cp3d.tour .cp3d-stick{display:none!important}' +
    '#cp3d .cp3d-tourhint{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);background:rgba(31,42,35,.7);color:#fff;font-size:13px;padding:7px 14px;border-radius:999px;pointer-events:none;opacity:0;transition:opacity .8s}' +
    '#cp3d.tour .cp3d-tourhint.an{opacity:1}' +
    '@media (max-width:520px){#cp3d .cp3d-title{display:none}#cp3d .cp3d-bar{justify-content:space-between}#cp3d .cp3d-panel{top:112px}}';

  function injectCss() {
    if (document.getElementById('cp3d-css')) return;
    var s = mk('style');
    s.id = 'cp3d-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  // kleiner fester Zufallsgenerator (gleiches Bild bei jedem Oeffnen)
  function rng(seed) {
    var s = seed || 7;
    return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  }

  // ── Texturen (im Browser gezeichnet) ─────────────────────────────────
  function parquetTexture(T, tones, rows, line) {
    var c = document.createElement('canvas');
    c.width = c.height = 512;
    var g = c.getContext('2d'), rnd = rng(11);
    tones = tones || ['#c9a57a', '#c29c70', '#cfad84', '#bd966a', '#c6a176'];
    line = line || '90,60,30';
    rows = rows || 8;
    var rh = 512 / rows, n = 0;
    for (var r = 0; r < rows; r++) {
      var off = (r % 2) ? 128 : 0;
      for (var x = -256 + off; x < 512; x += 256) {
        g.fillStyle = tones[(n++ * 7 + r * 3) % tones.length];
        g.fillRect(x, r * rh, 256, rh);
        g.strokeStyle = 'rgba(' + line + ',.10)';
        g.lineWidth = 1;
        for (var k = 0; k < 5; k++) {
          var yy = r * rh + 6 + rnd() * (rh - 12);
          g.beginPath(); g.moveTo(x, yy); g.lineTo(x + 256, yy + (rnd() - .5) * 5); g.stroke();
        }
        g.strokeStyle = 'rgba(' + line + ',.30)';
        g.lineWidth = 1.5;
        g.strokeRect(x + .5, r * rh + .5, 256, rh);
      }
    }
    var t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.encoding = T.sRGBEncoding;
    t.anisotropy = 4;
    return t;
  }

  function tileTex(T, c) {
    var t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.encoding = T.sRGBEncoding;
    t.anisotropy = 4;
    return t;
  }
  function cnv(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  // Steinplatten 50 x 50 cm (Kachel = 2 m)
  function stoneTexture(T) {
    var c = cnv(512, 512), g = c.getContext('2d'), rnd = rng(23);
    var tones = ['#bdb8ae', '#b5b0a6', '#c3beb4', '#b9b3a8', '#c0bbb2'];
    for (var r = 0; r < 4; r++) for (var q = 0; q < 4; q++) {
      g.fillStyle = tones[Math.floor(rnd() * tones.length)];
      g.fillRect(q * 128, r * 128, 128, 128);
      for (var k = 0; k < 90; k++) {
        g.fillStyle = 'rgba(' + (rnd() > .5 ? '255,255,255' : '60,55,48') + ',' + (0.04 + rnd() * 0.07) + ')';
        g.fillRect(q * 128 + rnd() * 124, r * 128 + rnd() * 124, 2 + rnd() * 5, 1 + rnd() * 3);
      }
    }
    g.strokeStyle = '#8d877d'; g.lineWidth = 3;
    for (var i = 0; i <= 4; i++) {
      g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, 512); g.stroke();
      g.beginPath(); g.moveTo(0, i * 128); g.lineTo(512, i * 128); g.stroke();
    }
    return tileTex(T, c);
  }
  // Teppich: ruhige Flaeche mit feiner Koernung
  function carpetTexture(T) {
    var c = cnv(256, 256), g = c.getContext('2d'), rnd = rng(31);
    g.fillStyle = '#60656c'; g.fillRect(0, 0, 256, 256);
    for (var k = 0; k < 9000; k++) {
      g.fillStyle = 'rgba(' + (rnd() > .5 ? '255,255,255' : '0,0,0') + ',' + (0.04 + rnd() * 0.08) + ')';
      g.fillRect(rnd() * 256, rnd() * 256, 1.5, 1.5);
    }
    return tileTex(T, c);
  }
  // Rasen
  function grassTexture(T) {
    var c = cnv(512, 512), g = c.getContext('2d'), rnd = rng(41);
    g.fillStyle = '#5f9a48'; g.fillRect(0, 0, 512, 512);
    var k, x, y;
    for (k = 0; k < 40; k++) {
      x = rnd() * 512; y = rnd() * 512;
      var rad = 40 + rnd() * 80;
      var col = rnd() > .5 ? '120,170,80' : '55,110,45';
      // auch um eine Kachel versetzt zeichnen, damit die Kachel nahtlos bleibt
      for (var ox = -512; ox <= 512; ox += 512) for (var oy = -512; oy <= 512; oy += 512) {
        var gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
        gr.addColorStop(0, 'rgba(' + col + ',.16)'); gr.addColorStop(1, 'rgba(' + col + ',0)');
        g.fillStyle = gr; g.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
      }
    }
    var greens = ['#4f8a3c', '#6aa652', '#57953f', '#7ab25e', '#487f37'];
    g.lineWidth = 1;
    for (k = 0; k < 7000; k++) {
      x = rnd() * 512; y = rnd() * 512;
      g.strokeStyle = greens[Math.floor(rnd() * greens.length)];
      g.globalAlpha = 0.35 + rnd() * 0.4;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - .5) * 4, y - 3 - rnd() * 5); g.stroke();
    }
    g.globalAlpha = 1;
    return tileTex(T, c);
  }
  // Holztaefer: senkrechte Bretter, Kachel = 1 m
  function panelTexture(T) {
    var c = cnv(256, 256), g = c.getContext('2d'), rnd = rng(53);
    var tones = ['#c39762', '#bb8e59', '#c89d69', '#b78a55'];
    for (var b = 0; b < 8; b++) {
      g.fillStyle = tones[(b * 3) % tones.length];
      g.fillRect(b * 32, 0, 32, 256);
      g.strokeStyle = 'rgba(95,60,25,.16)'; g.lineWidth = 1;
      for (var k = 0; k < 4; k++) {
        var x = b * 32 + 4 + rnd() * 24;
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke();
      }
      g.strokeStyle = 'rgba(70,42,15,.55)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(b * 32 + .75, 0); g.lineTo(b * 32 + .75, 256); g.stroke();
    }
    return tileTex(T, c);
  }
  // Zeltplane: weiss mit weichem Faltenwurf und einer Naht pro Meter
  function tentTexture(T) {
    var c = cnv(256, 256), g = c.getContext('2d');
    g.fillStyle = '#fbfbf8'; g.fillRect(0, 0, 256, 256);
    for (var b = 0; b < 4; b++) {
      var gr = g.createLinearGradient(b * 64, 0, b * 64 + 64, 0);
      gr.addColorStop(0, 'rgba(120,125,130,.10)'); gr.addColorStop(.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(120,125,130,.10)');
      g.fillStyle = gr; g.fillRect(b * 64, 0, 64, 256);
    }
    g.fillStyle = 'rgba(90,95,100,.22)'; g.fillRect(0, 0, 2, 256);
    return tileTex(T, c);
  }

  // ── Auswahl Boden und Waende ─────────────────────────────────────────
  var FLOOR_STYLES = [
    { key: 'parkett', label: 'Parkett hell', dot: '#c9a57a', rough: 0.7, tex: function (T) { return parquetTexture(T); } },
    { key: 'parkett_dunkel', label: 'Parkett dunkel', dot: '#7a5536', rough: 0.65, tex: function (T) { return parquetTexture(T, ['#7d583a', '#745034', '#85603f', '#6e4b30', '#7a553a'], 8, '40,22,8'); } },
    { key: 'stein', label: 'Steinplatten', dot: '#bdb8ae', rough: 0.8, tex: stoneTexture },
    { key: 'teppich', label: 'Teppich', dot: '#60656c', rough: 1, tex: carpetTexture },
    { key: 'rasen', label: 'Rasen', dot: '#5f9a48', rough: 1, tex: grassTexture },
    { key: 'zeltboden', label: 'Zeltboden', dot: '#a39a8b', rough: 0.85, tex: function (T) { return parquetTexture(T, ['#a39a8b', '#9b9182', '#aaa193', '#978d7f', '#a0968a'], 4, '50,45,38'); } }
  ];
  var WALL_STYLES = [
    { key: 'hell', label: 'Hell', dot: '#f3efe8', color: 0xf3efe8 },
    { key: 'weiss', label: 'Weiss', dot: '#ffffff', color: 0xffffff },
    { key: 'sand', label: 'Sand', dot: '#e3d3b6', color: 0xe3d3b6 },
    { key: 'salbei', label: 'Salbeigrün', dot: '#c4d2bd', color: 0xc4d2bd },
    { key: 'blau', label: 'Graublau', dot: '#c3d1dc', color: 0xc3d1dc },
    { key: 'anthrazit', label: 'Anthrazit', dot: '#565b61', color: 0x565b61 },
    { key: 'holz', label: 'Holztäfer', dot: '#c39762', tex: panelTexture, rough: 0.7, noSkirt: true },
    { key: 'zelt', label: 'Zeltplane', dot: '#fbfbf8', tex: tentTexture, rough: 0.6, noSkirt: true, ceil: 0xffffff },
    { key: 'frei', label: 'Im Freien', dot: '#cfe1ee', open: true }
  ];
  function byKey(list, key) {
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
    return list[0];
  }

  function woodTexture(T, base, line, seed) {
    var c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    var g = c.getContext('2d'), rnd = rng(seed);
    g.fillStyle = base; g.fillRect(0, 0, 512, 128);
    var planks = 4, ph = 128 / planks;
    for (var p = 0; p < planks; p++) {
      g.fillStyle = 'rgba(' + (rnd() > .5 ? '255,255,255' : '0,0,0') + ',' + (0.03 + rnd() * 0.05) + ')';
      g.fillRect(0, p * ph, 512, ph);
      g.strokeStyle = line; g.lineWidth = 1;
      for (var k = 0; k < 7; k++) {
        var y = p * ph + 3 + rnd() * (ph - 6);
        g.globalAlpha = 0.25 + rnd() * 0.35;
        g.beginPath(); g.moveTo(0, y);
        g.bezierCurveTo(170, y + (rnd() - .5) * 8, 340, y + (rnd() - .5) * 8, 512, y + (rnd() - .5) * 4);
        g.stroke();
      }
      g.globalAlpha = 0.75; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(0, p * ph); g.lineTo(512, p * ph); g.stroke();
    }
    g.globalAlpha = 1;
    var t = new T.CanvasTexture(c);
    t.encoding = T.sRGBEncoding;
    t.anisotropy = 4;
    return t;
  }

  function checkerTexture(T) {
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var g = c.getContext('2d');
    g.fillStyle = '#f2efe9'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#3a3531'; g.fillRect(0, 0, 64, 64); g.fillRect(64, 64, 64, 64);
    var t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.encoding = T.sRGBEncoding;
    t.magFilter = T.NearestFilter;
    return t;
  }

  // ── Sitzplaetze eines Tisches in lokalen Koordinaten (m) ─────────────
  // Rueckgabe: [{x, z, dx, dz}] — Position und Blickrichtung (zum Tisch).
  function seatsLocal(it) {
    var out = [], n = it.seats || 0, i;
    if (!n || it.bank || it.furnitureType === 'stehtisch') return out;
    var GAP = SEAT_GAP;

    if (it.shape === 'round') {
      var R = it.w * CM / 2 + GAP;
      for (i = 0; i < n; i++) {
        var a = Math.PI * 2 * i / n;
        out.push({ x: R * Math.cos(a), z: R * Math.sin(a), dx: -Math.cos(a), dz: -Math.sin(a) });
      }
      return out;
    }

    if (it.shape === 'quadrant') {
      var oR = it.outerR * CM, half = oR / 2, RR = oR + GAP;
      for (i = 0; i < n; i++) {
        var b = (Math.PI / 2) * (i + 0.5) / n;
        out.push({ x: -half + RR * Math.cos(b), z: -half + RR * Math.sin(b), dx: -Math.cos(b), dz: -Math.sin(b) });
      }
      return out;
    }

    // Rechteck: w = lange Seite (lokal x), h = Tiefe (lokal z)
    var w = it.w * CM, h = it.h * CM;
    var docked = {};
    (it.docked || []).forEach(function (s) { docked[s] = 1; });
    function row(count, side) {
      for (var j = 0; j < count; j++) {
        var p = -w / 2 + w * (j + 0.5) / count;
        if (side === 'top')    out.push({ x: p, z: -h / 2 - GAP, dx: 0, dz: 1 });
        if (side === 'bottom') out.push({ x: p, z:  h / 2 + GAP, dx: 0, dz: -1 });
      }
    }
    if (it.furnitureType === 'seminar') { row(n, 'bottom'); return out; }

    var longs = ['top', 'bottom'].filter(function (s) { return !docked[s]; });
    var heads = ['left', 'right'].filter(function (s) { return !docked[s]; });
    var perLong = Math.max(1, Math.floor(w / 0.6));
    var rest = n;
    function head(s) {
      out.push(s === 'left' ? { x: -w / 2 - GAP, z: 0, dx: 1, dz: 0 } : { x: w / 2 + GAP, z: 0, dx: -1, dz: 0 });
    }
    if (longs.length && rest > perLong * longs.length) {
      heads.forEach(function (s) {
        if (rest <= perLong * longs.length) return;
        head(s); rest--;
      });
    }
    if (!longs.length) { heads.forEach(head); return out; }
    var first = Math.ceil(rest / longs.length);
    row(first, longs[0]);
    if (longs[1]) row(rest - first, longs[1]);
    return out;
  }

  // lokale -> Welt (SVG-Drehsinn)
  function toWorld(it, lx, lz) {
    var a = (it.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return { x: it.x * CM + lx * c - lz * s, z: it.y * CM + lx * s + lz * c };
  }
  function dirWorld(it, dx, dz) {
    var a = (it.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return { x: dx * c - dz * s, z: dx * s + dz * c };
  }

  // ── Umriss-Schleifen fuer Tischtuecher ───────────────────────────────
  function loopCircle(r) {
    var n = Math.max(48, Math.round(2 * Math.PI * r / 0.04)), p = [];
    for (var i = 0; i < n; i++) { var a = 2 * Math.PI * i / n; p.push([r * Math.cos(a), r * Math.sin(a)]); }
    return p;
  }
  function loopRect(w, d) {
    var cr = 0.035, p = [], hx = w / 2 - cr, hz = d / 2 - cr, step = 0.04, i, a;
    function edge(x0, z0, x1, z1) {
      var len = Math.hypot(x1 - x0, z1 - z0), k = Math.max(1, Math.round(len / step));
      for (i = 0; i < k; i++) p.push([x0 + (x1 - x0) * i / k, z0 + (z1 - z0) * i / k]);
    }
    function corner(cx, cz, a0) {
      for (i = 0; i < 5; i++) { a = a0 + (Math.PI / 2) * i / 5; p.push([cx + cr * Math.cos(a), cz + cr * Math.sin(a)]); }
    }
    edge(-hx, -d / 2, hx, -d / 2); corner(hx, -hz, -Math.PI / 2);
    edge(w / 2, -hz, w / 2, hz);   corner(hx, hz, 0);
    edge(hx, d / 2, -hx, d / 2);   corner(-hx, hz, Math.PI / 2);
    edge(-w / 2, hz, -w / 2, -hz); corner(-hx, -hz, Math.PI);
    return p;
  }
  function loopQuadrant(oR, iR) {
    var px = -oR / 2, pz = -oR / 2, p = [], i, a, n;
    n = Math.round((Math.PI / 2) * oR / 0.04);
    for (i = 0; i <= n; i++) { a = (Math.PI / 2) * i / n; p.push([px + oR * Math.cos(a), pz + oR * Math.sin(a)]); }
    n = Math.round((oR - iR) / 0.04);
    for (i = 1; i < n; i++) p.push([px, pz + oR - (oR - iR) * i / n]);
    n = Math.round((Math.PI / 2) * iR / 0.04);
    for (i = 0; i <= n; i++) { a = (Math.PI / 2) * (1 - i / n); p.push([px + iR * Math.cos(a), pz + iR * Math.sin(a)]); }
    n = Math.round((oR - iR) / 0.04);
    for (i = 1; i < n; i++) p.push([px + iR + (oR - iR) * i / n, pz]);
    return p;
  }

  /** Tischtuch: Deckplatte + Rock mit Falten, die nach unten staerker werden. */
  function clothGeometry(T, pts, height, drop) {
    var n = pts.length, i, r, area = 0, s = [0], per = 0;
    for (i = 0; i < n; i++) {
      var a = pts[i], b = pts[(i + 1) % n];
      area += a[0] * b[1] - b[0] * a[1];
      per += Math.hypot(b[0] - a[0], b[1] - a[1]);
      s.push(per);
    }
    var sign = area > 0 ? 1 : -1;
    var folds = Math.max(6, Math.round(per / 0.21));
    var rows = 7, pos = [], idx = [];
    for (r = 0; r <= rows; r++) {
      var t = r / rows, y = height - drop * t;
      for (i = 0; i < n; i++) {
        var p0 = pts[(i - 1 + n) % n], p1 = pts[(i + 1) % n];
        var tx = p1[0] - p0[0], tz = p1[1] - p0[1], l = Math.hypot(tx, tz) || 1;
        var nx = sign * tz / l, nz = -sign * tx / l;
        var wave = 0.5 + 0.5 * Math.sin(2 * Math.PI * folds * s[i] / per);
        var off = 0.006 + t * 0.022 + t * t * (0.012 + 0.05 * wave);
        pos.push(pts[i][0] + nx * off, y, pts[i][1] + nz * off);
      }
    }
    for (r = 0; r < rows; r++) {
      for (i = 0; i < n; i++) {
        var a0 = r * n + i, b0 = r * n + (i + 1) % n, c0 = a0 + n, d0 = b0 + n;
        idx.push(a0, c0, b0, b0, c0, d0);
      }
    }
    // Deckplatte als Faecher um den Schwerpunkt (bei Ringsegment: Streifen statt Faecher)
    var base = pos.length / 3;
    var cx = 0, cz = 0;
    for (i = 0; i < n; i++) { cx += pts[i][0]; cz += pts[i][1]; }
    cx /= n; cz /= n;
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return { skirt: g, center: [cx, cz], base: base };
  }

  function shapeFromLoop(T, pts) {
    var sh = new T.Shape();
    sh.moveTo(pts[0][0], -pts[0][1]);
    for (var i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], -pts[i][1]);
    sh.closePath();
    return sh;
  }

  // ── Stuhlmodelle: Liste von Teilen {geo, mat, m} im Stuhl-Koordinatensystem ──
  // Der Stuhl schaut nach -Z, die Lehne steht bei +Z, Sitzmitte bei z = 0.
  function chairModel(T, key, std) {
    key = key || 'bankettstuhl';
    var parts = [], o = new T.Object3D();
    function add(geo, mat, x, y, z, rx, ry, rz) {
      o.position.set(x, y, z); o.rotation.set(rx || 0, ry || 0, rz || 0); o.updateMatrix();
      parts.push({ geo: geo, mat: mat, m: o.matrix.clone() });
    }
    function box(w, h, d) { return new T.BoxGeometry(w, h, d); }
    function rod(r, len) { return new T.CylinderGeometry(r, r, len, 8); }
    var HP = Math.PI / 2;

    if (key.indexOf('stretch') >= 0) {
      var cl = std(0xfbfaf7, 0.95);
      add(new T.CylinderGeometry(0.30, 0.335, 0.46, 4, 1), cl, 0, 0.23, 0, 0, Math.PI / 4);
      add(box(0.44, 0.03, 0.44), cl, 0, 0.47, 0);
      var bt = 0.14;
      add(box(0.44, 0.50, 0.07), cl, 0, 0.47 + 0.25 * Math.cos(bt), 0.20 + 0.25 * Math.sin(bt), bt);
      return parts;
    }

    if (key.indexOf('tiffany') >= 0) {
      var wh = std(0xf6f5f1, 0.45);
      var legG = rod(0.016, 0.44), backG = rod(0.016, 0.93), railX = rod(0.012, 0.34), railZ = rod(0.012, 0.355);
      add(box(0.40, 0.03, 0.40), wh, 0, 0.445, 0);
      if (key.indexOf('polster') >= 0) add(box(0.37, 0.04, 0.37), std(0xffffff, 0.95), 0, 0.48, -0.005);
      [-1, 1].forEach(function (s) {
        add(legG, wh, s * 0.17, 0.22, -0.17);
        add(backG, wh, s * 0.17, 0.465, 0.185, 0.055);
        add(railZ, wh, s * 0.17, 0.17, 0.0, HP);
        add(railZ, wh, s * 0.17, 0.27, 0.0, HP);
      });
      add(railX, wh, 0, 0.20, -0.17, 0, 0, HP);
      add(railX, wh, 0, 0.20, 0.17, 0, 0, HP);
      [0.905, 0.80, 0.57].forEach(function (y) {
        add(rod(0.013, 0.36), wh, 0, y, 0.185 + (y - 0.465) * 0.055, 0, 0, HP);
      });
      var sp = rod(0.007, 0.23);
      [-0.12, -0.06, 0, 0.06, 0.12].forEach(function (x) { add(sp, wh, x, 0.685, 0.197, 0.055); });
      return parts;
    }

    if (key.indexOf('cross') >= 0) {
      var wd = std(0x7c5433, 0.65), seatM = std(0xb4915f, 0.85);
      var tilt = 0.075;
      add(box(0.43, 0.035, 0.41), seatM, 0, 0.455, 0);
      add(box(0.41, 0.045, 0.39), wd, 0, 0.425, 0);
      [-1, 1].forEach(function (s) {
        add(box(0.035, 0.44, 0.035), wd, s * 0.185, 0.22, -0.18);
        add(box(0.035, 0.90, 0.03), wd, s * 0.195, 0.45, 0.19, tilt);
        add(box(0.02, 0.025, 0.35), wd, s * 0.185, 0.19, 0.0);
      });
      add(box(0.36, 0.025, 0.02), wd, 0, 0.23, -0.18);
      add(box(0.36, 0.025, 0.02), wd, 0, 0.16, 0.185);
      add(box(0.43, 0.075, 0.03), wd, 0, 0.865, 0.222, tilt);
      add(box(0.39, 0.03, 0.022), wd, 0, 0.50, 0.195, tilt);
      add(box(0.028, 0.50, 0.014), wd, 0, 0.675, 0.207, tilt, 0, 0.74);
      add(box(0.028, 0.50, 0.014), wd, 0, 0.675, 0.211, tilt, 0, -0.74);
      return parts;
    }

    if (key.indexOf('lucy') >= 0) {
      var me = key.indexOf('kupfer') >= 0 ? std(0xb87333, 0.35, 0.85) : std(0xf2f2ee, 0.45, 0.3);
      var lt = 0.16;
      add(box(0.42, 0.012, 0.40), me, 0, 0.45, 0);
      [-1, 1].forEach(function (s) {
        add(rod(0.008, 0.455), me, s * 0.19, 0.225, -0.185, 0.07, 0, s * -0.05);
        add(rod(0.008, 0.455), me, s * 0.19, 0.225, 0.185, -0.07, 0, s * -0.05);
        add(rod(0.008, 0.42), me, s * 0.20, 0.45 + 0.21 * Math.cos(lt), 0.19 + 0.21 * Math.sin(lt), lt);
      });
      add(rod(0.008, 0.40), me, 0, 0.45 + 0.42 * Math.cos(lt), 0.19 + 0.42 * Math.sin(lt), 0, 0, HP);
      add(rod(0.005, 0.40), me, 0, 0.45 + 0.21 * Math.cos(lt), 0.19 + 0.21 * Math.sin(lt), 0, 0, HP);
      var wire = rod(0.0045, 0.42);
      [-0.15, -0.10, -0.05, 0, 0.05, 0.10, 0.15].forEach(function (x) {
        add(wire, me, x, 0.45 + 0.21 * Math.cos(lt), 0.19 + 0.21 * Math.sin(lt), lt);
      });
      return parts;
    }

    if (key.indexOf('klapp') >= 0) {
      var kw = std(0xf4f3ef, 0.6);
      add(box(0.40, 0.028, 0.38), kw, 0, 0.455, -0.005);
      [-1, 1].forEach(function (s) {
        add(box(0.028, 0.975, 0.02), kw, s * 0.205, 0.44, 0.01, 0.445);
        add(box(0.028, 0.62, 0.02), kw, s * 0.185, 0.225, 0.025, -0.76);
      });
      add(box(0.41, 0.10, 0.018), kw, 0, 0.80, 0.182, 0.445);
      add(box(0.41, 0.05, 0.018), kw, 0, 0.66, 0.115, 0.445);
      add(box(0.38, 0.022, 0.022), kw, 0, 0.12, -0.14);
      return parts;
    }

    // Bankettstuhl: Polster auf Stahlrohr
    var fab = std(0x34383f, 0.95), tube = std(0x9b8f72, 0.35, 0.8);
    var bt2 = 0.17;
    add(box(0.44, 0.075, 0.44), fab, 0, 0.455, 0);
    add(box(0.41, 0.42, 0.055), fab, 0, 0.57 + 0.21 * Math.cos(bt2), 0.205 + 0.21 * Math.sin(bt2), bt2);
    [-1, 1].forEach(function (s) {
      add(rod(0.012, 0.43), tube, s * 0.195, 0.213, -0.195, 0.04);
      add(rod(0.012, 0.44), tube, s * 0.195, 0.213, 0.225, -0.12);
      add(rod(0.012, 0.56), tube, s * 0.205, 0.43 + 0.28 * Math.cos(bt2), 0.20 + 0.28 * Math.sin(bt2), bt2);
      add(rod(0.010, 0.40), tube, s * 0.195, 0.41, 0.0, HP);
    });
    add(rod(0.010, 0.39), tube, 0, 0.41, -0.19, 0, 0, HP);
    return parts;
  }

  // ── Szene aufbauen ───────────────────────────────────────────────────
  function buildScene(T, plan, shadows) {
    var W = plan.room.w * CM, D = plan.room.h * CM, H = (plan.room.z || 300) * CM;
    var fdef = byKey(FLOOR_STYLES, plan.room.floor), wdef = byKey(WALL_STYLES, plan.room.wall);
    var scene = new T.Scene();
    scene.background = new T.Color(0xcfe1ee);
    var obstacles = [];

    function std(color, rough, metal) {
      return new T.MeshStandardMaterial({ color: color, roughness: rough == null ? 0.85 : rough, metalness: metal || 0 });
    }
    var pine = woodTexture(T, '#d2a56d', '#8a5f33', 3);
    var oak = woodTexture(T, '#7b5234', '#3f2716', 5);
    var M = {
      cloth: new T.MeshStandardMaterial({ color: 0xfbfaf7, roughness: 0.95, side: T.DoubleSide }),
      pine: new T.MeshStandardMaterial({ map: pine, roughness: 0.65 }),
      oak: new T.MeshStandardMaterial({ map: oak, roughness: 0.6 }),
      oakPlain: std(0x6f4a2e, 0.7),
      steel: std(0x80878a, 0.45, 0.65),
      black: std(0x26282c, 0.55, 0.2),
      white: std(0xf4f4f1, 0.5),
      alu: std(0xb9bdc0, 0.4, 0.7),
      stage: std(0x24201d, 0.85),
      stageTop: std(0x3b3632, 0.9),
      wall: wdef.tex
        ? new T.MeshStandardMaterial({ map: wdef.tex(T), roughness: wdef.rough || 0.9 })
        : std(wdef.color || 0xf3efe8, 0.95),
      ceil: new T.MeshBasicMaterial({ color: wdef.ceil || 0xf7f5f1 }),
      skirting: std(0xe2dcd2, 0.8),
      column: std(0xd9d4cc, 0.9),
      runner: std(0xc78534, 0.9),
      frame: std(0xf5f4f0, 0.5),
      door: std(0x9a6b3f, 0.6),
      doorPanel: std(0x8a5d35, 0.6),
      handle: std(0xc9c9c4, 0.3, 0.9),
      glass: new T.MeshStandardMaterial({ color: 0xc9e2f2, roughness: 0.08, transparent: true, opacity: 0.3, side: T.DoubleSide, depthWrite: false }),
      plate: std(0xffffff, 0.2),
      plateRim: std(0xd9c9a3, 0.35, 0.3),
      wine: new T.MeshStandardMaterial({ color: 0xe8f1f5, roughness: 0.05, transparent: true, opacity: 0.45, depthWrite: false })
    };

    function add(parent, geo, mat, x, y, z) {
      var m = new T.Mesh(geo, mat);
      m.position.set(x || 0, y || 0, z || 0);
      m.castShadow = shadows; m.receiveShadow = shadows;
      parent.add(m);
      return m;
    }
    function box(parent, w, h, d, mat, x, y, z) {
      return add(parent, new T.BoxGeometry(w, h, d), mat, x, y, z);
    }
    function cyl(parent, rTop, rBot, h, mat, x, y, z, seg) {
      return add(parent, new T.CylinderGeometry(rTop, rBot, h, seg || 40), mat, x, y, z);
    }
    function legs4(parent, w, d, h, mat, t) {
      t = t || 0.04;
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s) {
        box(parent, t, h, t, mat, s[0] * (w / 2 - t / 2), h / 2, s[1] * (d / 2 - t / 2));
      });
    }

    // Tischtuch-Tisch (Geometrie je Umriss nur einmal bauen)
    var clothCache = {};
    function clothTable(parent, sig, loopFn, height) {
      var c = clothCache[sig];
      if (!c) {
        var pts = loopFn();
        c = clothCache[sig] = {
          skirt: clothGeometry(T, pts, height, height - 0.015).skirt,
          top: (function () {
            var g = new T.ShapeGeometry(shapeFromLoop(T, pts), 24);
            g.rotateX(-Math.PI / 2);
            return g;
          })()
        };
      }
      add(parent, c.skirt, M.cloth, 0, 0, 0);
      add(parent, c.top, M.cloth, 0, height + 0.001, 0);
    }

    // Festtisch / Festbank: Holzplatte auf Klappgestell
    function trestle(parent, w, d, hTop) {
      box(parent, w, 0.028, d, M.pine, 0, hTop - 0.014, 0);
      var hh = hTop - 0.03, lz = Math.max(0.05, d / 2 - 0.05);
      [-1, 1].forEach(function (s) {
        var x = s * (w / 2 - 0.30);
        box(parent, 0.025, hh, 0.025, M.steel, x, hh / 2, -lz);
        box(parent, 0.025, hh, 0.025, M.steel, x, hh / 2, lz);
        box(parent, 0.025, 0.025, lz * 2 + 0.06, M.steel, x, 0.013, 0);
        box(parent, 0.025, 0.025, lz * 2, M.steel, x, hh - 0.02, 0);
        // Strebe zur Tischmitte
        var bx = hh * 0.62, len = Math.hypot(bx, hh * 0.72);
        var br = box(parent, len, 0.012, 0.022, M.steel, x - s * bx / 2, hh * 0.28 + hh * 0.36, 0);
        br.rotation.z = s * Math.atan2(hh * 0.72, bx);
      });
    }

    // ── Boden und Decke ────────────────────────────────────────────────
    // Sonderformen (08.12.2026, von mietagentur.ch): Boden/Decke als Umriss, Wände je Kante; Quelle window.CP_RAUMFORM aus planer.js
    var RF = window.CP_RAUMFORM || null;
    function umrissForm(spiegeln) {
      var pts = RF ? RF.umriss(plan.room) : [[0, 0], [plan.room.w, 0], [plan.room.w, plan.room.h], [0, plan.room.h]], f = new T.Shape();
      pts.forEach(function (p, k) { var x = p[0] * CM, y = (spiegeln ? -1 : 1) * p[1] * CM; if (k) f.lineTo(x, y); else f.moveTo(x, y); });
      f.closePath();
      return f;
    }
    var ft = fdef.tex(T);
    ft.repeat.set(0.5, 0.5);   // ShapeGeometry: UV = Meter → eine Kachel = 2 m
    var floor = new T.Mesh(new T.ShapeGeometry(umrissForm(true)), new T.MeshStandardMaterial({ map: ft, roughness: fdef.rough }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = shadows;
    scene.add(floor);

    if (wdef.open) {
      // Im Freien: keine Decke, keine Waende, rundherum Rasen bis zum Horizont
      var lt = grassTexture(T), far = Math.max(W, D) * 3;
      lt.repeat.set(300, 300);
      var lawn = new T.Mesh(new T.CircleGeometry(300, 48), new T.MeshStandardMaterial({ map: lt, roughness: 1 }));
      lawn.rotation.x = -Math.PI / 2;
      lawn.position.set(W / 2, -0.02, D / 2);
      scene.add(lawn);
      scene.fog = new T.Fog(0xcfe1ee, far + 30, far + 200);
    } else {
      var ceil = new T.Mesh(new T.ShapeGeometry(umrissForm(false)), M.ceil);
      ceil.rotation.x = Math.PI / 2;
      ceil.position.set(0, H, 0);
      scene.add(ceil);
    }

    // ── Waende mit Tueren und Fenstern ─────────────────────────────────
    var WALLS = {};
    var kanten = RF ? RF.waende(plan.room) : [
      { id: 'top', art: 'top', x1: 0, y1: 0, x2: plan.room.w, y2: 0 }, { id: 'right', art: 'right', x1: plan.room.w, y1: 0, x2: plan.room.w, y2: plan.room.h },
      { id: 'bottom', art: 'bottom', x1: 0, y1: plan.room.h, x2: plan.room.w, y2: plan.room.h }, { id: 'left', art: 'left', x1: 0, y1: 0, x2: 0, y2: plan.room.h }];
    kanten.forEach(function (k) {
      var x0 = Math.min(k.x1, k.x2) * CM, x1 = Math.max(k.x1, k.x2) * CM, z0 = Math.min(k.y1, k.y2) * CM, z1 = Math.max(k.y1, k.y2) * CM;
      if (k.art === 'top') WALLS[k.id] = { len: x1 - x0, pos: [x0, 0, z0], ry: 0, u: function (it) { return it.x * CM - x0; } };
      else if (k.art === 'bottom') WALLS[k.id] = { len: x1 - x0, pos: [x1, 0, z0], ry: Math.PI, u: function (it) { return x1 - it.x * CM; } };
      else if (k.art === 'left') WALLS[k.id] = { len: z1 - z0, pos: [x0, 0, z1], ry: Math.PI / 2, u: function (it) { return z1 - it.y * CM; } };
      else WALLS[k.id] = { len: z1 - z0, pos: [x0, 0, z0], ry: -Math.PI / 2, u: function (it) { return it.y * CM - z0; } };
    });
    // Ausgeschnittene Ecken: nicht begehbar
    (RF ? RF.aussparungen(plan.room) : []).forEach(function (a) {
      obstacles.push({ x: (a.x + a.w / 2) * CM, z: (a.y + a.h / 2) * CM, hw: a.w / 2 * CM, hd: a.h / 2 * CM, rot: 0 });
    });
    var doorH = Math.min(DOOR_H, H - 0.12);
    var winTop = Math.min(WIN_TOP, H - 0.15), winSill = Math.min(WIN_SILL, winTop - 0.5);
    var openCount = { door: 0, window: 0 };

    Object.keys(WALLS).forEach(function (name) {
      if (wdef.open) return;
      var wl = WALLS[name], ops = [];
      if (wl.len < 0.05) return;
      (plan.items || []).forEach(function (it) {
        if (it.type !== 'zone' || (it.zoneKind !== 'door' && it.zoneKind !== 'window') || it.wall !== name) return;
        var c = wl.u(it), hw = Math.min(it.w * CM, wl.len - 0.1) / 2;
        var u0 = Math.max(0.04, c - hw), u1 = Math.min(wl.len - 0.04, c + hw);
        if (u1 - u0 < 0.3) return;
        var o = { kind: it.zoneKind, style: it.style || '', u0: u0, u1: u1 };
        // Hoehe der Oeffnung: y0 = Unterkante (0 = bis zum Boden), y1 = Oberkante
        if (o.kind === 'door') { o.y0 = 0; o.y1 = doorH; }
        else if (o.style === 'front') { o.y0 = 0; o.y1 = Math.max(doorH, H - 0.10); }
        else if (o.style === 'bodentief') { o.y0 = 0; o.y1 = Math.min(2.25, H - 0.12); }
        else { o.y0 = winSill; o.y1 = winTop; }
        ops.push(o);
      });
      ops.sort(function (a, b) { return a.u0 - b.u0; });
      var clean = [], lastEnd = -1;
      ops.forEach(function (o) { if (o.u0 >= lastEnd + 0.06) { clean.push(o); lastEnd = o.u1; } });

      var g = new T.Group();
      g.position.set(wl.pos[0], wl.pos[1], wl.pos[2]);
      g.rotation.y = wl.ry;
      scene.add(g);

      var sh = new T.Shape();
      sh.moveTo(0, 0);
      clean.forEach(function (o) {
        if (o.y0 > 0.001) return;   // bis zum Boden: Ausschnitt in der Wandkontur
        sh.lineTo(o.u0, 0); sh.lineTo(o.u0, o.y1); sh.lineTo(o.u1, o.y1); sh.lineTo(o.u1, 0);
      });
      sh.lineTo(wl.len, 0); sh.lineTo(wl.len, H); sh.lineTo(0, H); sh.closePath();
      clean.forEach(function (o) {
        if (o.y0 <= 0.001) return;  // mit Bruestung: Loch in der Wand
        var hp = new T.Path();
        hp.moveTo(o.u0, o.y0); hp.lineTo(o.u1, o.y0); hp.lineTo(o.u1, o.y1); hp.lineTo(o.u0, o.y1); hp.closePath();
        sh.holes.push(hp);
      });
      var wm = new T.Mesh(new T.ShapeGeometry(sh), M.wall);
      wm.receiveShadow = shadows;
      g.add(wm);

      // Sockelleiste zwischen den Tueren
      var from = 0;
      function skirt(a, b) {
        if (wdef.noSkirt || b - a < 0.05) return;
        var m = new T.Mesh(new T.PlaneGeometry(b - a, 0.08), M.skirting);
        m.position.set((a + b) / 2, 0.04, 0.004);
        g.add(m);
      }
      clean.forEach(function (o) { if (o.y0 <= 0.001) { skirt(from, o.u0); from = o.u1; } });
      skirt(from, wl.len);

      clean.forEach(function (o) {
        var w = o.u1 - o.u0, cx = (o.u0 + o.u1) / 2, m;
        openCount[o.kind]++;
        if (o.kind === 'door') {
          m = box(g, 0.06, doorH, 0.14, M.frame, o.u0 + 0.03, doorH / 2, 0); m.castShadow = false;
          m = box(g, 0.06, doorH, 0.14, M.frame, o.u1 - 0.03, doorH / 2, 0); m.castShadow = false;
          m = box(g, w, 0.06, 0.14, M.frame, cx, doorH - 0.03, 0); m.castShadow = false;
          var leaves = w > 1.4 ? 2 : 1, lw = (w - 0.12) / leaves, lh = doorH - 0.07;
          if (o.style === 'offen') leaves = 0;   // offener Durchgang: nur die Zarge
          for (var i = 0; i < leaves; i++) {
            var lx = o.u0 + 0.06 + lw * (i + 0.5);
            var hx = leaves === 2 ? (i === 0 ? lx + lw / 2 - 0.08 : lx - lw / 2 + 0.08) : lx + lw / 2 - 0.08;
            if (o.style === 'glas') {
              // Glastuer: schmaler Rahmen, Scheibe, senkrechte Griffstange
              var fb = 0.06, lz = -0.035;
              m = box(g, fb, lh, 0.035, M.alu, lx - lw / 2 + fb / 2 + 0.004, lh / 2 + 0.005, lz); m.castShadow = false;
              m = box(g, fb, lh, 0.035, M.alu, lx + lw / 2 - fb / 2 - 0.004, lh / 2 + 0.005, lz); m.castShadow = false;
              m = box(g, lw - 0.008, fb, 0.035, M.alu, lx, lh - fb / 2 + 0.005, lz); m.castShadow = false;
              m = box(g, lw - 0.008, fb + 0.04, 0.035, M.alu, lx, (fb + 0.04) / 2 + 0.005, lz); m.castShadow = false;
              var dg = new T.Mesh(new T.PlaneGeometry(lw - 2 * fb, lh - 2 * fb - 0.04), M.glass);
              dg.position.set(lx, lh / 2 + 0.025, lz);
              g.add(dg);
              var gx = leaves === 2 ? (i === 0 ? lx + lw / 2 - 0.11 : lx - lw / 2 + 0.11) : lx + lw / 2 - 0.11;
              m = box(g, 0.022, 0.5, 0.022, M.handle, gx, 1.1, 0.01); m.castShadow = false;
              continue;
            }
            m = box(g, lw - 0.008, lh, 0.04, M.door, lx, lh / 2 + 0.005, -0.035); m.castShadow = false;
            m = box(g, lw - 0.22, lh * 0.36, 0.008, M.doorPanel, lx, lh * 0.27, -0.013); m.castShadow = false;
            m = box(g, lw - 0.22, lh * 0.40, 0.008, M.doorPanel, lx, lh * 0.73, -0.013); m.castShadow = false;
            m = box(g, 0.13, 0.022, 0.022, M.handle, hx - (leaves === 2 && i === 1 ? -0.04 : 0.04), 1.05, 0.03); m.castShadow = false;
            m = box(g, 0.022, 0.022, 0.05, M.handle, hx, 1.05, 0.005); m.castShadow = false;
          }
        } else {
          var wh = o.y1 - o.y0, cy = (o.y1 + o.y0) / 2;
          m = box(g, 0.05, wh, 0.12, M.frame, o.u0 + 0.025, cy, -0.01); m.castShadow = false;
          m = box(g, 0.05, wh, 0.12, M.frame, o.u1 - 0.025, cy, -0.01); m.castShadow = false;
          m = box(g, w, 0.05, 0.12, M.frame, cx, o.y1 - 0.025, -0.01); m.castShadow = false;
          m = box(g, w, 0.05, 0.12, M.frame, cx, o.y0 + 0.025, -0.01); m.castShadow = false;
          var panes = Math.max(1, Math.round(w / (o.style === 'front' ? 1.2 : 0.9)));
          for (var p = 1; p < panes; p++) {
            m = box(g, 0.04, wh - 0.1, 0.06, M.frame, o.u0 + w * p / panes, cy, -0.02); m.castShadow = false;
          }
          // hohe Fensterfront: Kaempfer auf Tuerhoehe
          if (o.style === 'front' && o.y1 > 2.7) { m = box(g, w - 0.1, 0.04, 0.06, M.frame, cx, 2.2, -0.02); m.castShadow = false; }
          // Fensterbank nur bei Fenstern mit Bruestung
          if (o.y0 > 0.3) { m = box(g, w + 0.10, 0.03, 0.20, M.frame, cx, o.y0 - 0.015, 0.06); m.castShadow = false; }
          var gl = new T.Mesh(new T.PlaneGeometry(w - 0.08, wh - 0.08), M.glass);
          gl.position.set(cx, cy, -0.03);
          g.add(gl);
        }
      });
    });

    // ── Bühnen-Aufbau (von mietagentur.ch übernommen 08.12.2026): Traversen, Leinwand, Vorhang, Strahler ─────────────────────────
    // Rückseite = Bühnenkante, die am nächsten an einer Wand liegt; dort stehen Vorhang, Traverse und Leinwand.
    function buehnenAufbau(g, it, w, h) {
      var a = (it.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      var ew = Math.abs(c) > 0.5 ? w : h, ed = Math.abs(c) > 0.5 ? h : w;   // Weltmasse (Drehung in 90°-Schritten)
      var sx = it.x * CM, sz = it.y * CM;
      var ab = [[sz - ed / 2, 0, -1], [D - sz - ed / 2, 0, 1], [sx - ew / 2, -1, 0], [W - sx - ew / 2, 1, 0]];
      ab.sort(function (p, q) { return p[0] - q[0]; });
      var bx = ab[0][1], bz = ab[0][2];
      var lx = bx * c + bz * s, lz = -bx * s + bz * c;                    // Welt → lokal (wie beim Gehen)
      var langsZ = Math.abs(lz) >= Math.abs(lx);
      var span = langsZ ? w : h, dep = langsZ ? h : w;
      var sg = new T.Group();
      sg.rotation.y = Math.atan2(-(langsZ ? 0 : Math.sign(lx)), -(langsZ ? Math.sign(lz) : 0));
      g.add(sg);
      var top = 0.41, hoehe = Math.max(2.4, Math.min(H - 0.35, 4.6));
      var hinten = -dep / 2;
      // Vorhang mit Falten
      var vc = cnv(512, 64), vx = vc.getContext('2d');
      for (var i = 0; i < 512; i++) { var f = 0.55 + 0.45 * Math.sin(i / 512 * Math.PI * 2 * 14); vx.fillStyle = 'rgb(' + Math.round(70 * f) + ',' + Math.round(22 * f) + ',' + Math.round(30 * f) + ')'; vx.fillRect(i, 0, 1, 64); }
      var vt = new T.CanvasTexture(vc); vt.encoding = T.sRGBEncoding;
      var vh = Math.min(H - top - 0.05, hoehe + 0.4);
      var vm = new T.Mesh(new T.PlaneGeometry(span, vh), new T.MeshStandardMaterial({ map: vt, roughness: 0.95, side: T.DoubleSide }));
      vm.position.set(0, top + vh / 2, hinten + 0.04); vm.receiveShadow = shadows; sg.add(vm);
      // Traverse: zwei Stützen + Querträger (je vier Gurtrohre)
      var tr = 0.15, rohr = new T.CylinderGeometry(0.022, 0.022, 1, 6);
      function gurt(x0, y0, z0, x1, y1, z1) {
        var m = new T.Mesh(rohr, M.alu), dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, l = Math.hypot(dx, dy, dz);
        m.scale.set(1, l, 1); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(dx / l, dy / l, dz / l));
        m.castShadow = shadows; sg.add(m);
      }
      var px = span / 2 - 0.3, pz = hinten + 0.35, oben = top + hoehe;
      [-1, 1].forEach(function (sd) {
        [[-tr, -tr], [tr, -tr], [-tr, tr], [tr, tr]].forEach(function (o) { gurt(sd * px + o[0], top, pz + o[1], sd * px + o[0], oben, pz + o[1]); });
        for (var y = top; y < oben - 0.3; y += 0.6) gurt(sd * px - tr, y, pz - tr, sd * px + tr, y + 0.6, pz + tr);
        box(sg, 0.6, 0.02, 0.6, M.alu, sd * px, top + 0.01, pz);
      });
      [[-tr, -tr], [-tr, tr], [tr, -tr], [tr, tr]].forEach(function (o) { gurt(-px - tr, oben + o[0] - tr, pz + o[1], px + tr, oben + o[0] - tr, pz + o[1]); });
      for (var xx = -px; xx < px - 0.3; xx += 0.6) gurt(xx, oben - 2 * tr, pz - tr, xx + 0.6, oben, pz + tr);
      // Leinwand (leuchtend) mit schwarzem Rahmen
      var lw = Math.min(span - 1.4, 6), lh = lw * 9 / 16;
      if (lw > 1.2 && lh < hoehe - 0.6) {
        var lc = cnv(1024, 576), lg = lc.getContext('2d');
        var gr = lg.createLinearGradient(0, 0, 1024, 576); gr.addColorStop(0, '#0f2a3d'); gr.addColorStop(1, '#0f5132');
        lg.fillStyle = gr; lg.fillRect(0, 0, 1024, 576);
        lg.fillStyle = 'rgba(235,217,168,.95)'; lg.textAlign = 'center'; lg.font = '600 78px Georgia, serif';
        lg.fillText('Herzlich willkommen', 512, 300);
        lg.fillStyle = 'rgba(255,255,255,.6)'; lg.font = '28px sans-serif'; lg.fillText('catering-miete.ch', 512, 380);
        var lt = new T.CanvasTexture(lc); lt.encoding = T.sRGBEncoding;
        var ly = oben - 2 * tr - 0.25 - lh / 2;
        box(sg, lw + 0.1, lh + 0.1, 0.05, M.black, 0, ly, pz - 0.05);
        var lm = new T.Mesh(new T.PlaneGeometry(lw, lh), new T.MeshBasicMaterial({ map: lt }));
        lm.position.set(0, ly, pz - 0.02); sg.add(lm);
      }
      // LED-Kante vorne
      var led = new T.Mesh(new T.BoxGeometry(span, 0.03, 0.02), new T.MeshBasicMaterial({ color: 0xffc98a }));
      led.position.set(0, 0.36, dep / 2 + 0.012); sg.add(led);
      // Strahler an der Traverse, auf die Bühnenmitte
      [-1, 1].forEach(function (sd) {
        var x = sd * Math.min(px - 0.6, span / 4), kz = pz + 0.35;
        var lamp = cyl(sg, 0.09, 0.12, 0.28, M.black, x, oben - 2 * tr - 0.2, kz);
        lamp.rotation.x = 0.7;
        var sp = new T.SpotLight(0xffe2b8, 1.4, 14, 0.55, 0.6, 1.2);
        sp.position.set(x, oben - 2 * tr - 0.3, kz);
        sp.target.position.set(x * 0.4, top, 0.3);
        sg.add(sp); sg.add(sp.target);
      });
    }

    // ── Licht ──────────────────────────────────────────────────────────
    scene.add(new T.HemisphereLight(0xffffff, 0xcbb89c, 0.5));
    // Warmes Deckenlicht: Downlights im Raster (ohne Schatten; draussen keine)
    if (!wdef.open) {
      var nx = Math.max(1, Math.round(W / 4.5)), nz = Math.max(1, Math.round(D / 4.5));
      var maxL = shadows ? 12 : 4;   // Handy: weniger Lichtquellen
      while (nx * nz > maxL) { if (nx >= nz) nx--; else nz--; }
      var dlGeo = new T.CylinderGeometry(0.09, 0.09, 0.02, 16), dlMat = new T.MeshBasicMaterial({ color: 0xfff1d6 });
      for (var ix = 0; ix < nx; ix++) {
        for (var iz = 0; iz < nz; iz++) {
          var lpx = W * (ix + 0.5) / nx, lpz = D * (iz + 0.5) / nz;
          var dl = new T.Mesh(dlGeo, dlMat); dl.position.set(lpx, H - 0.011, lpz); scene.add(dl);
          var pl = new T.PointLight(0xffd6a0, 0.45, Math.max(6, H * 2.4), 2);
          pl.position.set(lpx, H - 0.25, lpz); scene.add(pl);
        }
      }
    }
    var big = Math.max(W, D);
    var sun = new T.DirectionalLight(0xfff4e2, 0.5);
    sun.position.set(W / 2 - big * 0.35, big * 1.3 + H, D / 2 - big * 0.25);
    sun.target.position.set(W / 2, 0, D / 2);
    scene.add(sun.target);
    if (shadows) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      var sc = sun.shadow.camera;
      sc.left = -big * 0.8; sc.right = big * 0.8; sc.top = big * 0.8; sc.bottom = -big * 0.8;
      sc.near = 0.5; sc.far = big * 3 + H * 2;
      sun.shadow.bias = -0.0006;
      sun.shadow.radius = 3;
    }
    scene.add(sun);

    // ── Moebel ─────────────────────────────────────────────────────────
    var seats = [], plates = [], glasses = [];
    (plan.items || []).forEach(function (it) {
      if (it.type === 'zone' && (it.zoneKind === 'door' || it.zoneKind === 'window')) return;
      var g = new T.Group();
      g.position.set(it.x * CM, 0, it.y * CM);
      g.rotation.y = -(it.rot || 0) * Math.PI / 180;
      scene.add(g);
      var w = it.w * CM, h = it.h * CM;

      if (it.type === 'zone') {
        if (it.zoneKind === 'column' || it.shape === 'round') {
          cyl(g, w / 2, w / 2, H, M.column, 0, H / 2, 0);
          cyl(g, w / 2 + 0.03, w / 2 + 0.03, 0.10, M.column, 0, 0.05, 0);
          obstacles.push({ c: 1, x: it.x * CM, z: it.y * CM, r: w / 2 });
        } else if (it.zoneKind === 'dance') {
          var dt = checkerTexture(T);
          dt.repeat.set(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
          var dm = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshStandardMaterial({ map: dt, roughness: 0.16, metalness: 0.1 }));
          dm.rotation.x = -Math.PI / 2;
          dm.position.y = 0.006;
          dm.receiveShadow = shadows;
          g.add(dm);
        } else if (it.zoneKind === 'bar') { // Bar (easyBar-Tresen): Theke 1,10 m mit Holzabdeckung
          box(g, w, 1.10, h, M.black, 0, 0.55, 0);
          box(g, w + 0.04, 0.04, h + 0.04, M.oak, 0, 1.12, 0);
          obstacles.push({ x: it.x * CM, z: it.y * CM, hw: w / 2, hd: h / 2, rot: it.rot || 0 });
        } else if (it.zoneKind === 'wand') { // Trennwand bis zur Decke
          box(g, w, H, Math.max(0.08, h), M.wall, 0, H / 2, 0);
          obstacles.push({ x: it.x * CM, z: it.y * CM, hw: w / 2, hd: Math.max(0.08, h) / 2, rot: it.rot || 0 });
        } else if (it.zoneKind === 'foyer') { // Foyer/Bereich = anderer Boden (Steinplatten), begehbar
          var fyt = stoneTexture(T);
          fyt.repeat.set(Math.max(0.5, w / 2), Math.max(0.5, h / 2));
          var fy = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshStandardMaterial({ map: fyt, roughness: 0.8 }));
          fy.rotation.x = -Math.PI / 2;
          fy.position.y = 0.004;
          fy.receiveShadow = shadows;
          g.add(fy);
        } else if (it.zoneKind === 'buffet') {
          clothTable(g, 'r' + it.w + 'x' + it.h, function () { return loopRect(w, h); }, TABLE_H);
          box(g, Math.max(0.2, w - 0.3), 0.006, Math.max(0.15, h * 0.42), M.runner, 0, TABLE_H + 0.006, 0);
          obstacles.push({ x: it.x * CM, z: it.y * CM, hw: w / 2, hd: h / 2, rot: it.rot || 0 });
        } else { // Buehne
          box(g, w, 0.38, h, M.stage, 0, 0.19, 0);
          box(g, w + 0.02, 0.03, h + 0.02, M.stageTop, 0, 0.395, 0);
          buehnenAufbau(g, it, w, h);
          obstacles.push({ x: it.x * CM, z: it.y * CM, hw: w / 2, hd: h / 2, rot: it.rot || 0 });
        }
        return;
      }

      var key = it.key || '', kind = it.furnitureType || '', topY = 0;
      if (it.shape === 'round') {
        if (kind === 'stehtisch') {
          var top = key.indexOf('black') >= 0 ? M.black : (key.indexOf('alu') >= 0 ? M.alu : M.white);
          var col = key.indexOf('alu') >= 0 ? M.alu : M.steel;
          cyl(g, w / 2, w / 2 - 0.006, 0.028, top, 0, 1.096, 0, 48);
          cyl(g, 0.028, 0.028, 1.06, col, 0, 0.55, 0, 16);
          cyl(g, 0.05, 0.05, 0.04, col, 0, 1.065, 0, 16);
          cyl(g, w * 0.30, w * 0.33, 0.018, col, 0, 0.009, 0, 40);
        } else {
          clothTable(g, 'c' + it.w, function () { return loopCircle(w / 2); }, TABLE_H);
          topY = TABLE_H;
        }
        obstacles.push({ c: 1, x: it.x * CM, z: it.y * CM, r: w / 2 });
      } else if (it.shape === 'quadrant') {
        var oR = it.outerR * CM, iR = it.innerR * CM;
        clothTable(g, 'q' + it.outerR + '_' + it.innerR, function () { return loopQuadrant(oR, iR); }, TABLE_H);
        topY = TABLE_H;
      } else {
        if (key === 'farmtable') {
          box(g, w, 0.05, h, M.oak, 0, 0.745, 0);
          box(g, w - 0.30, 0.09, 0.03, M.oakPlain, 0, 0.675, -(h / 2 - 0.12));
          box(g, w - 0.30, 0.09, 0.03, M.oakPlain, 0, 0.675, h / 2 - 0.12);
          box(g, 0.03, 0.09, h - 0.24, M.oakPlain, -(w / 2 - 0.15), 0.675, 0);
          box(g, 0.03, 0.09, h - 0.24, M.oakPlain, w / 2 - 0.15, 0.675, 0);
          legs4(g, w - 0.22, h - 0.16, 0.72, M.oakPlain, 0.09);
          box(g, w - 0.4, 0.05, 0.05, M.oakPlain, 0, 0.18, 0);
          topY = 0.77;
        } else if (key === 'festbank') {
          trestle(g, w, h, 0.47);
        } else if (it.bank) { // Festbankgarnitur: Tisch + 2 Baenke
          trestle(g, w, Math.max(0.4, h - 0.5), 0.78);
          [-1, 1].forEach(function (s) {
            var bg = new T.Group();
            bg.position.z = s * (h / 2 - 0.125);
            g.add(bg);
            trestle(bg, w, 0.25, 0.47);
          });
        } else if (kind === 'festtisch') {
          trestle(g, w, h, 0.78);
        } else if (kind === 'seminar') {
          var st = key.indexOf('woody') >= 0 ? M.pine : M.white;
          box(g, w, 0.025, h, st, 0, 0.737, 0);
          box(g, w - 0.12, 0.06, 0.02, M.steel, 0, 0.695, -(h / 2 - 0.05));
          box(g, w - 0.12, 0.06, 0.02, M.steel, 0, 0.695, h / 2 - 0.05);
          legs4(g, w - 0.04, h - 0.04, 0.725, M.steel, 0.035);
        } else if (kind === 'stehtisch') { // Kubix
          box(g, w, 0.03, h, M.white, 0, 1.095, 0);
          legs4(g, w, h, 1.08, M.black, 0.03);
          [-1, 1].forEach(function (s) {
            box(g, w, 0.03, 0.03, M.black, 0, 0.12, s * (h / 2 - 0.015));
            box(g, 0.03, 0.03, h, M.black, s * (w / 2 - 0.015), 0.12, 0);
          });
        } else { // Banketttisch mit Tischtuch bis zum Boden
          clothTable(g, 'r' + it.w + 'x' + it.h, function () { return loopRect(w, h); }, TABLE_H);
          topY = TABLE_H;
        }
        obstacles.push({ x: it.x * CM, z: it.y * CM, hw: w / 2, hd: h / 2, rot: it.rot || 0 });
      }

      seatsLocal(it).forEach(function (s) {
        var p = toWorld(it, s.x, s.z), d = dirWorld(it, s.dx, s.dz);
        seats.push({ x: p.x, z: p.z, ry: Math.atan2(-d.x, -d.z) });
        if (topY) {
          var q = toWorld(it, s.x + s.dx * (SEAT_GAP + 0.20), s.z + s.dz * (SEAT_GAP + 0.20));
          plates.push({ x: q.x, y: topY, z: q.z });
          // Glas: rechts oberhalb des Tellers (vom Gast aus gesehen)
          var gq = toWorld(it, s.x + s.dx * (SEAT_GAP + 0.36) - s.dz * 0.13, s.z + s.dz * (SEAT_GAP + 0.36) + s.dx * 0.13);
          glasses.push({ x: gq.x, y: topY, z: gq.z });
        }
      });
    });

    // ── Stuehle und Gedecke als Instanzen ──────────────────────────────
    var tmp = new T.Object3D(), mat4 = new T.Matrix4();
    if (seats.length) {
      chairModel(T, plan.chairKey, std).forEach(function (p) {
        var im = new T.InstancedMesh(p.geo, p.mat, seats.length);
        im.castShadow = shadows; im.receiveShadow = shadows;
        seats.forEach(function (s, k) {
          tmp.position.set(s.x, 0, s.z);
          tmp.rotation.set(0, s.ry, 0);
          tmp.updateMatrix();
          mat4.multiplyMatrices(tmp.matrix, p.m);
          im.setMatrixAt(k, mat4);
        });
        im.instanceMatrix.needsUpdate = true;
        scene.add(im);
      });
    }
    if (plates.length) {
      [
        { geo: new T.CylinderGeometry(0.150, 0.13, 0.008, 32), y: 0.005, mat: M.plateRim },
        { geo: new T.CylinderGeometry(0.128, 0.10, 0.014, 28), y: 0.015, mat: M.plate },
        { geo: new T.CylinderGeometry(0.090, 0.085, 0.004, 24), y: 0.023, mat: M.plate }
      ].forEach(function (pp) {
        var im = new T.InstancedMesh(pp.geo, pp.mat, plates.length);
        im.receiveShadow = shadows;
        plates.forEach(function (s, k) {
          tmp.position.set(s.x, s.y + pp.y, s.z);
          tmp.rotation.set(0, 0, 0);
          tmp.updateMatrix();
          im.setMatrixAt(k, tmp.matrix);
        });
        im.instanceMatrix.needsUpdate = true;
        scene.add(im);
      });
    }

    if (glasses.length) {
      [
        { geo: new T.CylinderGeometry(0.030, 0.030, 0.004, 16), y: 0.003 },
        { geo: new T.CylinderGeometry(0.004, 0.004, 0.075, 8), y: 0.041 },
        { geo: new T.CylinderGeometry(0.036, 0.022, 0.085, 16, 1, true), y: 0.121 }
      ].forEach(function (pp) {
        var im = new T.InstancedMesh(pp.geo, M.wine, glasses.length);
        glasses.forEach(function (s, k) {
          tmp.position.set(s.x, s.y + pp.y, s.z);
          tmp.rotation.set(0, 0, 0);
          tmp.updateMatrix();
          im.setMatrixAt(k, tmp.matrix);
        });
        im.instanceMatrix.needsUpdate = true;
        scene.add(im);
      });
    }

    return { scene: scene, W: W, D: D, H: H, obstacles: obstacles, chairs: seats.length, seats: seats, openings: openCount };
  }

  // ── Kollision beim Gehen ─────────────────────────────────────────────
  function resolve(pos, world) {
    for (var pass = 0; pass < 2; pass++) {
      for (var i = 0; i < world.obstacles.length; i++) {
        var o = world.obstacles[i], dx, dz, d;
        if (o.c) {
          dx = pos.x - o.x; dz = pos.z - o.z; d = Math.sqrt(dx * dx + dz * dz);
          var min = o.r + BODY;
          if (d < min) {
            if (d < 1e-4) { dx = 1; dz = 0; d = 1; }
            pos.x = o.x + dx / d * min; pos.z = o.z + dz / d * min;
          }
          continue;
        }
        var a = o.rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
        var rx = pos.x - o.x, rz = pos.z - o.z;
        var lx = rx * c + rz * s, lz = -rx * s + rz * c;      // in lokale Achsen
        var qx = Math.max(-o.hw, Math.min(o.hw, lx)), qz = Math.max(-o.hd, Math.min(o.hd, lz));
        dx = lx - qx; dz = lz - qz; d = Math.sqrt(dx * dx + dz * dz);
        if (d >= BODY) continue;
        if (d > 1e-4) {
          lx = qx + dx / d * BODY; lz = qz + dz / d * BODY;
        } else { // innerhalb: auf kuerzestem Weg hinaus
          var ex = o.hw - Math.abs(lx), ez = o.hd - Math.abs(lz);
          if (ex < ez) lx = (lx < 0 ? -1 : 1) * (o.hw + BODY); else lz = (lz < 0 ? -1 : 1) * (o.hd + BODY);
        }
        pos.x = o.x + lx * c - lz * s; pos.z = o.z + lx * s + lz * c;
      }
    }
    var m = BODY + 0.05;
    pos.x = Math.max(m, Math.min(world.W - m, pos.x));
    pos.z = Math.max(m, Math.min(world.D - m, pos.z));
  }

  // ── Oeffnen ──────────────────────────────────────────────────────────
  function open(plan, returnFocus) {
    var T = window.THREE;
    if (!T) throw new Error('three.js fehlt');
    if (current) current.close();
    injectCss();

    var touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    var root = mk('div');
    root.id = 'cp3d';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', '3D-Ansicht des Grundrisses');
    if (touch) root.classList.add('touch');
    var canvas = mk('canvas');
    canvas.tabIndex = 0;
    root.appendChild(canvas);

    var bar = mk('div', 'cp3d-bar');
    bar.appendChild(mk('span', 'cp3d-title', '3D-Ansicht'));
    var bWalk = mk('button', null, 'Begehen'); bWalk.type = 'button';
    var bTop = mk('button', null, 'Übersicht'); bTop.type = 'button';
    var bShow = mk('button', null, '▶ Präsentation'); bShow.type = 'button';
    var bSit = mk('button', null, 'Hinsetzen'); bSit.type = 'button';
    bSit.title = 'Auf den nächsten Stuhl setzen und den Raum aus Sicht eines Gastes sehen';
    bShow.title = 'Automatische Kamerafahrt durch den Raum (Tippen oder Taste beendet)';
    var bClose = mk('button', 'cp3d-close', 'Schliessen'); bClose.type = 'button';
    var bRoom = mk('button', null, 'Raum'); bRoom.type = 'button';
    bRoom.title = 'Boden und Wände wählen';
    bRoom.setAttribute('aria-expanded', 'false');
    bar.appendChild(bWalk); bar.appendChild(bTop); bar.appendChild(bSit); bar.appendChild(bShow); bar.appendChild(bRoom); bar.appendChild(bClose);
    root.appendChild(bar);

    // Auswahl Boden / Waende
    var panel = mk('div', 'cp3d-panel');
    panel.hidden = true;
    var sel = { floor: byKey(FLOOR_STYLES, plan.room.floor).key, wall: byKey(WALL_STYLES, plan.room.wall).key };
    function swGroup(title, list, prop) {
      panel.appendChild(mk('div', 'cp3d-h', title));
      var wrap = mk('div', 'cp3d-sws'), btns = [];
      list.forEach(function (d) {
        var b = mk('button', 'cp3d-sw'); b.type = 'button';
        var dot = mk('i'); dot.style.background = d.dot;
        b.appendChild(dot); b.appendChild(mk('span', null, d.label));
        b.setAttribute('aria-pressed', sel[prop] === d.key ? 'true' : 'false');
        b.addEventListener('click', function () {
          if (sel[prop] === d.key) return;
          sel[prop] = d.key;
          btns.forEach(function (x) { x.b.setAttribute('aria-pressed', x.k === d.key ? 'true' : 'false'); });
          restyle();
        });
        btns.push({ b: b, k: d.key });
        wrap.appendChild(b);
      });
      panel.appendChild(wrap);
    }
    swGroup('Boden', FLOOR_STYLES, 'floor');
    swGroup('Wände', WALL_STYLES, 'wall');
    root.appendChild(panel);
    bRoom.addEventListener('click', function () {
      panel.hidden = !panel.hidden;
      bRoom.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true');
    });

    var hint = mk('div', 'cp3d-hint');
    var hintMain = mk('span'), hintSub = mk('small', null, 'Vereinfachte Darstellung, Masse wie im Plan.');
    hint.appendChild(hintMain); hint.appendChild(hintSub);
    root.appendChild(hint);

    var tourHint = mk('div', 'cp3d-tourhint', 'Tippen oder Taste: Präsentation beenden');
    root.appendChild(tourHint);
    var stick = mk('div', 'cp3d-stick'), knob = mk('i');
    stick.appendChild(knob);
    root.appendChild(stick);

    var renderer;
    try {
      renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
    } catch (e) {
      throw new Error('WebGL nicht verfügbar');
    }
    document.body.appendChild(root);
    var prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';

    var shadows = !touch;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, touch ? 1.5 : 2));
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = shadows;
    renderer.shadowMap.type = T.PCFSoftShadowMap;

    var world = buildScene(T, plan, shadows);
    function disposeScene(sc) {
      sc.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (o.material.map) o.material.map.dispose();
          o.material.dispose();
        }
      });
    }
    // Boden/Waende gewechselt: Raum neu aufbauen, Standort und Blick bleiben
    function restyle() {
      plan.room.floor = sel.floor; plan.room.wall = sel.wall;
      var old = world;
      world = buildScene(T, plan, shadows);
      disposeScene(old.scene);
      if (current) current.world = world;
      updateSitUi();
      if (typeof plan.onStyle === 'function') {
        try { plan.onStyle({ floor: sel.floor, wall: sel.wall }); } catch (e) {}
      }
    }
    var camera = new T.PerspectiveCamera(70, 1, 0.05, 600);
    camera.rotation.order = 'YXZ';

    var st = {
      mode: 'walk',
      pos: { x: world.W / 2, z: world.D - 0.7 },
      yaw: 0, pitch: -0.06,
      az: 0.55, pol: 0.95, dist: Math.max(world.W, world.D) * 1.05 + world.H,
      keys: {}, joy: { x: 0, y: 0 }, seated: false
    };
    // Start: Blick entlang der laengeren Raumachse
    if (world.W > world.D * 1.3) { st.pos = { x: 0.7, z: world.D / 2 }; st.yaw = -Math.PI / 2; }
    resolve(st.pos, world);

    // Hinsetzen (21.12.2026): auf einen Stuhl, Blick zum Tisch; jede Gehbewegung steht wieder auf
    function seatsOf() { return (world && world.seats) || []; }
    function nearestSeat(x, z, maxD) {
      var best = null, bd = maxD == null ? Infinity : maxD;
      seatsOf().forEach(function (s) { var d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } });
      return best;
    }
    function sitOn(s) {
      st.seated = true;
      st.pos = { x: s.x, z: s.z };
      st.yaw = s.ry; st.pitch = -0.12;
      if (st.mode !== 'walk') setMode('walk'); else updateSitUi();
    }
    function standUp() {
      if (!st.seated) return;
      st.seated = false;
      resolve(st.pos, world);
      updateSitUi();
    }
    function updateSitUi() {
      bSit.hidden = !seatsOf().length;
      bSit.textContent = st.seated ? 'Aufstehen' : 'Hinsetzen';
      bSit.setAttribute('aria-pressed', st.seated ? 'true' : 'false');
      setHint();
    }
    function setHint() {
      var m = st.mode;
      if (m === 'walk' && st.seated) {
        hintMain.textContent = touch
          ? 'Sie sitzen. Ziehen: umsehen · links unten ziehen: aufstehen und gehen'
          : 'Sie sitzen. Maus ziehen: umsehen · W A S D: aufstehen und gehen · Esc: schliessen';
      } else if (m === 'walk') {
        hintMain.textContent = touch
          ? 'Links unten ziehen: gehen · sonst ziehen: umsehen'
          : 'Maus ziehen: umsehen · W A S D oder Pfeiltasten: gehen · Esc: schliessen';
      } else {
        hintMain.textContent = touch
          ? 'Ziehen: drehen · zwei Finger: Abstand · antippen: dort hineingehen'
          : 'Maus ziehen: drehen · Mausrad: Abstand · klicken: dort hineingehen · Esc: schliessen';
      }
    }
    function setMode(m) {
      if (m === 'top') st.seated = false;
      st.mode = m;
      root.classList.toggle('walk', m === 'walk');
      bWalk.setAttribute('aria-pressed', m === 'walk' ? 'true' : 'false');
      bTop.setAttribute('aria-pressed', m === 'top' ? 'true' : 'false');
      camera.fov = m === 'walk' ? 70 : 45;
      camera.updateProjectionMatrix();
      updateSitUi();
    }
    // Hinspringen (21.12.2026): in der Übersicht auf den Boden tippen -> dort in «Begehen», auf einen Stuhl -> hinsetzen
    var ray = new T.Vector3();
    function jumpTo(cx, cy) {
      var r = canvas.getBoundingClientRect();
      ray.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1, 0.5).unproject(camera);
      ray.sub(camera.position).normalize();
      if (ray.y > -0.02) return false;
      function hit(y) { var t = (y - camera.position.y) / ray.y; return { x: camera.position.x + ray.x * t, z: camera.position.z + ray.z * t }; }
      // Stuhl getroffen? Auf Sitzhoehe und am Boden pruefen
      var sh = hit(0.45), s = nearestSeat(sh.x, sh.z, 0.3);
      var fl = hit(0), x = fl.x, z = fl.z;
      if (!s) s = nearestSeat(x, z, 0.3);
      if (s) { sitOn(s); return true; }
      if (x < 0 || z < 0 || x > world.W || z > world.D) return false;
      var p = { x: x, z: z };
      resolve(p, world);
      // auf einen Tisch o. ae. getippt: an den naechsten Stuhl daran setzen
      if (Math.hypot(p.x - x, p.z - z) > 0.05) {
        s = nearestSeat(x, z, 1.6);
        if (s) { sitOn(s); return true; }
      }
      st.seated = false;
      st.pos = p;
      // Blick zur Raummitte (in Kamerarichtung schaute man am Rand oft gegen die Wand)
      var vx = world.W / 2 - p.x, vz = world.D / 2 - p.z, h = Math.hypot(vx, vz);
      if (h < 1) { vx = ray.x; vz = ray.z; h = Math.hypot(vx, vz) || 1; }
      st.yaw = Math.atan2(-vx / h, -vz / h); st.pitch = -0.06;
      setMode('walk');
      return true;
    }
    bSit.addEventListener('click', function () {
      if (st.seated) { standUp(); canvas.focus(); return; }
      var x = st.pos.x, z = st.pos.z;
      if (st.mode !== 'walk') { x = ctr.x; z = ctr.z; }
      var s = nearestSeat(x, z);
      if (s) sitOn(s);
      canvas.focus();
    });
    // Präsentation (07.12.2026): Kamerafahrt von der Übersicht in den Raum und zurück, ohne Bedienelemente (für Videos)
    var tour = null;
    function tourStart() {
      var buehne = (plan.items || []).filter(function (i) { return i.type === 'zone' && i.zoneKind === 'stage'; })[0];
      tour = { t0: performance.now(), vorher: st.mode, az0: st.az, ziel: buehne ? { x: buehne.x * CM, z: buehne.y * CM } : null };
      st.mode = 'tour';
      root.classList.add('tour'); root.classList.remove('walk');
      camera.fov = 50; camera.updateProjectionMatrix();
      tourHint.classList.add('an');
      setTimeout(function () { tourHint.classList.remove('an'); }, 2500);
      canvas.focus();
    }
    function tourEnde() {
      if (!tour) return;
      var m = tour.vorher; tour = null;
      root.classList.remove('tour');
      setMode(m);
    }
    bShow.addEventListener('click', tourStart);
    bWalk.addEventListener('click', function () { setMode('walk'); canvas.focus(); });
    bTop.addEventListener('click', function () { setMode('top'); canvas.focus(); });

    function resize() {
      var w = window.innerWidth, h = window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    }

    // Zeiger: umsehen / drehen / Joystick / Zoom mit zwei Fingern
    var ptrs = {}, pinch = 0;
    function ptrCount() { return Object.keys(ptrs).length; }
    function lookPtrs() { return Object.keys(ptrs).map(function (k) { return ptrs[k]; }).filter(function (p) { return p.role === 'look'; }); }
    function onDown(e) {
      canvas.focus();
      if (tour) { e.preventDefault(); tourEnde(); return; }
      var role = 'look';
      if (touch && st.mode === 'walk' && e.clientX < window.innerWidth * 0.42 && e.clientY > window.innerHeight * 0.45) {
        var hasMove = Object.keys(ptrs).some(function (k) { return ptrs[k].role === 'move'; });
        if (!hasMove) role = 'move';
      }
      ptrs[e.pointerId] = { role: role, x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, t0: performance.now() };
      if (ptrCount() > 1) Object.keys(ptrs).forEach(function (k) { ptrs[k].multi = true; });
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      canvas.classList.add('drag');
      var lp = lookPtrs();
      pinch = lp.length === 2 ? Math.hypot(lp[0].x - lp[1].x, lp[0].y - lp[1].y) : 0;
      e.preventDefault();
    }
    function onMove(e) {
      var p = ptrs[e.pointerId];
      if (!p) return;
      var dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (p.role === 'move') {
        var jx = (p.x - p.ox) / 55, jy = (p.y - p.oy) / 55, l = Math.hypot(jx, jy);
        if (l > 1) { jx /= l; jy /= l; }
        st.joy.x = jx; st.joy.y = jy;
        knob.style.transform = 'translate(' + (jx * 32) + 'px,' + (jy * 32) + 'px)';
        return;
      }
      var lp = lookPtrs();
      if (lp.length === 2 && st.mode === 'top') {
        var d = Math.hypot(lp[0].x - lp[1].x, lp[0].y - lp[1].y);
        if (pinch > 0 && d > 0) st.dist *= pinch / d;
        pinch = d;
        return;
      }
      if (st.mode === 'walk') {
        st.yaw += dx * 0.0042;
        st.pitch = Math.max(-1.2, Math.min(1.2, st.pitch + dy * 0.0042));
      } else {
        st.az -= dx * 0.005;
        st.pol = Math.max(0.12, Math.min(1.5, st.pol - dy * 0.005));
      }
    }
    function onUp(e) {
      var p = ptrs[e.pointerId];
      if (!p) return;
      if (p.role === 'move') { st.joy.x = st.joy.y = 0; knob.style.transform = ''; }
      var tap = e.type === 'pointerup' && st.mode === 'top' && p.role === 'look' && !p.multi && ptrCount() === 1 &&
        Math.hypot(e.clientX - p.ox, e.clientY - p.oy) < 7 && performance.now() - p.t0 < 500;
      delete ptrs[e.pointerId];
      if (tap) jumpTo(e.clientX, e.clientY);
      pinch = 0;
      if (!ptrCount()) canvas.classList.remove('drag');
    }
    function onWheel(e) {
      e.preventDefault();
      if (st.mode === 'top') st.dist *= Math.exp(e.deltaY * 0.0012);
    }
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    // Tasten: in der Fangphase, damit der Planer darunter nichts verschiebt oder loescht
    var MOVE_KEYS = { w: 1, a: 1, s: 1, d: 1, arrowup: 1, arrowdown: 1, arrowleft: 1, arrowright: 1, shift: 1 };
    function onKeyDown(e) {
      var k = (e.key || '').toLowerCase();
      if (tour) { e.preventDefault(); e.stopImmediatePropagation(); tourEnde(); return; }
      if (k === 'escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
      if (k === 'tab') return;
      if ((k === 'enter' || k === ' ') && e.target && e.target.tagName === 'BUTTON') { e.stopImmediatePropagation(); return; }
      e.stopImmediatePropagation();
      if (MOVE_KEYS[k]) { st.keys[k] = 1; e.preventDefault(); }
    }
    function onKeyUp(e) {
      var k = (e.key || '').toLowerCase();
      e.stopImmediatePropagation();
      delete st.keys[k];
    }
    function onBlur() { st.keys = {}; }
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', resize);

    var raf = 0, last = 0, closed = false;
    var ctr = new T.Vector3(world.W / 2, Math.min(1.0, world.H / 3), world.D / 2);
    function frame(now) {
      if (closed) return;
      raf = requestAnimationFrame(frame);
      var dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;

      if (st.mode === 'tour' && tour) {
        var T_LOOP = 36, tt = (now - tour.t0) / 1000;
        var k = 0.5 - 0.5 * Math.cos(2 * Math.PI * tt / T_LOOP);         // 0 = Übersicht, 1 = im Raum
        var az = tour.az0 + 2 * Math.PI * 0.75 * tt / T_LOOP;
        var bigT = Math.max(world.W, world.D), dO = bigT * 0.95 + world.H, pO = 0.85;
        var rI = 0.36 * Math.min(world.W, world.D), yI = Math.min(1.75, world.H - 0.3);
        var ox = ctr.x + dO * Math.sin(pO) * Math.sin(az), oy = ctr.y + dO * Math.cos(pO), oz = ctr.z + dO * Math.sin(pO) * Math.cos(az);
        var ix = ctr.x + rI * Math.sin(az), iz = ctr.z + rI * Math.cos(az);
        if (tour.ziel) {   // mit Bühne: Bogen vor der Bühne, Blick immer auf sie
          var vx = ctr.x - tour.ziel.x, vz = ctr.z - tour.ziel.z, R = Math.hypot(vx, vz) * 1.7 + 1;
          var phi = Math.atan2(vx, vz) + 0.75 * Math.sin(2 * Math.PI * tt / T_LOOP * 1.5);
          ix = Math.max(0.8, Math.min(world.W - 0.8, tour.ziel.x + R * Math.sin(phi)));
          iz = Math.max(0.8, Math.min(world.D - 0.8, tour.ziel.z + R * Math.cos(phi)));
        }
        camera.position.set(ox + (ix - ox) * k, oy + (yI - oy) * k, oz + (iz - oz) * k);
        var zx = tour.ziel ? tour.ziel.x : ctr.x, zy = tour.ziel ? 1.5 : 0.9, zz = tour.ziel ? tour.ziel.z : ctr.z;
        camera.lookAt(ctr.x + (zx - ctr.x) * k, ctr.y + (zy - ctr.y) * k, ctr.z + (zz - ctr.z) * k);
        renderer.render(world.scene, camera);
        return;
      }
      if (st.mode === 'walk') {
        var K = st.keys;
        var turn = (K.arrowleft ? 1 : 0) - (K.arrowright ? 1 : 0);
        st.yaw += turn * 1.9 * dt;
        var f = (K.w || K.arrowup ? 1 : 0) - (K.s || K.arrowdown ? 1 : 0) - st.joy.y;
        var r = (K.d ? 1 : 0) - (K.a ? 1 : 0) + st.joy.x;
        if ((f || r) && st.seated) standUp();
        if (f || r) {
          var l = Math.hypot(f, r); if (l > 1) { f /= l; r /= l; }
          var sp = (K.shift ? 3.4 : 1.7) * dt;
          var sy = Math.sin(st.yaw), cy = Math.cos(st.yaw);
          st.pos.x += (-sy * f + cy * r) * sp;
          st.pos.z += (-cy * f - sy * r) * sp;
          resolve(st.pos, world);
        }
        camera.position.set(st.pos.x, Math.min(st.seated ? EYE_SIT : EYE, world.H - 0.15), st.pos.z);
        camera.rotation.set(st.pitch, st.yaw, 0);
      } else {
        var big = Math.max(world.W, world.D);
        st.dist = Math.max(2.5, Math.min(big * 3 + 10, st.dist));
        var sp2 = Math.sin(st.pol);
        camera.position.set(
          ctr.x + st.dist * sp2 * Math.sin(st.az),
          ctr.y + st.dist * Math.cos(st.pol),
          ctr.z + st.dist * sp2 * Math.cos(st.az)
        );
        camera.lookAt(ctr);
      }
      renderer.render(world.scene, camera);
    }

    function close() {
      if (closed) return;
      closed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', resize);
      disposeScene(world.scene);
      renderer.dispose();
      try { renderer.forceContextLoss(); } catch (e) {}
      if (root.parentNode) root.parentNode.removeChild(root);
      document.documentElement.style.overflow = prevOverflow;
      current = null;
      if (returnFocus && returnFocus.focus) returnFocus.focus();
    }
    bClose.addEventListener('click', close);

    current = { close: close, state: st, world: world, renderer: renderer };
    setMode('walk');
    resize();
    canvas.focus();
    raf = requestAnimationFrame(frame);
    return current;
  }

  window.CES_PLANER_3D = {
    open: open,
    close: function () { if (current) current.close(); },
    _current: function () { return current; },
    _seatsLocal: seatsLocal,
    _styles: { floor: FLOOR_STYLES, wall: WALL_STYLES },
    _resolve: resolve
  };
})();

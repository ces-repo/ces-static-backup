/**
 * CES Grundriss-Planer — 3D-Ansicht (v1.1, 01.12.2026)
 *
 * Wird erst beim Klick auf «In 3D ansehen» geladen (zusammen mit three.js r128).
 * Baut aus dem Planer-Zustand (alles in cm) einen begehbaren Raum.
 * Plan-Koordinaten: x -> Welt X, y -> Welt Z, Hoehe -> Welt Y. Einheit in der Szene: Meter.
 * Drehung: SVG rotate(a) entspricht rotation.y = -a.
 *
 * v1.1: Tueren und Fenster (Zonen `door`/`window` mit `wall` top|bottom|left|right),
 *       Tischtuecher mit Faltenwurf, Gedecke, Stuhlformen je Stuhltyp, Holzmaserung.
 *
 * Aufruf: window.CES_PLANER_3D.open({ room:{w,h,z}, chairKey, items:[...] }, returnFocusEl)
 * Jedes Tisch-Item kann `docked` (lokale Seiten ohne Stuehle) und `bank` (Baenke statt Stuehle) tragen.
 */
(function () {
  'use strict';

  var CM = 0.01;
  var EYE = 1.65;          // Augenhoehe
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
    '@media (max-width:520px){#cp3d .cp3d-title{display:none}#cp3d .cp3d-bar{justify-content:space-between}}';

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
  function parquetTexture(T) {
    var c = document.createElement('canvas');
    c.width = c.height = 512;
    var g = c.getContext('2d'), rnd = rng(11);
    var tones = ['#c9a57a', '#c29c70', '#cfad84', '#bd966a', '#c6a176'];
    var rows = 8, rh = 512 / rows, n = 0;
    for (var r = 0; r < rows; r++) {
      var off = (r % 2) ? 128 : 0;
      for (var x = -256 + off; x < 512; x += 256) {
        g.fillStyle = tones[(n++ * 7 + r * 3) % tones.length];
        g.fillRect(x, r * rh, 256, rh);
        g.strokeStyle = 'rgba(90,60,30,.10)';
        g.lineWidth = 1;
        for (var k = 0; k < 5; k++) {
          var yy = r * rh + 6 + rnd() * (rh - 12);
          g.beginPath(); g.moveTo(x, yy); g.lineTo(x + 256, yy + (rnd() - .5) * 5); g.stroke();
        }
        g.strokeStyle = 'rgba(90,60,30,.30)';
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
      wall: std(0xf3efe8, 0.95),
      ceil: new T.MeshBasicMaterial({ color: 0xf7f5f1 }),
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
    var ft = parquetTexture(T);
    ft.repeat.set(W / 2, D / 2);
    var floor = new T.Mesh(new T.PlaneGeometry(W, D), new T.MeshStandardMaterial({ map: ft, roughness: 0.7 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(W / 2, 0, D / 2);
    floor.receiveShadow = shadows;
    scene.add(floor);

    var ceil = new T.Mesh(new T.PlaneGeometry(W, D), M.ceil);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(W / 2, H, D / 2);
    scene.add(ceil);

    // ── Waende mit Tueren und Fenstern ─────────────────────────────────
    var WALLS = {
      top:    { len: W, pos: [0, 0, 0], ry: 0,            u: function (it) { return it.x * CM; } },
      bottom: { len: W, pos: [W, 0, D], ry: Math.PI,      u: function (it) { return W - it.x * CM; } },
      left:   { len: D, pos: [0, 0, D], ry: Math.PI / 2,  u: function (it) { return D - it.y * CM; } },
      right:  { len: D, pos: [W, 0, 0], ry: -Math.PI / 2, u: function (it) { return it.y * CM; } }
    };
    var doorH = Math.min(DOOR_H, H - 0.12);
    var winTop = Math.min(WIN_TOP, H - 0.15), winSill = Math.min(WIN_SILL, winTop - 0.5);
    var openCount = { door: 0, window: 0 };

    Object.keys(WALLS).forEach(function (name) {
      var wl = WALLS[name], ops = [];
      (plan.items || []).forEach(function (it) {
        if (it.type !== 'zone' || (it.zoneKind !== 'door' && it.zoneKind !== 'window') || it.wall !== name) return;
        var c = wl.u(it), hw = Math.min(it.w * CM, wl.len - 0.1) / 2;
        var u0 = Math.max(0.04, c - hw), u1 = Math.min(wl.len - 0.04, c + hw);
        if (u1 - u0 < 0.3) return;
        ops.push({ kind: it.zoneKind, u0: u0, u1: u1 });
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
        if (o.kind !== 'door') return;
        sh.lineTo(o.u0, 0); sh.lineTo(o.u0, doorH); sh.lineTo(o.u1, doorH); sh.lineTo(o.u1, 0);
      });
      sh.lineTo(wl.len, 0); sh.lineTo(wl.len, H); sh.lineTo(0, H); sh.closePath();
      clean.forEach(function (o) {
        if (o.kind !== 'window') return;
        var hp = new T.Path();
        hp.moveTo(o.u0, winSill); hp.lineTo(o.u1, winSill); hp.lineTo(o.u1, winTop); hp.lineTo(o.u0, winTop); hp.closePath();
        sh.holes.push(hp);
      });
      var wm = new T.Mesh(new T.ShapeGeometry(sh), M.wall);
      wm.receiveShadow = shadows;
      g.add(wm);

      // Sockelleiste zwischen den Tueren
      var from = 0;
      function skirt(a, b) {
        if (b - a < 0.05) return;
        var m = new T.Mesh(new T.PlaneGeometry(b - a, 0.08), M.skirting);
        m.position.set((a + b) / 2, 0.04, 0.004);
        g.add(m);
      }
      clean.forEach(function (o) { if (o.kind === 'door') { skirt(from, o.u0); from = o.u1; } });
      skirt(from, wl.len);

      clean.forEach(function (o) {
        var w = o.u1 - o.u0, cx = (o.u0 + o.u1) / 2, m;
        openCount[o.kind]++;
        if (o.kind === 'door') {
          m = box(g, 0.06, doorH, 0.14, M.frame, o.u0 + 0.03, doorH / 2, 0); m.castShadow = false;
          m = box(g, 0.06, doorH, 0.14, M.frame, o.u1 - 0.03, doorH / 2, 0); m.castShadow = false;
          m = box(g, w, 0.06, 0.14, M.frame, cx, doorH - 0.03, 0); m.castShadow = false;
          var leaves = w > 1.4 ? 2 : 1, lw = (w - 0.12) / leaves, lh = doorH - 0.07;
          for (var i = 0; i < leaves; i++) {
            var lx = o.u0 + 0.06 + lw * (i + 0.5);
            m = box(g, lw - 0.008, lh, 0.04, M.door, lx, lh / 2 + 0.005, -0.035); m.castShadow = false;
            m = box(g, lw - 0.22, lh * 0.36, 0.008, M.doorPanel, lx, lh * 0.27, -0.013); m.castShadow = false;
            m = box(g, lw - 0.22, lh * 0.40, 0.008, M.doorPanel, lx, lh * 0.73, -0.013); m.castShadow = false;
            var hx = leaves === 2 ? (i === 0 ? lx + lw / 2 - 0.08 : lx - lw / 2 + 0.08) : lx + lw / 2 - 0.08;
            m = box(g, 0.13, 0.022, 0.022, M.handle, hx - (leaves === 2 && i === 1 ? -0.04 : 0.04), 1.05, 0.03); m.castShadow = false;
            m = box(g, 0.022, 0.022, 0.05, M.handle, hx, 1.05, 0.005); m.castShadow = false;
          }
        } else {
          var wh = winTop - winSill, cy = (winTop + winSill) / 2;
          m = box(g, 0.05, wh, 0.12, M.frame, o.u0 + 0.025, cy, -0.01); m.castShadow = false;
          m = box(g, 0.05, wh, 0.12, M.frame, o.u1 - 0.025, cy, -0.01); m.castShadow = false;
          m = box(g, w, 0.05, 0.12, M.frame, cx, winTop - 0.025, -0.01); m.castShadow = false;
          m = box(g, w, 0.05, 0.12, M.frame, cx, winSill + 0.025, -0.01); m.castShadow = false;
          var panes = Math.max(1, Math.round(w / 0.9));
          for (var p = 1; p < panes; p++) {
            m = box(g, 0.04, wh - 0.1, 0.06, M.frame, o.u0 + w * p / panes, cy, -0.02); m.castShadow = false;
          }
          m = box(g, w + 0.10, 0.03, 0.20, M.frame, cx, winSill - 0.015, 0.06); m.castShadow = false;
          var gl = new T.Mesh(new T.PlaneGeometry(w - 0.08, wh - 0.08), M.glass);
          gl.position.set(cx, cy, -0.03);
          g.add(gl);
        }
      });
    });

    // ── Licht ──────────────────────────────────────────────────────────
    scene.add(new T.HemisphereLight(0xffffff, 0xcbb89c, 0.8));
    var big = Math.max(W, D);
    var sun = new T.DirectionalLight(0xfff4e2, 0.6);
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
          var dm = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshStandardMaterial({ map: dt, roughness: 0.3 }));
          dm.rotation.x = -Math.PI / 2;
          dm.position.y = 0.006;
          dm.receiveShadow = shadows;
          g.add(dm);
        } else if (it.zoneKind === 'buffet') {
          clothTable(g, 'r' + it.w + 'x' + it.h, function () { return loopRect(w, h); }, TABLE_H);
          box(g, Math.max(0.2, w - 0.3), 0.006, Math.max(0.15, h * 0.42), M.runner, 0, TABLE_H + 0.006, 0);
          obstacles.push({ x: it.x * CM, z: it.y * CM, hw: w / 2, hd: h / 2, rot: it.rot || 0 });
        } else { // Buehne
          box(g, w, 0.38, h, M.stage, 0, 0.19, 0);
          box(g, w + 0.02, 0.03, h + 0.02, M.stageTop, 0, 0.395, 0);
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

    return { scene: scene, W: W, D: D, H: H, obstacles: obstacles, chairs: seats.length, openings: openCount };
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
    var bClose = mk('button', 'cp3d-close', 'Schliessen'); bClose.type = 'button';
    bar.appendChild(bWalk); bar.appendChild(bTop); bar.appendChild(bClose);
    root.appendChild(bar);

    var hint = mk('div', 'cp3d-hint');
    var hintMain = mk('span'), hintSub = mk('small', null, 'Vereinfachte Darstellung, Masse wie im Plan.');
    hint.appendChild(hintMain); hint.appendChild(hintSub);
    root.appendChild(hint);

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
    renderer.shadowMap.enabled = shadows;
    renderer.shadowMap.type = T.PCFSoftShadowMap;

    var world = buildScene(T, plan, shadows);
    var camera = new T.PerspectiveCamera(70, 1, 0.05, 600);
    camera.rotation.order = 'YXZ';

    var st = {
      mode: 'walk',
      pos: { x: world.W / 2, z: world.D - 0.7 },
      yaw: 0, pitch: -0.06,
      az: 0.55, pol: 0.95, dist: Math.max(world.W, world.D) * 1.05 + world.H,
      keys: {}, joy: { x: 0, y: 0 }
    };
    // Start: Blick entlang der laengeren Raumachse
    if (world.W > world.D * 1.3) { st.pos = { x: 0.7, z: world.D / 2 }; st.yaw = -Math.PI / 2; }
    resolve(st.pos, world);

    function setMode(m) {
      st.mode = m;
      root.classList.toggle('walk', m === 'walk');
      bWalk.setAttribute('aria-pressed', m === 'walk' ? 'true' : 'false');
      bTop.setAttribute('aria-pressed', m === 'top' ? 'true' : 'false');
      camera.fov = m === 'walk' ? 70 : 45;
      camera.updateProjectionMatrix();
      if (m === 'walk') {
        hintMain.textContent = touch
          ? 'Links unten ziehen: gehen · sonst ziehen: umsehen'
          : 'Maus ziehen: umsehen · W A S D oder Pfeiltasten: gehen · Esc: schliessen';
      } else {
        hintMain.textContent = touch
          ? 'Ziehen: drehen · zwei Finger: Abstand'
          : 'Maus ziehen: drehen · Mausrad: Abstand · Esc: schliessen';
      }
    }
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
      var role = 'look';
      if (touch && st.mode === 'walk' && e.clientX < window.innerWidth * 0.42 && e.clientY > window.innerHeight * 0.45) {
        var hasMove = Object.keys(ptrs).some(function (k) { return ptrs[k].role === 'move'; });
        if (!hasMove) role = 'move';
      }
      ptrs[e.pointerId] = { role: role, x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY };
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
      delete ptrs[e.pointerId];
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

      if (st.mode === 'walk') {
        var K = st.keys;
        var turn = (K.arrowleft ? 1 : 0) - (K.arrowright ? 1 : 0);
        st.yaw += turn * 1.9 * dt;
        var f = (K.w || K.arrowup ? 1 : 0) - (K.s || K.arrowdown ? 1 : 0) - st.joy.y;
        var r = (K.d ? 1 : 0) - (K.a ? 1 : 0) + st.joy.x;
        if (f || r) {
          var l = Math.hypot(f, r); if (l > 1) { f /= l; r /= l; }
          var sp = (K.shift ? 3.4 : 1.7) * dt;
          var sy = Math.sin(st.yaw), cy = Math.cos(st.yaw);
          st.pos.x += (-sy * f + cy * r) * sp;
          st.pos.z += (-cy * f - sy * r) * sp;
          resolve(st.pos, world);
        }
        camera.position.set(st.pos.x, Math.min(EYE, world.H - 0.15), st.pos.z);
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
      world.scene.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (o.material.map) o.material.map.dispose();
          o.material.dispose();
        }
      });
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
    _resolve: resolve
  };
})();

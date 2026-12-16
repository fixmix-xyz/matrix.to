/*
Copyright 2026 Zymi

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

// The locked room page's scene, direction ① "frosted glass" (item 348; prototype in
// _shared-docs/item-348-share-h5/prototype-private/). A lively group chat behind frosted glass: a finger (or the
// mouse) wipes the glass clear for a moment, then it fogs up again. The chat is invented and holds no words:
// coloured bubbles with grey bars, stickers and Zymi's emoji, the same for every locked, missing or other-server
// room, so the page says nothing about which one this is.
// Also here: the title's words turn into an emoji under a finger or the mouse (the zymi.app headline), sound on by
// default (unlocked by the first gesture, as in design G), vibration after a gesture, tilt parallax, and a still
// frame for reduced motion. Canvas 2D only; images and sounds are this origin's own (script-src/img-src 'self').
(function () {
  "use strict";
  const clamp = (v, a = -1, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  // A fixed seed: the still frame and screenshots are the same every time.
  let seed = 348;
  const R = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const rnd = (a, b) => a + R() * (b - a);
  const pick = arr => arr[(R() * arr.length) | 0];
  const EMOJI = ["laugh", "party", "love", "coffee", "smile", "music", "heart", "sparkles", "plane", "gift", "think", "leaf"];
  const IMG = {};
  const img = name => { if (!IMG[name]) { IMG[name] = new Image(); IMG[name].src = `/share/emoji/${name}.webp`; } return IMG[name]; };
  const ready = i => i.complete && i.naturalWidth > 0;

  /* ---------------------------------------------------------------- sound: on by default, first gesture unlocks */
  const Sfx = {
    ctx: null, master: null, buf: {}, on: false, wanted: true, unlocked: false, lp: null, amb: null, squeak: null,
    enable() {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC || !window.G_SFX) return false;
      if (!this.ctx) {
        const c = this.ctx = new AC(); this.master = c.createGain(); this.master.gain.value = 0; this.master.connect(c.destination);
        this.lp = c.createBiquadFilter(); this.lp.type = "lowpass"; this.lp.frequency.value = 650; this.lp.connect(this.master);
        this.ready = Promise.all(["ambience", "pop", "open"].map(k => new Promise(res => {
          const b64 = window.G_SFX[k]; if (!b64) return res();
          const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
          c.decodeAudioData(u8.buffer, b => { this.buf[k] = b; res(); }, () => res());
        })));
      }
      this.ctx.resume(); this.on = true;
      this.master.gain.cancelScheduledValues(this.ctx.currentTime); this.master.gain.setTargetAtTime(0.9, this.ctx.currentTime, 0.2);
      return true;
    },
    disable() { if (!this.ctx) return; this.on = false; this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08); this.stopAmbient(); },
    // muffled chatter behind the glass, and the squeak of a finger on it (filtered noise)
    ambient() {
      if (!this.on || this.amb) return;
      this.ready.then(() => {
        if (!this.on || this.amb || !this.buf.ambience) return;
        const c = this.ctx, s = c.createBufferSource(); s.buffer = this.buf.ambience; s.loop = true;
        const g = c.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(0.5, c.currentTime, 0.6); s.connect(g); g.connect(this.lp); s.start();
        const n = c.createBuffer(1, c.sampleRate, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const ns = c.createBufferSource(); ns.buffer = n; ns.loop = true; const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 2900; bp.Q.value = 5;
        const sg = c.createGain(); sg.gain.value = 0; ns.connect(sg); sg.connect(bp); bp.connect(this.master); ns.start();
        this.amb = [s, ns]; this.squeak = sg;
      });
    },
    stopAmbient() { if (this.amb) this.amb.forEach(n => { try { n.stop(); } catch (e) {} }); this.amb = null; this.squeak = null; },
    play(name, { rate = 1, gain = 0.5, muffled = false } = {}) {
      if (!this.on || !this.buf[name]) return;
      const c = this.ctx, s = c.createBufferSource(); s.buffer = this.buf[name]; s.playbackRate.value = rate;
      const g = c.createGain(); g.gain.value = gain; s.connect(g); g.connect(muffled ? this.lp : this.master); s.start();
    },
    clarity(k) { if (this.lp) this.lp.frequency.setTargetAtTime(650 + k * 2600, this.ctx.currentTime, 0.1); },
    scrape(v) { if (this.squeak) this.squeak.gain.setTargetAtTime(v, this.ctx.currentTime, 0.04); },
  };

  /* ---------------------------------------------------------------- haptics and tilt */
  let gestured = false, S = null;
  const Buzz = { log: [], go(p) { if (!gestured || !S || S.reduced) return; this.log.push(p); if (typeof navigator.vibrate === "function") { try { navigator.vibrate(p); } catch (e) {} } } };
  const tilt = { x: 0, y: 0, tx: 0, ty: 0, base: null, gyro: false };
  addEventListener("deviceorientation", e => {
    if (e.gamma == null || e.beta == null) return;
    if (tilt.base == null) tilt.base = e.beta;
    tilt.gyro = true; tilt.tx = clamp(e.gamma / 28); tilt.ty = clamp((e.beta - tilt.base) / 28);
  });
  addEventListener("pointermove", e => { if (e.pointerType === "mouse" && !tilt.gyro) { tilt.tx = (e.clientX / innerWidth - 0.5) * 2; tilt.ty = (e.clientY / innerHeight - 0.5) * 2; } }, { passive: true });

  const UNLOCK = ["pointerdown", "touchend", "click", "keydown"];
  function unlock(e) {
    gestured = true;
    if (!Sfx.wanted || !S) return;
    if (e.target && e.target.closest && e.target.closest('[data-e="sound"]')) return; // the switch handles itself
    if (!Sfx.enable()) return;
    Sfx.ambient();
    Sfx.ctx.resume().then(() => { if (Sfx.ctx.state === "running") { Sfx.unlocked = true; UNLOCK.forEach(t => removeEventListener(t, unlock, true)); } });
  }
  UNLOCK.forEach(t => addEventListener(t, unlock, true));
  addEventListener("pointerdown", () => { gestured = true; }, true);

  /* ---------------------------------------------------------------- the title: a word turns into an emoji */
  function bindTitle(s, h1) {
    const words = [...h1.querySelectorAll(".w")].map((el, idx) => ({ el, idx, on: false, timer: 0 }));
    let pressed = false, lastHit = null;
    const set = (w, on) => {
      if (w.on === on) return; w.on = on; w.el.classList.toggle("on", on);
      if (on) { Sfx.play("pop", { rate: 0.9 + w.idx * 0.07, gain: 0.35 }); Buzz.go(6); }
    };
    const hit = (x, y) => {
      let found = null;
      for (const w of words) { const r = w.el.getBoundingClientRect(); if (x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 2 && y <= r.bottom + 2) { found = w; break; } }
      if (found) { set(found, true); clearTimeout(found.timer); found.timer = setTimeout(() => { if (!(pressed && found === lastHit)) set(found, false); }, 700); }
      lastHit = found;
    };
    const down = e => { pressed = true; hit(e.clientX, e.clientY); };
    const move = e => { if (e.pointerType === "mouse" || pressed) hit(e.clientX, e.clientY); };
    const up = () => { if (!pressed) return; pressed = false; const w = lastHit; if (w) { clearTimeout(w.timer); w.timer = setTimeout(() => set(w, false), 650); } };
    h1.addEventListener("pointerdown", down); addEventListener("pointermove", move, { passive: true }); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    // Once, a while after the entrance: show that the words can be touched.
    let tease = 0;
    if (!s.reduced) tease = setTimeout(() => { const w = words.find(x => x.el.dataset.tease === "1"); if (w && !w.on) { set(w, true); w.timer = setTimeout(() => { if (!(pressed && lastHit === w)) set(w, false); }, 1100); } }, 3400);
    s.cleanups.push(() => { clearTimeout(tease); words.forEach(w => clearTimeout(w.timer)); removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); });
    s.words = words;
  }

  /* ---------------------------------------------------------------- the scene */
  const COLOURS = ["#cfe6b4", "#f6dc8e", "#f5b3a3", "#d8cbf5", "#b9def2", "#f3ece0"];
  function off(w, h) { const c = document.createElement("canvas"); c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0); return { c, g: c.getContext("2d") }; }
  function rr(g, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  const springK = u => u <= 0 ? 0 : u >= 1 ? 1 : 1 - Math.exp(-6 * u) * Math.cos(9 * u);

  function makeBubble(s, y) {
    const r = R(), side = R() < 0.62 ? "l" : "r";
    let b;
    if (r < 0.14) b = { kind: "sticker", w: 64, h: 64 };
    else if (r < 0.26) b = { kind: "photo", w: s.colW * rnd(0.5, 0.62), h: rnd(96, 124) };
    else { const two = R() < 0.45; b = { kind: "text", w: s.colW * rnd(0.38, 0.7), h: two ? 62 : 42, lines: two ? [rnd(0.6, 0.9), rnd(0.3, 0.7)] : [rnd(0.5, 0.85)] }; }
    return Object.assign(b, { side, y, color: pick(COLOURS), av: pick(COLOURS), avE: pick(["smile", "laugh", "love", "think", "party"]), emo: pick(EMOJI), pop: -1,
      react: R() < 0.22 ? pick(["heart", "laugh", "party"]) : null, count: 2 + ((R() * 7) | 0) });
  }
  function seedChat(s) {
    seed = 348; s.bubbles = []; let y = 76, i = 0;
    while (y < s.H + 300) { const b = makeBubble(s, y); b.pop = s.reduced ? -10 : 0.25 + i * 0.07; s.bubbles.push(b); y += b.h + (b.react ? 26 : 12); i++; }
  }
  function layout(s) {
    const dpr = Math.min(2, devicePixelRatio || 1) * 0.75; // the glass blurs it anyway
    s.dpr = dpr; s.W = innerWidth; s.H = innerHeight; const W = Math.round(s.W * dpr), H = Math.round(s.H * dpr);
    s.canvas.width = W; s.canvas.height = H;
    s.sharp = off(W, H); s.tmp = off(W, H); s.s1 = off(W / 4, H / 4); s.s2 = off(W / 12, H / 12); s.mask = off(s.W / 4, s.H / 4);
    const desk = s.W >= 900; s.cx = desk ? s.W * 0.69 : s.W / 2;
    s.colW = Math.min(desk ? 420 : s.W * 0.86, 420); s.colX = s.cx - s.colW / 2;
    const grain = off(160, 160), gd = grain.g.createImageData(160, 160);
    for (let i = 0; i < gd.data.length; i += 4) { const v = Math.random() * 255; gd.data[i] = gd.data[i + 1] = gd.data[i + 2] = v; gd.data[i + 3] = 16; }
    grain.g.putImageData(gd, 0, 0); s.grain = grain;
    s.fy = desk ? s.H * 0.5 : Math.max(140, s.H * 0.26);
    if (!s.bubbles) seedChat(s);
  }
  function drawChat(s, t) {
    const g = s.sharp.g, d = s.dpr; g.setTransform(d, 0, 0, d, 0, 0);
    const bg = g.createLinearGradient(0, 0, 0, s.H); bg.addColorStop(0, "#22302a"); bg.addColorStop(1, "#171b19"); g.fillStyle = bg; g.fillRect(0, 0, s.W, s.H);
    [["rgba(246,215,122,.35)", 0.2, 0.9], ["rgba(201,182,242,.32)", 0.75, 1.3], ["rgba(242,154,134,.28)", 0.5, 0.7]].forEach(([c, fy, sp], i) => {
      const x = s.cx + Math.sin(t * 0.25 * sp + i * 2) * s.colW * 0.6, y = s.H * (0.25 + 0.4 * fy) + Math.cos(t * 0.2 * sp + i) * 60;
      const rg = g.createRadialGradient(x, y, 0, x, y, 260); rg.addColorStop(0, c); rg.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = rg; g.fillRect(0, 0, s.W, s.H);
    });
    const px = tilt.x * 16, py = tilt.y * 12;
    for (const b of s.bubbles) {
      const sy = b.y - s.offY + py; if (sy > s.H + 40 || sy + b.h < -60) continue;
      if (b.pop < 0) b.pop = t; const k = s.reduced ? 1 : springK((t - b.pop) / 0.7); if (k <= 0) continue;
      const left = b.side === "l", bx = (left ? s.colX + 44 : s.colX + s.colW - b.w) + px;
      g.save(); const ox = left ? bx : bx + b.w, oy = sy + b.h; g.translate(ox, oy); g.scale(k, k); g.translate(-ox, -oy); g.globalAlpha = Math.min(1, k * 1.4);
      if (left) { g.fillStyle = b.av; g.beginPath(); g.arc(s.colX + 16 + px, sy + b.h - 16, 16, 0, 7); g.fill(); const a = img(b.avE); if (ready(a)) g.drawImage(a, s.colX + 4 + px, sy + b.h - 28, 24, 24); }
      const e = img(b.emo);
      if (b.kind === "sticker") { if (ready(e)) g.drawImage(e, bx, sy, 64, 64); }
      else if (b.kind === "photo") {
        const pg = g.createLinearGradient(bx, sy, bx + b.w, sy + b.h); pg.addColorStop(0, b.color); pg.addColorStop(1, b.av); g.fillStyle = pg; rr(g, bx, sy, b.w, b.h, 18); g.fill();
        if (ready(e)) g.drawImage(e, bx + b.w / 2 - 24, sy + b.h / 2 - 24, 48, 48);
      } else {
        g.fillStyle = b.color; rr(g, bx, sy, b.w, b.h, 20); g.fill();
        g.fillStyle = "rgba(30,30,28,.22)"; b.lines.forEach((lw, i) => { rr(g, bx + 14, sy + 14 + i * 20, (b.w - 28) * lw, 10, 5); g.fill(); });
      }
      if (b.react) {
        g.fillStyle = "#2a2f2c"; rr(g, bx + (left ? 10 : b.w - 54), sy + b.h - 6, 44, 24, 12); g.fill(); const re = img(b.react); if (ready(re)) g.drawImage(re, bx + (left ? 14 : b.w - 50), sy + b.h - 4, 20, 20);
        g.fillStyle = "rgba(243,236,224,.8)"; g.font = "600 12px -apple-system, sans-serif"; g.fillText(String(b.count), bx + (left ? 37 : b.w - 27), sy + b.h + 11);
      }
      g.restore();
    }
  }
  function wipe(s, x, y, R0, auto) {
    const m = s.mask.g, last = s.last, steps = last ? Math.max(1, Math.ceil(Math.hypot(x - last.x, y - last.y) / (R0 / 3))) : 1;
    for (let i = 1; i <= steps; i++) {
      const px = last ? lerp(last.x, x, i / steps) : x, py = last ? lerp(last.y, y, i / steps) : y;
      const gr = m.createRadialGradient(px / 4, py / 4, 0, px / 4, py / 4, R0 / 4); gr.addColorStop(0, "rgba(0,0,0,1)"); gr.addColorStop(0.55, "rgba(0,0,0,.9)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      m.fillStyle = gr; m.beginPath(); m.arc(px / 4, py / 4, R0 / 4, 0, 7); m.fill();
    }
    const dist = last ? Math.hypot(x - last.x, y - last.y) : 0; s.act += dist;
    if (!auto) { s.wiped += dist; s.dist += dist; if (s.dist > 55) { s.dist = 0; Buzz.go(3); } Sfx.scrape(Math.min(0.05, dist / 900)); if (s.hint) s.hint.classList.add("gone"); }
    if (R() < 0.12 && s.drops.length < 40) s.drops.push({ x: x + rnd(-R0, R0) * 0.8, y: y + R0 * 0.7, r: rnd(1.6, 3.6), vy: rnd(6, 18), life: 0 });
    s.last = { x, y }; s.wakeUntil = performance.now() + 2600;
    if (s.still && !s.raf) { s.still = false; s.lastT = performance.now(); s.raf = requestAnimationFrame(tt => loop(s, tt)); }
  }
  function frame(s, t, dt) {
    const W = s.canvas.width, H = s.canvas.height, g = s.g;
    if (!s.reduced) {
      s.offY += dt * 15;
      const lastB = s.bubbles[s.bubbles.length - 1];
      if (lastB.y - s.offY < s.H + 200) { s.bubbles.push(makeBubble(s, lastB.y + lastB.h + (lastB.react ? 26 : 12))); if (t > 3 && R() < 0.6) Sfx.play("pop", { muffled: true, gain: 0.55, rate: rnd(0.8, 1.25) }); }
      while (s.bubbles.length && s.bubbles[0].y + s.bubbles[0].h - s.offY < -120) s.bubbles.shift();
      // a demonstration stroke teaches the gesture
      if (!s.demoDone && t > 1.5) { const u = (t - 1.5) / 0.9; if (u >= 1) { s.demoDone = true; s.last = null; } else wipe(s, s.cx + (u - 0.5) * s.colW * 0.9, s.fy + Math.sin(u * Math.PI * 2) * 50, 44, true); }
    }
    drawChat(s, t);
    s.s1.g.drawImage(s.sharp.c, 0, 0, s.s1.c.width, s.s1.c.height);
    s.s2.g.clearRect(0, 0, s.s2.c.width, s.s2.c.height); s.s2.g.drawImage(s.s1.c, 0, 0, s.s2.c.width, s.s2.c.height);
    g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingQuality = "high"; g.drawImage(s.s2.c, 0, 0, W, H);
    g.fillStyle = "rgba(208,224,214,.08)"; g.fillRect(0, 0, W, H);
    g.fillStyle = g.createPattern(s.grain.c, "repeat"); g.fillRect(0, 0, W, H);
    const fogIn = s.reduced ? 0 : clamp(1 - (t - 0.15) / 1.3, 0, 1);
    if (fogIn > 0) { g.fillStyle = `rgba(214,226,219,${fogIn * 0.92})`; g.fillRect(0, 0, W, H); }
    const gx = (0.35 + tilt.x * 0.25) * W, gl = g.createLinearGradient(gx - W * 0.4, 0, gx + W * 0.4, H * 0.6);
    gl.addColorStop(0, "rgba(255,255,255,0)"); gl.addColorStop(0.5, "rgba(255,255,255,.07)"); gl.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gl; g.fillRect(0, 0, W, H);
    // the glass fogs up again: fixed-size steps, so faint wiped traces do not linger in 8-bit alpha
    s.acc += dt; while (s.acc > 0.12) { s.acc -= 0.12; const m = s.mask.g; m.globalCompositeOperation = "destination-out"; m.fillStyle = "rgba(0,0,0,.17)"; m.fillRect(0, 0, s.mask.c.width, s.mask.c.height); m.globalCompositeOperation = "source-over"; }
    const tc = s.tmp.g; tc.globalCompositeOperation = "source-over"; tc.clearRect(0, 0, W, H); tc.drawImage(s.sharp.c, 0, 0);
    tc.globalCompositeOperation = "destination-in"; tc.drawImage(s.mask.c, 0, 0, W, H); tc.globalCompositeOperation = "source-over"; g.drawImage(s.tmp.c, 0, 0);
    g.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
    for (let i = s.drops.length - 1; i >= 0; i--) {
      const p = s.drops[i]; p.life += dt; p.y += p.vy * dt; const a = clamp(1 - p.life / 3.2, 0, 1); if (a <= 0) { s.drops.splice(i, 1); continue; }
      g.fillStyle = `rgba(230,240,235,${0.22 * a})`; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 7); g.fill();
      g.fillStyle = `rgba(255,255,255,${0.7 * a})`; g.beginPath(); g.arc(p.x - p.r * 0.35, p.y - p.r * 0.35, p.r * 0.35, 0, 7); g.fill();
    }
    s.act *= Math.pow(0.2, dt); Sfx.clarity(Math.min(1, s.act / 500));
  }
  function loop(s, now) {
    s.raf = 0; if (S !== s) return;
    const dt = Math.min(0.05, (now - s.lastT) / 1000); s.lastT = now;
    tilt.x = lerp(tilt.x, tilt.tx, 1 - Math.pow(0.004, dt)); tilt.y = lerp(tilt.y, tilt.ty, 1 - Math.pow(0.004, dt));
    frame(s, s.reduced ? 30 : (now - s.t0) / 1000, dt);
    // Reduced motion: one still frame; it only redraws while a wipe is clearing.
    if (!s.reduced || now < s.wakeUntil) s.raf = requestAnimationFrame(tt => loop(s, tt)); else s.still = true;
  }

  const ZFOG = {};
  /** opts: {canvas, layer (receives the wipe), title (the h1), hint, cta, reduced} */
  ZFOG.start = function (o) {
    ZFOG.stop();
    const s = S = { canvas: o.canvas, g: o.canvas.getContext("2d"), layer: o.layer, hint: o.hint, reduced: !!o.reduced, offY: 0, act: 0, wiped: 0, dist: 0, acc: 0, drops: [], last: null,
      demoDone: false, t0: performance.now(), lastT: performance.now(), wakeUntil: performance.now() + 400, raf: 0, still: false, cleanups: [], bubbles: null };
    layout(s);
    let down = false;
    const radius = e => e.pointerType === "mouse" ? 40 : 52;
    const pd = e => { down = true; s.last = null; wipe(s, e.clientX, e.clientY, radius(e)); };
    const pm = e => { if (S !== s) return; if (down || e.pointerType === "mouse") wipe(s, e.clientX, e.clientY, radius(e)); };
    const pu = () => { down = false; s.last = null; Sfx.scrape(0); };
    const leave = e => { if (e.pointerType === "mouse") { s.last = null; Sfx.scrape(0); } };
    s.layer.addEventListener("pointerdown", pd); s.layer.addEventListener("pointerleave", leave);
    addEventListener("pointermove", pm, { passive: true }); addEventListener("pointerup", pu); addEventListener("pointercancel", pu);
    s.cleanups.push(() => { s.layer.removeEventListener("pointerdown", pd); s.layer.removeEventListener("pointerleave", leave); removeEventListener("pointermove", pm); removeEventListener("pointerup", pu); removeEventListener("pointercancel", pu); });
    if (o.title) bindTitle(s, o.title);
    if (o.cta) { const c = () => { Sfx.play("open", { gain: 0.7 }); Buzz.go(20); }; o.cta.addEventListener("click", c); s.cleanups.push(() => o.cta.removeEventListener("click", c)); }
    if (Sfx.on) Sfx.ambient();
    s.raf = requestAnimationFrame(t => loop(s, t));
  };
  ZFOG.stop = function () { const s = S; if (!s) return; S = null; cancelAnimationFrame(s.raf); s.cleanups.forEach(f => f()); Sfx.scrape(0); };
  ZFOG.resize = function () { const s = S; if (!s) return; layout(s); s.wakeUntil = performance.now() + 300; if (!s.raf) s.raf = requestAnimationFrame(t => loop(s, t)); };
  ZFOG.soundWanted = () => Sfx.wanted;
  ZFOG.setSound = function (on) {
    Sfx.wanted = !!on;
    if (on) { if (!Sfx.enable()) return Sfx.wanted; Sfx.unlocked = true; UNLOCK.forEach(t => removeEventListener(t, unlock, true)); Sfx.ambient(); }
    else Sfx.disable();
    return Sfx.wanted;
  };
  ZFOG.needsMotionPermission = () => !!(window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function");
  ZFOG.requestMotion = async function () {
    const out = {};
    try { if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function") out.orientation = await DeviceOrientationEvent.requestPermission(); } catch (e) { out.orientation = "error"; }
    return out;
  };
  ZFOG.debug = function () {
    const s = S; if (!s) return null;
    return { wiped: Math.round(s.wiped), bubbles: s.bubbles.length, drops: s.drops.length, still: s.still, reduced: s.reduced, sound: Sfx.on, wanted: Sfx.wanted,
      vibrate: Buzz.log.slice(-12), words: (s.words || []).filter(w => w.on).map(w => w.el.textContent), tilt: { x: +tilt.x.toFixed(2), y: +tilt.y.toFixed(2), gyro: tilt.gyro } };
  };
  document.addEventListener("visibilitychange", () => {
    const s = S; if (!s) return;
    if (document.hidden) { cancelAnimationFrame(s.raf); s.raf = 0; if (Sfx.ctx) Sfx.ctx.suspend(); }
    else { s.lastT = performance.now(); if (!s.still && !s.raf) s.raf = requestAnimationFrame(t => loop(s, t)); if (Sfx.on) Sfx.ctx.resume(); }
  });
  window.ZFOG = ZFOG;
})();

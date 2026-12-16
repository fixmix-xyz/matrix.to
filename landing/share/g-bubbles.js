/* PROTOTYPE — 一次性原型。item-348 分享落地页 · 方向 G「气泡群聊」（只有 G 用这个文件；A–F 不受影响）。
   比喻：打开链接就像走进一段正在发生的群聊——彩色聊天气泡弹簧式冒出、堆叠、互相挤动，然后聚拢到群头像周围；
         群名先由一个个「字气泡」拼出来，再无缝换成真实文字。正文和按钮始终是真实文字。
   内容：气泡里**没有任何真实或伪造的聊天内容**——页面声明端到端加密，服务器也只知道群名、简介、人数和头像，
         所以气泡只放表情、表情回应、语音波形、骨架文字条、渐变缩略图和毛绒吉祥物贴纸，不出现发送者名字或头像。
   渲染：Canvas 2D（不需要 WebGL）。每种气泡预先画成精灵图（含阴影），每帧只做 drawImage + 变换，所以手机上也很轻；
         版面用固定种子的伪随机数，静止帧和截图每次一样。DOM 叠加层是静态的，私密群与不存在的群 DOM 逐字相同。
   手势（只在舞台上）：
     戳气泡（< 280 ms、几乎不动）→ 气泡破掉、迸出表情，过一会儿别处冒出新气泡；戳空白 → 一圈波纹把气泡推开；
     从气泡上拖 → 气泡 1:1 跟手（保留抓取偏移），松手带着手指速度飞出，飞行中可以再抓住；从空白拖 → 手指像一根棒子拨开气泡；
     按住不动 > 350 ms（公开群/名片）→ 蓄力：气泡越挤越紧、头像越来越亮，松手「啵」一声散开一点，「在 Zymi 中打开」亮起。
     私密群：门后的气泡是打了码的模糊剪影，在磨砂窗后热闹地冒；戳门 → 门后气泡吓一跳；按住门 0.65 s → 「咚咚」，门上冒出一个气泡「需要成员邀请」。
   陀螺仪：倾斜 → 气泡按深度视差，并像有重力一样往低处挤；甩一甩 → 气泡被抖散，再重新挤回头像周围。
   声音（默认静音，右上角开关）：ElevenLabs 生成的 7 段音效（g-sfx.js，base64 内嵌）+ WebAudio 播放；环境声自己做交叉淡入循环。 */
(function () {
  "use strict";
  const MODE = { public: 0, private: 1, missing: 1, user: 2, invalid: 3 };
  const clamp = (x, a = -1, b = 1) => Math.max(a, Math.min(b, x));
  const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  const Q = new URLSearchParams(location.search);
  function mulberry(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  let R = mulberry(348);
  const rnd = (a, b) => a + R() * (b - a);
  const pick = arr => arr[(R() * arr.length) | 0];
  const C = { sage: "#CCDDB9", sageD: "#8FA982", butter: "#F4E4B6", butterD: "#D9BE7C", blush: "#F2ADA6", blushD: "#D9837B", apricot: "#F8CBA0", apricotD: "#DDA06A", cream: "#F5F4F0", creamD: "#C9C6BC", coal: "#2B2D31", coalD: "#55585F" };
  const FILLS = [["sage", "sageD"], ["butter", "butterD"], ["blush", "blushD"], ["apricot", "apricotD"], ["cream", "creamD"], ["coal", "coalD"]];

  /* ================================================================ audio: ElevenLabs clips through WebAudio */
  const Sfx = {
    ctx: null, on: false, master: null, buf: {}, voices: 0, amb: null,
    enable() {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC || !window.G_SFX) return false;
      if (!this.ctx) {
        const c = this.ctx = new AC(); this.master = c.createGain(); this.master.gain.value = 0;
        const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3; this.master.connect(comp); comp.connect(c.destination);
        this.ready = Promise.all(Object.entries(window.G_SFX).map(([k, b64]) => {
          const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
          return new Promise(res => c.decodeAudioData(u8.buffer, b => { this.buf[k] = b; res(); }, () => res()));
        }));
      }
      this.ctx.resume(); this.on = true;
      this.master.gain.cancelScheduledValues(this.ctx.currentTime); this.master.gain.setTargetAtTime(.9, this.ctx.currentTime, .25);
      return true;
    },
    disable() { if (!this.ctx) return; this.on = false; this.master.gain.setTargetAtTime(0, this.ctx.currentTime, .1); this.stopAmbient(); },
    play(name, { rate = 1, gain = 1, at = 0, lp = 0 } = {}) {
      if (!this.on || !this.buf[name] || this.voices >= 7) return;
      const c = this.ctx, s = c.createBufferSource(); s.buffer = this.buf[name]; s.playbackRate.value = rate;
      const g = c.createGain(); g.gain.value = gain; let node = s;
      if (lp) { const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = lp; s.connect(f); node = f; }
      node.connect(g); g.connect(this.master); this.voices++; s.onended = () => { this.voices--; };
      s.start(c.currentTime + at); return s;
    },
    // seamless ambience: overlapping copies with 1.5 s crossfades
    ambient(mode) {
      if (!this.on) return; this.stopAmbient();
      const go = () => this.ready.then(() => {
        if (!this.on || !this.buf.ambience) return;
        const c = this.ctx, b = this.buf.ambience, fade = 1.5, lvl = mode === 1 ? .16 : .26;
        const amb = this.amb = { alive: true, nodes: [] };
        let t = c.currentTime + .05;
        const sched = () => {
          if (!amb.alive) return;
          const s = c.createBufferSource(); s.buffer = b; const g = c.createGain(); let out = g;
          if (mode === 1) { const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 900; g.connect(f); out = f; }  // behind the door: muffled
          s.connect(g); out.connect(this.master);
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lvl, t + fade); g.gain.setValueAtTime(lvl, t + b.duration - fade); g.gain.linearRampToValueAtTime(0, t + b.duration);
          s.start(t); s.stop(t + b.duration + .05); amb.nodes.push(s); if (amb.nodes.length > 3) amb.nodes.shift();
          t += b.duration - fade;
          amb.timer = setTimeout(sched, Math.max(50, (t - c.currentTime - 1) * 1000));
        };
        sched();
      });
      go();
    },
    stopAmbient() { const a = this.amb; if (!a) return; a.alive = false; clearTimeout(a.timer); a.nodes.forEach(s => { try { s.stop(); } catch (e) {} }); this.amb = null; },
    chargeStart() { if (!this.on || this.charge) return; this.charge = this.play("charge", { gain: .7 }); },
    chargeEnd() { if (this.charge) { try { this.charge.stop(); } catch (e) {} this.charge = null; } },
  };

  /* ================================================================ haptics (same contract as E/F) */
  const Buzz = {
    can: typeof navigator.vibrate === "function" && Q.get("novibe") !== "1", log: [],
    fire(pattern, level, s) {
      if (s && s.reduced) return; this.log.push(pattern);
      if (this.can) { try { navigator.vibrate(pattern); } catch (e) {} }
      else if (s && s.stage) { const cls = "e-jolt-" + clamp(level | 0, 1, 3); s.stage.classList.remove("e-jolt-1", "e-jolt-2", "e-jolt-3"); void s.stage.offsetWidth; s.stage.classList.add(cls); clearTimeout(s.joltT); s.joltT = setTimeout(() => s.stage && s.stage.classList.remove(cls), 260); }
    },
    stop() { if (this.can) { try { navigator.vibrate(0); } catch (e) {} } },
  };

  /* ================================================================ sprites */
  const mascot = new Image(); mascot.src = "/share/zymi-head.png";
  // stickers built before the mascot finished loading are blank: redraw them once it arrives
  mascot.addEventListener("load", () => { const s = S; if (!s) return; s.items.forEach(b => { if (b.spec.kind === "sticker") b.spr = sprite("sticker", b.spec, b.spr.c.width / (b.spr.w + b.spr.pad * 2)); }); if (s.still) draw(s, 30); });
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  const EMOJI = ["😂", "🙌", "🥾", "⛰️", "☕️", "🎉", "❤️", "😆", "👍", "🌄", "🍙", "📸", "🥳", "✨"];
  const REACT = [["❤️", 12], ["👍", 8], ["😂", 5], ["🎉", 3], ["🙌", 6], ["🔥", 4]];
  // one sprite = an offscreen canvas at k× resolution plus its logical size; shadow baked in
  function sprite(kind, opt, k) {
    const pad = 10, sh = opt.redact ? 0 : 1;
    let w = opt.w, h = opt.h;
    const c = document.createElement("canvas"); c.width = Math.ceil((w + pad * 2) * k); c.height = Math.ceil((h + pad * 2) * k);
    const g = c.getContext("2d"); g.scale(k, k); g.translate(pad, pad);
    const big = opt.big || 1; if (big !== 1) { g.scale(big, big); w /= big; h /= big; }
    const [fk, dk] = opt.fill, fill = C[fk], dark = C[dk], onDark = fk === "coal";
    if (opt.redact && "filter" in g) g.filter = "blur(2.5px)";
    // bubble body + tail
    g.save();
    if (sh) { g.shadowColor = "rgba(0,0,0,.35)"; g.shadowBlur = 10; g.shadowOffsetY = 4; }
    g.fillStyle = fill;
    const r = kind === "emoji" || kind === "react" || kind === "typing" || kind === "voice" || kind === "chip" ? Math.min(h / 2, 22) : 16;
    rr(g, 0, 0, w, h, r); g.fill();
    if (opt.tail) { g.beginPath(); const tx = opt.tail < 0 ? 10 : w - 10; g.moveTo(tx - 6, h - 6); g.quadraticCurveTo(tx + opt.tail * 6, h + 6, tx + opt.tail * 12, h + 4); g.quadraticCurveTo(tx + opt.tail * 4, h, tx + 6, h - 8); g.fill(); }
    g.restore();
    // soft top highlight
    const hl = g.createLinearGradient(0, 0, 0, h); hl.addColorStop(0, "rgba(255,255,255,.28)"); hl.addColorStop(.5, "rgba(255,255,255,0)");
    g.fillStyle = hl; rr(g, 0, 0, w, h, r); g.fill();
    const ink = onDark ? "rgba(245,244,240,.55)" : "rgba(40,32,24,.32)";
    if (kind === "text" || opt.redact && kind !== "chip") {
      g.fillStyle = ink; const lines = opt.lines || 2;
      for (let i = 0; i < lines; i++) { const lw = (w - 28) * (i === lines - 1 ? opt.last || .6 : 1); rr(g, 14, 13 + i * 13, lw, 7, 3.5); g.fill(); }
      if (opt.emoji && !opt.redact) { g.font = "17px 'Apple Color Emoji','Segoe UI Emoji',sans-serif"; g.textBaseline = "middle"; g.fillText(opt.emoji, 14 + (w - 28) * (opt.last || .6) + 4, 13 + (lines - 1) * 13 + 4); }
    } else if (kind === "emoji") {
      g.font = `${h * .58}px 'Apple Color Emoji','Segoe UI Emoji',sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(opt.emoji, w / 2, h / 2 + 1);
    } else if (kind === "react") {
      g.font = "15px 'Apple Color Emoji','Segoe UI Emoji',sans-serif"; g.textBaseline = "middle"; g.fillText(opt.emoji, 9, h / 2 + 1);
      g.font = "700 13px -apple-system,'PingFang SC',sans-serif"; g.fillStyle = onDark ? C.cream : "#4a3a2a"; g.fillText(String(opt.n), 30, h / 2 + 1);
    } else if (kind === "voice") {
      g.fillStyle = onDark ? C.cream : "#4a3a2a"; g.beginPath(); g.moveTo(14, h / 2 - 6); g.lineTo(23, h / 2); g.lineTo(14, h / 2 + 6); g.fill();
      for (let i = 0; i < 14; i++) { const bh = 4 + Math.abs(Math.sin(i * 1.7 + opt.seed * 9)) * (h - 18); g.globalAlpha = .75; rr(g, 30 + i * 5, h / 2 - bh / 2, 3, bh, 1.5); g.fill(); }
      g.globalAlpha = 1; g.font = "600 11px -apple-system,sans-serif"; g.textBaseline = "middle"; g.fillText("0:0" + (3 + ((opt.seed * 7) | 0)), w - 30, h / 2 + 1);
    } else if (kind === "image") {
      g.save(); rr(g, 5, 5, w - 10, h - 10, 12); g.clip();
      const pal = [["#F7DDB0", "#EDB98F", "#88A57E", "#4F6E57"], ["#CFE3F2", "#9EC3DA", "#7FA38B", "#4C6A5C"], ["#F6D1C8", "#E79F96", "#B7A3C9", "#6E5F86"]][opt.pal];
      const lg = g.createLinearGradient(0, 5, 0, h); lg.addColorStop(0, pal[0]); lg.addColorStop(1, pal[1]); g.fillStyle = lg; g.fillRect(5, 5, w - 10, h - 10);
      g.fillStyle = "rgba(255,248,225,.9)"; g.beginPath(); g.arc(w * .7, h * .32, h * .1, 0, 6.3); g.fill();
      g.fillStyle = pal[2]; g.beginPath(); g.moveTo(5, h * .75); g.lineTo(w * .3, h * .45); g.lineTo(w * .5, h * .62); g.lineTo(w * .72, h * .4); g.lineTo(w, h * .72); g.lineTo(w, h); g.lineTo(5, h); g.fill();
      g.fillStyle = pal[3]; g.beginPath(); g.moveTo(5, h * .85); g.lineTo(w * .4, h * .68); g.lineTo(w * .75, h * .82); g.lineTo(w, h * .76); g.lineTo(w, h); g.lineTo(5, h); g.fill();
      g.restore();
    } else if (kind === "typing") {
      g.fillStyle = onDark ? C.cream : "#6b5a48"; for (let i = 0; i < 3; i++) { g.globalAlpha = .45 + i * .2; g.beginPath(); g.arc(w / 2 - 11 + i * 11, h / 2, 3.6, 0, 6.3); g.fill(); } g.globalAlpha = 1;
    } else if (kind === "sticker") {
      if (mascot.complete && mascot.naturalWidth) g.drawImage(mascot, 6, 4, w - 12, h - 10);
    } else if (kind === "fail") {
      g.fillStyle = ink; rr(g, 14, 14, w - 46, 7, 3.5); g.fill(); rr(g, 14, 27, (w - 46) * .5, 7, 3.5); g.fill();
      g.fillStyle = "#E25D52"; g.beginPath(); g.arc(w - 18, h / 2, 9, 0, 6.3); g.fill();
      g.fillStyle = "#fff"; g.font = "800 12px -apple-system,sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("!", w - 18, h / 2 + 1);
    } else if (kind === "chip") {
      // a title character chip: the glyph is drawn separately so it can stay when the chip fades
    }
    return { c, w: w * big, h: h * big, pad };
  }
  // the glyph of a title chip, drawn on its own so the chip body can fade away and leave the letter exactly over the DOM letter
  function glyph(ch, font, w, h, k) {
    const c = document.createElement("canvas"); c.width = Math.ceil(w * k); c.height = Math.ceil(h * k);
    const g = c.getContext("2d"); g.scale(k, k); g.font = font; g.fillStyle = "#F5F4F0"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(ch, w / 2, h / 2 + h * .04);
    return { c, w, h, pad: 0 };
  }
  function bubbleSpec(mode, i) {
    const t = mode === 3 ? (i % 3 === 0 ? "fail" : pick(["text", "typing", "emoji", "text"])) : pick(["text", "text", "emoji", "react", "voice", "image", "typing", "text", "emoji", "sticker", "react"]);
    const fill = mode === 3 ? pick([["cream", "creamD"], ["coal", "coalD"], ["cream", "creamD"]]) : pick(FILLS);
    const tail = (t === "text" || t === "voice" || t === "image" || t === "fail") ? (R() < .5 ? -1 : 1) : 0;
    const o = { kind: t, fill, tail, seed: R() };
    if (t === "text") { o.lines = R() < .55 ? 1 : 2; o.w = rnd(78, 150); o.h = o.lines === 1 ? 34 : 47; o.last = rnd(.35, .8); o.emoji = R() < .45 ? pick(EMOJI) : null; }
    else if (t === "emoji") { o.emoji = pick(EMOJI); o.w = o.h = rnd(40, 54); }
    else if (t === "react") { const [e, n] = pick(REACT); o.emoji = e; o.n = n; o.w = 56; o.h = 28; }
    else if (t === "voice") { o.w = 132; o.h = 36; }
    else if (t === "image") { o.w = rnd(76, 98); o.h = rnd(58, 70); o.pal = (R() * 3) | 0; }
    else if (t === "typing") { o.w = 50; o.h = 30; }
    else if (t === "sticker") { o.w = 56; o.h = 52; o.fill = ["cream", "creamD"]; }
    else if (t === "fail") { o.w = rnd(110, 150); o.h = 42; }
    return o;
  }

  /* ================================================================ session */
  let S = null;
  const ZG = { stats: null, Sfx, Buzz };
  const gyro = { active: false, beta: 60, gamma: 0, sim: false, lastShake: 0 };

  ZG.start = function (o) {
    ZG.stop();
    R = mulberry(348 + MODE[o.page] * 7);
    const s = S = Object.assign({}, o, { mode: MODE[o.page], alive: true, frames: 0 });
    s.isPhone = innerWidth < 900;
    s.k = Math.min(window.devicePixelRatio || 1, 2); s.maxK = s.k;
    s.g = o.canvas.getContext("2d");
    s.f = { down: false, hover: false, x: -999, y: -999, vx: 0, vy: 0, startT: 0, sx: 0, sy: 0, moved: false, lastT: 0, pid: null, grab: null, gx: 0, gy: 0 };
    s.par = { x: 0, y: 0 }; s.charge = 0; s.chargeLevel = 0; s.glow = 0; s.ripples = []; s.bits = [];
    s.pops = 0; s.taps = 0; s.bursts = 0; s.shakes = 0; s.knocks = 0; s.grabs = 0; s.scatterT = -9; s.burstT = -9; s.knockT = -9; s.titleShown = false; s.doorBubbleUntil = 0;
    s.title = document.querySelector(".b-title");
    if (s.title) { s.title.classList.add("f-wait"); s.title.classList.remove("f-in"); }
    s.dom = { hint: s.stage.querySelector(".e-hint"), cta: document.querySelector(".b-actions .btn-primary"), door: s.stage.querySelector(".g-door-bubble"), peek: s.stage.querySelector(".f-peek"), touch: s.layer.querySelector(".e-touch") };
    bindInput(s);
    if (s.avatarImg && !s.avatarImg.complete) s.avatarImg.addEventListener("load", () => { s.avSpr = null; if (s.still) draw(s, 30); }, { once: true });
    layout(s); build(s);
    // back on G after a gesture already unlocked audio: resume without waiting for another one
    if (Sfx.wanted && !Sfx.on && Sfx.unlocked && Sfx.ctx && Sfx.ctx.state !== "closed") Sfx.enable();
    if (Sfx.on) Sfx.ambient(s.mode);
    if (o.reduced || o.forceFallback) { s.still = true; settle(s); draw(s, 30); report(s); startHoldTick(s); return; }
    s.t0 = s.last = s.lastAdapt = performance.now(); s.ema = 16.7; s.slow = 0; s.lastDown = -1e9;
    s.raf = requestAnimationFrame(t => loop(s, t));
  };
  ZG.stop = function () {
    if (!S) return; const s = S; S = null; s.alive = false; cancelAnimationFrame(s.raf); cancelAnimationFrame(s.holdRaf); s.unbind && s.unbind();
    clearTimeout(s.ctaT); clearTimeout(s.ctaOffT); Buzz.stop(); Sfx.chargeEnd(); Sfx.stopAmbient();
  };
  ZG.resize = function () {
    const s = S; if (!s) return;
    const before = [s.W, s.H, s.cx, s.cy, s.ra].join(); layout(s); if ([s.W, s.H, s.cx, s.cy, s.ra].join() === before) { if (s.still) draw(s, 30); return; }   // layout() resets the canvas; a still frame must be redrawn
    build(s); const t = s.t0 ? (performance.now() - s.t0) / 1000 : 99;
    if (s.still || t > 3.5) { settle(s); if (s.still) draw(s, 30); }
  };

  function layout(s) {
    const lr = s.layer.getBoundingClientRect(), ar = s.anchor.getBoundingClientRect(), st = s.stage.getBoundingClientRect();
    s.W = lr.width; s.H = lr.height; s.ox = lr.left; s.oy = lr.top;
    s.cx = ar.left + ar.width / 2 - lr.left; s.cy = ar.top + ar.height / 2 - lr.top; s.ra = ar.width / 2;
    s.zone = { x0: st.left - lr.left + 8, x1: st.right - lr.left - (s.isPhone ? 8 : 70), y0: st.top - lr.top + 70, y1: st.bottom - lr.top - 34 };
    s.canvas.width = Math.round(s.W * s.k); s.canvas.height = Math.round(s.H * s.k);
    // private: the door, and the frosted window the chatter happens behind
    const dw = s.ra * 2.3, dh = s.ra * 3.1;
    s.door = { x: s.cx - dw / 2, y: s.cy - dh / 2 - s.ra * .1, w: dw, h: dh };
    s.win = { x: s.door.x + dw * .1, y: s.door.y + dw * .1, w: dw * .8, h: dh * .6 };
  }
  function build(s) { s.chipsIn = false;
    const m = s.mode, k = s.k * 1.15;
    s.items = []; s.chips = [];
    const area = (s.zone.x1 - s.zone.x0) * (s.zone.y1 - s.zone.y0);
    const n = m === 1 ? 16 : m === 3 ? Math.round(clamp(area / 11000, 9, 16)) : Math.round(clamp(area / 7200, 12, 28));
    for (let i = 0; i < n; i++) s.items.push(makeBubble(s, bubbleSpec(m, i), k, i));
    // title chips: one per character, measured from the DOM so the letters land exactly on the real text
    const el = s.title, chars = el ? [...el.querySelectorAll(".ch")] : [];
    if (chars.length) {
      const cs = getComputedStyle(el), lr = s.layer.getBoundingClientRect(), fs = parseFloat(cs.fontSize), font = `${cs.fontWeight} ${fs}px ${cs.fontFamily}`;
      chars.forEach((ch, i) => {
        const r = ch.getBoundingClientRect(); if (!r.width) return;
        const w = Math.max(r.width, fs * .55) + 10, h = fs * 1.18 + 6;
        const fill = FILLS[[0, 1, 2, 3][i % 4]];
        const b = makeBubble(s, { kind: "chip", fill, w, h, tail: 0 }, k, 100 + i);
        b.glyph = glyph(ch.textContent, font, w, h, k);
        b.tx = r.left + r.width / 2 - lr.left; b.ty = r.top + r.height / 2 - lr.top; b.chip = true; b.order = i / chars.length;
        s.chips.push(b);
      });
    }
    // private: the chatter behind the glass
    if (m === 1) s.items.forEach(b => { b.inside = true; });
    s.spawnAt = 0; s.nextChat = 0;
  }
  function makeBubble(s, spec, k, i) {
    const redact = s.mode === 1 && spec.kind !== "chip";
    const sc = (redact ? .78 : 1) * (s.isPhone ? 1 : 1.3);
    const opt = Object.assign({}, spec, { redact, w: spec.w * sc, h: spec.h * sc });
    if (!s.isPhone) opt.big = 1.3;
    if (redact) { opt.kind = spec.kind === "emoji" || spec.kind === "react" || spec.kind === "typing" ? spec.kind : "text"; opt.lines = opt.lines || 1; }
    const sp = sprite(opt.kind, opt, k);
    return { spec: opt, spr: sp, w: sp.w, h: sp.h, x: -999, y: -999, vx: 0, vy: 0, s: 0, sv: 0, rot: 0, rv: 0, depth: .3 + R() * .7, born: 1e9, alive: false, side: spec.tail || (R() < .5 ? -1 : 1), id: i, alpha: 1, pop: 0 };
  }
  // where things are once tidy (used for reduced motion and after resize)
  function settle(s) {
    s.titleShown = true; showTitle(s, true);
    s.items.forEach((b, i) => { b.alive = true; b.s = 1; b.born = -9; placeNear(s, b, i); });
    s.chips.forEach(b => { b.alive = true; b.s = 1; b.x = b.tx; b.y = b.ty; b.chipFade = 1; b.alpha = 0; });
    s.avatarS = s.mode === 1 ? 0 : 1;
    for (let i = 0; i < 360; i++) physics(s, 1 / 60, 30, true);
    s.items.forEach(b => { b.vx = b.vy = 0; b.rot = 0; });
    s.settled = true;
  }
  function placeNear(s, b, i) {
    if (s.mode === 1) { const w = s.win; b.x = w.x + R() * w.w; b.y = w.y + R() * w.h; return; }
    const a = i * 2.39996, r = s.ra * 1.55 + (i % 5) * 8; b.x = s.cx + Math.cos(a) * r * 1.4; b.y = s.cy + Math.sin(a) * r * .9;
  }
  function showTitle(s, on) { s.titleShown = on; if (s.title) s.title.classList.toggle("f-in", on); if (s.dom.peek) s.dom.peek.classList.toggle("on", on); }

  /* ---------------------------------------------------------------- spawning: an ongoing chat */
  function spawn(s, b, t, from) {
    const z = s.zone, w = s.win;
    b.alive = true; b.born = t; b.s = 0; b.sv = 0; b.alpha = 1; b.pop = 0; b.rot = rnd(-.25, .25); b.rv = 0;
    if (b.inside) { b.x = w.x + w.w * (b.side < 0 ? rnd(.15, .45) : rnd(.55, .85)); b.y = w.y + w.h - b.h * .4; b.vx = 0; b.vy = -rnd(20, 40); return; }
    if (from === "chat") { b.x = b.side < 0 ? z.x0 + b.w / 2 + rnd(4, 40) : z.x1 - b.w / 2 - rnd(4, 40); b.y = z.y1 - b.h / 2 - rnd(0, (z.y1 - z.y0) * .3); b.vx = 0; b.vy = -rnd(150, 300); }
    else { const a = rnd(0, 6.283); b.x = s.cx + Math.cos(a) * s.ra * rnd(2.2, 3); b.y = s.cy + Math.sin(a) * s.ra * rnd(1.4, 2); b.vx = b.vy = 0; }
  }
  function popBubble(s, b, t, byUser) {
    if (!b.alive || b.pop) return;
    b.pop = t; s.pops += byUser ? 1 : 0;
    const n = byUser ? 7 : 3, em = b.spec.emoji || pick(["✨", "💬", "❤️", "😆", "🎉"]);
    if (!s.reduced && !b.inside) for (let i = 0; i < n; i++) { const a = rnd(0, 6.283), v = rnd(80, 220); s.bits.push({ x: b.x, y: b.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, t, e: i % 2 ? em : "✨", sz: rnd(12, 20), rot: rnd(-1, 1) }); }
    if (byUser) { Sfx.play("burst", { rate: rnd(.92, 1.1), gain: .8 }); Buzz.fire(10, 1, s); }
    b.respawnAt = t + rnd(.9, 1.8);
  }

  /* ---------------------------------------------------------------- physics (px, y down) */
  function physics(s, dt, t, offline) {
    const f = s.f, m = s.mode, z = s.zone, all = s.items, c = s.charge;
    const gather = m === 1 ? 0 : (s.still || offline ? 1 : smooth(2.0, 2.9, t)) * smooth(.4, 1.4, t - s.scatterT);
    // gravity from the phone's tilt (or none)
    const gx = s.tilt ? s.tilt.x * 380 : 0, gy = s.tilt ? s.tilt.y * 380 : 0;   // ≈ 90 px of lean against the gather spring
    for (const b of all) {
      if (!b.alive) continue;
      // pop-in / pop-out spring on scale
      const ts = b.pop ? 0 : 1 + (b.grabbed ? .08 : 0) - .06 * c;
      b.sv += ((ts - b.s) * 320 - b.sv * 15) * dt; b.s += b.sv * dt; if (b.pop && b.s < .05) { b.alive = false; continue; }
      b.rv += (-b.rot * 40 - b.rv * 6) * dt; b.rot += b.rv * dt;
      if (b.grabbed) continue;
      let ax = gx, ay = gy;
      if (b.inside) { ay += -90; ax += (b.side * 20); }                                   // behind the door: always chatting upward
      else if (gather < 1) { const zh = z.y1 - z.y0; ay += -zh * .35 * (1 - gather); ax += b.side * 30 * (1 - gather); } // the chat phase: new messages push the old ones up
      if (!b.inside && gather > 0) {                                                       // then everything huddles round the avatar
        const K = (4 + 12 * c) * gather; ax += (s.cx - b.x) * K; ay += (s.cy - b.y) * K;   // a spring to the avatar; the packing comes from the collisions
      }
      // a little life
      if (!offline) { ax += Math.sin(t * 1.3 + b.id * 1.7) * 6; ay += Math.cos(t * 1.1 + b.id * 2.3) * 6; }
      const damp = b.inside ? 2.5 : 3 + 2 * c;
      b.vx += (ax - b.vx * damp) * dt; b.vy += (ay - b.vy * damp) * dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
    }
    // collisions: rounded boxes approximated by padded AABBs; the avatar and the finger are immovable
    const pad = 5;
    for (let it = 0; it < 2; it++) {
      for (let i = 0; i < all.length; i++) {
        const a = all[i]; if (!a.alive || a.pop) continue;
        for (let j = i + 1; j < all.length; j++) {
          const b = all[j]; if (!b.alive || b.pop || a.inside !== b.inside) continue;
          const hw = (a.w * a.s + b.w * b.s) / 2 + pad, hh = (a.h * a.s + b.h * b.s) / 2 + pad, dx = b.x - a.x, dy = b.y - a.y;
          const ox = hw - Math.abs(dx), oy = hh - Math.abs(dy); if (ox <= 0 || oy <= 0) continue;
          const wa = a.grabbed ? 0 : b.grabbed ? 1 : .5, wb = 1 - wa;
          if (ox < oy) { const sx = Math.sign(dx) || 1; a.x -= sx * ox * wa; b.x += sx * ox * wb; const rv = (b.vx - a.vx) * sx; if (rv < 0) { a.vx += sx * rv * wa * 1.1; b.vx -= sx * rv * wb * 1.1; } }
          else { const sy = Math.sign(dy) || 1; a.y -= sy * oy * wa; b.y += sy * oy * wb; const rv = (b.vy - a.vy) * sy; if (rv < 0) { a.vy += sy * rv * wa * 1.1; b.vy -= sy * rv * wb * 1.1; } }
        }
        if (a.grabbed) continue;
        if (!a.inside && s.mode !== 1 && gather > 0 && s.avatarS > .2) {                    // the avatar disc
          const ar = s.ra * s.avatarS + 6, nx = Math.max(a.x - a.w * a.s / 2, Math.min(s.cx, a.x + a.w * a.s / 2)), ny = Math.max(a.y - a.h * a.s / 2, Math.min(s.cy, a.y + a.h * a.s / 2));
          const dx = nx - s.cx, dy = ny - s.cy, d = Math.hypot(dx, dy);
          if (d < ar) { const ux = d > 1e-3 ? dx / d : (a.x > s.cx ? 1 : -1), uy = d > 1e-3 ? dy / d : 0; a.x += ux * (ar - d); a.y += uy * (ar - d); const vn = a.vx * ux + a.vy * uy; if (vn < 0) { a.vx -= vn * ux; a.vy -= vn * uy; } }
        }
        if (f.down && !f.grab && f.moved && !a.inside) {                                       // sweeping finger
          const fr = 30, nx = clamp(f.x, a.x - a.w * a.s / 2, a.x + a.w * a.s / 2), ny = clamp(f.y, a.y - a.h * a.s / 2, a.y + a.h * a.s / 2), dx = nx - f.x, dy = ny - f.y, d = Math.hypot(dx, dy);
          if (d < fr) { const ux = d > 1e-3 ? dx / d : 1, uy = d > 1e-3 ? dy / d : 0; a.x += ux * (fr - d); a.y += uy * (fr - d); a.vx = a.vx * .5 + f.vx * .6; a.vy = a.vy * .5 + f.vy * .6; a.rv += (f.vx * uy - f.vy * ux) * .002; }
        }
      }
    }
    // walls
    for (const b of all) {
      if (!b.alive || b.grabbed) continue;
      const bx = b.inside ? s.win : { x: z.x0, y: z.y0, w: z.x1 - z.x0, h: z.y1 - z.y0 }, hw = b.w * b.s / 2, hh = b.h * b.s / 2;
      if (b.inside) { if (b.y - hh < bx.y - hh * .6 && !b.pop) { if (offline) { b.y = bx.y + hh; b.vy = 0; } else popBubble(s, b, t, false); } }  // messages scroll off the top of the window
      if (b.x - hw < bx.x) { b.x = bx.x + hw; b.vx = Math.abs(b.vx) * .3; } if (b.x + hw > bx.x + bx.w) { b.x = bx.x + bx.w - hw; b.vx = -Math.abs(b.vx) * .3; }
      if (!b.inside && b.y - hh < bx.y) { b.y = bx.y + hh; b.vy = Math.abs(b.vy) * .3; } if (b.y + hh > bx.y + bx.h + (b.inside ? hh : 0)) { b.y = bx.y + bx.h + (b.inside ? hh : 0) - hh; b.vy = -Math.abs(b.vy) * .3; }
    }
  }
  function chips(s, dt, t) {
    // title chips: pop up in the chat, then walk to their letters left→right, then the chip melts and the real text takes over
    const z = s.zone;
    for (const b of s.chips) {
      if (!b.alive) continue;
      const ts = b.pop ? 0 : 1; b.sv += ((ts - b.s) * 320 - b.sv * 15) * dt; b.s += b.sv * dt;
      const go = s.scatterT > 0 ? smooth(.5 + b.order * .5, 1.1 + b.order * .5, t - s.scatterT) : smooth(2.2 + b.order * .7, 2.9 + b.order * .7, t);
      if (!b.free) { b.free = { x: rnd(z.x0 + 30, z.x1 - 30), y: rnd(z.y0 + 20, z.y1 - 20) }; }
      const hx = b.free.x + Math.sin(t * .9 + b.id) * 12, hy = b.free.y + Math.cos(t * .8 + b.id) * 10;
      const tx = hx + (b.tx - hx) * go, ty = hy + (b.ty - hy) * go;
      const kk = 40 + 200 * go;
      b.vx += ((tx - b.x) * kk - b.vx * (8 + 18 * go)) * dt; b.vy += ((ty - b.y) * kk - b.vy * (8 + 18 * go)) * dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (go > .999 && Math.hypot(b.x - b.tx, b.y - b.ty) < 1.5) { b.x = b.tx; b.y = b.ty; }
      b.chipFade = smooth(.85, 1, go) * (Math.hypot(b.x - b.tx, b.y - b.ty) < 3 ? 1 : 0);
    }
  }

  /* ---------------------------------------------------------------- input */
  function local(s, e) { const lr = s.layer.getBoundingClientRect(); return [e.clientX - lr.left, e.clientY - lr.top]; }
  function hit(s, x, y) {
    for (let i = s.items.length - 1; i >= 0; i--) { const b = s.items[i]; if (!b.alive || b.pop || b.inside) continue; if (Math.abs(x - b.x) < b.w * b.s / 2 + 6 && Math.abs(y - b.y) < b.h * b.s / 2 + 6) return b; }
    return null;
  }
  const inDoor = (s, x, y) => s.mode === 1 && x > s.door.x - 20 && x < s.door.x + s.door.w + 20 && y > s.door.y - 20 && y < s.door.y + s.door.h + 20;
  function bindInput(s) {
    const st = s.stage, f = s.f;
    const down = e => {
      if (e.button > 0) return; try { st.setPointerCapture(e.pointerId); } catch (er) {}
      const [x, y] = local(s, e), now = performance.now(), b = hit(s, x, y);
      Object.assign(f, { down: true, pid: e.pointerId, x, y, sx: x, sy: y, vx: 0, vy: 0, moved: false, startT: now, lastT: now, cand: b, grab: null, knocked: false });
      if (b && !s.still) { b.vx *= .2; b.vy *= .2; }   // catching a bubble mid-flight
      s.dom.hint && s.dom.hint.classList.add("gone"); touchDot(s, x, y, true);
    };
    const move = e => {
      const [x, y] = local(s, e), now = performance.now();
      if (!f.down) { f.hover = e.pointerType === "mouse"; f.x = x; f.y = y; return; }
      if (e.pointerId !== f.pid) return;
      const dt = Math.max(8, now - f.lastT) / 1000;
      f.vx += ((x - f.x) / dt - f.vx) * .5; f.vy += ((y - f.y) / dt - f.vy) * .5; f.x = x; f.y = y; f.lastT = now;
      if (!f.moved && Math.hypot(x - f.sx, y - f.sy) > 6) {
        f.moved = true; if (s.charging) endCharge(s, false);
        if (f.cand && !s.still) { f.grab = f.cand; f.grab.grabbed = true; f.gx = f.grab.x - f.sx; f.gy = f.grab.y - f.sy; s.grabs++; Sfx.play("pop", { rate: 1.25, gain: .35 }); }
      }
      if (f.grab) { f.grab.x = x + f.gx; f.grab.y = y + f.gy; f.grab.vx = f.vx; f.grab.vy = f.vy; f.grab.rot = clamp(f.vx / 3000, -.3, .3); }
      touchDot(s, x, y, true);
    };
    const up = e => {
      if (!f.down || (e.pointerId !== undefined && e.pointerId !== f.pid)) return;
      const now = performance.now(), dur = now - f.startT, t = s.time || 0;
      f.down = false; f.hover = e.pointerType === "mouse" && e.type === "pointerup";
      if (f.grab) { f.grab.grabbed = false; f.grab.vx = clamp(f.vx, -1600, 1600); f.grab.vy = clamp(f.vy, -1600, 1600); f.grab = null; }
      else if (e.type === "pointerup" && !f.moved && dur < 280) tap(s, f.x, f.y, f.cand, t);
      if (s.charging) endCharge(s, e.type === "pointerup");
      touchDot(s, 0, 0, false);
    };
    const leave = e => { if (e.pointerType === "mouse" && !f.down) f.hover = false; };
    const ctx = e => e.preventDefault();
    st.addEventListener("pointerdown", down); st.addEventListener("pointermove", move); st.addEventListener("pointerup", up); st.addEventListener("pointercancel", up); st.addEventListener("pointerleave", leave); st.addEventListener("contextmenu", ctx);
    s.unbind = () => { st.removeEventListener("pointerdown", down); st.removeEventListener("pointermove", move); st.removeEventListener("pointerup", up); st.removeEventListener("pointercancel", up); st.removeEventListener("pointerleave", leave); st.removeEventListener("contextmenu", ctx); };
  }
  function touchDot(s, x, y, on) { const el = s.dom.touch; if (!el || Q.get("touches") !== "1") return; el.classList.toggle("on", on); if (on) el.style.transform = `translate(${x - 18}px, ${y - 18}px)`; }
  function tap(s, x, y, b, t) {
    s.taps++;
    if (s.mode === 1) {
      if (inDoor(s, x, y)) { Sfx.play("knock", { gain: .5, rate: 1.1 }); Buzz.fire(10, 1, s); if (!s.still) s.items.forEach(q => { if (q.alive) { q.vy -= rnd(60, 140); q.vx += rnd(-40, 40); q.rv += rnd(-3, 3); } }); }
      return;
    }
    if (b && !s.still) { popBubble(s, b, t, true); return; }
    s.ripples.push({ x, y, t }); if (s.ripples.length > 4) s.ripples.shift();
    Sfx.play("pop", { rate: rnd(.8, .95), gain: .4 }); Buzz.fire(6, 1, s);
    if (!s.still) s.items.forEach(q => { if (!q.alive) return; const dx = q.x - x, dy = q.y - y, d = Math.hypot(dx, dy) + 1; if (d < 160) { const k = (1 - d / 160) * 420; q.vx += dx / d * k; q.vy += dy / d * k; q.rv += rnd(-2, 2); } });
  }
  function endCharge(s, released) {
    const c = s.charge; s.charging = false; Sfx.chargeEnd();
    if (released && c > .22) burst(s, c);
    s.charge = 0; s.chargeLevel = 0;
  }
  function burst(s, c) {
    const t = s.time || 0; s.bursts++; s.burstT = t;
    if (!s.still) {
      s.items.forEach(q => { if (!q.alive) return; const dx = q.x - s.cx, dy = q.y - s.cy, d = Math.hypot(dx, dy) + 1; q.vx += dx / d * 260 * c; q.vy += dy / d * 260 * c; q.sv += 6; });
      for (let i = 0; i < 12; i++) { const a = -Math.PI / 2 + rnd(-1.1, 1.1), v = rnd(140, 300); s.bits.push({ x: s.cx, y: s.cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t, e: pick(["❤️", "🎉", "👍", "✨", "🙌"]), sz: rnd(14, 22), rot: rnd(-1, 1) }); }
      s.glow = 1;
    }
    Sfx.play("gather", { gain: .8 }); Buzz.fire(30, 3, s);
    clearTimeout(s.ctaT); s.ctaT = setTimeout(() => { highlightCta(s); Sfx.play("open", { gain: .7 }); }, s.still ? 0 : 380);
  }
  function highlightCta(s) {
    const b = s.dom.cta; if (!b || S !== s) return;
    b.classList.remove("e-cta"); void b.offsetWidth; b.classList.add("e-cta");
    const r = b.getBoundingClientRect(); if (r.bottom > innerHeight) b.scrollIntoView({ block: "nearest", behavior: s.still ? "auto" : "smooth" });
    clearTimeout(s.ctaOffT); s.ctaOffT = setTimeout(() => b.classList.remove("e-cta"), 4200);
  }
  function knock(s, now) {
    s.knocks++; s.knockT = s.time || 0; s.f.knocked = true; s.doorBubbleUntil = now + 2600;
    Buzz.fire([14, 90, 14], 2, s); Sfx.play("knock", { gain: .9 });
    if (!s.still) s.items.forEach(q => { if (q.alive) { q.vy -= rnd(40, 90); q.rv += rnd(-2, 2); } });
  }
  function shake(s) {
    if (!s || s.still) return; const t = s.time || 0; s.shakes++;
    if (t - s.scatterT < .8) return; s.scatterT = t;
    if (s.mode !== 1) { showTitle(s, false); s.chips.forEach(b => { b.free = null; b.chipFade = 0; b.vx = rnd(-500, 500); b.vy = rnd(-500, 500); }); }
    s.items.forEach(q => { if (!q.alive) return; const a = rnd(0, 6.283), v = rnd(300, 700); q.vx += Math.cos(a) * v; q.vy += Math.sin(a) * v; q.rv += rnd(-6, 6); });
    Buzz.fire([16, 40, 16], 2, s); Sfx.play("burst", { rate: .8, gain: .7 }); Sfx.play("pop", { rate: 1.2, gain: .5, at: .25 });
  }

  function update(s, dt, t, now) {
    const f = s.f, m = s.mode;
    // the ongoing chat: bubbles pop in one by one (faster at first), and later the oldest leaves when a new one arrives
    if (!s.introDone) {
      const n = s.items.length, every = m === 1 ? .32 : .09;
      while (s.spawnAt < n && t > .15 + s.spawnAt * every * (1 + s.spawnAt * .02)) { spawn(s, s.items[s.spawnAt], t, "chat"); if (s.spawnAt % 2 === 0) Sfx.play("pop", { rate: rnd(.85, 1.25), gain: m === 1 ? .25 : .45, lp: m === 1 ? 1200 : 0 }); s.spawnAt++; }
      if (s.spawnAt >= n) s.introDone = true;
    }
    // title chips pop in on their own clock (a short chat can finish before the last letter is due)
    if (!s.chipsIn) { s.chips.forEach((b, i) => { if (!b.alive && t > .5 + i * .12) { b.alive = true; b.born = t; b.s = 0; b.x = rnd(s.zone.x0 + 30, s.zone.x1 - 30); b.y = s.zone.y1 - 20; b.vy = -rnd(100, 200); b.vx = 0; } }); if (s.chips.every(b => b.alive)) s.chipsIn = true; }
    if (m !== 1 && !s.gathered && t > 2.0) { s.gathered = true; Sfx.play("gather", { gain: .55 }); }
    s.items.forEach(b => { if (!b.alive && b.respawnAt && t > b.respawnAt) { b.respawnAt = 0; Object.assign(b, makeBubble(s, bubbleSpec(m, b.id + 50), s.k * 1.15, b.id)); if (m === 1) b.inside = true; spawn(s, b, t, m === 1 ? "chat" : "edge"); Sfx.play("pop", { rate: rnd(.9, 1.3), gain: m === 1 ? .18 : .35, lp: m === 1 ? 1200 : 0 }); } });
    if (s.introDone && t > (s.nextChat || 0)) {   // keep the conversation going
      s.nextChat = t + (m === 1 ? rnd(.6, 1.2) : rnd(2.2, 3.6));
      if (m !== 1 && t > 4) { const live = s.items.filter(b => b.alive && !b.pop && !b.grabbed); if (live.length) { const old = live.reduce((a, b) => a.born < b.born ? a : b); popBubble(s, old, t, false); } }
    }
    // title: real text once the chips have landed
    if (!s.titleShown && s.chips.length && s.chips.every(b => b.chipFade > .99)) { showTitle(s, true); }
    if (!s.titleShown && !s.chips.length && t > 3) showTitle(s, true);
    if (!s.titleShown && t - Math.max(0, s.scatterT) > 6) showTitle(s, true);   // failsafe: the real title never stays hidden
    // hold → charge (public / user) or knock (private, on the door)
    if (f.down && !f.moved && now - f.startT > 350 && (m === 0 || m === 2)) {
      if (!s.charging) { s.charging = true; Sfx.chargeStart(); }
      s.charge = Math.min(1, s.charge + dt / 1.4);
      const lvl = Math.floor(s.charge * 4 + 1e-6); if (lvl > s.chargeLevel) { s.chargeLevel = lvl; Buzz.fire([8, 12, 18, 26][lvl - 1] || 26, Math.min(3, lvl), s); }
    }
    if (m === 1 && f.down && !f.moved && !f.knocked && now - f.startT > 650 && inDoor(s, f.x, f.y)) knock(s, now);
    if (s.dom.door) s.dom.door.classList.toggle("show", now < s.doorBubbleUntil);
    // tilt: parallax + gravity; mouse hover gives a gentle parallax on desktop
    let tx = 0, ty = 0;
    if (gyro.active) { tx = clamp(gyro.gamma / 30); ty = clamp((gyro.beta - 60) / 30); s.tilt = { x: tx, y: ty }; } else { s.tilt = null; if (f.hover && !f.down) { tx = clamp((f.x - s.cx) / 300) * .5; ty = clamp((f.y - s.cy) / 300) * .5; } }
    const k = Math.min(1, dt * 4); s.par.x += (tx - s.par.x) * k; s.par.y += (ty - s.par.y) * k;
    s.glow *= Math.exp(-dt * 2.2);
    s.avatarS = m === 1 ? 0 : s.settled ? 1 : springTo(s, "av", t > 1.9 ? 1 : 0, dt);
  }
  function springTo(s, key, target, dt) { const st = s[key] || (s[key] = { x: 0, v: 0 }); st.v += ((target - st.x) * 180 - st.v * 11) * dt; st.x += st.v * dt; return Math.max(0, st.x); }

  /* ---------------------------------------------------------------- draw */
  function avatarSprite(s) {
    if (s.avSpr && s.avSpr.r === s.ra && s.avSpr.k === s.k) return s.avSpr.c;
    const r = s.ra, k = s.k * 1.2, c = document.createElement("canvas"); c.width = c.height = Math.ceil((r * 2 + 40) * k);
    const g = c.getContext("2d"); g.scale(k, k); g.translate(r + 20, r + 20);
    g.save(); g.shadowColor = "rgba(0,0,0,.4)"; g.shadowBlur = 18; g.shadowOffsetY = 6; g.fillStyle = "#222"; g.beginPath(); g.arc(0, 0, r, 0, 6.3); g.fill(); g.restore();
    g.save(); g.beginPath(); g.arc(0, 0, r, 0, 6.3); g.clip();
    if (s.mode === 0 || s.mode === 2) {
      // The real avatar (public rooms, through /_a/ on this origin) when it has loaded; otherwise the name's first
      // character on a brand gradient; a user card without a name shows Zymi.
      const img = s.avatarImg && s.avatarImg.complete && s.avatarImg.naturalWidth ? s.avatarImg : null;
      if (img) {
        const iw = img.naturalWidth, ih = img.naturalHeight, side = Math.min(iw, ih);
        g.drawImage(img, (iw - side) / 2, (ih - side) / 2, side, side, -r, -r, r * 2, r * 2);
      } else {
        const lg = g.createLinearGradient(-r, -r, r, r);
        if (s.mode === 0) { lg.addColorStop(0, "#DDE9CE"); lg.addColorStop(1, "#9DB98F"); } else { lg.addColorStop(0, "#FFD9C2"); lg.addColorStop(1, "#E9A98E"); }
        g.fillStyle = lg; g.fillRect(-r, -r, r * 2, r * 2);
        const initial = s.initial ? [...s.initial][0] : "";
        if (initial) {
          g.fillStyle = s.mode === 0 ? "#2F4A33" : "#5b3326"; g.font = `700 ${r * .85}px -apple-system, "PingFang SC", sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(initial.toUpperCase(), 0, r * .06);
        } else if (mascot.complete && mascot.naturalWidth) {
          const w = r * 1.5, h = w * mascot.naturalHeight / mascot.naturalWidth; g.drawImage(mascot, -w / 2, -h / 2 + r * .08, w, h);
        }
      }
    } else {
      g.fillStyle = "#2B2D31"; g.fillRect(-r, -r, r * 2, r * 2);
      g.setLineDash([6, 7]); g.strokeStyle = "rgba(245,244,240,.45)"; g.lineWidth = 2.5; rr(g, -r * .62, -r * .42, r * 1.24, r * .84, r * .3); g.stroke(); g.setLineDash([]);
      g.fillStyle = "rgba(245,244,240,.8)"; g.font = `700 ${r * .5}px -apple-system, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("?", 0, r * .02);
    }
    g.restore();
    g.strokeStyle = "rgba(245,244,240,.85)"; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, r - 1.5, 0, 6.3); g.stroke();
    s.avSpr = { c, r, k: s.k }; return c;
  }
  function drawDoor(s, g, t) {
    const d = s.door, w = s.win;
    // warm light leaking out around the door
    const gl = g.createRadialGradient(s.cx, s.cy, d.w * .2, s.cx, s.cy, d.h * 1.1); gl.addColorStop(0, "rgba(255,206,140,.22)"); gl.addColorStop(1, "rgba(255,206,140,0)"); g.fillStyle = gl; g.fillRect(s.cx - d.h * 1.1, s.cy - d.h * 1.1, d.h * 2.2, d.h * 2.2);
    const fl = g.createRadialGradient(s.cx, d.y + d.h, 2, s.cx, d.y + d.h, d.w * .9); fl.addColorStop(0, "rgba(255,200,130,.35)"); fl.addColorStop(1, "rgba(255,200,130,0)");
    g.fillStyle = fl; g.fillRect(s.cx - d.w, d.y + d.h, d.w * 2, d.w);                                               // light spilling from under the door
    // the door itself: soft felt-green, rounded top
    g.save(); g.shadowColor = "rgba(0,0,0,.45)"; g.shadowBlur = 20; g.shadowOffsetY = 8;
    const dg = g.createLinearGradient(d.x, 0, d.x + d.w, 0); dg.addColorStop(0, "#56664F"); dg.addColorStop(1, "#45523F"); g.fillStyle = dg;
    g.beginPath(); g.moveTo(d.x, d.y + d.h); g.lineTo(d.x, d.y + d.w / 2); g.arc(d.x + d.w / 2, d.y + d.w / 2, d.w / 2, Math.PI, 0); g.lineTo(d.x + d.w, d.y + d.h); g.closePath(); g.fill(); g.restore();
    // window: warm room light behind frosted glass
    g.save(); g.beginPath(); g.moveTo(w.x, w.y + w.h); g.lineTo(w.x, w.y + w.w / 2); g.arc(w.x + w.w / 2, w.y + w.w / 2, w.w / 2, Math.PI, 0); g.lineTo(w.x + w.w, w.y + w.h); g.closePath(); g.clip();
    const lg = g.createLinearGradient(0, w.y, 0, w.y + w.h); lg.addColorStop(0, "#FFE2B3"); lg.addColorStop(1, "#F0B278"); g.fillStyle = lg; g.fillRect(w.x, w.y, w.w, w.h);
    const knockGlow = Math.exp(-Math.max(0, t - s.knockT) * 3) * (t >= s.knockT ? 1 : 0);
    for (const b of s.items) drawBubble(s, g, b, t);   // the chatter, behind the glass
    g.fillStyle = `rgba(255,240,215,${.3 - knockGlow * .12})`; g.fillRect(w.x, w.y, w.w, w.h);                          // frost
    if (!s.frost) { const c = document.createElement("canvas"); c.width = c.height = 64; const q = c.getContext("2d"), id = q.createImageData(64, 64); for (let i = 0; i < id.data.length; i += 4) { const v = 200 + Math.random() * 55; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 26; } q.putImageData(id, 0, 0); s.frost = g.createPattern(c, "repeat"); }
    g.fillStyle = s.frost; g.fillRect(w.x, w.y, w.w, w.h);
    g.restore();
    g.strokeStyle = "rgba(245,228,190,.55)"; g.lineWidth = 2; g.beginPath(); g.moveTo(w.x, w.y + w.h); g.lineTo(w.x, w.y + w.w / 2); g.arc(w.x + w.w / 2, w.y + w.w / 2, w.w / 2, Math.PI, 0); g.lineTo(w.x + w.w, w.y + w.h); g.closePath(); g.stroke();
    g.fillStyle = "#E9CF96"; g.beginPath(); g.arc(d.x + d.w * .82, d.y + d.h * .72, Math.max(3.5, d.w * .045), 0, 6.3); g.fill();          // knob
  }
  function drawBubble(s, g, b, t) {
    if (!b.alive || b.s < .02) return;
    const sp = b.spr, px = s.par.x * b.depth * 14, py = s.par.y * b.depth * 10;
    g.save(); g.translate(b.x + px, b.y + py); g.rotate(b.rot); g.scale(b.s, b.s); g.globalAlpha = b.alpha * (b.inside ? .9 : 1);
    if (b.chip) {
      const fade = b.chipFade || 0;
      if (fade < 1) { g.globalAlpha = (1 - fade); g.drawImage(sp.c, -sp.w / 2 - sp.pad, -sp.h / 2 - sp.pad, sp.w + sp.pad * 2, sp.h + sp.pad * 2); }
      g.globalAlpha = s.titleShown ? Math.max(0, b.alpha) : 1;
      g.drawImage(b.glyph.c, -sp.w / 2, -sp.h / 2, sp.w, sp.h);
    } else g.drawImage(sp.c, -sp.w / 2 - sp.pad, -sp.h / 2 - sp.pad, sp.w + sp.pad * 2, sp.h + sp.pad * 2);
    g.restore();
  }
  function draw(s, t) {
    const g = s.g, k = s.k; s.time = t;
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, s.W, s.H);
    // ripples
    for (const r of s.ripples) { const a = t - r.t; if (a > 1.2 || a < 0) continue; g.strokeStyle = `rgba(244,228,182,${.5 * (1 - a / 1.2)})`; g.lineWidth = 2; g.beginPath(); g.arc(r.x, r.y, 20 + a * 220, 0, 6.3); g.stroke(); }
    if (s.mode === 1) drawDoor(s, g, t);
    else {
      const av = s.avatarS || 0;
      if (av > .01) {
        const glow = .25 + .55 * s.charge + .6 * s.glow, gr = g.createRadialGradient(s.cx, s.cy, s.ra * .8, s.cx, s.cy, s.ra * (2.1 + s.charge * .6));
        gr.addColorStop(0, `rgba(244,228,182,${glow * av})`); gr.addColorStop(1, "rgba(244,228,182,0)"); g.fillStyle = gr; g.fillRect(s.cx - s.ra * 3, s.cy - s.ra * 3, s.ra * 6, s.ra * 6);
        const c = avatarSprite(s), sz = (s.ra * 2 + 40) * av * (1 + .05 * s.charge);
        g.save(); g.globalAlpha = Math.min(1, av * 1.5); g.translate(s.cx + s.par.x * 4, s.cy + s.par.y * 3); g.drawImage(c, -sz / 2, -sz / 2, sz, sz); g.restore();
      }
      const order = s.items.slice().sort((a, b) => a.depth - b.depth);
      for (const b of order) drawBubble(s, g, b, t);
    }
    for (const b of s.chips) drawBubble(s, g, b, t);
    // emoji bits from pops and bursts
    g.textAlign = "center"; g.textBaseline = "middle";
    s.bits = s.bits.filter(p => t - p.t < 1.3);
    for (const p of s.bits) { const a = t - p.t; g.globalAlpha = 1 - a / 1.3; g.font = `${p.sz}px 'Apple Color Emoji','Segoe UI Emoji',sans-serif`; g.save(); g.translate(p.x + p.vx * a, p.y + p.vy * a + 260 * a * a); g.rotate(p.rot * a); g.fillText(p.e, 0, 0); g.restore(); }
    g.globalAlpha = 1;
  }
  function loop(s, now) {
    if (!s.alive) return;
    const raw = now - s.last, dt = Math.min(.033, raw / 1000); s.last = now; s.ema += (Math.min(raw, 250) - s.ema) * .08; s.frames++;   // fps from the real frame time (dt is capped for the physics only)
    const t = (now - s.t0) / 1000;
    update(s, dt, t, now); physics(s, dt, t, false); chips(s, dt, t);
    if (s.titleShown) s.chips.forEach(b => { b.alpha = Math.max(0, (b.alpha == null ? 1 : b.alpha) - dt * 3); });
    else s.chips.forEach(b => { b.alpha = 1; });
    draw(s, t);
    if (now - s.lastAdapt > 1000 && s.frames > 30) {
      s.lastAdapt = now; const fps = 1000 / s.ema;
      if (fps < 30 && s.k <= 1) { if (++s.slow >= 4) { s.still = true; s.reduced = true; settle(s); draw(s, 30); s.fallback = "too slow"; report(s); startHoldTick(s); return; } } else s.slow = 0;
      if (fps < 50 && s.k > 1) { s.k = Math.max(1, s.k * .8); s.lastDown = now; layoutKeep(s); }
      else if (fps > 58.5 && now - s.lastDown > 6000 && s.k < s.maxK) { s.k = Math.min(s.maxK, s.k * 1.15); layoutKeep(s); }
      report(s);
    }
    s.raf = requestAnimationFrame(t2 => loop(s, t2));
  }
  function layoutKeep(s) { s.canvas.width = Math.round(s.W * s.k); s.canvas.height = Math.round(s.H * s.k); }
  function report(s) {
    ZG.stats = { fps: s.still ? 0 : Math.round(1000 / s.ema), scale: +s.k.toFixed(2), px: s.canvas.width * s.canvas.height, n: s.items.length + s.chips.length, renderer: "canvas 2d", still: !!s.still, fallback: s.fallback || null };
    s.onStats && s.onStats(ZG.stats);
  }
  function startHoldTick(s) {
    const tick = () => {
      if (S !== s) return; const now = performance.now(), f = s.f;
      if (f.down && !f.moved && now - f.startT > 350 && (s.mode === 0 || s.mode === 2) && !s.ctaPassive) { s.ctaPassive = true; highlightCta(s); }
      if (s.mode === 1 && f.down && !f.moved && !f.knocked && now - f.startT > 650 && inDoor(s, f.x, f.y)) knock(s, now);
      if (s.dom.door) s.dom.door.classList.toggle("show", now < s.doorBubbleUntil);
      s.holdRaf = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(s.holdRaf); s.holdRaf = requestAnimationFrame(tick);
  }

  /* ================================================================ sensors / public API (same shape as ZE / ZF) */
  addEventListener("deviceorientation", e => { if (e.beta == null || gyro.sim) return; gyro.active = true; gyro.beta = e.beta; gyro.gamma = e.gamma; });
  addEventListener("devicemotion", e => { const a = e.acceleration && e.acceleration.x != null ? e.acceleration : null; if (!a) return; const mag = Math.hypot(a.x || 0, a.y || 0, a.z || 0), now = performance.now(); if (mag > 14 && now - gyro.lastShake > 1000) { gyro.lastShake = now; shake(S); } });
  ZG.requestMotion = async function () {
    const out = {};
    try { if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function") out.orientation = await DeviceOrientationEvent.requestPermission(); } catch (e) { out.orientation = "error"; }
    try { if (window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === "function") out.motion = await DeviceMotionEvent.requestPermission(); } catch (e) { out.motion = "error"; }
    return out;
  };
  ZG.needsMotionPermission = () => !!(window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function");
  ZG.sim = function (o) { if (!o) { gyro.sim = false; gyro.active = false; return; } gyro.sim = true; gyro.active = true; gyro.beta = o.beta; gyro.gamma = o.gamma; };
  ZG.shake = () => shake(S);
  // Sound is on by default (Sfx.wanted). Browsers start audio only inside a user gesture, so the first touch, click
  // or key press anywhere unlocks it and plays a short catch-up of the opening pops before the ambience; the switch
  // only changes the preference. iOS WebKit has unlocked on touchend rather than pointerdown in some versions, so
  // every listed event retries until the context reports "running".
  Sfx.wanted = true;
  const catchUp = s => Sfx.ready.then(() => {
    if (!Sfx.on || S !== s) return;
    const lp = s.mode === 1 ? 1200 : 0;
    [0, .09, .2].forEach((at, i) => Sfx.play("pop", { rate: .9 + i * .14, gain: s.mode === 1 ? .22 : .4, at, lp }));
    if (s.mode !== 1) Sfx.play("gather", { gain: .5, at: .32 });
  });
  const UNLOCK = ["pointerdown", "touchend", "click", "keydown"];
  function unlock(e) {
    if (!Sfx.wanted) return;                                   // switched off before any gesture: nothing to unlock
    if (e.target && e.target.closest && e.target.closest('[data-e="sound"]')) return;  // the switch handles itself
    const s = S; if (!s) return;                               // another direction is showing (prototype only)
    const first = !Sfx.on;
    if (!Sfx.enable()) return;
    if (first) Sfx.ambient(s.mode);
    Sfx.ctx.resume().then(() => {
      if (Sfx.ctx.state !== "running") return;
      UNLOCK.forEach(t => removeEventListener(t, unlock, true));
      Sfx.unlocked = true;
      if (first) catchUp(s);
    });
  }
  UNLOCK.forEach(t => addEventListener(t, unlock, true));
  ZG.soundWanted = () => Sfx.wanted;
  ZG.setSound = function (on) {
    Sfx.wanted = !!on;
    if (on) { if (!Sfx.enable()) return Sfx.wanted; Sfx.unlocked = true; UNLOCK.forEach(t => removeEventListener(t, unlock, true)); if (S) Sfx.ambient(S.mode); }
    else Sfx.disable();
    return Sfx.wanted;
  };
  // pause without dropping the preference (the prototype mutes G while another direction is showing)
  ZG.pauseSound = () => Sfx.disable();
  ZG._chips = () => S ? S.chips.map(b => ({ x: Math.round(b.x), y: Math.round(b.y), tx: Math.round(b.tx), ty: Math.round(b.ty), fade: +(b.chipFade || 0).toFixed(2), alive: b.alive })) : null;
  ZG.debug = function () {
    const s = S; if (!s) return null;
    return { mode: s.mode, charge: +s.charge.toFixed(2), bursts: s.bursts, taps: s.taps, pops: s.pops, grabs: s.grabs, shakes: s.shakes, knocks: s.knocks,
      alive: s.items.filter(b => b.alive && !b.pop).length, n: s.items.length, chips: s.chips.length, titleShown: s.titleShown, doorBubble: !!(s.dom.door && s.dom.door.classList.contains("show")),
      cta: !!(s.dom.cta && s.dom.cta.classList.contains("e-cta")), vibrate: Buzz.log.slice(-12), sound: Sfx.on, still: !!s.still, fallback: s.fallback || null,
      centroid: (() => { const l = s.items.filter(b => b.alive && !b.pop); return l.length ? [Math.round(l.reduce((a, b) => a + b.x, 0) / l.length - s.cx), Math.round(l.reduce((a, b) => a + b.y, 0) / l.length - s.cy)] : null; })(), tilt: s.tilt, gyro: { ...gyro },
      grabbed: s.f.grab ? { x: Math.round(s.f.grab.x), y: Math.round(s.f.grab.y), fx: Math.round(s.f.x), fy: Math.round(s.f.y) } : null };
  };
  ZG.bubbleAt = function (i) { const s = S; if (!s) return null; const live = s.items.filter(b => b.alive && !b.pop && !b.inside && b.s > .9); const b = live[i % Math.max(1, live.length)]; if (!b) return null; const lr = s.layer.getBoundingClientRect(); return { x: b.x + lr.left, y: b.y + lr.top, id: b.id }; };
  ZG.bench = function (n = 60) { const s = S; if (!s) return null; let t = s.time || 6; const a = performance.now(); for (let i = 0; i < n; i++) { t += 1 / 60; update(s, 1 / 60, t, performance.now()); physics(s, 1 / 60, t, false); chips(s, 1 / 60, t); draw(s, t); } try { s.g.getImageData(0, 0, 1, 1); } catch (e) { /* the mascot sprite taints the canvas on file://; drawing has still been flushed by then */ } return { msPerFrame: (performance.now() - a) / n, w: s.canvas.width, h: s.canvas.height, scale: s.k, n: s.items.length + s.chips.length }; };
  ZG.setScale = function (k) { const s = S; if (s) { s.k = k; s.maxK = Math.max(s.maxK, k); layoutKeep(s); s.avSpr = null; } };
  document.addEventListener("visibilitychange", () => { const s = S; if (!s || s.still) return; if (document.hidden) { cancelAnimationFrame(s.raf); Sfx.ctx && Sfx.ctx.suspend(); } else { s.last = performance.now(); s.raf = requestAnimationFrame(t => loop(s, t)); if (Sfx.on) Sfx.ctx.resume(); } });
  window.ZG = ZG;
})();

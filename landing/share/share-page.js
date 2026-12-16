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

// The share page in design G ("bubble group chat", item 348) for public rooms, user links and rejected links, and in
// direction ① "frosted glass" for every other room link: private, missing or another server's, one page for all
// (SPEC-deeplink.md §6.5, round 9). What it shows comes from the server's data block (#share-data): a public
// room's name, topic, member count, encryption and avatar path; a user's display name; otherwise nothing at all.
// Every text goes in with textContent, every custom property through CSSOM (the CSP has no 'unsafe-inline'),
// and the only requests are this origin's own files.

const COPY = {
    zh: {
        publicEyebrow: "公开群", untitled: "公开群聊", members: "位成员", e2e: "端到端加密",
        lockedEyebrow: "仅限受邀成员", lockedTitle: "这个群需要成员邀请才能加入",
        lockedBody: "它不对外公开，或者链接已经失效。群信息只对成员可见；如果有人邀请了你，在 Zymi 中打开就能看到。",
        userEyebrow: "Zymi 名片", userUnnamed: "Zymi 用户", userBody: "在 Zymi 上和 TA 打个招呼。", view: "在 Zymi 中查看",
        invalidEyebrow: "链接无效", updateEyebrow: "需要更新",
        hintPublic: "戳气泡 · 拖着玩 · 按住聚拢", hintInvalid: "戳戳看",
        tagline: ["杂事、计划和待办。接下来，交给 ", "Zymi", "。"],
        soundOn: "关闭声音", soundOff: "打开声音", motion: "体感", motionDenied: "体感未授权",
        // ① frosted glass: the title by phrase, each word with the emoji it turns into ("!" marks the one shown once).
        fogPhrases: [[["这个群", "laugh"]], [["需要", "think"], ["成员", "smile"], ["邀请", "gift!"]], [["才能", "sparkles"], ["加入", "party"]]],
        fogHint: ["用手指擦一擦玻璃", "移动鼠标擦一擦玻璃"], getZymi: "下载 Zymi",
    },
    en: {
        publicEyebrow: "Public group", untitled: "Public group chat", members: "members", e2e: "End-to-end encrypted",
        lockedEyebrow: "Members only", lockedTitle: "Joining this group needs an invitation",
        lockedBody: "It isn't public, or the link no longer works. Only members can see the group. If someone invited you, open it in Zymi to see it.",
        userEyebrow: "Zymi card", userUnnamed: "A Zymi user", userBody: "Say hi in Zymi.", view: "View in Zymi",
        invalidEyebrow: "Link not valid", updateEyebrow: "Update needed",
        hintPublic: "Tap a bubble · drag · press and hold", hintInvalid: "Give it a poke",
        tagline: ["Chores, plans and to-dos. Leave the rest to ", "Zymi", "."],
        soundOn: "Turn sound off", soundOff: "Turn sound on", motion: "Motion", motionDenied: "Motion not allowed",
        fogPhrases: [[["Joining", "party"], ["this", "smile"], ["group", "laugh"]], [["needs", "think"], ["an", "sparkles"], ["invitation", "gift!"]]],
        fogHint: ["Wipe the glass with your finger", "Move the mouse to wipe the glass"], getZymi: "Get Zymi",
    },
};

const SVG_NS = "http://www.w3.org/2000/svg";
const ICONS = {
    open: ["M7 17L17 7M9 7h8v8"],
    down: ["M12 4v11M7 10.5l5 5 5-5M5 20h14"],
    shield: ["M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z", "M9 12l2 2 4-4"],
    soundOn: ["M4 9.5h3.5L12 5.5v13l-4.5-4H4z", "M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"],
    soundOff: ["M4 9.5h3.5L12 5.5v13l-4.5-4H4z", "M16 9.5l5 5M21 9.5l-5 5"],
    lock: ["M7 11V8a5 5 0 0 1 10 0v3", "M5 11h14v10H5z"],
    tilt: ["M3 8a9 9 0 0 0 0 8M21 8a9 9 0 0 1 0 8", "M9.2 3.6l7.3 1.8a2 2 0 0 1 1.5 2.4l-3.3 13.2a2 2 0 0 1-2.4 1.5l-7.3-1.8a2 2 0 0 1-1.5-2.4l3.3-13.2a2 2 0 0 1 2.4-1.5z"],
};

function icon(name) {
    const svg = document.createElementNS(SVG_NS, "svg");
    for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
    for (const d of ICONS[name]) { const p = document.createElementNS(SVG_NS, "path"); p.setAttribute("d", d); svg.append(p); }
    return svg;
}

function el(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) {
        if (key === "delay") node.style.setProperty("--d", `${value}ms`);
        else node.setAttribute(key, value);
    }
    for (const child of children) if (child !== null && child !== undefined && child !== false) node.append(child);
    return node;
}

/** The title as one span per character, which the bubbles spell before the real text fades in. */
function title(text) {
    const h1 = el("h1", { class: "b-title f-wait" });
    // Latin words stay whole (one nowrap span each), so a line breaks between words; CJK breaks anywhere.
    let i = 0;
    for (const token of text.match(/[\p{Script=Latin}\p{N}'’.,!?&-]+|\s+|./gu) ?? []) {
        if (/^\s+$/.test(token)) { h1.append(" "); i += token.length; continue; }
        const chars = [...token].map(ch => { const span = el("span", { class: "ch" }, ch); span.style.setProperty("--i", String(i++)); return span; });
        if (chars.length === 1) h1.append(chars[0]); else h1.append(el("span", { class: "w" }, ...chars));
    }
    return h1;
}

/** On a phone the bubbles' layer reaches down past the title, which they spell first. */
function sizeLayer() {
    const layer = document.querySelector(".gl-layer"), stage = document.querySelector(".b-stage"), heading = document.querySelector(".b-title");
    if (!layer || !stage) return;
    let h = stage.offsetHeight + 48;
    if (heading) h = Math.max(h, heading.getBoundingClientRect().bottom - layer.getBoundingClientRect().top + 70);
    layer.style.height = innerWidth < 900 ? `${h}px` : "";
}

/** Appends the nodes that exist (`append(null)` would print "null"). */
const put = (parent, ...nodes) => parent.append(...nodes.filter(n => n !== null && n !== undefined && n !== false));

const loaded = {};
/** The stylesheets, then the sounds and the scene: same-origin files only (script-src 'self', style-src 'self').
 * The locked page is direction ① "frosted glass" (fog.css, fog.js); every other page is design G. */
function loadAssets(kind) {
    if (loaded[kind]) return loaded[kind];
    const sheet = href => document.querySelector(`link[href="${href}"]`) ? Promise.resolve() : new Promise((resolve, reject) => {
        const link = el("link", { rel: "stylesheet", href });
        link.addEventListener("load", resolve, { once: true }); link.addEventListener("error", reject, { once: true });
        document.head.append(link);
    });
    const script = src => document.querySelector(`script[src="${src}"]`) ? Promise.resolve() : new Promise((resolve, reject) => {
        const s = el("script", { src });
        s.addEventListener("load", resolve, { once: true }); s.addEventListener("error", reject, { once: true });
        document.head.append(s);
    });
    const css = kind === "fog" ? Promise.all([sheet("/share/share.css"), sheet("/share/fog.css")]) : sheet("/share/share.css");
    const scripts = script("/share/g-sfx.js").then(() => script(kind === "fog" ? "/share/fog.js" : "/share/g-bubbles.js"));
    loaded[kind] = { css, scripts };
    return loaded[kind];
}

/** The locked title: one block per phrase (they come in by phrase), one span per word with its emoji. */
function fogTitle(c, lang) {
    const h1 = el("h1", { class: "fg-title", "aria-label": c.lockedTitle });
    let n = 0;
    c.fogPhrases.forEach((phrase, i) => {
        if (i && lang === "en") h1.append(" ");
        const inner = el("span", { class: "ph-in" });
        inner.style.setProperty("--i", String(i));
        phrase.forEach(([text, emoji], j) => {
            if (j && lang === "en") inner.append(" ");
            const short = lang === "en" ? text.length <= 4 : text.length <= 1;
            const word = el("span", { class: short ? "w short" : "w" }, el("span", { class: "wg" }, text), el("img", { class: "wo", src: `/share/emoji/${emoji.replace("!", "")}.webp`, alt: "", draggable: "false" }));
            if (emoji.endsWith("!")) word.dataset.tease = "1";
            word.style.setProperty("--r", `${n++ % 2 ? 9 : -8}deg`);
            inner.append(word);
        });
        h1.append(el("span", { class: "ph", "aria-hidden": "true" }, inner));
    });
    return h1;
}

/** The server's data block, or the most a page may assume without one: nothing. */
export function shareData() {
    const node = document.getElementById("share-data");
    try { return node ? JSON.parse(node.textContent) : null; } catch { return null; }
}

/**
 * Renders the page. `view`: {page: "public"|"locked"|"user"|"invalid", data, lang, t (page.js's TEXT[lang]),
 * heading (rejects: page.js's message), lead, offers [{platform, url}], stores [[platform, url]], openLabel,
 * onLanguage()}.
 */
export async function renderShare(view) {
    const fog = view.page === "locked";
    const { css, scripts } = loadAssets(fog ? "fog" : "g");
    await css;
    // One design at a time: landing.css styles the same element names differently.
    const base = document.querySelector('link[href="/landing.css"]');
    if (base) base.disabled = true;
    const c = COPY[view.lang];
    const t = view.t;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.ZG && ZG.stop();
    window.ZFOG && ZFOG.stop();
    const fogCss = document.querySelector('link[href="/share/fog.css"]');
    if (fogCss) fogCss.disabled = !fog;

    document.body.dataset.dir = "g";
    document.body.dataset.page = fog ? "private" : view.page;
    document.documentElement.classList.toggle("rm", reduced);

    // Top bar: sound (on by default, unlocked by the first gesture), motion permission on iOS, language.
    const Z = () => fog ? window.ZFOG : window.ZG;
    const soundButton = el("button", { type: "button", class: "e-btn icon", "data-e": "sound" });
    const paintSound = () => {
        const on = Z() ? Z().soundWanted() : true;
        soundButton.setAttribute("aria-pressed", String(on)); soundButton.setAttribute("aria-label", on ? c.soundOn : c.soundOff);
        soundButton.replaceChildren(icon(on ? "soundOn" : "soundOff"));
    };
    soundButton.addEventListener("click", () => { if (Z()) { Z().setSound(!Z().soundWanted()); paintSound(); } });
    paintSound();
    const tools = el("span", { class: "e-tools" });
    const language = el("button", { type: "button", class: "lang" }, t.language);
    language.addEventListener("click", view.onLanguage);
    tools.append(soundButton, language);
    const top = el("header", { class: "top in", delay: 0 }, el("span", { class: "wordmark" }, "zymi"), tools);

    if (fog) return renderFog(view, c, t, top, tools, scripts, paintSound, reduced);

    // The panel.
    const panel = el("section", { class: "b-panel" });
    const actions = el("div", { class: "b-actions" });
    for (const offer of view.offers) {
        actions.append(el("a", { class: "btn btn-primary button", href: offer.url, "data-platform": offer.platform }, icon("open"), view.offers.length > 1 ? t.openOn[offer.platform] : view.openLabel));
    }
    for (const [platform, url] of view.stores) actions.append(el("a", { class: "btn btn-ghost store", href: url, "data-store": platform }, icon("down"), t.download[platform]));
    const tagline = el("p", { class: "tagline in", delay: 980 }, c.tagline[0], el("b", {}, c.tagline[1]), c.tagline[2]);
    const after = () => [
        view.page === "invalid" ? null : view.offers.length ? el("div", { class: "in", delay: 820 }, actions) : el("p", { class: "b-body in", delay: 820 }, t.noHandoff),
        view.page === "invalid" ? null : el("p", { class: "hint in", delay: 900 }, view.offers.length ? t.noApp : ""),
        tagline,
    ];
    const eyebrow = text => el("span", { class: "b-eyebrow in", delay: 200 }, el("span", { class: "dot" }), text);

    let extra = null, hint = c.hintPublic, initial = "", avatar = null;
    if (view.page === "public") {
        const room = view.data.room;
        const name = room.name || c.untitled;
        initial = room.name || "";
        const stats = el("div", { class: "b-stats in", delay: 700 });
        if (room.members !== null && room.members !== undefined) stats.append(el("div", { class: "b-stat" }, el("div", { class: "num" }, String(room.members)), el("div", { class: "lbl" }, c.members)));
        if (room.encrypted) stats.append(el("div", { class: "b-stat" }, el("div", { class: "num" }, icon("shield")), el("div", { class: "lbl" }, c.e2e)));
        put(panel, eyebrow(c.publicEyebrow), title(name), room.topic ? el("p", { class: "b-body in", delay: 600 }, room.topic) : null, stats.childNodes.length ? stats : null, ...after());
        if (room.avatar && /^\/_a\/[A-Za-z0-9_.-]+$/.test(room.avatar)) { avatar = new Image(); avatar.src = room.avatar; }
    } else if (view.page === "user") {
        const name = view.data?.user?.name || "";
        initial = name;
        extra = el("div", { class: "f-peek" }, el("img", { src: "/share/zymi-head.png", alt: "" }));
        put(panel, eyebrow(c.userEyebrow), title(name || c.userUnnamed), el("p", { class: "b-body in", delay: 500 }, c.userBody), ...after());
    } else {
        hint = c.hintInvalid;
        extra = el("div", { class: "f-peek tilt" }, el("img", { src: "/share/zymi-head.png", alt: "" }));
        put(panel, eyebrow(view.reject === "malformed" ? c.invalidEyebrow : c.updateEyebrow), title(view.heading), el("p", { class: "b-body in", delay: 600 }, view.lead), ...after());
    }

    const layer = el("div", { class: "gl-layer" }, el("canvas", { id: "gl" }), el("div", { class: "gl-shade" }), el("span", { class: "e-touch" }));
    const stage = el("div", { class: "b-stage" }, el("div", { class: "gl-anchor", "data-center": "" }, extra), el("span", { class: "e-hint" }, hint));
    const main = el("main", { class: "b gl" }, layer, stage, panel);
    const app = el("div", { id: "app" }, top, main);
    document.getElementById("app")?.remove();
    document.querySelector("body > main")?.setAttribute("hidden", "");
    document.body.append(app);

    try { await scripts; } catch { return; } // without the bubbles the page still reads and its buttons still work
    if (!window.ZG) return;
    paintSound();
    if (ZG.needsMotionPermission() && matchMedia("(pointer: coarse)").matches) {
        const motion = el("button", { type: "button", class: "e-btn", "data-e": "motion" }, icon("tilt"), c.motion);
        motion.addEventListener("click", async () => {
            const r = await ZG.requestMotion();
            if (r.orientation === "granted") motion.remove(); else motion.textContent = c.motionDenied;
        });
        tools.prepend(motion);
    }
    sizeLayer();
    ZG.start({
        page: view.page, reduced, forceFallback: false,
        canvas: layer.querySelector("canvas"), layer, anchor: stage.querySelector(".gl-anchor"), stage,
        avatarImg: avatar, initial, onStats: () => {},
    });
    if (!window.__zymiShareResize) {
        window.__zymiShareResize = true;
        let timer;
        addEventListener("resize", () => { clearTimeout(timer); timer = setTimeout(() => { if (document.querySelector(".gl-layer") && window.ZG) { sizeLayer(); ZG.resize(); } }, 150); });
    }
}

/**
 * The locked page (a private, missing or other-server room; one page for all, SPEC round 9) in direction ①
 * "frosted glass": a lively chat behind frosted glass that a finger wipes clear for a moment. Nothing on it comes
 * from the room.
 */
async function renderFog(view, c, t, top, tools, scripts, paintSound, reduced) {
    const touch = matchMedia("(hover: none)").matches;
    const actions = el("div", { class: "fg-actions" });
    let cta = null;
    for (const offer of view.offers) {
        const a = el("a", { class: "btn btn-primary button", href: offer.url, "data-platform": offer.platform }, icon("open"), view.offers.length > 1 ? t.openOn[offer.platform] : view.openLabel);
        cta = cta || a; actions.append(a);
    }
    // "Get Zymi": the store for this device once the lane has one (Q9), else zymi.app (a navigation, not a request).
    const stores = view.stores.length ? view.stores.map(([platform, url]) => [url, view.stores.length > 1 ? t.download[platform] : c.getZymi, platform]) : [["https://zymi.app/", c.getZymi, "site"]];
    for (const [url, label, platform] of stores) actions.append(el("a", { class: "btn btn-ghost store", href: url, "data-store": platform }, icon("down"), label));
    const hint = el("span", { class: "fg-hint", "aria-hidden": "true" }, c.fogHint[touch ? 0 : 1]);
    const title = fogTitle(c, view.lang);
    const panel = el("section", { class: "fg-panel" },
        hint,
        el("span", { class: "fg-chip" }, icon("lock"), c.lockedEyebrow),
        title,
        el("p", { class: "fg-body" }, c.lockedBody),
        view.offers.length ? null : el("p", { class: "fg-body" }, t.noHandoff),
        actions,
        view.offers.length ? el("p", { class: "hint" }, t.noApp) : null,
        el("p", { class: "tagline" }, c.tagline[0], el("b", {}, c.tagline[1]), c.tagline[2]));
    const canvas = el("canvas", { id: "fog" });
    const layer = el("div", { class: "fg-layer", "aria-hidden": "true" }, canvas);
    const main = el("main", { class: "fg" }, layer, panel);
    const app = el("div", { id: "app" }, top, main);
    document.getElementById("app")?.remove();
    document.querySelector("body > main")?.setAttribute("hidden", "");
    document.body.append(app);
    requestAnimationFrame(() => requestAnimationFrame(() => main.classList.add("go")));

    try { await scripts; } catch { return; } // without the scene the page still reads and its buttons still work
    if (!window.ZFOG || !main.isConnected) return;
    paintSound();
    if (ZFOG.needsMotionPermission() && matchMedia("(pointer: coarse)").matches) {
        const motion = el("button", { type: "button", class: "e-btn", "data-e": "motion" }, icon("tilt"), c.motion);
        motion.addEventListener("click", async () => {
            const r = await ZFOG.requestMotion();
            if (r.orientation === "granted") motion.remove(); else motion.textContent = c.motionDenied;
        });
        tools.prepend(motion);
    }
    ZFOG.start({ canvas, layer, title, hint, cta, reduced });
    if (!window.__zymiFogResize) {
        window.__zymiFogResize = true;
        let timer;
        addEventListener("resize", () => { clearTimeout(timer); timer = setTimeout(() => { if (document.querySelector(".fg-layer") && window.ZFOG) ZFOG.resize(); }, 150); });
    }
}

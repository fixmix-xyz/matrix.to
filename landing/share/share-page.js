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

// The share page in design G ("bubble group chat", item 348) for room and user links and rejected links
// (SPEC-deeplink.md §6.5, round 9). What it shows comes from the server's data block (#share-data): a public
// room's name, topic, member count, encryption and avatar path; a user's display name; otherwise nothing at all.
// Every text goes in with textContent, every custom property through CSSOM (the CSP has no 'unsafe-inline'),
// and the only requests are this origin's own files.

const COPY = {
    zh: {
        publicEyebrow: "公开群", untitled: "公开群聊", members: "位成员", e2e: "端到端加密",
        lockedEyebrow: "仅限受邀成员", lockedTitle: "这个群需要成员邀请才能加入",
        lockedBody: "它不对外公开，或者链接已经失效。群信息只对成员可见；如果有人邀请了你，在 Zymi 中打开就能看到。",
        door: "需要成员邀请", doorSmall: "请群里的朋友拉你进来",
        userEyebrow: "Zymi 名片", userUnnamed: "Zymi 用户", userBody: "在 Zymi 上和 TA 打个招呼。", view: "在 Zymi 中查看",
        invalidEyebrow: "链接无效", updateEyebrow: "需要更新",
        hintPublic: "戳气泡 · 拖着玩 · 按住聚拢", hintLocked: "按住门，敲一敲", hintInvalid: "戳戳看",
        tagline: ["杂事、计划和待办。接下来，交给 ", "Zymi", "。"],
        soundOn: "关闭声音", soundOff: "打开声音", motion: "体感", motionDenied: "体感未授权",
    },
    en: {
        publicEyebrow: "Public group", untitled: "Public group chat", members: "members", e2e: "End-to-end encrypted",
        lockedEyebrow: "Members only", lockedTitle: "Joining this group needs an invitation",
        lockedBody: "It isn't public, or the link no longer works. Only members can see the group. If someone invited you, open it in Zymi to see it.",
        door: "Invitation needed", doorSmall: "Ask a member to add you",
        userEyebrow: "Zymi card", userUnnamed: "A Zymi user", userBody: "Say hi in Zymi.", view: "View in Zymi",
        invalidEyebrow: "Link not valid", updateEyebrow: "Update needed",
        hintPublic: "Tap a bubble · drag · press and hold", hintLocked: "Press and hold the door to knock", hintInvalid: "Give it a poke",
        tagline: ["Chores, plans and to-dos. Leave the rest to ", "Zymi", "."],
        soundOn: "Turn sound off", soundOff: "Turn sound on", motion: "Motion", motionDenied: "Motion not allowed",
    },
};

const SVG_NS = "http://www.w3.org/2000/svg";
const ICONS = {
    open: ["M7 17L17 7M9 7h8v8"],
    down: ["M12 4v11M7 10.5l5 5 5-5M5 20h14"],
    shield: ["M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z", "M9 12l2 2 4-4"],
    soundOn: ["M4 9.5h3.5L12 5.5v13l-4.5-4H4z", "M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"],
    soundOff: ["M4 9.5h3.5L12 5.5v13l-4.5-4H4z", "M16 9.5l5 5M21 9.5l-5 5"],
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

let loaded = null;
/** share.css, then the sounds and the bubbles: same-origin files only (script-src 'self', style-src 'self'). */
function loadAssets() {
    if (loaded) return loaded;
    const css = new Promise((resolve, reject) => {
        const link = el("link", { rel: "stylesheet", href: "/share/share.css" });
        link.addEventListener("load", resolve, { once: true }); link.addEventListener("error", reject, { once: true });
        document.head.append(link);
    });
    const script = src => new Promise((resolve, reject) => {
        const s = el("script", { src });
        s.addEventListener("load", resolve, { once: true }); s.addEventListener("error", reject, { once: true });
        document.head.append(s);
    });
    const scripts = script("/share/g-sfx.js").then(() => script("/share/g-bubbles.js"));
    loaded = { css, scripts };
    return loaded;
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
    const { css, scripts } = loadAssets();
    await css;
    // One design at a time: landing.css styles the same element names differently.
    const base = document.querySelector('link[href="/landing.css"]');
    if (base) base.disabled = true;
    const c = COPY[view.lang];
    const t = view.t;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.ZG && ZG.stop();

    document.body.dataset.dir = "g";
    document.body.dataset.page = view.page === "locked" ? "private" : view.page;
    document.documentElement.classList.toggle("rm", reduced);

    // Top bar: sound (on by default, unlocked by the first gesture), motion permission on iOS, language.
    const Z = () => window.ZG;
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
    } else if (view.page === "locked") {
        hint = c.hintLocked;
        extra = el("div", { class: "g-door-bubble", "aria-hidden": "true" }, c.door, el("small", {}, c.doorSmall));
        put(panel, eyebrow(c.lockedEyebrow), title(c.lockedTitle), el("p", { class: "b-body in", delay: 700 }, c.lockedBody), ...after());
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
        page: view.page === "locked" ? "private" : view.page, reduced, forceFallback: false,
        canvas: layer.querySelector("canvas"), layer, anchor: stage.querySelector(".gl-anchor"), stage,
        avatarImg: avatar, initial, onStats: () => {},
    });
    if (!window.__zymiShareResize) {
        window.__zymiShareResize = true;
        let timer;
        addEventListener("resize", () => { clearTimeout(timer); timer = setTimeout(() => { if (document.querySelector(".gl-layer") && window.ZG) { sizeLayer(); ZG.resize(); } }, 150); });
    }
}

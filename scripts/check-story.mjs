// The Story link page, /story/<ref> (SPEC-deeplink.md round 11), against a fake stories service; evidence (pictures,
// the served pages, summary.json) in artifacts/story/<ts>/. A few seconds; it builds into its own folder, so it
// can run beside check-landing.mjs.
//
//   node scripts/check-story.mjs [--chrome "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
//
// How it can go wrong, written before the page; each is a check below:
//   W1 the page is on without its setting, or anything else changes with it
//   W2 an unknown link's page differs from an ended one's in a byte, a header or its time
//   W3 a failure (429, 500, a timeout, garbage, a state it doesn't know) says something other than the LIVE page does
//   W4 the served page, its preview or its picture's address holds the reference, or the state shows in the preview
//   W5 a log line holds the reference, in any form of the address
//   W6 the service learns more about the visitor than their address, or a visitor chooses that address themselves
//   W7 a malformed link reaches the service
//   W8 a browser or a crawler keeps, indexes or passes on the page (no-store, noindex, no-referrer)
//   W9 "Open in Zymi" doesn't hand over this link, or an ended Story still offers it
//   W10 a text is missing in a language, runs out of a small phone, or the page asks another origin for anything
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./build.js";
import { createLandingServer, loadSite, storiesFor } from "./serve.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const chrome = args.includes("--chrome") ? args[args.indexOf("--chrome") + 1] : "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const out = path.join(root, "artifacts/story", new Date().toISOString().replace(/[:.]/g, "-"));
await fs.mkdir(out, { recursive: true });
const results = [];
const check = (group, name, ok, detail = {}) => {
    results.push({ group, name, ok: Boolean(ok), ...detail });
    if (!ok) console.log(`FAIL ${group} ${name} ${JSON.stringify(detail)}`);
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const listen = server => new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`)));

// References made up here: 22 letters and digits, the case in front.
const ref = name => name.padEnd(22, "0Zq7");
const CASES = {
    live: res => json(res, 200, { state: "LIVE" }),
    ended: res => json(res, 200, { state: "ENDED" }),
    unknown: res => json(res, 200, { state: "ENDED" }),
    limited: res => json(res, 429, { error: { code: "RATE_LIMITED" } }),
    broken: res => json(res, 500, { state: "ENDED" }),
    closed: res => json(res, 401, { state: "ENDED" }),
    garbage: res => { res.writeHead(200, { "Content-Type": "application/json" }); res.end("ENDED"); },
    nothing: res => json(res, 200, null),
    newstate: res => json(res, 200, { state: "PAUSED" }),
    moved: res => { res.writeHead(302, { Location: `/public/story-links/${ref("ended")}` }); res.end(); },
    slow: () => {},
};
const json = (res, status, body) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
const asked = [];
const service = http.createServer((req, res) => {
    asked.push({ method: req.method, url: req.url, headers: req.headers });
    const name = Object.keys(CASES).find(n => req.url === `/_zymi/stories/public/story-links/${ref(n)}`);
    if (name) CASES[name](res); else json(res, 404, {});
});
const serviceOrigin = await listen(service);

const dir = await fs.mkdtemp(path.join(os.tmpdir(), "story-build-"));
await build("dev", dir);
const site = await loadSite("dev", dir);
const lines = [];
const stories = storiesFor({ LINKS_STORIES_URL: `${serviceOrigin}/_zymi/stories/` }, { timeoutMs: 700, log: line => lines.push(line) });
const on = createLandingServer(site, { log: line => lines.push(line), stories });
const off = createLandingServer(site, { stories: storiesFor({}) });
const origin = await listen(on), offOrigin = await listen(off);

function get(base, rawPath, { method = "GET", headers = {} } = {}) {
    return new Promise((resolve, reject) => {
        const started = performance.now();
        const req = http.request(`${base}/`, { path: rawPath, method, headers }, res => {
            const chunks = [];
            res.on("data", c => chunks.push(c));
            res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8"), ms: performance.now() - started }));
        });
        req.on("error", reject);
        req.end();
    });
}
const headersOf = r => JSON.stringify(Object.entries(r.headers).filter(([k]) => !["date", "connection", "keep-alive"].includes(k)).sort());
const same = (a, b) => a.status === b.status && a.body === b.body && headersOf(a) === headersOf(b);

// W1
{
    const page = await get(offOrigin, `/story/${ref("live")}`), other = await get(offOrigin, "/settings/x");
    check("W1", "off: the answer of a kind this site doesn't know", page.status === 404 && same(page, other), { status: page.status });
    check("W1", "off: the service is not asked", asked.length === 0);
    for (const value of [undefined, ""]) check("W1", `off for ${JSON.stringify(value)}`, storiesFor({ LINKS_STORIES_URL: value }) === null);
    let refused = false;
    try { storiesFor({ LINKS_STORIES_URL: "dev.example/x" }); } catch { refused = true; }
    check("W1", "an address that isn't one stops the start", refused);
    for (const p of ["/", "/task/deck", "/settings/x"]) check("W1", `${p}: the same on and off`, same(await get(origin, p), await get(offOrigin, p)));
}

// W2, W3, W8
const pages = {};
for (const name of Object.keys(CASES)) pages[name] = await get(origin, `/story/${ref(name)}`);
for (const name of ["live", "ended"]) await fs.writeFile(path.join(out, `${name}.served.html`), pages[name].body);
check("W2", "unknown and ended: the same bytes and headers", same(pages.unknown, pages.ended));
{
    const times = { unknown: [], ended: [] };
    for (let i = 0; i < 20; i++) for (const n of ["unknown", "ended"]) times[n].push((await get(origin, `/story/${ref(n)}`)).ms);
    const median = list => [...list].sort((a, b) => a - b)[10];
    check("W2", "unknown and ended: the same time", Math.abs(median(times.unknown) - median(times.ended)) < 15, { unknown: median(times.unknown), ended: median(times.ended) });
}
check("W3", "LIVE and ENDED are two pages, both 200", pages.live.status === 200 && pages.ended.status === 200 && pages.live.body !== pages.ended.body);
for (const name of ["limited", "broken", "closed", "garbage", "nothing", "newstate", "moved", "slow"]) check("W3", `${name}: the LIVE page`, same(pages[name], pages.live), { status: pages[name].status });
check("W3", "a slow service is given up on", pages.slow.ms < 1500, { ms: pages.slow.ms });
{
    const gone = createLandingServer(site, { stories: storiesFor({ LINKS_STORIES_URL: "http://127.0.0.1:9/_zymi/stories" }) });
    check("W3", "no service at all: the LIVE page", same(await get(await listen(gone), `/story/${ref("live")}`), pages.live));
    gone.close();
}
check("W8", "LIVE and ENDED: the same headers", headersOf(pages.live) === headersOf(pages.ended));
for (const [name, page] of [["live", pages.live], ["ended", pages.ended], ["malformed", await get(origin, "/story/x")]]) {
    const h = page.headers, plain = await get(origin, "/task/deck");
    check("W8", `${name}: no-store, noindex, no-referrer, the site's CSP`, h["cache-control"] === "no-store" && h["x-robots-tag"] === "noindex, nofollow"
        && h["referrer-policy"] === "no-referrer" && h["content-security-policy"] === plain.headers["content-security-policy"], h);
}
{
    const head = await get(origin, `/story/${ref("ended")}`, { method: "HEAD" });
    check("W8", "HEAD: the same headers, no body", head.status === 200 && head.body === "" && head.headers["cache-control"] === "no-store" && head.headers["x-robots-tag"] === "noindex, nofollow");
}

// W4
const headOf = html => /<head>([\s\S]*)<\/head>/.exec(html)?.[1] ?? "";
const meta = (html, name) => new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`).exec(html)?.[1];
for (const name of Object.keys(CASES)) check("W4", `${name}: no reference in the served page`, !pages[name].body.includes(ref(name)));
check("W4", "one preview for both states", headOf(pages.live.body) !== "" && headOf(pages.live.body) === headOf(pages.ended.body));
const pictureUrl = meta(pages.live.body, "og:image") ?? "";
check("W4", "the preview's title and picture", meta(pages.live.body, "og:title") === "A Zymi Story" && pictureUrl === "https://to-dev.zymi.app/story-link/picture.png", { pictureUrl });
{
    const picture = await get(origin, "/story-link/picture.png");
    check("W4", "the picture is there, and small enough for a preview", picture.status === 200 && picture.headers["content-type"] === "image/png" && site.files.get("/story-link/picture.png")?.body.length < 300_000,
        { status: picture.status, bytes: site.files.get("/story-link/picture.png")?.body.length });
    check("W4", "the page's file is not a page of its own", (await get(origin, "/story-link/index.html")).status === 404);
}

// W5, W7
{
    const before = asked.length;
    const secret = ref("secret");
    const forms = [`/story/${secret}x`, `/story/${secret.slice(1)}`, `/story/${secret}/x`, `/story/${secret.slice(0, 20)}_-`, `/story/${secret}%2F`, `/story/${secret}%zz`, `//story/${secret}`, `/Story/${secret}`,
        `/%73tory/${secret}`, `/story//${secret}`, `/story/${secret.repeat(300)}`, `/story/${secret}%00`, `/x/story/${secret}`];
    lines.length = 0;
    for (const form of forms) {
        const got = await get(origin, form);
        check("W7", `${form.slice(0, 40)}: 404, nothing of it in the page`, got.status === 404 && !got.body.includes(secret.slice(1, 20)), { status: got.status });
    }
    check("W7", "the service was not asked", asked.length === before, { asked: asked.length - before });
    for (const form of [`/story/${ref("live")}`, `/story/${ref("live")}/`, `/story/${ref("live")}?a=${ref("live")}`, `/story/${ref("limited")}`, `/story/${ref("slow")}`]) await get(origin, form);
    await get(origin, `http://x.example/story/${secret}`).catch(() => {});
    const refs = [secret.slice(1, 20), ref("live"), ref("limited"), ref("slow")];
    check("W5", "no line holds a reference", lines.length >= forms.length + 6 && !lines.some(l => refs.some(r => l.includes(r))), { lines });
    check("W5", "a Story link's line is GET /story/* and the status", lines.includes("GET /story/* 200") && lines.includes("GET /story/* 404"), { lines });
    check("W5", "a failed question is a line of its own", lines.some(l => /stories.*429/.test(l)), { lines });
}

// W6
{
    asked.length = 0;
    await get(origin, `/story/${ref("live")}`, { headers: { "X-Forwarded-For": "203.0.113.9, 198.51.100.7", "X-Visitor-IP": "203.0.113.9", Cookie: "a=b", Authorization: "Bearer x", "User-Agent": "Somebody's phone", "Accept-Language": "uk", Referer: "https://chat.example/room" } });
    const [question] = asked;
    check("W6", "GET, and only the reference", asked.length === 1 && question.method === "GET" && question.url === `/_zymi/stories/public/story-links/${ref("live")}`, { asked });
    check("W6", "the address the load balancer saw, not the visitor's word", question?.headers["x-visitor-ip"] === "198.51.100.7", { got: question?.headers["x-visitor-ip"] });
    check("W6", "nothing else of the visitor", !/Somebody|Bearer|a=b|chat\.example|203\.0\.113\.9|uk/.test(JSON.stringify(question?.headers ?? "Bearer")), question?.headers);
    asked.length = 0;
    await get(origin, `/story/${ref("live")}`);
    check("W6", "without a load balancer: the connection's address", asked[0]?.headers["x-visitor-ip"] === "127.0.0.1", { got: asked[0]?.headers["x-visitor-ip"] });
}
{
    const paths = JSON.parse(site.files.get("/.well-known/apple-app-site-association").body).applinks.details[0].components.map(c => c["/"]);
    check("W9", "the app takes /story/*", paths.filter(p => p === "/story/*").length === 1, { paths });
}

// W9, W10: the page in one headless Chrome, over the DevTools protocol.
const UA = {
    iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
};
const profile = await fs.mkdtemp(path.join(os.tmpdir(), "story-chrome-"));
const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], { stdio: "ignore" });
let port = null;
for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = (await fs.readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]; } catch { /* not yet */ } }
const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === "page");
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let id = 0, requests = [], problems = [];
const waiting = new Map(), loads = [];
ws.onmessage = message => {
    const m = JSON.parse(message.data);
    if (m.id) { waiting.get(m.id)?.(m.result); waiting.delete(m.id); }
    if (m.method === "Network.requestWillBeSent") requests.push(m.params.request.url);
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error" && !m.params.entry.url?.endsWith("/favicon.ico")) problems.push(m.params.entry.text);
    if (m.method === "Runtime.exceptionThrown") problems.push(m.params.exceptionDetails.text);
    if (m.method === "Page.loadEventFired") loads.shift()?.();
};
const send = (method, params = {}) => new Promise(resolve => { waiting.set(++id, resolve); ws.send(JSON.stringify({ id, method, params })); });
for (const domain of ["Network", "Page", "Log", "Runtime"]) await send(`${domain}.enable`);
const evaluate = async expression => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
async function open(url, { ua = "iphone", lang = "en-US", width = 390, height = 844, dark = false, reduced = false } = {}) {
    requests = []; problems = [];
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: ua === "iphone" });
    await send("Emulation.setUserAgentOverride", { userAgent: UA[ua], acceptLanguage: lang });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: reduced ? "reduce" : "no-preference" }] });
    const loaded = new Promise(resolve => loads.push(resolve));
    await send("Page.navigate", { url });
    await loaded;
    await evaluate("document.getAnimations().forEach(a => { if (a.effect.getComputedTiming().iterations !== Infinity) a.finish(); })"); // how it looks once it has arrived
    return evaluate(`({
        lang: document.documentElement.lang, dir: document.documentElement.dir, h1: document.querySelector("h1")?.textContent, lead: document.querySelector(".lead")?.textContent ?? null,
        text: document.querySelector("main").innerText, title: document.title, status: document.body.dataset.status,
        buttons: [...document.querySelectorAll("a.button")].map(a => [a.textContent, a.getAttribute("href")]), stores: document.querySelectorAll(".store").length,
        picture: (i => i ? [i.complete && i.naturalWidth, i.getAttribute("src"), i.alt] : null)(document.querySelector("img.picture")),
        wide: document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll("main *")].some(e => { const r = e.getBoundingClientRect(); return r.width && (r.left < -0.5 || r.right > innerWidth + 0.5); }),
        tall: document.documentElement.scrollHeight - innerHeight })`);
}
const shot = async name => fs.writeFile(path.join(out, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));

const LIVE = `${origin}/story/${ref("live")}`, ENDED = `${origin}/story/${ref("ended")}`;
{
    const live = await open(LIVE);
    check("W9", "LIVE: the contract's words", live.h1 === "A Zymi Story" && live.lead === "Open it in Zymi. You can see it if it was shared with you." && live.title === "A Zymi Story", live);
    check("W9", "LIVE: one button, this link's handoff", JSON.stringify(live.buttons) === JSON.stringify([["Open in Zymi", `zymi-dev://open/story/${ref("live")}`]]), live);
    check("W9", "no Get Zymi while there is no store address", live.stores === 0 && !live.text.includes("Get Zymi"));
    check("W10", "the fixed picture, for the eye only", live.picture?.[0] === 1200 && live.picture[1] === "/story-link/picture.png" && live.picture[2] === "", live);
    check("W10", "nothing but this origin, no error", requests.length > 3 && requests.every(u => u.startsWith(origin)) && problems.length === 0, { requests, problems });
    check("W4", "the reference is nowhere in the page's words", !live.text.includes(ref("live")));
    const ended = await open(ENDED);
    check("W9", "ENDED: says so, offers nothing", ended.h1 === "This Story has ended" && ended.buttons.length === 0 && ended.lead === null, ended);
    check("W10", "ENDED: the same picture", JSON.stringify(ended.picture) === JSON.stringify(live.picture), ended);
    const mac = await open(LIVE, { ua: "mac", width: 1280, height: 800 });
    check("W9", "on a Mac: the button too", mac.buttons[0]?.[1] === `zymi-dev://open/story/${ref("live")}`, mac);
    const windows = await open(LIVE, { ua: "windows", width: 1280, height: 800 });
    check("W9", "where there is no Zymi: says where to open it", windows.buttons.length === 0 && /iPhone, iPad or Mac/.test(windows.text), windows);
    const bad = await open(`${origin}/story/short`);
    check("W7", "a cut-off link says so", bad.h1.replace(/\s+/g, " ").trim() === "This link isn't valid" && bad.buttons.length === 0, bad);
    const offPage = await open(`${offOrigin}/story/${ref("live")}`);
    check("W1", "off: the page says to update, and offers nothing", offPage.status === "unknown_kind" && offPage.buttons.length === 0, offPage);
}
await send("Emulation.setScriptExecutionDisabled", { value: true });
for (const [url, has, lacks] of [[LIVE, "A Zymi Story", "has ended"], [ENDED, "This Story has ended", "A Zymi Story"]]) {
    const { text } = await open(url);
    check("W9", `without JavaScript: ${has}`, text.includes(has) && !text.includes(lacks) && text.includes("Open this link") === (url === LIVE), { text });
}
await send("Emulation.setScriptExecutionDisabled", { value: false });
const LANGUAGES = ["en", "ar", "de", "es", "es-419", "fr", "id", "it", "ja", "ko", "pt-BR", "pt-PT", "th", "tr", "vi", "zh-Hans", "zh-Hant", "ms", "nl", "pl", "ro", "ru", "sv", "uk"];
const seen = new Map();
for (const lang of LANGUAGES) {
    const live = await open(LIVE, { lang, width: 320, height: 568, reduced: true });
    const ended = await open(ENDED, { lang, width: 320, height: 568, reduced: true });
    const words = [live.h1, live.lead, live.buttons[0]?.[0], ended.h1];
    const foreign = lang === "en" || words.every((w, i) => w && (w !== seen.get("en")[i] || (lang === "nl" && i === 2))); // Dutch opens "in" too
    seen.set(lang, words);
    check("W10", `${lang}: its own words, fits 320 points`, live.lang === lang && ended.lang === lang && live.dir === (lang === "ar" ? "rtl" : "ltr") && foreign && !live.wide && !ended.wide, { lang: live.lang, words, wide: [live.wide, ended.wide] });
    if (["ar", "de", "ru"].includes(lang)) { await open(LIVE, { lang, width: 320, height: 568 }); await shot(`live-${lang}-320`); }
}
for (const [asks, gets] of [["zh-TW", "zh-Hant"], ["zh-CN", "zh-Hans"], ["zh", "zh-Hans"], ["pt", "pt-BR"], ["es-MX", "es-419"], ["es-ES", "es"], ["de-AT", "de"], ["hu", "en"], ["hu,fr", "fr"]]) {
    check("W10", `a browser in ${asks} reads ${gets}`, (await open(LIVE, { lang: asks, reduced: true })).lang === gets);
}
{
    await open(LIVE, { lang: "de" });
    const press = () => evaluate(`(document.querySelector("button.language").focus(), document.querySelector("button.language").click(), [document.documentElement.lang, document.querySelector("h1").textContent, document.activeElement.className, document.title])`);
    const english = await press(), back = await press();
    check("W10", "the language button goes to English and back, and keeps the focus", english[0] === "en" && english[1] === "A Zymi Story" && english[2] === "language" && back[0] === "de" && back[1] === seen.get("de")[0], { english, back });
}
for (const dark of [false, true]) {
    const tone = dark ? "dark" : "light";
    for (const [state, url] of [["live", LIVE], ["ended", ENDED]]) {
        for (const [size, options] of [["phone", {}], ["small", { width: 320, height: 568 }], ["desktop", { ua: "mac", width: 1280, height: 800 }]]) {
            const page = await open(url, { ...options, dark });
            check("W10", `${state} ${size} ${tone} fits without scrolling`, page.tall <= 0 && !page.wide, { tall: page.tall });
            await shot(`${state}-${size}-${tone}`);
        }
    }
    await open(LIVE, { dark, lang: "zh-Hans" });
    await shot(`live-zh-Hans-${tone}`);
}
// The preview card, drawn from the served page's own tags, wide and as the square some messengers cut from its middle.
{
    const picture = `data:image/png;base64,${(site.files.get("/story-link/picture.png")?.body ?? Buffer.alloc(0)).toString("base64")}`;
    const card = `<body style="margin:0;padding:24px;background:#efe7dd;font:15px/1.35 -apple-system,sans-serif;display:grid;gap:20px;justify-items:start">
        <div style="width:300px;background:#fff;border-radius:14px;overflow:hidden"><img src="${picture}" style="display:block;width:100%;aspect-ratio:1200/630;object-fit:cover"><div style="padding:9px 12px"><b>${meta(pages.live.body, "og:title")}</b><div style="color:#777;font-size:13px">to-dev.zymi.app</div></div></div>
        <div style="width:300px;background:#fff;border-radius:14px;overflow:hidden;display:flex;align-items:center;gap:12px"><img src="${picture}" style="width:76px;height:76px;object-fit:cover"><div><b>${meta(pages.live.body, "og:title")}</b><div style="color:#777;font-size:13px">to-dev.zymi.app</div></div></div>`;
    await send("Emulation.setDeviceMetricsOverride", { width: 348, height: 372, deviceScaleFactor: 2, mobile: false });
    const { frameTree } = await send("Page.getFrameTree");
    await send("Page.navigate", { url: "about:blank" });
    await sleep(200);
    await send("Page.setDocumentContent", { frameId: frameTree.frame.id, html: card });
    await sleep(300);
    await shot("preview-card");
}

ws.close(); proc.kill();
for (const server of [on, off, service]) { server.closeAllConnections(); server.close(); }
await sleep(300);
await fs.rm(profile, { recursive: true, force: true }).catch(() => {});
await fs.rm(dir, { recursive: true, force: true });
const failed = results.filter(r => !r.ok);
await fs.writeFile(path.join(out, "summary.json"), `${JSON.stringify({ checks: results.length, failed: failed.length, results }, null, 2)}\n`);
console.log(`${results.length} checks, ${failed.length} failed; pictures in ${path.relative(root, out)}`);
process.exit(failed.length ? 1 : 0);

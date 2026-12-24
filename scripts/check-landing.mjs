// P1/P2 check of the landing page (SPEC-deeplink.md §9.2), repeatable, with its evidence in artifacts/landing/<ts>/:
//
//   node scripts/check-landing.mjs [--lane dev] [--chrome "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
//
// 1. Edge status codes for every https parse vector, each on its own lane's config (pure `route`, no server):
//    a link of ours 200, a reject 404 (any path, not only the canonical prefixes), our host's root 200. Vectors that a browser never sends as a request path
//    (credentials, over-long inputs, other hosts, schemes) are listed as skipped with the reason.
// 2. HTTP against the server the dev host runs (scripts/serve.js): status, Content-Type, security headers, the raw
//    `%2F` path, the .well-known files, and request targets that must answer 400 without stopping the server.
// 3. The page in headless Chrome (dump-dom and screenshots at 500 px, headless Chrome's narrowest window; zh and en, iPhone and Mac user agents): what it says,
//    the "open" button's href equals the vector's handoff, no id or path segment echoed, legacy fragments replaced
//    by the canonical path.
// 4. Round 9 (item 348), against a fake homeserver: the share data. Failure modes first, each a check below:
//    - a non-public room (private, knock, restricted, a space, missing, 403, 400, 500, unreadable, timeout, another
//      server's) shows a page that differs from the others in any byte or header → leaks which one it is;
//    - their timings differ by more than the jitter → leaks the same by timing;
//    - the homeserver is asked about another server's name, or gets a link's via → a visitor makes it federate;
//    - a room name with markup or bidi controls reaches the page as markup or reorders it;
//    - the token reaches a response, or /_a/ proxies anything but a signed, own-server, small image;
//    - a user card shows anything for another server's user or a missing one beyond the generic card.
// 5. The locked page in direction ① "frosted glass" (item 348), in headless Chrome driven over the DevTools protocol.
//    Failure modes first, each a check below:
//    - a private, a missing and another server's room render different markup → the page tells them apart;
//    - the title comes in letter by letter, or not by phrase;
//    - a word under a finger does not turn into an emoji, or stays one after the finger lifts;
//    - sound is off by default, or does not start on the first touch; no vibration on a touch;
//    - wiping the glass does nothing; tilting the phone does nothing;
//    - reduced motion still animates (an endless animation, a running scene);
//    - the page requests anything but this origin (the CSP is unchanged, so that would show as a broken page).
// 6. The Home Screen shortcut page at /miniapp/shortcut/ (item 459): its answers against the live service's, the mini
//    app behaviour against the live page.js, contact links on both hosts (failure modes listed at the section).
// Exit code 1 on any failure.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { build } from "./build.js";
import { createLandingServer, loadSite, shareFor } from "./serve.js";
import { route } from "../landing/edge.js";
import { linkHandoff } from "../landing/links.js";

const run = promisify(execFile);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const lane = args.includes("--lane") ? args[args.indexOf("--lane") + 1] : "dev";
const chrome = args.includes("--chrome") ? args[args.indexOf("--chrome") + 1] : "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const out = path.join(root, "artifacts/landing", stamp);
await fs.mkdir(out, { recursive: true });

const vectors = JSON.parse(await fs.readFile(path.join(root, "fixtures/links/vectors.json"), "utf8"));
const results = [];
const check = (group, name, ok, detail = {}) => {
    results.push({ group, name, ok, ...detail });
    if (!ok) console.log(`FAIL ${group} ${name} ${JSON.stringify(detail)}`);
};

function laneLinks(name) {
    const value = vectors.lanes[name];
    return {
        hosts: value.hosts, server_name: value.server_name, schemes: value.schemes, legacy: vectors.legacy,
        other_lanes: Object.entries(vectors.lanes).filter(([o]) => o !== name)
            .map(([o, v]) => ({ name: o, hosts: v.hosts, schemes: [...new Set(Object.values(v.schemes))] })),
    };
}

// 1. Edge status codes, per vector lane.
const page = { type: "text/html; charset=utf-8", body: "page" };
const skipped = [];
for (const vector of vectors.parse) {
    let url = null;
    try { url = new URL(vector.input); } catch { url = null; }
    const links = laneLinks(vector.lane);
    const why = !url || url.protocol !== "https:" ? "not an https request"
        : !links.hosts.includes(url.host) ? "not this lane's host (another lane's or nobody's page)"
        : url.username || url.password ? "credentials never reach the server (the browser strips them)"
        : vector.input.length > 4096 ? "over-long: the server sees the path, not the whole input"
        : null;
    if (why) { skipped.push({ id: vector.id, why }); continue; }
    const result = route(url.pathname, { config: { links }, files: new Map([["/index.html", page]]) });
    const expected = vector.expect.reject ? 404 : 200;
    check("edge-status", vector.id, result.status === expected, { path: url.pathname, status: result.status, expected });
}

// 2. HTTP against the local server.
await build(lane, path.join(root, "build", lane));
const site = await loadSite(lane);
const server = createLandingServer(site);
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

function get(rawPath) {
    return new Promise((resolve, reject) => {
        // http.request sends the path byte for byte: nothing normalised or decoded on the way.
        const req = http.request(`${origin}/`, { path: rawPath, method: "GET" }, res => {
            const chunks = [];
            res.on("data", c => chunks.push(c));
            res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
        });
        req.on("error", reject);
        req.end();
    });
}

// The lane's own Matrix server name: user IDs and aliases on it are this lane's (config/lanes/<lane>.json).
const S = site.config.links.server_name;
const httpCases = [
    ["/task/deck", 200], ["/task/a%2Fb", 404], [`/r/a%2Fb:${S}`, 200], ["/invite/ABC123", 404], [`/U/x:${S}`, 404],
    ["/u/x:evil.example", 200 /* round 8: federation open */], ["/roomid/owtPMO14G1v6Yl9KlRjjDmlKdVC5NbSUPqbiF2Fru30/e/Lh9m3k_ZqXo", 200], ["/", 200],
    ["/settings/%E5%AE%98%E6%96%B9%E5%AE%A2%E6%9C%8D", 404], ["/anything/else", 404], ["//task/deck", 404],
];
for (const [rawPath, expected] of httpCases) {
    const response = await get(rawPath);
    const headers = response.headers;
    const csp = headers["content-security-policy"] ?? "";
    check("http", rawPath, response.status === expected && headers["content-type"].startsWith("text/html")
        && csp.includes("script-src 'self'") && csp.includes("connect-src 'none'") && csp.includes("frame-ancestors 'none'")
        && headers["referrer-policy"] === "no-referrer" && /max-age=\d+/.test(headers["strict-transport-security"] ?? ""),
    { status: response.status, expected });
}
for (const file of ["/.well-known/apple-app-site-association", "/.well-known/assetlinks.json"]) {
    const response = await get(file);
    let parsed = null;
    try { parsed = JSON.parse(response.body); } catch { parsed = null; }
    check("well-known", file, response.status === 200 && response.headers["content-type"] === "application/json" && parsed !== null,
        { status: response.status, type: response.headers["content-type"] });
    await fs.writeFile(path.join(out, path.basename(file)), response.body);
}
const aasa = JSON.parse((await get("/.well-known/apple-app-site-association")).body);
const paths = aasa.applinks.details[0].components.map(c => c["/"]);
check("well-known", "aasa paths are §6.1's ten", JSON.stringify(paths) === JSON.stringify(
    ["/u/*", "/r/*", "/roomid/*", "/task/*", "/goal/*", "/agent/*", "/artifact/*", "/circle/*", "/invite/*", "/team/*"]), { paths });
check("well-known", "aasa app id from config", JSON.stringify(aasa.applinks.details[0].appIDs) === JSON.stringify(site.config.apple.app_ids),
    { appIDs: aasa.applinks.details[0].appIDs });

// Request targets that are not a path, and methods the Fetch API refuses: each answers 400 and the server keeps
// serving (one `OPTIONS *` used to stop it).
function rawStatus(requestLine) {
    return new Promise((resolve, reject) => {
        const socket = net.connect(server.address().port, "127.0.0.1");
        let data = "";
        socket.on("data", chunk => { data += chunk; });
        socket.on("end", () => resolve(/^HTTP\/1\.1 (\d{3})/.exec(data)?.[1] ?? null));
        socket.on("error", reject);
        socket.write(`${requestLine}\r\nHost: landing\r\nConnection: close\r\n\r\n`);
    });
}
for (const requestLine of ["OPTIONS * HTTP/1.1", "GET http://evil.example/task/deck HTTP/1.1", "TRACE / HTTP/1.1"]) {
    const status = await rawStatus(requestLine);
    check("http", requestLine, status === "400", { status });
}
check("http", "still serving after the 400s", (await get("/")).status === 200, {});

// 6. The Home Screen shortcut page (item 459), moved here from its own service. Failure modes first, each a check:
//    - a status or header under /miniapp/shortcut differs from what the live service answered (fixtures/shortcut/
//      live/answers.json), other than the CSP's added `data:`; or any other path's headers change;
//    - the CSP lets in anything beyond the old one plus `data:` for images;
//    - a mini app link does anything different from the live page.js (fixtures/shortcut/live/page.js);
//    - a contact link with a bad token, another lane's scheme, a remote, SVG, PNG or oversized picture is accepted;
//    - the release host (to.zymi.app) accepts the dev scheme, or the dev host the release one;
//    - kinds.json does not list chat.
const live = JSON.parse(await fs.readFile(path.join(root, "fixtures/shortcut/live/answers.json"), "utf8"));
const SKIP = new Set(["date", "content-length", "transfer-encoding", "connection", "keep-alive"]);
const widened = csp => csp.replace("img-src 'self' ", "img-src 'self' data: ");
for (const [rawPath, want] of Object.entries(live.answers)) {
    const got = await get(rawPath);
    const headers = Object.fromEntries(Object.entries(got.headers).filter(([k]) => !SKIP.has(k)));
    const expected = { ...want.headers };
    if (rawPath.startsWith("/miniapp/shortcut")) expected["content-security-policy"] = widened(expected["content-security-policy"]);
    // kinds.json is new: the only answer meant to change (404 live, 200 here).
    if (rawPath.endsWith("/kinds.json")) {
        let kinds = null;
        try { kinds = JSON.parse(got.body).kinds; } catch { kinds = null; }
        check("shortcut-http", rawPath, got.status === 200 && headers["content-type"] === "application/json" && kinds?.includes("chat") && kinds?.includes("minigame")
            && headers["content-security-policy"] === expected["content-security-policy"] && headers["x-robots-tag"] === "noindex", { status: got.status, kinds });
        continue;
    }
    check("shortcut-http", rawPath, got.status === want.status && JSON.stringify(Object.entries(headers).sort()) === JSON.stringify(Object.entries(expected).sort()),
        { status: got.status, expected: want.status, headers, want: expected });
}
// The unchanged files are the live service's bytes, and the fixtures its page as recorded (sha256 in answers.json).
const { createHash } = await import("node:crypto");
const sha = body => createHash("sha256").update(body).digest("hex");
for (const file of ["page.css", "apple-touch-icon.png"]) {
    const served = await new Promise((resolve, reject) => http.get(`${origin}/miniapp/shortcut/${file}`, res => {
        const chunks = []; res.on("data", c => chunks.push(c)); res.on("end", () => resolve(Buffer.concat(chunks)));
    }).on("error", reject));
    check("shortcut-http", `${file} is the live bytes`, sha(served) === live.sha256[`/miniapp/shortcut/${file}`], { sha: sha(served) });
}
for (const [fixture, livePath] of [["index.html", "/miniapp/shortcut/"], ["page.js", "/miniapp/shortcut/page.js"]]) {
    const body = await fs.readFile(path.join(root, "fixtures/shortcut/live", fixture));
    check("shortcut-http", `fixture ${fixture} is the live page`, sha(body) === live.sha256[livePath], { sha: sha(body) });
}
const shortcutCsp = (await get("/miniapp/shortcut/")).headers["content-security-policy"];
check("shortcut-http", "only images gain data:", shortcutCsp.split("; ").filter(d => d.includes("data:")).join() === shortcutCsp.split("; ").find(d => d.startsWith("img-src"))
    && !/unsafe|\*|blob:|https?:\/\/(?!s3\.eu-west-2\.amazonaws\.com\/zymi-dev-assets-848776073113\/assets\/appIcon\/)/.test(shortcutCsp), { csp: shortcutCsp });

// The page itself in a stub DOM (vm): the live page.js and ours, side by side.
const { default: vm } = await import("node:vm");
async function runPage(file, hash, hostname, standalone = true) {
    const els = {};
    const el = id => els[id] ??= { id, hidden: true, textContent: "", attrs: {}, setAttribute(k, v) { this.attrs[k] = v; },
        getAttribute(k) { return this.attrs[k] ?? (k === "href" ? "apple-touch-icon.png" : ""); }, addEventListener() {} };
    const result = { open: null, kept: null };
    const location = { hash: `#${hash}`, pathname: "/miniapp/shortcut/", hostname, reload() {}, set href(v) { result.open = v; }, get href() { return result.open; } };
    const context = { URLSearchParams, URL, location, navigator: { languages: ["en-GB"], userAgent: "Version/26 Safari/1", standalone },
        window: { addEventListener() {}, matchMedia: () => ({ matches: false }) },
        document: { documentElement: {}, getElementById: el, querySelector: () => el("meta"), addEventListener() {}, hidden: false, title: "" },
        history: { replaceState: (a, b, u) => { result.kept = u; } }, sessionStorage: { getItem: () => null, setItem() {} } };
    vm.runInNewContext(await fs.readFile(file, "utf8"), context);
    const seen = Object.fromEntries(Object.entries(els).map(([id, e]) => [id, { hidden: e.hidden, text: e.textContent, attrs: e.attrs }]));
    return { ...result, title: context.document.title, seen };
}
const livePage = path.join(root, "fixtures/shortcut/live/page.js");
const ourPage = path.join(root, "build", lane, "miniapp/shortcut/page.js");
const ICON = "https://s3.eu-west-2.amazonaws.com/zymi-dev-assets-848776073113/assets/appIcon/a.png";
const miniCases = [
    ["to-dev.zymi.app", `app=42&name=Snake&scheme=zymi-dev&lang=en&icon=${ICON}`, true],
    ["to-dev.zymi.app", `app=42&name=%E8%B4%AA%E5%90%83%E8%9B%87&scheme=zymi-dev&lang=zh&icon=${ICON}`, true],
    ["to-dev.zymi.app", `app=42&name=Snake&scheme=zymi-dev&lang=en&icon=${ICON}`, false],
    ["to-dev.zymi.app", "app=42&name=Snake&scheme=zymi-dev&lang=en", true],
    ["to-dev.zymi.app", "app=42&name=Snake&scheme=zymi&lang=en", true],
    ["to-dev.zymi.app", "app=4%202&name=Snake&scheme=zymi-dev&lang=en", true],
    ["to-dev.zymi.app", "app=42&name=Snake&scheme=zymi-dev&lang=en&icon=https://evil.example/a.png", true],
    ["to.zymi.app", "app=42&name=Snake&scheme=zymi&lang=en", true],
    ["to.zymi.app", "app=42&name=Snake&scheme=zymi-dev&lang=en", true],
    ["to.zymi.app", `app=42&name=Snake&scheme=zymi&lang=zh&icon=${ICON}`, false],
    ["to-dev.zymi.app", "", true],
];
for (const [hostname, hash, standalone] of miniCases) {
    const [before, after] = [await runPage(livePage, hash, hostname, standalone), await runPage(ourPage, hash, hostname, standalone)];
    check("shortcut-mini", `${hostname} #${hash.slice(0, 48)} standalone=${standalone}`, JSON.stringify(before) === JSON.stringify(after), { before, after });
}
const CHAT_TOKEN = "AbCdEfGhIjKlMnOpQrSt_-";
const JPEG = `data:image/jpeg;base64,${"A".repeat(400)}==`;
const chatCases = [
    // [name, host, hash, expected open (null = refused or waits), picture kept]
    ["dev host opens the chat", "to-dev.zymi.app", `chat=${CHAT_TOKEN}&name=Anna&scheme=zymi-dev&lang=en&pic=${JPEG}`, `zymi-dev://chat/open?c=${CHAT_TOKEN}`, true],
    ["release host opens the chat", "to.zymi.app", `chat=${CHAT_TOKEN}&name=Anna&scheme=zymi&lang=en&pic=${JPEG}`, `zymi://chat/open?c=${CHAT_TOKEN}`, true],
    ["release host refuses the dev scheme", "to.zymi.app", `chat=${CHAT_TOKEN}&name=Anna&scheme=zymi-dev&lang=en`, null, false],
    ["dev host refuses the release scheme", "to-dev.zymi.app", `chat=${CHAT_TOKEN}&name=Anna&scheme=zymi&lang=en`, null, false],
    ["foreign scheme refused", "to-dev.zymi.app", `chat=${CHAT_TOKEN}&name=Anna&scheme=javascript&lang=en`, null, false],
    ["short token refused", "to-dev.zymi.app", "chat=short&name=Anna&scheme=zymi-dev&lang=en", null, false],
    ["token with a slash refused", "to-dev.zymi.app", `chat=${CHAT_TOKEN.slice(0, 21)}%2F&name=Anna&scheme=zymi-dev&lang=en`, null, false],
    ["remote picture dropped", "to-dev.zymi.app", `chat=${CHAT_TOKEN}&name=Anna&scheme=zymi-dev&lang=en&pic=${ICON}`, `zymi-dev://chat/open?c=${CHAT_TOKEN}`, false],
    ["SVG picture dropped", "to-dev.zymi.app", `chat=${CHAT_TOKEN}&name=Anna&scheme=zymi-dev&lang=en&pic=data:image/svg+xml;base64,PHN2Zz4=`, `zymi-dev://chat/open?c=${CHAT_TOKEN}`, false],
    ["PNG picture dropped", "to-dev.zymi.app", `chat=${CHAT_TOKEN}&name=Anna&scheme=zymi-dev&lang=en&pic=data:image/png;base64,${"A".repeat(400)}`, `zymi-dev://chat/open?c=${CHAT_TOKEN}`, false],
    ["oversized picture dropped", "to-dev.zymi.app", `chat=${CHAT_TOKEN}&name=Anna&scheme=zymi-dev&lang=en&pic=data:image/jpeg;base64,${"A".repeat(1800)}`, `zymi-dev://chat/open?c=${CHAT_TOKEN}`, false],
    ["unknown host refused", "evil.example", `chat=${CHAT_TOKEN}&name=Anna&scheme=zymi-dev&lang=en`, null, false],
];
for (const [name, hostname, hash, open, picture] of chatCases) {
    const r = await runPage(ourPage, hash, hostname);
    const icon = r.seen.icon?.attrs.src ?? "";
    check("shortcut-chat", name, r.open === open && (picture ? icon.startsWith("data:image/jpeg;base64,") : !icon.startsWith("data:")), { open: r.open, icon: icon.slice(0, 40) });
}
const tab = await runPage(ourPage, `chat=${CHAT_TOKEN}&name=Anna&scheme=zymi-dev&lang=en&pic=${JPEG}`, "to-dev.zymi.app", false);
check("shortcut-chat", "in a Safari tab it only shows the guide", tab.open === null && tab.kept?.includes(`chat=${CHAT_TOKEN}`) && !tab.kept.includes("pic="), { kept: tab.kept });

// 3. The page in Chrome.
const UA = {
    iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
};
const profile = await fs.mkdtemp(path.join(os.tmpdir(), "landing-chrome-"));
async function chromeRun(extra, url) {
    const base = ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${profile}`, "--virtual-time-budget=3000"];
    const { stdout } = await run(chrome, [...base, ...extra, url], { maxBuffer: 1 << 24 });
    return stdout;
}
const devLinks = site.config.links;
const pageCases = [
    // [name, path, ua, lang, expected status, expected heading, link for the handoff check]
    ["task-zh-iphone", "/task/deck", "iphone", "zh-CN", "link", "这是一个 Zymi 的任务链接", { kind: "task", id: "deck" }],
    ["task-en-iphone", "/task/deck", "iphone", "en-US", "link", "This is a Zymi task link", { kind: "task", id: "deck" }],
    // Round 9: room and user links show design G. This server has no homeserver (no share), so a room is the locked
    // page (the same as a private or missing one) and a user is the generic card.
    ["room-zh-mac", "/roomid/owtPMO14G1v6Yl9KlRjjDmlKdVC5NbSUPqbiF2Fru30", "mac", "zh-CN", "link", "这个群需要成员邀请才能加入", { kind: "room", room_id: "!owtPMO14G1v6Yl9KlRjjDmlKdVC5NbSUPqbiF2Fru30" }],
    ["message-en-iphone", `/r/team-alpha:${S}/e/Lh9m3k_ZqXo-2vT8pQ1rW5yA7cE0dF4gH6jK9lM2nB4`, "iphone", "en-US", "link", "Joining this group needs an invitation",
        { kind: "room", room_alias: `#team-alpha:${S}`, event_id: "$Lh9m3k_ZqXo-2vT8pQ1rW5yA7cE0dF4gH6jK9lM2nB4" }],
    ["user-zh-iphone", `/u/0b1f0c3e-9a52-4b6e-8f1d-2c3b4a5d6e70:${S}`, "iphone", "zh-CN", "link", "Zymi 用户",
        { kind: "user", user_id: `@0b1f0c3e-9a52-4b6e-8f1d-2c3b4a5d6e70:${S}` }],
    ["goal-en-mac", "/goal/g_7Kx2", "mac", "en-US", "link", "This is a Zymi goal link", { kind: "goal", id: "g_7Kx2" }],
    ["invalid-zh", "/task/a%2Fb", "iphone", "zh-CN", "malformed", "链接无效", null],
    // Round 8 (federation open): another server's user is a link, its id never echoed; a room's via reaches the handoff.
    ["foreign-user-en", "/u/x:evil.example", "iphone", "en-US", "link", "A Zymi user", { kind: "user", user_id: "@x:evil.example" }],
    ["room-via-zh-iphone", "/roomid/owtPMO14G1v6Yl9KlRjjDmlKdVC5NbSUPqbiF2Fru30?via=evil.example", "iphone", "zh-CN", "link", "这个群需要成员邀请才能加入",
        { kind: "room", room_id: "!owtPMO14G1v6Yl9KlRjjDmlKdVC5NbSUPqbiF2Fru30", via: ["evil.example"] }],
    ["unknown-kind-zh", `/U/x:${S}`, "iphone", "zh-CN", "unknown_kind", "打不开这个链接，可能需要更新 App", null],
    ["reserved-en", "/invite/ABC123", "iphone", "en-US", "reserved", "Please update the app", null],
    ["no-echo-settings-zh", "/settings/%E5%AE%98%E6%96%B9%E5%AE%A2%E6%9C%8D", "iphone", "zh-CN", "unknown_kind", "打不开这个链接，可能需要更新 App", null],
    ["home-zh", "/", "iphone", "zh-CN", "home", "这里是 Zymi 的分享链接。打开别人发给你的链接，会在 Zymi App 里接着打开。", null],
];
for (const [name, rawPath, ua, lang, status, heading, link] of pageCases) {
    const extra = [`--user-agent=${UA[ua]}`, `--accept-lang=${lang}`, `--lang=${lang}`];
    const dom = await chromeRun([...extra, "--dump-dom"], `${origin}${rawPath}`);
    await fs.writeFile(path.join(out, `${name}.html`), dom);
    await chromeRun([...extra, "--window-size=500,860", `--screenshot=${path.join(out, `${name}.png`)}`], `${origin}${rawPath}`);
    const domStatus = /data-status="([^"]+)"/.exec(dom)?.[1];
    const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(dom)?.[1]?.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'");
    // The open buttons: class "button" (this page) or "btn btn-primary button" (design G).
    const hrefs = [...dom.matchAll(/class="(?:btn btn-primary )?button" href="([^"]+)"/g)].map(m => m[1]);
    const platform = ua === "iphone" ? "ios" : "macos";
    const expectedHref = link ? linkHandoff(link, devLinks, platform).url : null;
    const echoed = /官方客服|0b1f0c3e|owtPMO14|g_7Kx2|team-alpha|evil\.example|ABC123/.test(dom.replace(/<a class="(?:btn btn-primary )?button"[^>]*>/g, ""));
    check("page", name, domStatus === status && h1 === heading && (link ? hrefs.length === 1 && hrefs[0] === expectedHref : hrefs.length === 0) && !echoed,
        { status: domStatus, heading: h1, hrefs, expectedHref, echoed });
}
// A legacy fragment is replaced by the canonical path rebuilt from the parse result.
const legacy = await chromeRun([`--user-agent=${UA.iphone}`, "--dump-dom"], `${origin}/#/%23team-alpha%3A${S}`);
check("page", "legacy-fragment-replaced", /data-status="link"/.test(legacy) && legacy.includes(`href="zymi-dev://open/r/team-alpha:${S}"`), {});
// Design G stays within the page's CSP: every request is to this origin (the CSP is unchanged, so anything else is
// blocked, which would show as a missing stylesheet or script: the title spans prove share-page.js and share.css ran).
check("page", "design G rendered under the unchanged CSP", /<h1 class="b-title[^"]*">(<span class="w">)?<span class="ch"/.test(await fs.readFile(path.join(out, "user-zh-iphone.html"), "utf8")), {});
check("page", "the locked room in frosted glass under the unchanged CSP", /<h1 class="fg-title"[^>]*><span class="ph"/.test(await fs.readFile(path.join(out, "room-zh-mac.html"), "utf8")), {});
const evil = await chromeRun([`--user-agent=${UA.iphone}`, "--dump-dom"], `${origin}/#//evil.example/`);
check("page", "legacy-protocol-relative-rejected", /data-status="malformed"/.test(evil), {});
// The shortcut page in Chrome, under the header CSP above: a contact link's JPEG from the fragment is the picture,
// and a refused (PNG) one leaves the Zymi icon. A CSP without data: turns the first into the Zymi icon (onerror).
{
    const jpeg = (await fs.readFile(path.join(root, "fixtures/shortcut/contact-24px.jpg"))).toString("base64");
    const hash = `chat=AbCdEfGhIjKlMnOpQrSt_-&name=Anna&scheme=zymi-dev&lang=en&pic=`;
    for (const [name, pic, wantData] of [["shortcut-chat-jpeg", `data:image/jpeg;base64,${jpeg}`, true], ["shortcut-chat-png", `data:image/png;base64,${jpeg}`, false]]) {
        // 127.0.0.1 is one of the page's own hosts (a laptop's); *.zymi.app over http is HSTS-preloaded (.app).
        const url = `${origin}/miniapp/shortcut/#${hash}${pic}`;
        const extra = [`--user-agent=${UA.iphone}`];
        const dom = await chromeRun([...extra, "--dump-dom"], url);
        await fs.writeFile(path.join(out, `${name}.html`), dom);
        await chromeRun([...extra, "--window-size=500,860", `--screenshot=${path.join(out, `${name}.png`)}`], url);
        const src = /<img[^>]*id="icon"[^>]*src="([^"]*)"/.exec(dom)?.[1] ?? /<img[^>]*src="([^"]*)"[^>]*id="icon"/.exec(dom)?.[1] ?? "";
        check("shortcut-chrome", name, wantData ? src.startsWith("data:image/jpeg;base64,") : !src.startsWith("data:"), { src: src.slice(0, 40) });
    }
}

// 5. The locked page, direction ① "frosted glass". This server has no homeserver, so every room is locked.
// The CSP changed in one place only (item 348, owner-approved): font-src 'self', for the title font.
{
    const csp = (await get("/")).headers["content-security-policy"];
    check("fog", "CSP: font-src 'self', everything else as before", csp === "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; "
        + "font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'", { csp });
    const font = await get("/share/fonts/dm-serif-display-400.woff2"), licence = await get("/share/fonts/OFL.txt");
    check("fog", "font served as font/woff2, with its OFL licence", font.status === 200 && font.headers["content-type"] === "font/woff2" && font.body.length < 30000
        && licence.status === 200 && /SIL Open Font License, Version 1\.1/.test(licence.body.toString()), { status: font.status, type: font.headers["content-type"], bytes: font.body.length, licence: licence.status });
}
const lockedRooms = [["private", "/roomid/owtPMO14G1v6Yl9KlRjjDmlKdVC5NbSUPqbiF2Fru30"], ["missing", `/r/nobody-here:${S}`], ["other-server", "/r/team:other.example"]];
const lockedDom = [];
for (const [name, rawPath] of lockedRooms) {
    const dom = await chromeRun([`--user-agent=${UA.iphone}`, "--accept-lang=zh-CN", "--lang=zh-CN", "--dump-dom"], `${origin}${rawPath}`);
    const app = /<div id="app">[\s\S]*<\/div>/.exec(dom)?.[0] ?? "";
    // The handoff carries the link itself; "go" (entrance started), "on" (a word showing its emoji) and "gone" (the
    // wipe hint) are moments in time, not the room.
    await fs.writeFile(path.join(out, `fog-${name}.html`), app);
    lockedDom.push({ name, app: app.replace(/href="zymi-dev:\/\/[^"]*"/g, 'href="(handoff)"').replace(/class="(w(?: short)?) on"/g, 'class="$1"').replace(/ gone"/g, '"').replace('class="fg go"', 'class="fg"') });
}
check("fog", "private, missing and another server's room: the same markup", lockedDom[0].app.includes('class="fg-title"') && lockedDom.every(d => d.app === lockedDom[0].app),
    { lengths: lockedDom.map(d => d.app.length) });
check("fog", "no letter-by-letter title", !/<h1 class="fg-title"[^>]*>[\s\S]*class="ch"/.test(lockedDom[0].app), {});

/** A page in headless Chrome over the DevTools protocol (Node's own WebSocket), as a phone. */
async function cdpPage(rawPath, { lang = "zh-CN", reduced = false } = {}) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "landing-cdp-"));
    const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${dir}`, "--remote-debugging-port=0", "about:blank"], { stdio: "ignore" });
    let port = null;
    for (let i = 0; i < 100 && !port; i++) { await new Promise(r => setTimeout(r, 100)); try { port = (await fs.readFile(path.join(dir, "DevToolsActivePort"), "utf8")).split("\n")[0]; } catch {} }
    const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === "page");
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0; const waiting = new Map(), requests = [];
    ws.onmessage = m => {
        const msg = JSON.parse(m.data);
        if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
        if (msg.method === "Network.requestWillBeSent") requests.push(msg.params.request.url);
    };
    const send = (method, params = {}) => new Promise(resolve => { const n = ++id; waiting.set(n, resolve); ws.send(JSON.stringify({ id: n, method, params })); });
    const evaluate = async expression => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const touch = (type, x, y) => send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    await send("Network.enable"); await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await send("Emulation.setUserAgentOverride", { userAgent: UA.iphone, acceptLanguage: lang });
    if (reduced) await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__vibrations = []; navigator.vibrate = p => { window.__vibrations.push(p); return true; };" });
    await send("Page.navigate", { url: `${origin}${rawPath}` });
    await sleep(4500);
    const close = async () => { ws.close(); proc.kill(); await fs.rm(dir, { recursive: true, force: true }).catch(() => {}); };
    return { send, evaluate, touch, sleep, requests, close };
}

{
    const p = await cdpPage(lockedRooms[0][1]);
    const dom = await p.evaluate(`({ phrases: document.querySelectorAll(".fg-title .ph").length, words: [...document.querySelectorAll(".fg-title .w")].map(w => w.textContent),
        emoji: [...document.querySelectorAll(".fg-title .wo")].every(i => i.complete && i.naturalWidth > 0 && i.src.startsWith(location.origin + "/share/emoji/")),
        shown: getComputedStyle(document.querySelector(".fg-title .ph-in")).opacity, scene: !!window.ZFOG && !!ZFOG.debug() })`);
    check("fog", "zh title by phrase (3), words whole, emoji from this origin", dom.phrases === 3 && dom.words.join("") === "这个群需要成员邀请才能加入" && dom.emoji && dom.shown === "1" && dom.scene, dom);
    const before = await p.evaluate("ZFOG.debug()");
    check("fog", "sound on by default, waiting for a gesture", before.wanted === true && before.sound === false, { before });
    const word = await p.evaluate(`(() => { const r = [...document.querySelectorAll(".fg-title .w")].find(w => w.textContent === "成员").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await p.touch("touchStart", word[0], word[1]); await p.sleep(400);
    const held = await p.evaluate(`[...document.querySelectorAll(".fg-title .w.on")].map(w => w.textContent)`);
    await p.touch("touchEnd"); await p.sleep(1300);
    const released = await p.evaluate(`document.querySelectorAll(".fg-title .w.on").length`);
    check("fog", "a finger on a word turns it into an emoji; it turns back after", held.includes("成员") && released === 0, { held, released });
    const after = await p.evaluate("ZFOG.debug()");
    const vibrations = await p.evaluate("window.__vibrations.length");
    check("fog", "the first touch starts the sound and vibrates", after.sound === true && vibrations > 0, { sound: after.sound, vibrations });
    await p.touch("touchStart", 60, 200);
    for (let i = 1; i <= 16; i++) { await p.touch("touchMove", 60 + i * 17, 200 + Math.sin(i / 2.5) * 70); await p.sleep(16); }
    await p.touch("touchEnd"); await p.sleep(100);
    const wiped = (await p.evaluate("ZFOG.debug()")).wiped;
    check("fog", "a finger wipes the glass", wiped > 150, { wiped });
    await p.send("DeviceOrientation.setDeviceOrientationOverride", { alpha: 0, beta: 30, gamma: 0 }); await p.sleep(300);
    await p.send("DeviceOrientation.setDeviceOrientationOverride", { alpha: 0, beta: 30, gamma: 22 }); await p.sleep(1200);
    const tilt = (await p.evaluate("ZFOG.debug()")).tilt;
    check("fog", "tilting the phone moves the scene", tilt.gyro === true && tilt.x > 0.3, { tilt });
    const foreign = p.requests.filter(u => !u.startsWith(origin) && !u.startsWith("data:"));
    check("fog", "every request is to this origin", foreign.length === 0 && p.requests.length > 0, { foreign });
    await p.close();
}
{
    const p = await cdpPage(lockedRooms[0][1], { lang: "en-US" });
    const dom = await p.evaluate(`({ phrases: document.querySelectorAll(".fg-title .ph").length, text: document.querySelector(".fg-title").textContent,
        font: [...document.fonts].filter(f => f.family.replace(/"/g, "") === "DM Serif Display").map(f => f.status),
        used: document.fonts.check('400 48px "DM Serif Display"', "Joining"), family: getComputedStyle(document.querySelector(".fg-title")).fontFamily.split(",")[0] })`);
    check("fog", "en title by phrase (2)", dom.phrases === 2 && dom.text === "Joining this group needs an invitation", dom);
    const fontRequests = p.requests.filter(u => /\.woff2$/.test(u));
    check("fog", "title font DM Serif Display loaded from this origin", dom.font.includes("loaded") && dom.used && /DM Serif Display/.test(dom.family)
        && fontRequests.length === 1 && fontRequests[0] === `${origin}/share/fonts/dm-serif-display-400.woff2`, { ...dom, fontRequests });
    await p.close();
}
{
    const p = await cdpPage(lockedRooms[0][1], { reduced: true });
    const state = await p.evaluate(`({ still: ZFOG.debug().still, reduced: ZFOG.debug().reduced, endless: document.getAnimations().filter(a => a.effect && a.effect.getTiming().iterations === Infinity).length,
        shown: getComputedStyle(document.querySelector(".fg-title .ph-in")).opacity })`);
    check("fog", "reduced motion: a still scene, no endless animation, text in place", state.still === true && state.reduced === true && state.endless === 0 && state.shown === "1", state);
    await p.close();
}

// 4. Share data against a fake homeserver (round 9).
const TOKEN = "fake-readonly-token-7c1e";
const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000d49444154789c6360f8cfc0f01f0005fe02fea7d1b5d70000000049454e44ae426082", "hex");
const hsLog = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const summaries = {
    [`#pub:${S}`]: [0, 200, { room_id: `!pub:${S}`, name: "周末徒步 </script><img src=x onerror=alert(1)> \u202eevil $& 杭州", topic: "每周六\n出发 <b>新手</b>", num_joined_members: 128, join_rule: "public", encryption: "m.megolm.v1.aes-sha2", avatar_url: `mxc://${S}/abcAvatar` }],
    [`#pubremote:${S}`]: [0, 200, { room_id: `!pr:${S}`, name: "Remote avatar", num_joined_members: 3, join_rule: "public", avatar_url: "mxc://other.example/zzz" }],
    [`#priv:${S}`]: [120, 200, { room_id: `!priv:${S}`, name: "Secret", join_rule: "invite", world_readable: true }],
    [`#knock:${S}`]: [40, 200, { room_id: `!k:${S}`, name: "Knock", join_rule: "knock" }],
    [`#restricted:${S}`]: [40, 200, { room_id: `!r:${S}`, name: "Restricted", join_rule: "restricted" }],
    [`#space:${S}`]: [10, 200, { room_id: `!s:${S}`, name: "A space", join_rule: "public", room_type: "m.space" }],
    [`#missing:${S}`]: [5, 404, { errcode: "M_NOT_FOUND" }],
    [`#forbidden:${S}`]: [60, 403, { errcode: "M_FORBIDDEN" }],
    [`#err:${S}`]: [20, 500, { errcode: "M_UNKNOWN" }],
    [`#garbage:${S}`]: [10, 200, "not json"],
    [`#timeout:${S}`]: [5000, 200, {}],
    "!v12NoServerPart0000000000000000000000000000": [10, 400, { errcode: "M_UNKNOWN", error: "Missing via to query remote room" }],
};
const hs = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://hs");
    hsLog.push({ path: url.pathname, query: url.search, auth: req.headers.authorization ?? null });
    const send = (status, body, type = "application/json") => { res.writeHead(status, { "Content-Type": type }); res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
    let m;
    if ((m = /^\/_matrix\/client\/v1\/room_summary\/(.+)$/.exec(url.pathname))) {
        const entry = summaries[decodeURIComponent(m[1])];
        if (!entry) return send(404, { errcode: "M_NOT_FOUND" });
        await delay(entry[0]);
        return send(entry[1], entry[2]);
    }
    if ((m = /^\/_matrix\/client\/v3\/profile\/(.+)$/.exec(url.pathname))) {
        const id = decodeURIComponent(m[1]);
        return id === `@alice:${S}` ? send(200, { displayname: "Alice \u202e<i>x</i>" }) : send(404, { errcode: "M_NOT_FOUND" });
    }
    if ((m = /^\/_matrix\/client\/v1\/media\/thumbnail\/([^/]+)\/([^/]+)$/.exec(url.pathname))) {
        if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { errcode: "M_MISSING_TOKEN" });
        if (m[2] === "abcAvatar") return send(200, PNG, "image/png");
        return send(404, { errcode: "M_NOT_FOUND" });
    }
    send(404, { errcode: "M_UNRECOGNIZED" });
});
await new Promise(resolve => hs.listen(0, "127.0.0.1", resolve));
const hsOrigin = `http://127.0.0.1:${hs.address().port}`;
const FLOOR = 400;
const shareServer = createLandingServer(site, { share: shareFor(site, { LINKS_SHARE_LOOKUPS: "on", LINKS_MATRIX_TOKEN: TOKEN }, { homeserver: hsOrigin, timeoutMs: 700, floorMs: FLOOR }) });
await new Promise(resolve => shareServer.listen(0, "127.0.0.1", resolve));
const shareOrigin = `http://127.0.0.1:${shareServer.address().port}`;
function shareGet(rawPath) {
    return new Promise((resolve, reject) => {
        const started = performance.now();
        const req = http.request(`${shareOrigin}/`, { path: rawPath, method: "GET" }, res => {
            const chunks = [];
            res.on("data", c => chunks.push(c));
            res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), ms: performance.now() - started }));
        });
        req.on("error", reject);
        req.end();
    });
}
const dataOf = body => { const m = /<script type="application\/json" id="share-data">([^<]*)<\/script>/.exec(body.toString("utf8")); return m ? JSON.parse(m[1]) : null; };
const headersOf = r => JSON.stringify(Object.entries(r.headers).filter(([k]) => !["date", "connection", "keep-alive"].includes(k)).sort());

// Lookups are off unless the environment turns them on: the static first deploy (no token, no outbound request).
check("share-switch", "off by default, and for any value but on", shareFor(site, {}) === null && shareFor(site, { LINKS_SHARE_LOOKUPS: "1", LINKS_MATRIX_TOKEN: TOKEN }) === null
    && shareFor(site, { LINKS_SHARE_LOOKUPS: "on" }) !== null, {});
{
    const before = hsLog.length;
    const off = createLandingServer(site, { share: shareFor(site, { LINKS_MATRIX_TOKEN: TOKEN }) });
    await new Promise(resolve => off.listen(0, "127.0.0.1", resolve));
    const body = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${off.address().port}/r/pub:${S}`, res => { const c = []; res.on("data", d => c.push(d)); res.on("end", () => resolve(Buffer.concat(c).toString("utf8"))); }).on("error", reject);
    });
    off.close();
    check("share-switch", "off: a public room's page is the static one and the homeserver is not asked",
        !body.includes('id="share-data"') && body.includes("<!--share-data-->") && hsLog.length === before, { asked: hsLog.length - before });
}

// Locked: every non-public outcome, the same bytes and headers. Each path twice (the second is cached).
const lockedPaths = ["priv", "knock", "restricted", "space", "missing", "forbidden", "err", "garbage", "timeout"].map(n => `/r/${n}:${S}`)
    .concat(["/r/x:other.example", "/roomid/v12NoServerPart0000000000000000000000000000", `/r/missing:${S}?via=other.example`, "/roomid/abc:other.example?via=other.example"]);
const locked = [];
for (const p of [...lockedPaths, ...lockedPaths]) locked.push({ p, ...(await shareGet(p)) });
const reference = locked[0];
for (const r of locked) {
    check("share-locked", r.p, r.status === 200 && r.body.equals(reference.body) && headersOf(r) === headersOf(reference) && JSON.stringify(dataOf(r.body)) === '{"state":"locked"}',
        { status: r.status, sameBody: r.body.equals(reference.body), sameHeaders: headersOf(r) === headersOf(reference), data: dataOf(r.body) });
}
// Timing: everything that answered within the floor takes the floor (the timeout case is the homeserver's own delay).
const timed = locked.filter(r => !r.p.includes("timeout"));
const spread = Math.max(...timed.map(r => r.ms)) - Math.min(...timed.map(r => r.ms));
check("share-locked", `timing floor ${FLOOR} ms, spread under 60 ms`, timed.every(r => r.ms >= FLOOR - 5) && spread < 60, { min: Math.min(...timed.map(r => r.ms)), spread });
// The CSP of a share page is the page's own, unchanged.
const plain = await get("/task/deck");
check("share-locked", "same CSP as the plain page", reference.headers["content-security-policy"] === plain.headers["content-security-policy"], {});

// Public.
const pub = await shareGet(`/r/pub:${S}`);
const pubData = dataOf(pub.body);
const pubHtml = pub.body.toString("utf8");
check("share-public", "data", pubData?.state === "public" && pubData.room.members === 128 && pubData.room.encrypted === true
    && pubData.room.name === "周末徒步 </script><img src=x onerror=alert(1)> evil $& 杭州" && pubData.room.topic === "每周六 出发 <b>新手</b>"
    && /^\/_a\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{32}$/.test(pubData.room.avatar ?? ""), { data: pubData });
check("share-public", "no markup from the name reaches the HTML", !pubHtml.includes("</script><img") && !pubHtml.includes("<b>新手") && !pubHtml.includes("\u202e"), {});
check("share-public", "public answers after the floor too", pub.ms >= FLOOR - 5, { ms: pub.ms });
const pubRemote = dataOf((await shareGet(`/r/pubremote:${S}`)).body);
check("share-public", "another server's avatar is never proxied", pubRemote?.state === "public" && pubRemote.room.avatar === null, { data: pubRemote });

// The avatar proxy.
const av = await shareGet(pubData?.room?.avatar ?? "/_a/x");
check("share-avatar", "signed own-server avatar", av.status === 200 && av.headers["content-type"] === "image/png" && av.body.equals(PNG) && /max-age=86400/.test(av.headers["cache-control"] ?? "")
    && av.headers["content-security-policy"] === plain.headers["content-security-policy"], { status: av.status, type: av.headers["content-type"] });
const avatarPath = pubData?.room?.avatar ?? "/_a/x.y";
const tampered = await shareGet(avatarPath.slice(0, -1) + (avatarPath.endsWith("A") ? "B" : "A"));
const forged = await shareGet(`/_a/${Buffer.from(`mxc://${S}/abcAvatar`).toString("base64url")}.${"A".repeat(32)}`);
const junk = await shareGet("/_a/whatever");
check("share-avatar", "tampered, forged and junk paths: the same 404", [tampered, forged, junk].every(r => r.status === 404 && r.body.equals(junk.body)), { statuses: [tampered.status, forged.status, junk.status] });

// Users.
const alice = dataOf((await shareGet(`/u/alice:${S}`)).body);
const nobody = dataOf((await shareGet(`/u/nobody:${S}`)).body);
const foreign = dataOf((await shareGet("/u/alice:other.example")).body);
check("share-user", "own-server user with a name", alice?.state === "user" && alice.user?.name === "Alice <i>x</i>", { data: alice });
check("share-user", "missing and another server's user: the generic card", JSON.stringify(nobody) === '{"state":"user"}' && JSON.stringify(foreign) === '{"state":"user"}', { nobody, foreign });

// What the homeserver saw.
check("share-hs", "never asked about another server's name", !hsLog.some(r => /other\.example/.test(decodeURIComponent(r.path))), { paths: hsLog.map(r => r.path) });
check("share-hs", "never given a via", !hsLog.some(r => /via/.test(r.query)), {});
check("share-hs", "the token only on thumbnail requests", hsLog.every(r => (r.auth !== null) === r.path.startsWith("/_matrix/client/v1/media/")), {});
const everything = [...locked, pub, av, tampered, forged, junk].map(r => r.body.toString("latin1")).join("");
check("share-hs", "the token never reaches a response", !everything.includes(TOKEN), {});

// Without a token: no avatar at all (the page draws the initial).
const noToken = createLandingServer(site, { share: shareFor(site, { LINKS_SHARE_LOOKUPS: "on" }, { homeserver: hsOrigin, timeoutMs: 700, floorMs: 0 }) });
await new Promise(resolve => noToken.listen(0, "127.0.0.1", resolve));
const noTokenData = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${noToken.address().port}/r/pub:${S}`, res => { const c = []; res.on("data", d => c.push(d)); res.on("end", () => resolve(dataOf(Buffer.concat(c)))); }).on("error", reject);
});
check("share-public", "no token: no avatar path", noTokenData?.state === "public" && noTokenData.room.avatar === null, { data: noTokenData });
noToken.close();

// The public and locked pages in Chrome: the name as text, the locked page's heading, the avatar drawn from /_a/.
for (const [name, rawPath, heading] of [["share-public-zh", `/r/pub:${S}`, "周末徒步 </script><img src=x onerror=alert(1)> evil $& 杭州"], ["share-locked-zh", `/r/priv:${S}`, "这个群需要成员邀请才能加入"], ["share-user-zh", `/u/alice:${S}`, "Alice <i>x</i>"]]) {
    const extra = [`--user-agent=${UA.iphone}`, "--accept-lang=zh-CN", "--lang=zh-CN"];
    const dom = await chromeRun([...extra, "--dump-dom"], `${shareOrigin}${rawPath}`);
    await fs.writeFile(path.join(out, `${name}.html`), dom);
    await chromeRun([...extra, "--window-size=500,860", `--screenshot=${path.join(out, `${name}.png`)}`], `${shareOrigin}${rawPath}`);
    const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(dom)?.[1]?.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    const injected = /<img src="x"|<i>x<\/i>|<b>新手<\/b>/.test(dom.replace(/<script type="application\/json"[\s\S]*?<\/script>/, ""));
    check("share-page", name, h1 === heading && !injected, { h1, injected });
}
shareServer.close();
hs.close();
server.close();

const failed = results.filter(r => !r.ok);
const summary = {
    lane, stamp, checks: results.length, failed: failed.length, skipped, results,
    note: "Screenshots and DOM dumps beside this file; the .well-known files as served.",
};
await fs.writeFile(path.join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(`${results.length} checks, ${failed.length} failed, ${skipped.length} vectors skipped; evidence in ${path.relative(root, out)}`);
process.exit(failed.length ? 1 : 0);

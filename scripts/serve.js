// Serves a built lane through the same edge function a host would run (landing/edge.js), so status codes, headers
// and the raw path (`%2F` kept) behave as deployed. The laptop and the dev host's container (deploy/ec2) run this
// same file:
//
//   node scripts/build.js --lane dev && node scripts/serve.js [--lane dev] [--host 127.0.0.1] [--port 5000]
//
// The lane defaults to $LANDING_LANE, then dev. It logs method and status only: link paths carry user, room and
// object IDs, and the page itself never shows them (§8.3). A Story link is logged as `/story/*`.
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handleRequest, isStoryPath, SECURITY_HEADERS } from "../landing/edge.js";
import { createShare, injectShareData } from "../landing/share-server.js";
import { createStories } from "../landing/story-server.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };

/** The built files as the edge function's `site`. */
export async function loadSite(lane, dir = path.join(root, "build", lane)) {
    const config = JSON.parse(await fs.readFile(path.join(root, "config/lanes", `${lane}.json`), "utf8"));
    const files = new Map();
    async function walk(sub) {
        for (const entry of await fs.readdir(path.join(dir, sub), { withFileTypes: true })) {
            const rel = sub ? `${sub}/${entry.name}` : entry.name;
            if (entry.isDirectory()) { await walk(rel); continue; }
            const type = rel.startsWith(".well-known/") ? "application/json" : TYPES[path.extname(rel)] ?? "application/octet-stream";
            files.set(`/${rel}`, { type, body: await fs.readFile(path.join(dir, rel)) });
        }
    }
    await walk("");
    return { config, files };
}

/**
 * The share lookups (round 9) for a lane whose config has `share.homeserver` and whose environment turns them on
 * (LINKS_SHARE_LOOKUPS=on), or null. Off by default: the page is then static, design G for every room and user
 * without asking the homeserver (every room shows the locked page, every user the generic card), with no outbound
 * request and no token. The read-only account's token comes from the environment (LINKS_MATRIX_TOKEN), never from
 * the repository or the config.
 */
export function shareFor(site, env = process.env, overrides = {}) {
    const homeserver = site.config.share?.homeserver;
    if (!homeserver || env.LINKS_SHARE_LOOKUPS !== "on") return null;
    return createShare({ homeserver, serverName: site.config.links.server_name, token: env.LINKS_MATRIX_TOKEN ?? "", ...overrides });
}

/**
 * Story links (round 11): on when LINKS_STORIES_URL names the stories service as this server reaches it, for example
 * https://<gateway>/_zymi/stories. Off (null) by default: /story/… is then a kind this site doesn't know.
 */
export function storiesFor(env = process.env, overrides = {}) {
    return env.LINKS_STORIES_URL ? createStories({ service: env.LINKS_STORIES_URL, ...overrides }) : null;
}

/** The visitor's address: what the load balancer in front added last to X-Forwarded-For; the rest is their own word. */
function visitorOf(req) {
    return (req.headers["x-forwarded-for"] ?? "").split(",").at(-1).trim() || req.socket.remoteAddress || "";
}

/**
 * An http.Server answering every request through `handleRequest`. A request target that is not an origin-form path
 * (`OPTIONS *`, `GET http://other/`) or a method the Fetch API refuses (TRACE, CONNECT) gets a 400, never a crash.
 */
export function createLandingServer(site, { log = () => {}, share = null, stories = null } = {}) {
    const server = http.createServer(async (req, res) => {
        let response;
        try {
            // req.url is the raw request target: nothing decoded, as §6.5 requires of the host.
            if (!req.url.startsWith("/")) throw new TypeError("not an origin-form request target");
            response = await handleRequest(new Request(`http://landing${req.url}`, { method: req.method }), site, share, injectShareData, stories, visitorOf(req));
        } catch {
            response = new Response("Bad request\n", { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8", ...SECURITY_HEADERS } });
        }
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
        log(`${req.method} ${isStoryPath(req.url) ? "/story/* " : ""}${response.status}`);
    });
    // Longer than the load balancer's 60 s idle timeout, so the server never closes a connection the ALB is reusing.
    server.keepAliveTimeout = 65_000;
    server.headersTimeout = 66_000;
    return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
    const lane = option("--lane", process.env.LANDING_LANE || "dev");
    const host = option("--host", "127.0.0.1");
    const port = Number(option("--port", "5000"));
    const site = await loadSite(lane);
    const share = shareFor(site);
    const stories = storiesFor(process.env, { log: console.log });
    const server = createLandingServer(site, { log: console.log, share, stories });
    console.log(share ? `share pages from ${site.config.share.homeserver}; avatars ${process.env.LINKS_MATRIX_TOKEN ? "on" : "off (no LINKS_MATRIX_TOKEN)"}`
        : "share lookups off (LINKS_SHARE_LOOKUPS is not \"on\"): every room shows the locked page, every user the generic card");
    console.log(stories ? `Story links on, asking ${process.env.LINKS_STORIES_URL}` : "Story links off (no LINKS_STORIES_URL)");
    // The container runs node as PID 1, which gets no default signal handling: stop at once, nothing is in flight
    // that matters.
    for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => process.exit(0));
    server.listen(port, host, () => console.log(`serving the ${lane} landing page on http://${host}:${port}`));
}

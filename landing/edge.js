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

// The landing page's edge function (SPEC-deeplink.md §6.5), written against the Fetch API only, so any
// host that runs one can wrap it; scripts/serve.js runs it locally and in the dev host's container (deploy/ec2).
// It never fetches anything: it decides a status code and returns built files.
//
// - `/.well-known/*`: the generated files, application/json, 200, never a redirect.
// - a built file: that file.
// - any other path: the page, 200 for a link of ours or our root, 404 for one the parser rejects (the page tells
//   why, as the app does). §6.5 judges only the canonical prefixes and falls back to the home page elsewhere; this
//   judges every path, so `/U/…`, `//task/…` or a future kind (`/settings/…`) answer 404 with "update the app",
//   the same as the app says, instead of a 200 home page.
// - `/preview/<name>/`: a design preview the lane's config lists under `previews` (dev only; built from
//   preview/<name>/), with its own CSP (the prototypes use inline script and style) and noindex. `/preview/<name>`
//   redirects to the slash form so the preview's relative asset paths resolve. No other path is affected.
// - `/miniapp/shortcut/`: the Home Screen shortcut page (a mini app's, zymi-ios ZymiMiniAppHomeShortcut, and a
//   contact's, ZymiContactHomeShortcut), built from shortcut/ when the lane's config has `shortcut`. It answers as
//   the page did before it moved here (item 459): its own CSP (img-src the lane's icon prefixes plus data:, for a
//   contact's picture carried in the fragment), noindex, 404 "Not found" for any other file under it, and
//   `/miniapp/shortcut` redirects to the slash form. No other path is affected.
// - a room or user link, when the host passes a `share` (landing/share-server.js, round 9): the same page with what
//   a visitor may see in a JSON data block; `/_a/<signed>`: a public room's avatar. The browser still requests
//   nothing but this origin.
// The path is read raw (`%2F` stays encoded): the host must hand the original path to this function.

import { linkParse } from "./links.js";

/** The canonical kinds' first path segments (§6.1's AASA paths, reserved ones included). */
export const CANONICAL_KINDS = ["u", "r", "roomid", "task", "goal", "agent", "artifact", "circle", "invite", "team"];

// font-src 'self' (item 348): the locked page's title font, DM Serif Display, served from /share/fonts/ (SIL OFL).
export const SECURITY_HEADERS = {
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; "
        + "font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    "Strict-Transport-Security": "max-age=31536000",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
};

/** A preview's headers: the same policy, except inline script and style (the prototypes are single files). */
export const PREVIEW_HEADERS = {
    ...SECURITY_HEADERS,
    "Content-Security-Policy": "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
        + "connect-src 'none'; font-src 'none'; media-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    "X-Robots-Tag": "noindex",
};

const NOT_FOUND = { status: 404, type: "text/plain; charset=utf-8", body: "Not found\n" };

/**
 * The shortcut page's headers: the page's, with `img-src` widened to the lane's icon prefixes and `data:` (a
 * contact's picture rides in the fragment, never fetched) and `font-src 'none'` (it uses the system font), noindex.
 */
export function shortcutHeaders(config) {
    const img = ["'self'", "data:", ...(config.shortcut?.img_src ?? [])].join(" ");
    return {
        ...SECURITY_HEADERS,
        "Content-Security-Policy": `default-src 'none'; script-src 'self'; style-src 'self'; img-src ${img}; connect-src 'none'; `
            + "font-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        "X-Robots-Tag": "noindex",
    };
}

/**
 * Decides the response for a raw path. `site` is `{config, files}`: the lane's config (`config/lanes/<lane>.json`)
 * and the built files, `Map(path → {type, body})`, with the page at `/index.html`.
 * Returns `{status, type, body}`; pure, so it is tested without a server.
 */
export function route(rawPath, site) {
    const path = rawPath.split("?")[0].split("#")[0] || "/";
    const page = site.files.get("/index.html");
    if (path.startsWith("/.well-known/")) {
        const file = site.files.get(path);
        return file ? { status: 200, ...file } : { status: 404, type: "text/plain; charset=utf-8", body: "Not found\n" };
    }
    const preview = /^\/preview\/([a-z0-9-]+)(\/.*)?$/.exec(path);
    if (preview && (site.config.previews ?? []).includes(preview[1])) {
        if (!preview[2]) return { status: 308, location: `${path}/`, type: "text/plain; charset=utf-8", body: "Moved\n", preview: true };
        const file = site.files.get(preview[2] === "/" ? `${path}index.html` : path);
        return file ? { status: 200, ...file, preview: true } : { status: 404, type: "text/plain; charset=utf-8", body: "Not found\n", preview: true };
    }
    if (site.config.shortcut && (path === "/miniapp/shortcut" || path.startsWith("/miniapp/shortcut/"))) {
        if (path === "/miniapp/shortcut") return { status: 308, location: `${path}/`, type: "text/plain; charset=utf-8", body: "", shortcut: true };
        const file = site.files.get(path === "/miniapp/shortcut/" ? "/miniapp/shortcut/index.html" : path);
        return file ? { status: 200, ...file, shortcut: true } : { ...NOT_FOUND, shortcut: true };
    }
    const file = path !== "/" && site.files.get(path);
    if (file) return { status: 200, ...file };
    const links = site.config.links;
    const verdict = linkParse(`https://${links.hosts[0]}${path}`, links);
    return { status: verdict.reject ? 404 : 200, ...page };
}

/**
 * `route`, plus the share data (round 9): with a `share` (`{lookup(link), avatar(path)}`), a room or user link's
 * page carries what the lane's homeserver says a visitor may see, and `/_a/…` serves a public room's avatar.
 * Every non-public room gets the same bytes (share-server.js decides that; this only injects).
 */
export async function respond(rawPath, rawQuery, site, share, inject) {
    const path = rawPath.split("?")[0].split("#")[0] || "/";
    if (share && path.startsWith("/_a/")) {
        const avatar = await share.avatar(path);
        return avatar ? { status: 200, type: avatar.type, body: avatar.body, cache: "public, max-age=86400" } : NOT_FOUND;
    }
    const result = route(rawPath, site);
    if (!share || result.status !== 200 || result.body !== site.files.get("/index.html")?.body) return result;
    const links = site.config.links;
    const verdict = linkParse(`https://${links.hosts[0]}${path}${rawQuery}`, links);
    if (!verdict.link) return result;
    const data = await share.lookup(verdict.link);
    return data ? { ...result, body: inject(result.body, data) } : result;
}

/** The Fetch API wrapper: `export default {fetch: request => handleRequest(request, site)}` on a worker. */
export async function handleRequest(request, site, share = null, inject = null) {
    if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method not allowed\n", { status: 405, headers: { Allow: "GET, HEAD", ...SECURITY_HEADERS } });
    }
    const url = new URL(request.url);
    const result = await respond(url.pathname, url.search, site, share, inject);
    const headers = { "Content-Type": result.type, "Cache-Control": result.cache ?? "no-cache", ...(result.shortcut ? shortcutHeaders(site.config) : result.preview ? PREVIEW_HEADERS : SECURITY_HEADERS) };
    if (result.location) headers.Location = result.location;
    return new Response(request.method === "HEAD" ? null : result.body, { status: result.status, headers });
}

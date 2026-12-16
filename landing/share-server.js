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

// The share page's server side (SPEC-deeplink.md §6.5 and round 9): for a room or user link, the landing server
// asks its own lane's homeserver what a visitor may see, and puts the answer in the page as data. The browser
// still makes no request of its own (CSP connect-src 'none'); avatars come through /_a/ on this origin.
//
// Rules (round 9, G1–G6):
// - Only this lane's own names are looked up (alias or room ID server part, user ID server part == server_name;
//   v12 room IDs have none and are looked up). A link's `via` is never passed on, so a visitor can never make the
//   homeserver contact another server.
// - A room is public only if room_summary answers 200 with join_rule "public" and it is not a space. Every other
//   outcome (private, knock, restricted, unknown, another server's, error, timeout, unreadable answer) is one
//   value, LOCKED, rendered by one code path: the bytes do not depend on which one it was.
// - Every room lookup takes at least `floorMs`, cached or not, so timing does not tell "missing" from "private".
// - The homeserver token (read-only account, env LINKS_MATRIX_TOKEN) is used only for /_a/, only for a public
//   room's own-server avatar, and never leaves the server. Without a token there are no avatars (initial-letter
//   fallback in the page).
// - User cards: display name from the unauthenticated profile endpoint; never an avatar (the owner approved the
//   token for public group avatars only). Not found, another server's, error: the generic card.

import crypto from "node:crypto";

export const LOCKED = Object.freeze({ state: "locked" });
const GENERIC_USER = Object.freeze({ state: "user" });

const NAME_MAX = 64, TOPIC_MAX = 240, AVATAR_MAX_BYTES = 256 * 1024;
const AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp"];

/** Text a visitor sees: no control or bidi-override characters, collapsed whitespace, bounded length. */
export function cleanText(value, max) {
    if (typeof value !== "string") return "";
    const text = value.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
        .replace(/\s+/g, " ").trim();
    const chars = [...text];
    return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : text;
}

/** The server part of a Matrix ID (`!x:s`, `#x:s`, `@x:s`), or null for a v12 room ID that has none. */
function serverOf(id) {
    const i = id.indexOf(":");
    return i < 0 ? null : id.slice(i + 1).toLowerCase();
}

/**
 * `options`: {homeserver: "https://matrix-dev.zymi.app", serverName, token?, fetch?, timeoutMs?, floorMs?, ttlMs?,
 * now?, sleep?}. Returns {lookup(link) → Promise<data>, avatar(path) → Promise<response|null>}.
 */
export function createShare(options) {
    const {
        homeserver, serverName, token = "", fetch: fetchImpl = globalThis.fetch,
        timeoutMs = 1500, floorMs = 400, ttlMs = 60_000, now = () => Date.now(),
        sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
    } = options;
    if (!homeserver || !serverName) throw new Error("share: homeserver and serverName are required");
    const base = homeserver.replace(/\/+$/, "");
    const local = serverName.toLowerCase();
    const secret = crypto.randomBytes(32); // signs avatar paths; a restart only invalidates pages older than it
    const cache = new Map();

    async function getJson(url, auth) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetchImpl(url, { headers: auth ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal, redirect: "error" });
            if (response.status !== 200) return null;
            return await response.json();
        } catch {
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    function sign(mxc) {
        const body = Buffer.from(mxc, "utf8").toString("base64url");
        const mac = crypto.createHmac("sha256", secret).update(body).digest("base64url").slice(0, 32);
        return `/_a/${body}.${mac}`;
    }

    function verify(path) {
        const m = /^\/_a\/([A-Za-z0-9_-]{1,400})\.([A-Za-z0-9_-]{32})$/.exec(path);
        if (!m) return null;
        const expected = crypto.createHmac("sha256", secret).update(m[1]).digest("base64url").slice(0, 32);
        if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(m[2]))) return null;
        return Buffer.from(m[1], "base64url").toString("utf8");
    }

    async function cached(key, compute) {
        const hit = cache.get(key);
        if (hit && hit.until > now()) return hit.value;
        const value = await compute();
        cache.set(key, { value, until: now() + ttlMs });
        if (cache.size > 5000) cache.delete(cache.keys().next().value);
        return value;
    }

    async function roomSummary(idOrAlias) {
        const summary = await getJson(`${base}/_matrix/client/v1/room_summary/${encodeURIComponent(idOrAlias)}`, false);
        if (!summary || typeof summary !== "object") return LOCKED;
        if (summary.join_rule !== "public" || (summary.room_type && summary.room_type !== "m.room")) return LOCKED;
        const members = Number.isSafeInteger(summary.num_joined_members) && summary.num_joined_members >= 0 ? summary.num_joined_members : null;
        const encrypted = Boolean(summary.encryption ?? summary["im.nheko.summary.encryption"]);
        const mxc = typeof summary.avatar_url === "string" ? /^mxc:\/\/([^/]+)\/([A-Za-z0-9_-]+)$/.exec(summary.avatar_url) : null;
        // Only this server's media, and only with a token to fetch it.
        const avatar = token && mxc && mxc[1].toLowerCase() === local ? sign(summary.avatar_url) : null;
        return { state: "public", room: { name: cleanText(summary.name, NAME_MAX), topic: cleanText(summary.topic, TOPIC_MAX), members, encrypted, avatar } };
    }

    async function lookupRoom(link) {
        const id = link.room_alias ?? link.room_id;
        const server = serverOf(id);
        if (server !== null && server !== local) return LOCKED; // another server's: never looked up
        return cached(`room ${id}`, () => roomSummary(id));
    }

    async function lookupUser(link) {
        const server = serverOf(link.user_id);
        if (server !== local) return GENERIC_USER;
        return cached(`user ${link.user_id}`, async () => {
            const profile = await getJson(`${base}/_matrix/client/v3/profile/${encodeURIComponent(link.user_id)}`, false);
            const name = profile ? cleanText(profile.displayname, NAME_MAX) : "";
            return name ? { state: "user", user: { name } } : GENERIC_USER;
        });
    }

    return {
        /** What the page may show for a parsed link, or null when the link is not a room or user. */
        async lookup(link) {
            if (link.kind === "user") return lookupUser(link);
            if (link.kind !== "room") return null;
            const started = now();
            const data = await lookupRoom(link);
            const wait = floorMs - (now() - started);
            if (wait > 0) await sleep(wait);
            return data;
        },
        /** `/_a/<signed mxc>`: the avatar thumbnail, or null (the caller answers 404, the same for every failure). */
        async avatar(path) {
            const mxc = verify(path);
            if (!mxc || !token) return null;
            const m = /^mxc:\/\/([^/]+)\/([A-Za-z0-9_-]+)$/.exec(mxc);
            if (!m || m[1].toLowerCase() !== local) return null;
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            try {
                const response = await fetchImpl(`${base}/_matrix/client/v1/media/thumbnail/${encodeURIComponent(m[1])}/${m[2]}?width=192&height=192&method=crop`,
                    { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal, redirect: "error" });
                const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
                if (response.status !== 200 || !AVATAR_TYPES.includes(type)) return null;
                const declared = Number(response.headers.get("content-length") ?? 0);
                if (declared > AVATAR_MAX_BYTES) return null;
                const body = Buffer.from(await response.arrayBuffer());
                if (body.length > AVATAR_MAX_BYTES) return null;
                return { type, body };
            } catch {
                return null;
            } finally {
                clearTimeout(timer);
            }
        },
    };
}

/** The page with the share data in it: a JSON data block (not script, so the CSP does not apply), `<` escaped. */
export function injectShareData(pageBody, data) {
    const json = JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")
        .replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
    const html = Buffer.isBuffer(pageBody) ? pageBody.toString("utf8") : String(pageBody);
    const marker = "<!--share-data-->";
    if (!html.includes(marker)) throw new Error("share: the page has no <!--share-data--> marker");
    // A function replacement: a room name with "$&" in it must stay text.
    return Buffer.from(html.replace(marker, () => `<script type="application/json" id="share-data">${json}</script>`), "utf8");
}

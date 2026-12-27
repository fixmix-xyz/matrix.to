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

// A Story link's server side (SPEC-deeplink.md round 11). The one question this server may ask about a link:
// GET <service>/public/story-links/<ref>, answered {"state": "LIVE"} or {"state": "ENDED"}, never more.
//
// - ENDED only when the service says so. No answer, a limit, an error or anything unreadable is the LIVE page, which
//   claims nothing: the app decides who sees the Story.
// - The visitor's address goes along for the service's limit, and nothing else of theirs.
// - Nothing is kept: a Story can end at any moment. No log line holds a reference.

/** `options`: {service, timeoutMs?, fetch?, log?}. Returns {state(ref, visitor) → "LIVE" | "ENDED", page(html, state)}. */
export function createStories({ service, timeoutMs = 2500, fetch: fetchImpl = globalThis.fetch, log = () => {} }) {
    const base = new URL(service); // throws for what isn't an address
    if (base.protocol !== "https:" && base.protocol !== "http:") throw new Error("stories: the service must be an http(s) URL");
    const prefix = base.href.replace(/\/+$/, "");
    return {
        async state(ref, visitor) {
            let why;
            try {
                const response = await fetchImpl(`${prefix}/public/story-links/${ref}`, {
                    headers: { Accept: "application/json", "X-Visitor-IP": visitor }, redirect: "error", signal: AbortSignal.timeout(timeoutMs),
                });
                if (response.status === 200) {
                    const state = (await response.json())?.state;
                    if (state === "ENDED" || state === "LIVE") return state;
                    why = "unreadable";
                } else {
                    why = response.status;
                    await response.body?.cancel();
                }
            } catch (error) {
                why = error.name === "TimeoutError" ? "timeout" : "no answer";
            }
            log(`stories service: ${why}`);
            return "LIVE";
        },
        /** The built page in one of its two states; nothing else in it ever changes. */
        page(body, state) {
            return String(body).replace('data-state="LIVE"', () => `data-state="${state}"`);
        },
    };
}

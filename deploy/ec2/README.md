# Dev lane landing page on the Zymi EC2 dev host

The dev lane's share-link landing page (`https://to-dev.zymi.app`, SPEC-deeplink.md §6.5) runs on the same EC2
host and load balancer as the Zymi dev stack (`dev.zymi.app`, `matrix-dev.zymi.app`). The host, its access and
its load balancer are described in zymi-ai-server's `deploy/ec2/README.md`; this file covers only what this
repository adds.

```text
ALB zymi-dev (to-dev.zymi.app, HTTPS, *.zymi.app cert) ──► host :8110 ──► zymi-links-dev landing ──► landing/edge.js
```

The container runs `scripts/serve.js`, the same server as `npm start`, so the status codes come from the link
parser (`linkParse`) exactly as in `npm run check`. It writes nothing (read-only root filesystem, no capabilities).
Since SPEC-deeplink round 9 (item 348) it makes requests of its own, to dev's homeserver only
(`share.homeserver` in `config/lanes/dev.json`, `https://matrix-dev.zymi.app`): `room_summary` and `profile` without
a token, and public rooms' avatar thumbnails with a read-only account's token, its one secret (below). The browser
still requests nothing but this origin. It is its own Compose project, `zymi-links-dev`, so
no command here can touch the `zymi-dev` stack.

## AWS resources

Account 848776073113 (profile `zymix-production`), region `eu-west-2`, tagged `Project=zymi`, `Environment=dev`,
`ManagedBy=manual` (and `map-migrated=migQJ7XN3O8EO` on the target group), like the rest of the dev host. Created
2026-11-18 by the first release; the IDs are in its `aws-resources.json`, in
`/srv/zymi/deployments/links-dev-20261118-dbbb140/` on the host. Later releases reuse them and add none.

| Resource | Name | Notes |
| --- | --- | --- |
| Target group | `zymi-dev-links` | HTTP 8110 in `vpc-097e939448988be69`, instance `i-0a81390f6c2eb996a` (`zymi-dev-host`). Health check `/` (200) every 15 s, deregistration delay 30 s. |
| Host security group rule | `zymi-dev-host` (`sg-0ac52ba0f5944c49e`) | Inbound TCP 8110 from `zymi-dev-alb`. |
| ALB security group rule | `zymi-dev-alb` (`sg-07b67f2bf8f4b9ead`) | Outbound TCP 8110 to `zymi-dev-host`. The ALB's egress is per port, so without this the target stays unhealthy. |
| Listener rule | HTTPS 443 on `zymi-dev`, priority 35 | Host `to-dev.zymi.app` → forward to `zymi-dev-links`. Every path: the page answers 404 itself for links the parser rejects. |
| Route 53 record | `to-dev.zymi.app` in zone `zymi.app` (`Z05985182ISHAGUSW8V0K`) | Alias A to the `zymi-dev` ALB. The `*.zymi.app` certificate covers it. |

The load balancer forwards the request path unchanged, so `%2F` reaches the function encoded, as §6.5 requires
of the host (checked below).

## Host layout

| Path | What |
| --- | --- |
| `/srv/zymi/links-dev/compose.env` | From `links-dev.compose.env.example`; `LINKS_IMAGE` names the running image. |
| `/srv/zymi/deployments/links-dev-<yyyymmdd>-<short sha>/` | `source.tar.gz` (the archive as sent) and `source/` (unpacked: the image's sources at the deployed commit), `release.json` (the commit and image deployed), `rollback.txt` (the previous `LINKS_IMAGE`). The first release's directory also has `aws-resources.json`. |

The host has no GitHub key. The source goes over as a `git archive` of only what the image needs (`package.json`,
`config`, `landing`, `preview`, `contact`, `scripts/build.js`, `scripts/serve.js`, `Dockerfile`, `.dockerignore`, `deploy`).
At `4bfe4b7` that is 778 KB gzipped, 1.05 MB as base64: `preview/g` is 440 KB of it and `landing/share` 307 KB (both
carry the G sounds as MP3 and a PNG, which do not compress). Until round 9 it was 25 KB and went inline in one SSM
command; now it is too much for one: send the base64 in chunks of at most 60 KB (18 at `4bfe4b7`), each its own
command appending to `$D/source.tar.gz.b64`, then decode that file in the command that builds.

## Static first: share lookups off (default)

The homeserver lookups are off unless `compose.env` sets `LINKS_SHARE_LOOKUPS=on`. Off, the container is what it
always was, a static file server with the link parser's status codes: design G for room and user links, but every
room shows the locked page and every user the generic card, no outbound request, no token. This is how the owner
asked for the first deploy (12-16: "现在不做 SSR，就静态"). Turning lookups on later is one line in `compose.env`
plus the token file below, and the same `up -d --wait`; no new image.

## The homeserver token (round 9)

`LINKS_MATRIX_TOKEN` is the access token of a read-only Matrix account on dev (no rooms, no admin), used only to
fetch a public room's own-server avatar thumbnail. It lives in `/srv/zymi/links-dev/secrets.env` (owner root, mode
0600), one line `LINKS_MATRIX_TOKEN=<token>`, which `compose.yaml` loads with `required: false` (Compose 2.24 or
later): without the file the page draws the group name's first letter instead of the avatar. It is never in the
repository, in `compose.env`, in the image or in a page. The server's log says at start whether avatars are on.
Rotate it by replacing the file and running the same `up -d --wait`.

## Design previews

`/preview/<name>/` serves `preview/<name>/` for the names in the lane's `previews` (`config/lanes/dev.json`: `["g"]`,
the share page's chosen design, item 348). It is a static prototype with fake data: no request, no link parsing.
It has its own CSP (inline script and style allowed, still `connect-src 'none'`) and `X-Robots-Tag: noindex`;
every other path keeps the page's headers and status codes. A lane without `previews` serves none.

## Contact shortcut page (item 459)

`/contact/shortcut/` serves `contact/` for a lane whose config has `contact_shortcut` (dev). zymi-ios opens it in
Safari to put a contact on the Home Screen (`ZymiContactHomeShortcut`); everything it shows rides in the URL's
fragment, so the server sees only the path. Its own CSP allows images from `data:` (the picture in the fragment) and
nothing else beyond the page's; `X-Robots-Tag: noindex`. `kinds.json` (`{"kinds":["chat"]}`) is the app's switch: it
shows "Add to Home Screen" for a contact only while this answers. Listener rule 35 already sends every path of
`to-dev.zymi.app` here, so the page needs no rule of its own.

`/miniapp/shortcut/` is not this server's: the mini app shortcut page is another service, behind a listener rule of
its own ahead of rule 35. Nothing here answers for it or changes it; do not touch that rule.

## Story links (round 11)

`https://to-dev.zymi.app/story/<ref>` is a page of its own (`landing/story-link/`): the same picture and words for
every link, LIVE or ENDED. Off until `compose.env` sets `LINKS_STORIES_URL` to the stories service as this host reaches
it, ending in `/_zymi/stories`; then the same `up -d --wait`, no new image. To turn it off, empty it again.

- The server asks one thing: `GET <LINKS_STORIES_URL>/public/story-links/<ref>`, with `X-Visitor-IP`, the last address in
  the load balancer's `X-Forwarded-For`. It holds no key: the gateway lets this server through and adds the key.
- The gateway rule for it allows one thing: `GET` of `/_zymi/stories/public/story-links/` followed by exactly 22 letters
  and digits, from this server only. How to set it up and check it is in our internal deploy note.
- `LINKS_STORIES_URL` must be a whole address, `https://` included, or the server doesn't start. Open a group or person
  link after changing it.
- Set it only once the app that knows these links is out.
- If another proxy ever stands in front of the load balancer, that last address is the proxy's, and all visitors share
  one limit. Change `visitorOf` in `scripts/serve.js` first.
- No answer, a limit or an error is the LIVE page; the log then says `stories service: <why>`, never the reference.
- This server logs `GET /story/* 200`. **The load balancer's own access log, if it is on, writes the whole path**; so may
  the gateway's. Turn it off or strip `/story/` and `/public/story-links/` there.
- `/story/*` is in the AASA whatever the setting: Apple's CDN keeps the file for a while, so it goes out first.

## Deploy

Over SSM (`aws ssm send-command --document-name AWS-RunShellScript`, each script as one `commands` string), with
`SHA` the commit being deployed. One command per chunk, in order:

```sh
D=/srv/zymi/deployments/links-dev-$(date -u +%Y%m%d)-${SHA:0:7}
# chunk 1 only: test ! -e "$D" && install -d "$D"
cat >> "$D/source.tar.gz.b64" <<'B64'
<the next 60 KB of: git archive --format=tar.gz $SHA package.json config landing preview contact scripts/build.js scripts/serve.js Dockerfile .dockerignore deploy | base64>
B64
```

Then one command that builds:

```sh
D=/srv/zymi/deployments/links-dev-$(date -u +%Y%m%d)-${SHA:0:7}
base64 -d "$D/source.tar.gz.b64" > "$D/source.tar.gz" && rm "$D/source.tar.gz.b64"
echo "<the archive's sha256>  $D/source.tar.gz" | sha256sum -c -
mkdir -p "$D/source" && tar -xzf "$D/source.tar.gz" -C "$D/source"
cd "$D/source"
docker build --build-arg LANE=dev --build-arg VCS_REF=$SHA -t zymi-links:dev-${SHA:0:7} .
# first deploy only: install -d /srv/zymi/links-dev && cp deploy/ec2/links-dev.compose.env.example /srv/zymi/links-dev/compose.env
sed -i "s|^LINKS_IMAGE=.*|LINKS_IMAGE=zymi-links:dev-${SHA:0:7}|" /srv/zymi/links-dev/compose.env
docker compose --env-file /srv/zymi/links-dev/compose.env -f deploy/ec2/compose.yaml up -d --wait
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8110/
```

Before the `sed`, write the previous `LINKS_IMAGE` to `rollback.txt`. To roll back, put it back in `compose.env`
and run the same `up -d --wait`.

## Releases

Each release is in `/srv/zymi/deployments/links-dev-<date>-<commit>/` on the host. Add a row for each deploy; the
running one is whatever `LINKS_IMAGE` in `compose.env` names.

| Date (UTC) | Commit | Image | What changed | Rolls back to |
| --- | --- | --- | --- | --- |
| 2026-12-24 13:57 | `c031ab8` ([#8](https://github.com/fixmix-xyz/matrix.to/pull/8), [#9](https://github.com/fixmix-xyz/matrix.to/pull/9), [#10](https://github.com/fixmix-xyz/matrix.to/pull/10)) | `zymi-links:dev-c031ab8` | Item 459: the contact shortcut page at `/contact/shortcut/` (on through `"contact_shortcut": true` in `config/dev.json`), with its own CSP (`img-src 'self' data:`, `font-src 'none'`) and `noindex`; `/contact/shortcut` is a 308 to it, `kinds.json` returns `{"kinds":["chat"]}` and any other file under it is a 404. `/miniapp/shortcut/` stays with its own service (its CSP names the S3 icon folder). Served `contact/` files match `main` by sha256. Lookups still off; the AASA is unchanged. 22 upload commands. Before it, `npm test` passed 212 checks and `npm run check` 181, 0 failed. | `zymi-links:dev-edfa5f1` |
| 2026-12-16 12:35 | `edfa5f1` ([#7](https://github.com/fixmix-xyz/matrix.to/pull/7)) | `zymi-links:dev-edfa5f1` | Item 348: the locked room page (private, missing or another server's room, and every room while lookups are off) is the frosted glass, with Zymi's 3D emoji from `/share/emoji/` and the title in DM Serif Display from `/share/fonts/` (SIL OFL). The page's CSP changes only `font-src 'none'` to `'self'`, as the owner approved; the preview's CSP is unchanged. Lookups still off. 21 upload commands. Before it, `npm test` passed 212 checks and `npm run check` 151, 0 failed. | `zymi-links:dev-4bfe4b7` |
| 2026-12-16 11:05 | `4bfe4b7` ([#4](https://github.com/fixmix-xyz/matrix.to/pull/4), [#5](https://github.com/fixmix-xyz/matrix.to/pull/5), [#6](https://github.com/fixmix-xyz/matrix.to/pull/6)) | `zymi-links:dev-4bfe4b7` | SPEC-deeplink round 9, static: room and user links get the design-G share page. Share lookups are off (`compose.env` has no `LINKS_SHARE_LOOKUPS`, no `secrets.env`), so every room shows the locked page and every user the generic card, with no outbound request; the log says so at start. `/preview/g/` serves the G prototype (preview CSP, `noindex`) and `/preview/g` is a 308 to it. The AASA is unchanged. First chunked upload (18 commands). Before it, `npm test` passed 212 checks and `npm run check` 136, 0 failed. | `zymi-links:dev-383739b` |
| 2026-11-24 13:44 | `383739b` ([#3](https://github.com/fixmix-xyz/matrix.to/pull/3)) | `zymi-links:dev-383739b` | SPEC-deeplink round 8: links to another server's rooms and users are valid (no server-name check), so `/r/develop:topsecret.network` is now 200, and room links carry up to 3 `via` servers, which the page keeps in its handoff. The AASA is unchanged. | `zymi-links:dev-1ad40f7` |
| 2026-11-19 11:41 | `1ad40f7` ([#2](https://github.com/fixmix-xyz/matrix.to/pull/2)) | `zymi-links:dev-1ad40f7` | The AASA's `appIDs` is `858257F65U.london.zymi.app`, the zymi-ios dev and TestFlight build, instead of the placeholder `VZZQ2Q6734.ai.pagepeek.app.zymi.dev`. Nothing else changed. Checked on a device the same day: a `to-dev.zymi.app` link opens the dev build (with `applinks:to-dev.zymi.app`); the page's "Open Zymi" button was not checked separately. | `zymi-links:dev-dbbb140` |
| 2026-11-18 | `dbbb140` ([#1](https://github.com/fixmix-xyz/matrix.to/pull/1)) | `zymi-links:dev-dbbb140` | First deploy. Created the AWS resources above. | Nothing (first deploy): `docker compose ... down` |

## Check

From anywhere:

- `curl -sI https://to-dev.zymi.app/` → 200, `text/html`, with the page's CSP and HSTS headers.
- `curl -sI https://to-dev.zymi.app/task/a%2Fb` → 404 with the CSP header. The ALB's own 404 has no CSP, so the
  header proves the listener rule sends the name to the page.
- `curl -sI 'https://to-dev.zymi.app/r/a%2Fb:dev.zymi.app'` → **200**, while `/r/a/b:dev.zymi.app` → 404. Only an
  undecoded `%2F` makes that room alias valid, so this pair proves the path arrived as sent.
- `curl -sI 'https://to-dev.zymi.app/r/develop:topsecret.network'` → **200** (SPEC-deeplink round 8: another
  server's room is a link too; before round 8 it was 404 and the page said the link isn't valid).
- `curl -s https://to-dev.zymi.app/.well-known/apple-app-site-association` → 200, `application/json`, no redirect,
  `appIDs` from `config/lanes/dev.json`.
- `curl -s https://app-site-association.cdn-apple.com/a/v1/to-dev.zymi.app` → the same `appIDs`. iOS fetches the
  file from Apple's CDN, not from the host, so after an `app_ids` change this is what devices see. It can lag the
  host.
- Round 9: `curl -s https://to-dev.zymi.app/r/<a public room's alias>:dev.zymi.app | grep share-data` shows
  `"state":"public"` with the group's name; a private room's alias and a made-up one return byte-identical pages
  (`cmp`), each `{"state":"locked"}`.
- `curl -sI https://to-dev.zymi.app/preview/g/` → 200 with the preview CSP and `x-robots-tag: noindex`;
  `/preview/g` → 308 to `/preview/g/`.
- Item 459: `curl -s https://to-dev.zymi.app/contact/shortcut/kinds.json` → `{"kinds":["chat"]}`, and
  `curl -sI https://to-dev.zymi.app/contact/shortcut/` → 200 with `img-src 'self' data:` and `x-robots-tag: noindex`.
  The mini app page is unchanged: `curl -sI https://to-dev.zymi.app/miniapp/shortcut/` still answers with its own
  service's headers (its CSP names the S3 icon folder).
- Round 11, with `LINKS_STORIES_URL` set: `curl -si https://to-dev.zymi.app/story/0000000000000000000000` → 200 after
  about 0.6 s, `cache-control: no-store`, `x-robots-tag: noindex, nofollow` and `data-state="ENDED"` in the body.
  `data-state="LIVE"` for that made-up link means the service was not reached. Without the setting: 404.
- `aws elbv2 describe-target-health` on `zymi-dev-links` → `healthy`; `https://dev.zymi.app/ready` and
  `https://matrix-dev.zymi.app/_matrix/client/versions` still answer 200.

## Remove

`docker compose ... down` on the host, then delete in reverse: the Route 53 record, listener rule 35, the two
security group rules, the target group.

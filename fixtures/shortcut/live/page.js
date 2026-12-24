(function () {
  "use strict";

  // Which app builds a host may open, and which folders its icons may come from.
  // An icon entry is a whole URL up to the last slash. The S3 host is shared by every AWS customer,
  // so the bucket in the path matters as much as the host. A new entry also belongs in the
  // Content-Security-Policy, in index.html and in serve.mjs.
  const DEV_ICONS = "https://s3.eu-west-2.amazonaws.com/zymi-dev-assets-848776073113/assets/appIcon/";
  const LOCAL = { schemes: ["zymi-dev", "zymi-debug", "zymi"], icons: [DEV_ICONS] };
  const HOSTS = {
    "to-dev.zymi.app": { schemes: ["zymi-dev"], icons: [DEV_ICONS] },
    "to.zymi.app": { schemes: ["zymi"], icons: [] },
    "localhost": LOCAL,
    "127.0.0.1": LOCAL,
  };

  const TEXT = {
    "en": {
      subtitle: "Zymi mini app",
      guideTitle: "Add to Home Screen",
      step1: "Tap Safari's Share button (in the ••• menu on iOS 26 or later)",
      step1Other: "Tap your browser's Share button",
      step2: "Choose Add to Home Screen (tap View More first on iOS 26 or later)",
      step3: "If you see Open as Web App, leave it on. Then tap Add",
      note: "Tapping the icon on your Home Screen opens it straight in Zymi.",
      noteOther: "Can't find Add to Home Screen? Open this page in Safari.",
      opening: "Opening Zymi…",
      open: "Open Zymi",
      invalid: "This link isn't valid. Go back to Zymi and add it again.",
    },
    "zh-Hans": {
      subtitle: "Zymi 小程序",
      guideTitle: "添加到主屏幕",
      step1: "点 Safari 的共享按钮（iOS 26 或更高版本在「•••」菜单里）",
      step1Other: "点浏览器的共享按钮",
      step2: "选择「添加到主屏幕」（iOS 26 或更高版本先点「查看更多」）",
      step3: "如果看到「作为网页 App 打开」，请保持打开，然后点「添加」",
      note: "添加后，从主屏幕点开这个图标就会直接进入 Zymi 打开它。",
      noteOther: "找不到「添加到主屏幕」？请用 Safari 打开这个页面。",
      opening: "正在打开 Zymi…",
      open: "打开 Zymi",
      invalid: "这个链接无效，请回到 Zymi 重新添加。",
    },
    "zh-Hant": {
      subtitle: "Zymi 小程式",
      guideTitle: "加入主畫面",
      step1: "點 Safari 的分享按鈕（iOS 26 或以上版本在「•••」選單裡）",
      step1Other: "點瀏覽器的分享按鈕",
      step2: "選擇「加入主畫面」（iOS 26 或以上版本先點「查看更多」）",
      step3: "如果看到「打開為網頁 App」，請保持開啟，然後點「加入」",
      note: "加入後，從主畫面點這個圖像就會直接進入 Zymi 打開它。",
      noteOther: "找不到「加入主畫面」？請用 Safari 打開這個頁面。",
      opening: "正在打開 Zymi…",
      open: "打開 Zymi",
      invalid: "這個連結無效，請回到 Zymi 重新加入。",
    },
  };

  // A positive Int64. Compared as text, because a JavaScript number rounds the largest ones.
  function isAppID(value) {
    return /^[1-9][0-9]{0,18}$/.test(value) && (value.length < 19 || value <= "9223372036854775807");
  }

  // The icon's address if it is one file directly inside an allowed folder, otherwise "".
  function allowedIcon(value, folders) {
    if (value.length >= 2000 || !/^https:\/\/[^\s"'()\\<>]+$/.test(value)) return "";
    let url;
    try { url = new URL(value); } catch { return ""; }
    if (url.protocol !== "https:" || url.username || url.password || url.port) return "";
    const file = url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
    const folder = url.origin + url.pathname.slice(0, url.pathname.length - file.length);
    return folders.includes(folder) && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(file) ? url.href : "";
  }

  // The app only says "zh", so the device's own languages decide between the two scripts.
  function pageLanguage(asked) {
    const device = navigator.languages || [navigator.language || "en"];
    let tag = asked || device[0] || "en";
    if (tag.toLowerCase() === "zh") tag = device.find((each) => /^zh\b/i.test(each)) || tag;
    if (!/^zh\b/i.test(tag)) return "en";
    return /^zh-(hant|tw|hk|mo)\b/i.test(tag) ? "zh-Hant" : "zh-Hans";
  }

  // Safari keeps the icon's address for this tab only. Storage can be blocked: the page works without it.
  function remembered(key) {
    try { return sessionStorage.getItem(key) || ""; } catch { return ""; }
  }
  function remember(key, value) {
    try { sessionStorage.setItem(key, value); } catch { /* A reload then shows the Zymi icon. */ }
  }

  const $ = (id) => document.getElementById(id);

  // Safari reuses an open tab when only the fragment changes (a second game added from Zymi):
  // load the page again so it reads the new one. Our own replaceState below fires no hashchange.
  window.addEventListener("hashchange", () => location.reload());

  // The app hands everything over in the fragment, which never reaches the server:
  //   #app=<id>&name=<name>&scheme=<scheme>&lang=zh|en[&icon=<short-lived https URL, not encoded>]
  // The icon comes last and as it is (its own query has `&` and `%` in it): everything after `icon=`.
  const hash = location.hash.slice(1);
  const at = hash.indexOf("&icon=");
  const params = new URLSearchParams(at < 0 ? hash : hash.slice(0, at));
  const app = params.get("app") || "";
  const scheme = params.get("scheme") || "";
  const name = Array.from((params.get("name") || "").trim()).slice(0, 64).join("");
  const language = pageLanguage(params.get("lang"));
  const text = TEXT[language];
  const host = HOSTS[location.hostname];

  document.documentElement.lang = language;
  $("subtitle").textContent = text.subtitle;

  if (!host || !host.schemes.includes(scheme) || !isAppID(app)) {
    history.replaceState(null, "", location.pathname);
    $("error").textContent = text.invalid;
    return;
  }

  // The Home Screen keeps this address, so it holds only what a launch needs, not the expiring icon.
  const kept = Object.entries({ app, name, scheme, lang: language })
    .filter(([, value]) => value)
    .map(([key, value]) => key + "=" + encodeURIComponent(value));
  history.replaceState(null, "", location.pathname + "#" + kept.join("&"));

  if (name) {
    $("name").textContent = name;
    document.title = name;
    document.querySelector('meta[name="apple-mobile-web-app-title"]').setAttribute("content", name);
  }

  // Safari takes the Home Screen icon from the page when the user adds it, and iOS keeps it from then
  // on. The address above no longer has it, so a reload before that reads it from this tab's storage.
  // The favicon stays the Zymi icon on purpose: see "The share sheet's own picture" in README.md.
  const iconKey = "zymi-shortcut-icon:" + app;
  const icon = allowedIcon(at < 0 ? "" : hash.slice(at + 6), host.icons)
    || allowedIcon(remembered(iconKey), host.icons);
  if (icon) {
    const zymiIcon = $("touch-icon").getAttribute("href");
    remember(iconKey, icon);
    $("icon").addEventListener("error", () => {
      $("icon").setAttribute("src", zymiIcon);
      $("touch-icon").setAttribute("href", zymiIcon);
    }, { once: true });
    $("icon").setAttribute("src", icon);
    $("touch-icon").setAttribute("href", icon);
  }

  const openZymi = () => { location.href = scheme + "://minigame/open?app=" + app; };
  $("open").textContent = text.open;
  $("open").addEventListener("click", openZymi);
  $("open").hidden = false;

  if (navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches) {
    $("status").textContent = text.opening;
    $("spinner").hidden = false;
    // iOS keeps this page alive after it opens Zymi, and the next tap on the icon only shows it again.
    let left = false;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        left = true;
      } else if (left) {
        left = false;
        openZymi();
      }
    });
    openZymi();
    return;
  }

  // Only the wording depends on this, so a browser that passes for Safari does no harm.
  const safari = /Version\/.*Safari\//.test(navigator.userAgent)
    && !/CriOS|FxiOS|EdgiOS|OPT\/|DuckDuckGo|Ddg\/|Android/.test(navigator.userAgent);
  $("guide-title").textContent = text.guideTitle;
  $("step1").textContent = safari ? text.step1 : text.step1Other;
  $("step2").textContent = text.step2;
  $("step3").textContent = text.step3;
  $("note").textContent = safari ? text.note : text.noteOther;
  $("guide").hidden = false;
})();

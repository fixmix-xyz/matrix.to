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

// A Story link in the browser (SPEC-deeplink.md round 11): the same for everybody who isn't in the app. The server
// says LIVE or ENDED in body[data-state]; "Open in Zymi" is built here, from the page's own address, so the served
// page holds no reference. No requests but this origin's files.
//
// Languages: English is the source; the word for a Story is the app's own in each language (stories.* in its
// Localizable.strings). The button switches between the reader's language and English (Chinese for an English reader).

import site from "/config.js";
import { linkHandoff, linkParse } from "/links.js";

const TEXT = {
    "en": { name: "English", title: "A Zymi Story", lead: "Open it in Zymi. You can see it if it was shared with you.", open: "Open in Zymi", ended: "This Story has ended", where: "Open this link on an iPhone, iPad or Mac with Zymi.", get: "Get Zymi" },
    "zh-Hans": { name: "中文", title: "一条 Zymi 快拍", lead: "在 Zymi 中打开。如果作者分享给了你，你就能看到。", open: "在 Zymi 中打开", ended: "这条快拍已结束", where: "请在装有 Zymi 的 iPhone、iPad 或 Mac 上打开这个链接。", get: "下载 Zymi" },
    "zh-Hant": { name: "中文", title: "一則 Zymi 快拍", lead: "在 Zymi 中打開。如果作者分享給了你，你就能看到。", open: "在 Zymi 中打開", ended: "這則快拍已結束", where: "請在裝有 Zymi 的 iPhone、iPad 或 Mac 上打開這個連結。", get: "下載 Zymi" },
    "ar": { name: "العربية", title: "قصة على Zymi", lead: "افتحها في Zymi. يمكنك رؤيتها إذا تمت مشاركتها معك.", open: "فتح في Zymi", ended: "انتهت هذه القصة", where: "افتح هذا الرابط على iPhone أو iPad أو Mac مثبَّت عليه Zymi.", get: "تنزيل Zymi" },
    "de": { name: "Deutsch", title: "Eine Story auf Zymi", lead: "Öffne sie in Zymi. Du kannst sie sehen, wenn sie mit dir geteilt wurde.", open: "In Zymi öffnen", ended: "Diese Story ist beendet", where: "Öffne diesen Link auf einem iPhone, iPad oder Mac mit Zymi.", get: "Zymi laden" },
    "es": { name: "Español", title: "Una historia de Zymi", lead: "Ábrela en Zymi. Podrás verla si se ha compartido contigo.", open: "Abrir en Zymi", ended: "Esta historia ha terminado", where: "Abre este enlace en un iPhone, iPad o Mac con Zymi.", get: "Descargar Zymi" },
    "es-419": { name: "Español", title: "Una historia de Zymi", lead: "Ábrela en Zymi. Podrás verla si la compartieron contigo.", open: "Abrir en Zymi", ended: "Esta historia terminó", where: "Abre este enlace en un iPhone, iPad o Mac con Zymi.", get: "Descargar Zymi" },
    "fr": { name: "Français", title: "Une story Zymi", lead: "Ouvrez-la dans Zymi. Vous pourrez la voir si elle a été partagée avec vous.", open: "Ouvrir dans Zymi", ended: "Cette story est terminée", where: "Ouvrez ce lien sur un iPhone, un iPad ou un Mac avec Zymi.", get: "Télécharger Zymi" },
    "id": { name: "Indonesia", title: "Cerita di Zymi", lead: "Buka di Zymi. Anda bisa melihatnya jika cerita ini dibagikan kepada Anda.", open: "Buka di Zymi", ended: "Cerita ini telah berakhir", where: "Buka tautan ini di iPhone, iPad, atau Mac yang memiliki Zymi.", get: "Unduh Zymi" },
    "it": { name: "Italiano", title: "Una storia su Zymi", lead: "Aprila in Zymi. Puoi vederla se è stata condivisa con te.", open: "Apri in Zymi", ended: "Questa storia è terminata", where: "Apri questo link su un iPhone, iPad o Mac con Zymi.", get: "Scarica Zymi" },
    "ja": { name: "日本語", title: "Zymi のストーリー", lead: "Zymi で開いてください。あなたに共有されていれば見られます。", open: "Zymi で開く", ended: "このストーリーは終了しました", where: "Zymi が入っている iPhone、iPad、Mac でこのリンクを開いてください。", get: "Zymi を入手" },
    "ko": { name: "한국어", title: "Zymi 스토리", lead: "Zymi에서 여세요. 나에게 공유된 스토리라면 볼 수 있습니다.", open: "Zymi에서 열기", ended: "종료된 스토리입니다", where: "Zymi가 설치된 iPhone, iPad 또는 Mac에서 이 링크를 여세요.", get: "Zymi 받기" },
    "pt-BR": { name: "Português", title: "Um story do Zymi", lead: "Abra no Zymi. Você pode ver se ele foi compartilhado com você.", open: "Abrir no Zymi", ended: "Este story terminou", where: "Abra este link em um iPhone, iPad ou Mac com o Zymi.", get: "Baixar o Zymi" },
    "pt-PT": { name: "Português", title: "Uma história do Zymi", lead: "Abra-a no Zymi. Pode vê-la se tiver sido partilhada consigo.", open: "Abrir no Zymi", ended: "Esta história terminou", where: "Abra esta ligação num iPhone, iPad ou Mac com o Zymi.", get: "Descarregar o Zymi" },
    "th": { name: "ไทย", title: "สตอรี่บน Zymi", lead: "เปิดใน Zymi คุณจะดูได้หากมีการแชร์สตอรี่นี้กับคุณ", open: "เปิดใน Zymi", ended: "สตอรี่นี้สิ้นสุดแล้ว", where: "เปิดลิงก์นี้บน iPhone, iPad หรือ Mac ที่มี Zymi", get: "ดาวน์โหลด Zymi" },
    "tr": { name: "Türkçe", title: "Bir Zymi hikayesi", lead: "Zymi’de aç. Seninle paylaşıldıysa görebilirsin.", open: "Zymi’de aç", ended: "Bu hikaye sona erdi", where: "Bu bağlantıyı Zymi yüklü bir iPhone, iPad veya Mac’te aç.", get: "Zymi’yi indir" },
    "vi": { name: "Tiếng Việt", title: "Một tin trên Zymi", lead: "Hãy mở trong Zymi. Bạn có thể xem nếu tin này được chia sẻ với bạn.", open: "Mở trong Zymi", ended: "Tin này đã kết thúc", where: "Hãy mở liên kết này trên iPhone, iPad hoặc Mac có Zymi.", get: "Tải Zymi" },
    "ms": { name: "Melayu", title: "Cerita di Zymi", lead: "Buka dalam Zymi. Anda boleh melihatnya jika cerita ini dikongsi dengan anda.", open: "Buka dalam Zymi", ended: "Cerita ini sudah tamat", where: "Buka pautan ini pada iPhone, iPad atau Mac yang mempunyai Zymi.", get: "Dapatkan Zymi" },
    "nl": { name: "Nederlands", title: "Een verhaal op Zymi", lead: "Open het in Zymi. Je kunt het zien als het met je is gedeeld.", open: "Open in Zymi", ended: "Dit verhaal is afgelopen", where: "Open deze link op een iPhone, iPad of Mac met Zymi.", get: "Download Zymi" },
    "pl": { name: "Polski", title: "Relacja w Zymi", lead: "Otwórz ją w Zymi. Zobaczysz ją, jeśli została Ci udostępniona.", open: "Otwórz w Zymi", ended: "Ta relacja się zakończyła", where: "Otwórz ten link na iPhonie, iPadzie lub Macu z Zymi.", get: "Pobierz Zymi" },
    "ro": { name: "Română", title: "O poveste pe Zymi", lead: "Deschide-o în Zymi. O poți vedea dacă a fost distribuită cu tine.", open: "Deschide în Zymi", ended: "Această poveste s-a încheiat", where: "Deschide acest link pe un iPhone, iPad sau Mac cu Zymi.", get: "Descarcă Zymi" },
    "ru": { name: "Русский", title: "История в Zymi", lead: "Откройте её в Zymi. Вы увидите её, если ею поделились с вами.", open: "Открыть в Zymi", ended: "Эта история завершилась", where: "Откройте эту ссылку на iPhone, iPad или Mac с Zymi.", get: "Загрузить Zymi" },
    "sv": { name: "Svenska", title: "En story på Zymi", lead: "Öppna den i Zymi. Du kan se den om den har delats med dig.", open: "Öppna i Zymi", ended: "Den här storyn är slut", where: "Öppna länken på en iPhone, iPad eller Mac med Zymi.", get: "Hämta Zymi" },
    "uk": { name: "Українська", title: "Історія в Zymi", lead: "Відкрийте її в Zymi. Ви побачите її, якщо нею поділилися з вами.", open: "Відкрити в Zymi", ended: "Ця історія завершилася", where: "Відкрийте це посилання на iPhone, iPad або Mac із Zymi.", get: "Завантажити Zymi" },
};

/** The first of the browser's languages there are words for, else English. */
function pickLanguage() {
    for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language || "en"]) {
        const [base] = tag.toLowerCase().split("-");
        if (base === "zh") return /^zh-(hant|tw|hk|mo)\b/i.test(tag) ? "zh-Hant" : "zh-Hans";
        if (base === "es") return /^es(-es)?$/i.test(tag) ? "es" : "es-419";
        if (base === "pt") return /^pt(-br)?$/i.test(tag) ? "pt-BR" : "pt-PT";
        if (TEXT[base]) return base;
    }
    return "en";
}

/** The device's app, or null where there is none (page.js has the same reading of an iPad that says it is a Mac: the
 *  two apps share one scheme). */
function platform() {
    if (/iPhone|iPad|iPod/.test(navigator.userAgent)) return "ios";
    if (/Macintosh/.test(navigator.userAgent)) return navigator.maxTouchPoints > 1 ? "ios" : "macos";
    if (/Android/.test(navigator.userAgent)) return "android";
    if (/Windows/.test(navigator.userAgent)) return "windows";
    return null;
}

function element(tag, attributes = {}, text) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    if (text !== undefined) node.textContent = text;
    return node;
}

const own = pickLanguage(), other = own === "en" ? "zh-Hans" : "en";
const { link } = linkParse(`https://${site.links.hosts[0]}${location.pathname}`, site.links);
const live = document.body.dataset.state !== "ENDED";

const toggle = element("button", { type: "button", class: "language" });
const heading = element("h1"), lead = element("p", { class: "lead" }), open = element("a", { class: "button" });
const where = element("p", { class: "note" }), store = element("a", { class: "store" });

/** Only words change with the language, so nothing moves in twice and the button keeps the focus. */
function say(language) {
    const t = TEXT[language], next = language === own ? other : own;
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    document.title = t.title;
    toggle.textContent = TEXT[next].name;
    toggle.lang = next;
    toggle.onclick = () => say(next);
    heading.textContent = live ? t.title : t.ended;
    lead.textContent = t.lead;
    open.textContent = t.open;
    where.textContent = t.where;
    store.textContent = t.get;
}

const top = element("header", { class: "top" });
top.append(element("p", { class: "wordmark" }, "zymi"), toggle);
const main = document.querySelector("main");
main.replaceChildren(top, element("img", { class: "picture", src: "/story-link/picture.png", width: "1200", height: "630", alt: "" }), heading);
if (live) {
    const device = platform();
    const { url } = link && device ? linkHandoff(link, site.links, device) : {};
    main.append(lead);
    if (url) {
        open.href = url;
        const actions = element("div", { class: "actions" });
        actions.append(open);
        main.append(actions);
    } else {
        main.append(where);
    }
    const address = site.stores?.[device];
    if (address) { store.href = address; main.append(store); }
}
say(own);

// iOS Safari gives :active (the button's press) only to a page that listens for touches.
document.addEventListener("touchstart", () => {}, { passive: true });

(function () {
  "use strict";

  // Which app builds a host may open, and which folders its icons may come from.
  // An icon entry is a whole URL up to the last slash. The S3 host is shared by every AWS customer,
  // so the bucket in the path matters as much as the host. A new entry also belongs in the
  // Content-Security-Policy, in index.html and in the lane's `shortcut.img_src` (config/lanes/<lane>.json).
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

  // A contact's shortcut (#chat=…, zymi-ios ZymiContactHomeShortcut): its own lines in every language
  // Zymi has. Mini apps keep TEXT and pageLanguage exactly as before.
  const CHAT_LANGUAGES = ["en", "ar", "de", "es", "es-419", "fr", "id", "it", "ja", "ko", "pt-BR", "pt-PT",
    "th", "tr", "vi", "zh-Hans", "zh-Hant", "ms", "nl", "pl", "ro", "ru", "sv", "uk"];
  const CHAT_TEXT = {
    "en": { subtitle: "Chat on Zymi", note: "Tapping the icon on your Home Screen opens this chat in Zymi.", invalid: "This link isn't valid. Go back to Zymi and add the contact again." },
    "zh-Hans": { subtitle: "Zymi 聊天", note: "添加后，从主屏幕点开这个图标就会在 Zymi 里打开这个聊天。", invalid: "这个链接无效，请回到 Zymi 重新添加这位联系人。" },
    "zh-Hant": { subtitle: "Zymi 聊天", note: "加入後，從主畫面點這個圖像就會在 Zymi 裡打開這個聊天。", invalid: "這個連結無效，請回到 Zymi 重新加入這位聯絡人。" },
    "ar": { subtitle: "دردشة على Zymi", note: "عند النقر على الأيقونة في الشاشة الرئيسية تُفتح هذه الدردشة في Zymi.", invalid: "هذا الرابط غير صالح. ارجع إلى Zymi وأضف جهة الاتصال مرة أخرى." },
    "de": { subtitle: "Chat in Zymi", note: "Tippe auf das Symbol auf deinem Home-Bildschirm, um diesen Chat in Zymi zu öffnen.", invalid: "Dieser Link ist ungültig. Geh zurück zu Zymi und füge den Kontakt erneut hinzu." },
    "es": { subtitle: "Chat en Zymi", note: "Al tocar el icono de tu pantalla de inicio, este chat se abre en Zymi.", invalid: "Este enlace no es válido. Vuelve a Zymi y añade el contacto de nuevo." },
    "es-419": { subtitle: "Chat en Zymi", note: "Al tocar el ícono de tu pantalla de inicio, este chat se abre en Zymi.", invalid: "Este enlace no es válido. Vuelve a Zymi y agrega el contacto de nuevo." },
    "fr": { subtitle: "Discussion sur Zymi", note: "Touchez l’icône sur votre écran d’accueil pour ouvrir cette discussion dans Zymi.", invalid: "Ce lien n’est pas valide. Revenez dans Zymi et ajoutez à nouveau le contact." },
    "id": { subtitle: "Chat di Zymi", note: "Ketuk ikon di Layar Utama untuk membuka chat ini di Zymi.", invalid: "Tautan ini tidak valid. Kembali ke Zymi dan tambahkan kontak lagi." },
    "it": { subtitle: "Chat su Zymi", note: "Tocca l’icona nella schermata Home per aprire questa chat in Zymi.", invalid: "Questo link non è valido. Torna su Zymi e aggiungi di nuovo il contatto." },
    "ja": { subtitle: "Zymi のチャット", note: "ホーム画面のアイコンをタップすると、Zymi でこのチャットが開きます。", invalid: "このリンクは無効です。Zymi に戻って連絡先をもう一度追加してください。" },
    "ko": { subtitle: "Zymi 채팅", note: "홈 화면의 아이콘을 탭하면 Zymi에서 이 채팅이 열립니다.", invalid: "이 링크는 유효하지 않습니다. Zymi로 돌아가 연락처를 다시 추가하세요." },
    "pt-BR": { subtitle: "Conversa no Zymi", note: "Toque no ícone da Tela de Início para abrir esta conversa no Zymi.", invalid: "Este link não é válido. Volte ao Zymi e adicione o contato de novo." },
    "pt-PT": { subtitle: "Conversa no Zymi", note: "Toque no ícone do ecrã principal para abrir esta conversa no Zymi.", invalid: "Esta ligação não é válida. Volte ao Zymi e adicione o contacto novamente." },
    "th": { subtitle: "แชทใน Zymi", note: "แตะไอคอนบนหน้าจอโฮมเพื่อเปิดแชทนี้ใน Zymi", invalid: "ลิงก์นี้ใช้ไม่ได้ กลับไปที่ Zymi แล้วเพิ่มรายชื่อนี้อีกครั้ง" },
    "tr": { subtitle: "Zymi’de sohbet", note: "Ana ekrandaki simgeye dokunduğunda bu sohbet Zymi’de açılır.", invalid: "Bu bağlantı geçerli değil. Zymi’ye dönüp kişiyi yeniden ekle." },
    "vi": { subtitle: "Trò chuyện trên Zymi", note: "Chạm vào biểu tượng trên Màn hình chính để mở cuộc trò chuyện này trong Zymi.", invalid: "Liên kết này không hợp lệ. Hãy quay lại Zymi và thêm liên hệ một lần nữa." },
    "ms": { subtitle: "Sembang di Zymi", note: "Ketik ikon pada Skrin Utama untuk membuka sembang ini dalam Zymi.", invalid: "Pautan ini tidak sah. Kembali ke Zymi dan tambah kenalan sekali lagi." },
    "nl": { subtitle: "Chat in Zymi", note: "Tik op het symbool op je beginscherm om deze chat in Zymi te openen.", invalid: "Deze link is ongeldig. Ga terug naar Zymi en voeg het contact opnieuw toe." },
    "pl": { subtitle: "Czat w Zymi", note: "Stuknij ikonę na ekranie początkowym, aby otworzyć ten czat w Zymi.", invalid: "Ten link jest nieprawidłowy. Wróć do Zymi i dodaj kontakt ponownie." },
    "ro": { subtitle: "Chat în Zymi", note: "Atinge pictograma de pe ecranul principal ca să deschizi acest chat în Zymi.", invalid: "Linkul nu este valid. Revino în Zymi și adaugă din nou contactul." },
    "ru": { subtitle: "Чат в Zymi", note: "Коснитесь значка на экране «Домой», чтобы открыть этот чат в Zymi.", invalid: "Эта ссылка недействительна. Вернитесь в Zymi и добавьте контакт ещё раз." },
    "sv": { subtitle: "Chatt i Zymi", note: "Tryck på symbolen på hemskärmen för att öppna den här chatten i Zymi.", invalid: "Länken är inte giltig. Gå tillbaka till Zymi och lägg till kontakten igen." },
    "uk": { subtitle: "Чат у Zymi", note: "Торкніться значка на екрані «Додому», щоб відкрити цей чат у Zymi.", invalid: "Це посилання недійсне. Поверніться в Zymi і додайте контакт ще раз." },
  };
  // The guide in the languages TEXT does not have yet; only contact shortcuts use them.
  const MORE_TEXT = {
    "ar": { guideTitle: "إضافة إلى الشاشة الرئيسية", step1: "اضغط على زر المشاركة في Safari (في قائمة ••• على iOS 26 أو أحدث)", step1Other: "اضغط على زر المشاركة في متصفحك", step2: "اختر «إضافة إلى الشاشة الرئيسية» (اضغط «عرض المزيد» أولاً على iOS 26 أو أحدث)", step3: "إذا ظهر «فتح كتطبيق ويب» فاتركه مفعّلاً، ثم اضغط «إضافة»", noteOther: "لا تجد «إضافة إلى الشاشة الرئيسية»؟ افتح هذه الصفحة في Safari.", opening: "جارٍ فتح Zymi…", open: "فتح Zymi" },
    "de": { guideTitle: "Zum Home-Bildschirm", step1: "Tippe in Safari auf „Teilen“ (ab iOS 26 im Menü •••)", step1Other: "Tippe in deinem Browser auf „Teilen“", step2: "Wähle „Zum Home-Bildschirm“ (ab iOS 26 zuerst „Mehr anzeigen“)", step3: "Wenn „Als Web-App öffnen“ erscheint, lass es eingeschaltet. Tippe dann auf „Hinzufügen“", noteOther: "„Zum Home-Bildschirm“ fehlt? Öffne diese Seite in Safari.", opening: "Zymi wird geöffnet …", open: "Zymi öffnen" },
    "es": { guideTitle: "Añadir a pantalla de inicio", step1: "Toca el botón Compartir de Safari (en el menú ••• en iOS 26 o posterior)", step1Other: "Toca el botón Compartir de tu navegador", step2: "Elige «Añadir a pantalla de inicio» (en iOS 26 o posterior, toca antes «Ver más»)", step3: "Si ves «Abrir como app web», déjalo activado. Luego toca «Añadir»", noteOther: "¿No encuentras «Añadir a pantalla de inicio»? Abre esta página en Safari.", opening: "Abriendo Zymi…", open: "Abrir Zymi" },
    "es-419": { guideTitle: "Agregar a pantalla de inicio", step1: "Toca el botón Compartir de Safari (en el menú ••• en iOS 26 o posterior)", step1Other: "Toca el botón Compartir de tu navegador", step2: "Elige «Agregar a pantalla de inicio» (en iOS 26 o posterior, toca antes «Ver más»)", step3: "Si ves «Abrir como app web», déjalo activado. Luego toca «Agregar»", noteOther: "¿No encuentras «Agregar a pantalla de inicio»? Abre esta página en Safari.", opening: "Abriendo Zymi…", open: "Abrir Zymi" },
    "fr": { guideTitle: "Sur l’écran d’accueil", step1: "Touchez le bouton Partager de Safari (dans le menu ••• sur iOS 26 ou ultérieur)", step1Other: "Touchez le bouton Partager de votre navigateur", step2: "Choisissez « Sur l’écran d’accueil » (touchez d’abord « Afficher plus » sur iOS 26 ou ultérieur)", step3: "Si « Ouvrir comme app web » s’affiche, laissez-le activé. Touchez ensuite « Ajouter »", noteOther: "Vous ne trouvez pas « Sur l’écran d’accueil » ? Ouvrez cette page dans Safari.", opening: "Ouverture de Zymi…", open: "Ouvrir Zymi" },
    "id": { guideTitle: "Tambah ke Layar Utama", step1: "Ketuk tombol Bagikan di Safari (di menu ••• pada iOS 26 atau lebih baru)", step1Other: "Ketuk tombol Bagikan di browser Anda", step2: "Pilih Tambah ke Layar Utama (pada iOS 26 atau lebih baru, ketuk Lihat Lainnya dulu)", step3: "Jika muncul Buka sebagai App Web, biarkan aktif. Lalu ketuk Tambah", noteOther: "Tidak menemukan Tambah ke Layar Utama? Buka halaman ini di Safari.", opening: "Membuka Zymi…", open: "Buka Zymi" },
    "it": { guideTitle: "Aggiungi alla schermata Home", step1: "Tocca il pulsante Condividi di Safari (nel menu ••• su iOS 26 o versioni successive)", step1Other: "Tocca il pulsante Condividi del browser", step2: "Scegli «Aggiungi alla schermata Home» (su iOS 26 o versioni successive tocca prima «Mostra altro»)", step3: "Se vedi «Apri come app web», lascialo attivo. Poi tocca «Aggiungi»", noteOther: "Non trovi «Aggiungi alla schermata Home»? Apri questa pagina in Safari.", opening: "Apertura di Zymi…", open: "Apri Zymi" },
    "ja": { guideTitle: "ホーム画面に追加", step1: "Safari の共有ボタンをタップ（iOS 26 以降は「•••」メニュー内）", step1Other: "ブラウザの共有ボタンをタップ", step2: "「ホーム画面に追加」を選択（iOS 26 以降は先に「さらに表示」をタップ）", step3: "「Web アプリとして開く」が表示されたらオンのままにして、「追加」をタップ", noteOther: "「ホーム画面に追加」が見つからない場合は、このページを Safari で開いてください。", opening: "Zymi を開いています…", open: "Zymi を開く" },
    "ko": { guideTitle: "홈 화면에 추가", step1: "Safari의 공유 버튼을 탭하세요(iOS 26 이상은 ••• 메뉴 안)", step1Other: "브라우저의 공유 버튼을 탭하세요", step2: "'홈 화면에 추가'를 선택하세요(iOS 26 이상은 먼저 '더 보기'를 탭)", step3: "'웹 앱으로 열기'가 보이면 켠 상태로 두고 '추가'를 탭하세요", noteOther: "'홈 화면에 추가'가 없나요? 이 페이지를 Safari에서 여세요.", opening: "Zymi 여는 중…", open: "Zymi 열기" },
    "pt-BR": { guideTitle: "Adicionar à Tela de Início", step1: "Toque no botão Compartilhar do Safari (no menu ••• no iOS 26 ou posterior)", step1Other: "Toque no botão Compartilhar do navegador", step2: "Escolha Adicionar à Tela de Início (no iOS 26 ou posterior, toque antes em Ver Mais)", step3: "Se aparecer Abrir como App Web, deixe ativado. Depois toque em Adicionar", noteOther: "Não encontrou Adicionar à Tela de Início? Abra esta página no Safari.", opening: "Abrindo o Zymi…", open: "Abrir o Zymi" },
    "pt-PT": { guideTitle: "Adicionar ao ecrã principal", step1: "Toque no botão Partilhar do Safari (no menu ••• no iOS 26 ou posterior)", step1Other: "Toque no botão Partilhar do navegador", step2: "Escolha Adicionar ao ecrã principal (no iOS 26 ou posterior, toque primeiro em Ver mais)", step3: "Se aparecer Abrir como app web, deixe ativado. Depois toque em Adicionar", noteOther: "Não encontra Adicionar ao ecrã principal? Abra esta página no Safari.", opening: "A abrir o Zymi…", open: "Abrir o Zymi" },
    "th": { guideTitle: "เพิ่มไปยังหน้าจอโฮม", step1: "แตะปุ่มแชร์ของ Safari (อยู่ในเมนู ••• บน iOS 26 ขึ้นไป)", step1Other: "แตะปุ่มแชร์ของเบราว์เซอร์", step2: "เลือก \"เพิ่มไปยังหน้าจอโฮม\" (บน iOS 26 ขึ้นไป แตะ \"ดูเพิ่มเติม\" ก่อน)", step3: "ถ้าเห็น \"เปิดเป็นเว็บแอป\" ให้เปิดไว้ แล้วแตะ \"เพิ่ม\"", noteOther: "ไม่เจอ \"เพิ่มไปยังหน้าจอโฮม\" ใช่ไหม เปิดหน้านี้ใน Safari", opening: "กำลังเปิด Zymi…", open: "เปิด Zymi" },
    "tr": { guideTitle: "Ana Ekrana Ekle", step1: "Safari’nin Paylaş düğmesine dokun (iOS 26 ve sonrasında ••• menüsünde)", step1Other: "Tarayıcının Paylaş düğmesine dokun", step2: "Ana Ekrana Ekle’yi seç (iOS 26 ve sonrasında önce Daha Fazla Göster’e dokun)", step3: "Web Uygulaması Olarak Aç görünürse açık bırak. Sonra Ekle’ye dokun", noteOther: "Ana Ekrana Ekle’yi bulamıyor musun? Bu sayfayı Safari’de aç.", opening: "Zymi açılıyor…", open: "Zymi’yi aç" },
    "vi": { guideTitle: "Thêm vào MH chính", step1: "Chạm vào nút Chia sẻ của Safari (trong menu ••• trên iOS 26 trở lên)", step1Other: "Chạm vào nút Chia sẻ của trình duyệt", step2: "Chọn Thêm vào MH chính (trên iOS 26 trở lên, chạm Xem thêm trước)", step3: "Nếu thấy Mở dưới dạng ứng dụng web, hãy để bật. Sau đó chạm Thêm", noteOther: "Không thấy Thêm vào MH chính? Hãy mở trang này trong Safari.", opening: "Đang mở Zymi…", open: "Mở Zymi" },
    "ms": { guideTitle: "Tambah ke Skrin Utama", step1: "Ketik butang Kongsi Safari (dalam menu ••• pada iOS 26 atau lebih baharu)", step1Other: "Ketik butang Kongsi pelayar anda", step2: "Pilih Tambah ke Skrin Utama (pada iOS 26 atau lebih baharu, ketik Lihat Lagi dahulu)", step3: "Jika anda nampak Buka sebagai Apl Web, biarkan ia hidup. Kemudian ketik Tambah", noteOther: "Tidak jumpa Tambah ke Skrin Utama? Buka halaman ini dalam Safari.", opening: "Membuka Zymi…", open: "Buka Zymi" },
    "nl": { guideTitle: "Zet op beginscherm", step1: "Tik op de deelknop van Safari (in het •••-menu op iOS 26 of nieuwer)", step1Other: "Tik op de deelknop van je browser", step2: "Kies 'Zet op beginscherm' (tik op iOS 26 of nieuwer eerst op 'Toon meer')", step3: "Zie je 'Open als webapp', laat het dan aan staan. Tik daarna op 'Voeg toe'", noteOther: "Kun je 'Zet op beginscherm' niet vinden? Open deze pagina in Safari.", opening: "Zymi wordt geopend…", open: "Open Zymi" },
    "pl": { guideTitle: "Do ekranu początkowego", step1: "Stuknij przycisk Udostępnij w Safari (w menu ••• w iOS 26 lub nowszym)", step1Other: "Stuknij przycisk Udostępnij w przeglądarce", step2: "Wybierz „Do ekranu początk.” (w iOS 26 lub nowszym najpierw stuknij „Pokaż więcej”)", step3: "Jeśli widzisz „Otwórz jako aplikację webową”, zostaw włączone. Potem stuknij „Dodaj”", noteOther: "Nie widzisz „Do ekranu początk.”? Otwórz tę stronę w Safari.", opening: "Otwieranie Zymi…", open: "Otwórz Zymi" },
    "ro": { guideTitle: "Adaugă pe ecranul principal", step1: "Atinge butonul Partajează din Safari (în meniul ••• pe iOS 26 sau ulterior)", step1Other: "Atinge butonul Partajează al browserului", step2: "Alege „Adaugă pe ecranul principal” (pe iOS 26 sau ulterior atinge întâi „Afișează mai multe”)", step3: "Dacă vezi „Deschide ca aplicație web”, las-o activată. Apoi atinge „Adaugă”", noteOther: "Nu găsești „Adaugă pe ecranul principal”? Deschide pagina în Safari.", opening: "Se deschide Zymi…", open: "Deschide Zymi" },
    "ru": { guideTitle: "На экран «Домой»", step1: "Коснитесь кнопки «Поделиться» в Safari (в меню ••• на iOS 26 и новее)", step1Other: "Коснитесь кнопки «Поделиться» в браузере", step2: "Выберите «На экран „Домой“» (на iOS 26 и новее сначала коснитесь «Еще»)", step3: "Если видите «Открыть как веб-приложение», оставьте включенным. Затем коснитесь «Добавить»", noteOther: "Не нашли «На экран „Домой“»? Откройте эту страницу в Safari.", opening: "Открываем Zymi…", open: "Открыть Zymi" },
    "sv": { guideTitle: "Lägg till på hemskärmen", step1: "Tryck på Safaris delningsknapp (i menyn ••• i iOS 26 eller senare)", step1Other: "Tryck på webbläsarens delningsknapp", step2: "Välj Lägg till på hemskärmen (tryck först på Visa fler i iOS 26 eller senare)", step3: "Om du ser Öppna som webbapp, låt den vara på. Tryck sedan på Lägg till", noteOther: "Hittar du inte Lägg till på hemskärmen? Öppna sidan i Safari.", opening: "Öppnar Zymi …", open: "Öppna Zymi" },
    "uk": { guideTitle: "На початковий екран", step1: "Торкніться кнопки «Поширити» в Safari (у меню ••• на iOS 26 і новіших)", step1Other: "Торкніться кнопки «Поширити» в браузері", step2: "Виберіть «На початковий екран» (на iOS 26 і новіших спершу торкніться «Більше»)", step3: "Якщо бачите «Відкрити як вебпрограму», залиште ввімкненим. Потім торкніться «Додати»", noteOther: "Не знайшли «На початковий екран»? Відкрийте цю сторінку в Safari.", opening: "Відкриваємо Zymi…", open: "Відкрити Zymi" },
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

  // A contact shortcut's token: 22 characters of base64url (128 random bits). It means nothing outside the phone.
  function isChatToken(value) {
    return /^[A-Za-z0-9_-]{22}$/.test(value);
  }

  // A contact's picture: a small JPEG inside the link itself, never an address to fetch. "" otherwise.
  // iOS hands Safari only about the first 2000 characters of a link, so a PNG of any useful size never fits.
  function allowedPicture(value) {
    return value.length <= 1800 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : "";
  }

  // The app sends its own language; anything else falls back to its base language, then English.
  function chatLanguage(asked) {
    const tag = asked || (navigator.languages || [navigator.language || "en"])[0] || "en";
    if (/^zh\b/i.test(tag)) return pageLanguage(tag);
    const exact = CHAT_LANGUAGES.find((each) => each.toLowerCase() === tag.toLowerCase());
    if (exact) return exact;
    const [base, region] = tag.toLowerCase().split(/[-_]/);
    if (base === "es") return region && region !== "es" ? "es-419" : "es";
    if (base === "pt") return region === "pt" ? "pt-PT" : "pt-BR";
    return CHAT_LANGUAGES.find((each) => each === base) || "en";
  }

  function chatText(language) {
    return Object.assign({}, TEXT[language] || TEXT.en, MORE_TEXT[language] || {}, CHAT_TEXT[language]);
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
  // A contact's shortcut starts with `chat=` instead, and its picture is the data: URL after `pic=`:
  //   #chat=<token>&name=<name>&scheme=<scheme>&lang=<language>[&pic=data:image/jpeg;base64,…]
  const hash = location.hash.slice(1);
  const isChat = hash.startsWith("chat=");
  const mark = isChat ? "&pic=" : "&icon=";
  const at = hash.indexOf(mark);
  const params = new URLSearchParams(at < 0 ? hash : hash.slice(0, at));
  const app = params.get("app") || "";
  const chat = params.get("chat") || "";
  const scheme = params.get("scheme") || "";
  const name = Array.from((params.get("name") || "").trim()).slice(0, 64).join("");
  const language = isChat ? chatLanguage(params.get("lang")) : pageLanguage(params.get("lang"));
  const text = isChat ? chatText(language) : TEXT[language];
  const host = HOSTS[location.hostname];

  document.documentElement.lang = language;
  $("subtitle").textContent = text.subtitle;

  if (!host || !host.schemes.includes(scheme) || !(isChat ? isChatToken(chat) : isAppID(app))) {
    history.replaceState(null, "", location.pathname);
    $("error").textContent = text.invalid;
    return;
  }

  // The Home Screen keeps this address, so it holds only what a launch needs, not the expiring icon.
  const kept = Object.entries(isChat ? { chat, name, scheme, lang: language } : { app, name, scheme, lang: language })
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
  const iconKey = "zymi-shortcut-icon:" + (isChat ? "chat:" + chat : app);
  const given = at < 0 ? "" : hash.slice(at + mark.length);
  const icon = isChat
    ? allowedPicture(given) || allowedPicture(remembered(iconKey))
    : allowedIcon(given, host.icons) || allowedIcon(remembered(iconKey), host.icons);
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

  const openZymi = () => {
    location.href = isChat ? scheme + "://chat/open?c=" + chat : scheme + "://minigame/open?app=" + app;
  };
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

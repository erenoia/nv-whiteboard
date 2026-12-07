# Google Play Store Listing — Whiteboard

Use these exact details when creating and publishing **Whiteboard** (`com.erenoia.whiteboard`) in Google Play Console under `erenoia.me@gmail.com`.

---

## App Identity
- **App Name (Play Store Title):** `Whiteboard`
- **Package Name:** `com.erenoia.whiteboard`
- **Default Language:** English (`en-US`) + Arabic (`ar`)
- **App Category:** Productivity (or Education / Tools)
- **Free or Paid:** Free (no ads)
- **Privacy Policy URL:** `https://erenoia-whitboard.vercel.app/privacy`

---

## Graphics & Bundles
- **App Icon (512 × 512 PNG):** `play-store-assets/app-icon-512x512.png`
- **Feature Graphic (1024 × 500 PNG):** `play-store-assets/feature-graphic-1024x500.png`
- **Phone Screenshots (1080 × 2400 PNG):** `play-store-assets/screenshots/01-boards-gallery.png`, `02-light-whiteboard.png`, `03-dark-whiteboard.png`, `04-ai-assistant.png`
- **Signed Release AAB:** `android/app/build/outputs/bundle/release/app-release.aab` (also copied to `play-store-assets/whiteboard-v1.0.0-release.aab`)
- **Keystore Backup (keep safe & private — gitignored):** `android/erenoia-release.jks` + `android/keystore.properties`

---

## English Store Listing (`en-US`)

### Short Description (78 / 80 chars)
Infinite offline whiteboard for ink notes, math, shapes, PDFs & vector export.

### Full Description
**Whiteboard** is a fast, offline-first infinite canvas built for handwriting, study notes, math, and visual thinking.

**Key Features**
- **Natural Ink & Smart Pens:** Smooth pens, highlighters, palm rejection (`Pen-Only Mode`), and customizable colors/sizes with an HSV spectrum wheel.
- **Scribble-to-Erase:** Quickly scribble back and forth over strokes or highlights to erase without switching tools.
- **Hold-to-Snap Shapes & Smart Connectors:** Pause briefly at the end of a stroke to snap crisp lines, rectangles, circles, triangles, and auto-attaching arrows.
- **Precision Study Tools:** Interactive Ruler, 180°/360° Protractor, Scientific Calculator, Formula Library, 2D Graph Plotter, Pomodoro Timer, Sticky Notes, Checklists, and Vector Stamps.
- **PDF & Image Support:** Open local PDFs, drag pages onto the canvas, annotate freely, and organize multi-page A4 print frames.
- **Instant Export & Optional Backup:** Export cropped PNG/WebP images, crisp Vector SVG, multi-page A4 PDF, or `.vn.gz` backups. Optionally connect Google Drive to sync boards across devices.

---

## Arabic Store Listing (`ar`)

### الوصف المختصر (75 / 80 حرفاً)
وايت بورد لا نهائية للكتابة والرسم والرياضيات وPDF والتصدير دون إنترنت.

### الوصف الكامل
**Whiteboard** تطبيق سبورة بيضاء ذكية وسريعة تعمل دون إنترنت، مصممة لكتابة الملاحظات والرياضيات والرسم الهندسي وتنظيم الأفكار.

**أهم المميزات**
- **أقلام كتابة وتمييز دقيقة:** أقلام سلسة مع دعم رفض لمس راحة اليد (`وضع القلم فقط`)، وعجلة ألوان HSV مخصصة.
- **الشطب للمسح السريع:** اشخبط بسرعة ذهاباً وإياباً فوق أي خط أو تمييز لمسحه فوراً دون تبديل الأداة.
- **تحويل الأشكال التلقائي والروابط الذكية:** ثبّت القلم للحظة لتحويل الرسم إلى خط مستقيم أو دائرة أو مستطيل أو مثلث أو سهم يرتبط بالأشكال.
- **أدوات دراسية وعلمية متكاملة:** مسطرة، منقلة `180°/360°`، آلة حاسبة علمية، مكتبة قوانين، راسم دوال ثنائي الأبعاد، مؤقت بومودورو، ملاحظات لاصقة، قوائم مهام، وأختام هندسية.
- **دعم PDF والصور وإطارات A4:** استعراض صفحات PDF المحلية وإدراجها والكتابة عليها.
- **تصدير ومزامنة:** تصدير PNG وWebP وSVG وPDF متعدد الصفحات، مع نسخ احتياطي اختياري عبر Google Drive.

---

## App Content & Data Safety Questionnaire Answers
- **App Access:** All features work immediately without sign-in or account creation.
- **Ads:** No, the app does not contain ads.
- **Content Rating (IARC):** Utilities / Productivity / Education — All ages (no violence, no user-generated public feeds).
- **Target Audience:** General audience / Students / Productivity (`13+` / `All` depending on store selection; not specifically designed only for children under 13).
- **Data Safety:**
  - Boards, strokes, checklists, and images are stored **locally** on-device (`IndexedDB` / `localStorage`), with native Android export to `Downloads/Whiteboard` and `.vn.gz` local backup/import.
  - Optional **AI Study Assistant** transmits only user-submitted prompts/snips to `erenoia-whitboard.vercel.app` when explicitly requested by the user.
  - No third-party ad SDKs or analytics trackers.

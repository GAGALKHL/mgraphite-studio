# Chess Community — مجتمع الشطرنج التنافسي

منصة متكاملة لمجتمع الشطرنج باللغة العربية (RTL) وتصميم Dark Luxury، مبنية بـ **HTML + CSS + JavaScript** فقط ومرتبطة بمشروع Firebase (`mgraphite-studio`) عبر مجموعات معزولة بالكامل.

## البنية والعزل عن الموقع السابق
تم عزل جميع بيانات مجتمع الشطرنج تحت البادئة `chess_*` حتى لا تتأثر أي بيانات أو مستخدمون من الموقع السابق:
- `chess_users` — ملفات لاعبي الشطرنج المستقلة (النقاط، الفوز، التعادل، الخسارة، اسم Chess.com)
- `chess_matches` — تقارير المباريات وحالاتها (`pending` / `confirmed` / `disputed` / `voided`)
- `chess_pending_pairs` — لمنع تكرار إرسال مباريات معلقة بين نفس اللاعبَين في آنٍ واحد
- `chess_notifications` — إشعارات تأكيد المباريات، التحديات، وقرارات الإدارة
- `chess_disputes` — النزاعات المحالة لمدير المجتمع
- `chess_audit_logs` — سجل تدقيق غير قابل للتعديل لكل تأكيد مباراة أو قرار إداري أو تعديل نقاط
- `chess_settings` — إعدادات الموسم وشريط الإعلان العام

> **مهم:** يحتفظ ملف [firestore.rules](file:///c:/Users/USER/Desktop/chess.com/firestore.rules) بجميع قواعد الأمان الخاصة بالموقع السابق (MGraphite Studio) كما هي دون حذف أو تعديل، ويضيف قواعد `chess_*` بشكل مستقل.

## الملفات الرئيسية
- `index.html` — هيكل الواجهة والصفحات والنوافذ التفاعلية (RTL)
- `style.css` — نظام التصميم الفخم المتجاوب (Obsidian + Emerald + Gold)
- `script.js` — منطق التطبيق والربط المباشر مع Firebase (ES Modules)
- `js/chess-helpers.js` — دوال الترتيب، حساب النقاط، التحقق، والحماية من XSS
- `js/chess-services.js` — المعاملات الذرية (`runTransaction`) في Firestore وAuth وFCM
- `firebase-config.js` — إعدادات مشروع `mgraphite-studio`
- `firebase-messaging-sw.js` — Service Worker اختياري لإشعارات الدفع في المتصفح
- `firestore.rules` و `firestore.indexes.json` — قواعد الأمان والفهارس

## خطوات التفعيل على مشروع Firebase (`mgraphite-studio`)
1. **تفعيل Google Sign-In:** في Firebase Console ← Authentication ← Sign-in method ← تفعيل Google.
2. **نشر قواعد الأمان والفهارس فقط (دون استبدال الاستضافة القديمة):**
   ```bash
   firebase use mgraphite-studio
   firebase deploy --only firestore
   ```
3. **الاستضافة الاختيارية دون المساس بالموقع القديم:**
   أنشئ موقع استضافة ثانياً داخل نفس المشروع بدلاً من الكتابة فوق الموقع الافتراضي:
   ```bash
   firebase hosting:sites:create chess-community-mgraphite
   firebase target:apply hosting chess chess-community-mgraphite
   ```
4. **إشعارات المتصفح (اختياري):**
   إذا أردت تفعيل إشعارات الدفع خارج المتصفح، أضف `VAPID Key` من Firebase Console ← Cloud Messaging ← Web Push certificates داخل `FCM_VAPID_KEY` في `firebase-config.js`. تعمل الإشعارات الفورية داخل الموقع في جميع الأحوال حتى بدون VAPID Key.

## نظام النقاط والترتيب .
- **الفوز:** +2 نقطة
- **التعادل:** +1 نقطة لكل لاعب
- **الخسارة:** 0 نقطة
- تُضاف النقاط **فقط** بعد تأكيد الخصم عبر معاملة ذرية (`runTransaction`) محمية بقواعد Firestore (`getAfter`).
- **الترتيب:** إجمالي النقاط تنازلياً ← عدد الانتصارات تنازلياً ← التعادلات ← أقل عدد مباريات ← أقدمية الانضمام.
- **حساب المدير:** `frihyassine696@gmail.com` (يُفرض في الواجهة وفي `firestore.rules`).

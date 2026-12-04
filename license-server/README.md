# خادم تفعيل AutoType Keyboard

خادم بسيط يربط كل رمز تفعيل بجهاز واحد فقط. يعمل مجانًا بالكامل باستخدام:
- **Supabase** (قاعدة بيانات Postgres دائمة، مجانية)
- **Render** (استضافة الكود، مجانية)

---

## الخطوة 1: إنشاء قاعدة البيانات (Supabase)

1. سجّل في https://supabase.com (مجاني، بدون بطاقة ائتمان)
2. أنشئ مشروعًا جديدًا (New Project) — اختر كلمة مرور قوية لقاعدة البيانات واحفظها
3. من القائمة الجانبية: **SQL Editor** → **New query**
4. الصق محتوى ملف `schema.sql` المرفق هنا واضغط **Run**
5. من **Project Settings → Database → Connection string**، اختر تبويب **URI** ونسخ الرابط الذي يبدأ بـ `postgresql://postgres:...` (استخدم رابط **Transaction pooler**، المنفذ عادة `6543`)
   - استبدل `[YOUR-PASSWORD]` في الرابط بكلمة المرور التي اخترتها في الخطوة 2

---

## الخطوة 2: توليد الأسرار (مرة واحدة)

شغّل هذا الأمر 3 مرات على أي جهاز فيه Node.js (أو استخدم أي موقع "random string generator" موثوق):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

احفظ 3 نواتج مختلفة لاستخدامها كـ:
- `APP_API_KEY` (سيُكتب لاحقًا داخل تطبيق أندرويد)
- `ADMIN_KEY` (لك وحدك فقط — لا تضعه أبدًا داخل التطبيق)
- `JWT_SECRET`

---

## الخطوة 3: رفع الكود ونشره (Render)

1. سجّل في https://render.com (مجاني)
2. ارفع مجلد هذا الخادم إلى مستودع GitHub جديد (أو اربط Render مباشرة بملف zip عبر "Deploy from a Git repository" بعد رفعه)
3. في Render: **New +** → **Web Service** → اختر المستودع
4. الإعدادات:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
5. من تبويب **Environment**، أضف المتغيرات التالية (القيم من الخطوتين 1 و2):
   - `DATABASE_URL`
   - `APP_API_KEY`
   - `ADMIN_KEY`
   - `JWT_SECRET`
6. اضغط **Create Web Service** وانتظر حتى ينتهي النشر (دقيقتان تقريبًا)
7. ستحصل على رابط مثل: `https://autotype-license.onrender.com`

> ملاحظة: الخطة المجانية في Render "تنام" الخدمة بعد 15 دقيقة من عدم الاستخدام، وتستغرق حوالي 30-50 ثانية لتستيقظ عند أول طلب تالٍ. هذا مقبول تمامًا لتطبيق بحجم متوسط؛ إن أردت استجابة فورية دائمًا يمكنك لاحقًا الترقية لخطة مدفوعة رخيصة (7$/شهر).

---

## الخطوة 4: توليد رموز التفعيل

بعد نشر الخادم، ولّد رموزًا بإرسال طلب (مثلاً عبر `curl` أو Postman):

```bash
curl -X POST https://YOUR-APP.onrender.com/admin/generate \
  -H "Content-Type: application/json" \
  -H "X-Admin-Key: YOUR_ADMIN_KEY" \
  -d '{"count": 50}'
```

سيُرجع لك 50 رمزًا بصيغة `XXXX-XXXX-XXXX` جاهزة للبيع/التوزيع.

---

## اختبار سريع للتفعيل

```bash
curl -X POST https://YOUR-APP.onrender.com/activate \
  -H "Content-Type: application/json" \
  -H "X-API-Key: YOUR_APP_API_KEY" \
  -d '{"code": "ABCD-EFGH-JKLM", "deviceId": "test-device-1"}'
```

محاولة نفس الرمز من `deviceId` مختلف يجب أن تُرجع خطأ `code_already_used_on_another_device`.

---

## نقاط النهاية (Endpoints) المتاحة

| المسار | الطريقة | من يستخدمه | الوصف |
|---|---|---|---|
| `/activate` | POST | التطبيق | تفعيل رمز لأول مرة لجهاز معيّن |
| `/verify` | POST | التطبيق | التحقق الدوري من صلاحية الترخيص |
| `/admin/generate` | POST | أنت فقط | توليد رموز جديدة |

# ARCANE Gateway — بوابة ربط واتساب (كوردينيتور + ووركرز)

بوابة واحدة، وشّين قدام الناس: **موقع** و**بوت تليجرام**. حد بيدخل رقمه بكود الدولة، بياخد **كود ربط**، بيكتبه في واتساب (الأجهزة المرتبطة ← الربط برقم الهاتف)، والجلسة بتقوم وبتفضل شغالة. ونفس الشخص بيدخل **صفحة إدارة جلسته** بسر خاص بيه: حالة لايف، إعداداته، إحصائياته، وفصل الجلسة.

```
        ┌────────────────────────────┐
        │  الكوردينيتور (وش عام)      │   الموقع + بوت تليجرام + سجل الووركرز
        │  مفيش جلسات واتساب هنا      │   + سر إدارة كل جلسة (hash)
        └────────────┬───────────────┘
                     │ HTTP (WORKER_SECRET)
        ┌────────────┼─────────────┐
        ▼            ▼             ▼
   ووركر 1        ووركر 2       ووركر 3      كل ووركر: بروسيس Node صغير
   (جلسات)        (جلسات)       (جلسات)      بيمسك سوكيتات Baileys
```

- **الكوردينيتور** بيمسك السجل: مين شغال، كام جلسة، ومين عنده مكان. بيوزّع كل رقم جديد على ووركر، وبيعرّف الشخص جلسته على أنهي سيرفر.
- **الووركر** بروسيس صغير بيقوم ويعمل جلسات Baileys على صندوقه، بيسجل نفسه عند الكوردينيتور، بيبعت نبضة كل ١٠ ثواني، وبيبعت أحداث (كود جاهز، اتوصل، وقع).
- **لو ووركر وقع**: كل جلساته بتتقري `worker_down` في ثانية، والشخص بيشوف "السيرفر واقع — اربط من جديد"، والكوردينيتور بيحط أي طلب جديد على ووركر شغال.
- **السقف الكلي = مجموع سقف الووركرز**، ومفيش رقم متثبت في الكود: كل حاجة من المتغيرات.

> **مهم:** الخدمة **عمرها ما بتطلب باسورد واتساب** ومش بتخزنه. الكود هو المفتاح الوحيد، وبيخلص بعد دقيقتين.

---

## ١. المطلوب

- Linux (Ubuntu 22.04/24.04 مثلًا) + **Node.js 20 أو أحدث**
- دومين (مستحسن) لـ HTTPS
- توكن بوت تليجرام من [@BotFather](https://t.me/BotFather) (اختياري)

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v   # 20+
```

## ٢. تشغيل سريع على صندوق واحد

```bash
git clone https://github.com/eyadw834-tech/arcane-gateway.git
cd arcane-gateway
npm install --omit=dev
cp .env.example .env
```

في `.env` لازم تظبط ٣ أسرار على الأقل:

```bash
ADMIN_TOKEN=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")
COORDINATOR_TOKEN=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")
WORKER_SECRET=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")
```

وبعدين:

```bash
npm start     # كوردينيتور + ووركر مدمج في نفس البروسيس
```

افتح `http://IP:3000`. الووركر المدمج بيشتغل على البورت `WORKER_PORT` (افتراضي 4000) وبيسجل نفسه تلقائيًا.

## ٣. تشغيل موزّع (كوردينيتور + ووركرز على صناديق مختلفة)

**على صندوق الكوردينيتور:**

```bash
PORT=3000
PUBLIC_URL=https://arcane.example.com
MAX_TOTAL_SESSIONS=20      # 0 = مجموع سقف الووركرز زي ما هو
ADMIN_TOKEN=...
COORDINATOR_TOKEN=...      # الووركر بيستخدمه عشان يثبت نفسه
WORKER_SECRET=...          # الكوردينيتور بيستخدمه عشان يتحكم في الووركر
EMBEDDED_WORKER=false
```

```bash
npm run coordinator
```

**على كل صندوق ووركر:**

```bash
WORKER_ID=oracle-arm-1
WORKER_LABEL=oracle-arm-1
WORKER_PORT=4000
WORKER_PUBLIC_URL=http://10.0.0.5:4000     # اللينك اللي الكوردينيتور بيوصله بيه
MAX_SESSIONS=20                             # سقف الصندوق ده
COORDINATOR_URL=https://arcane.example.com
COORDINATOR_TOKEN=...                        # نفس اللي عند الكوردينيتور
WORKER_SECRET=...                            # نفس اللي عند الكوردينيتور
SESSIONS_DIR=/var/lib/arcane/sessions
```

```bash
npm run worker
```

الووركر مش محتاج يكون على الإنترنت العام: يكفي إن الكوردينيتور يوصله (شبكة خاصة أو WireGuard). لكن **`WORKER_PUBLIC_URL` لازم يكون عنوانًا يقدر الكوردينيتور يفتحه**.

## ٤. المتغيرات

### الكوردينيتور

| المتغير | الافتراضي | يعني إيه |
| --- | --- | --- |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | بورت الموقع |
| `PUBLIC_URL` | فاضي | اللينك العام |
| `MAX_TOTAL_SESSIONS` | `20` | السقف الكلي. `0` = مجموع سقف الووركرز |
| `QUEUE_MAX` | `20` | أقصى عدد مستنيين لما الخدمة مليانة |
| `QUEUE_TIMEOUT_MS` | `120000` | أقصى مدة استناه في الطابور |
| `WORKER_STALE_MS` | `45000` | بعدها الووركر بيتقري واقع |
| `ADMIN_TOKEN` | فاضي | توكن لوحة الأدمن (فاضي = اللوحة مقفولة) |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_ADMIN_ID` | فاضي | بوت تليجرام وأوامر الأدمن |
| `COORDINATOR_TOKEN` | — | سر الووركر ← الكوردينيتور |
| `WORKER_SECRET` | — | سر الكوردينيتور ← الووركر |
| `MANAGEMENT_FILE` | `./data/management.json` | مخزن هاشات سراير الجلسات |
| `EMBEDDED_WORKER` | `true` | يشغّل ووركر جوه نفس البروسيس |
| `RATE_LIMIT_PER_10MIN` | `5` | أقصى محاولات ربط من نفس الـ IP |

### الووركر

| المتغير | الافتراضي | يعني إيه |
| --- | --- | --- |
| `WORKER_ID` / `WORKER_LABEL` | اسم الجهاز | اسم الووركر واسمه في الواجهة |
| `WORKER_PORT` / `WORKER_PUBLIC_URL` | `4000` | بورت الووركر وعنوانه للكوردينيتور |
| `MAX_SESSIONS` | `20` | سقف الجلسات على الووركر ده |
| `CODE_TTL_MS` | `120000` | صلاحية الكود |
| `PAIRING_TIMEOUT_MS` | `600000` | لو محدش كتب الكود، الجلسة تقفل وتسيب مكانها |
| `SESSIONS_DIR` | `./sessions` | فولدرات الجلسات |
| `RESTORE_SESSIONS` | `true` | رجوع الجلسات بعد restart |
| `HEARTBEAT_INTERVAL_MS` | `10000` | نبضة للكوردينيتور |
| `WELCOME_ENABLED` | `true` | رسالة الترحيب بعد الربط |
| `BOT_NAME` / `BOT_PITCH` / `BOT_CATEGORIES` / `BOT_MENU_COMMAND` / `CHANNEL_LINK` | — | محتوى رسالة الترحيب |
| `DEVELOPER_NAME` / `DEVELOPER_PHONE` | — | كارت التواصل في رسالة الترحيب |

## ٥. السقف والرام: أرقام حقيقية

### اللي اتقاس فعلًا (Node 22، Baileys 7.2.4، على صندوق تطوير)

| الحاجة | القياس |
| --- | --- |
| بروسيس Node + المكتبات (فاضي) | **~130 ميجا** RSS |
| جلسة لسه مستنية الكود | **~2 ميجا** زيادة heap لكل جلسة (مقاسة على ٣ جلسات) |
| جلسة متوصلة فعلًا | **~90 ميجا** لكل جلسة (تقدير عملي — القياس الكامل محتاج رقم حقيقي يكتب كوده) |

**قاعدة التخطيط:** ١٠٠ ميجا × عدد الجلسات + ٥٠٠ ميجا للنظام، وسيب ٣٠٪ فاضي.

**الهدف الحالي: ٢٠ جلسة.**

- **٢٠ جلسة** ≈ 2 جيجا + النظام ≈ **٢.٥–٣ جيجا** → صندوق Oracle المجاني (١٢ جيجا) شايلها وهو مرتاح.
- **٥٠ جلسة** (لو زوّدنا بعدين) ≈ 5 جيجا + النظام ≈ **٦ جيجا** → محتاج صندوق **٨ جيجا**.

### الاستضافة المجانية (متحقق منها ديسمبر ٢٠٢٦)

| الخيار | اللي عندها | جلسات واقعية | ملاحظات |
| --- | --- | --- | --- |
| **Wispbyte** (الصندوق الحالي) | 512 ميجا + حد CPU ~15% | **٢** (و٣ على الحد) | المنصة بتوقف الحاوية لو الـ CPU عدّى |
| **Oracle Cloud Always Free** — Ampere A1 | **٢ OCPU ARM + ١٢ جيجا رام** + ٢٠٠ جيجا ديسك + ١٠ تيرا خروج/شهر | **٢٠ مريح** (الهدف الحالي) | كارت مطلوب للتحقق، وممكن تسحب الجهاز لو "نام" |
| Google Cloud Free Tier — e2-micro | ١ جيجا رام | ~٦ | مناطق أمريكية بس، والـ IPv4 بيكلف حوالي **$3.65/شهر** |
| AWS Free Plan | كريدت لحد $200 والحساب بيتقفل بعد ٦ شهور | ~٦ | مفيش VM مجاني دايم |
| Azure | مجاني ١٢ شهر بس (B1s ~١ جيجا) | ~٦ | بعد السنة مدفوع |
| Render / Koyeb / Fly | ٥١٢ ميجا أو سكون أو مدفوع | ٠–٢ | السكون بيقطع السوكيت والديسك بيتمسح |

**شروط Oracle اللي لازم تعرفها** (من التوثيق الرسمي):

- الحد الحالي: **٢ OCPU + ١٢ جيجا** للـ A1 (كان ٤/٢٤ واتقلل في ٢٠٢٦). [المصدر](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)
- **كارت مطلوب** عند التسجيل (كريدت أو دبت بيعمل زي الكريدت؛ مفيش دبت بـ PIN ولا كارت مسبق الدفع). حجز مؤقت بيتشال خلال ٣–٥ أيام. [المصدر](https://www.oracle.com/cloud/free/faq/)
- **سحب الجهاز لو نام**: أوراكل بتعتبر الـ instance "نايم" لو ٧ أيام كل التلاتة مع بعض: CPU (p95) أقل من ٢٠٪، شبكة أقل من ٢٠٪، ورام أقل من ٢٠٪ (A1 بس). ٢٠٪ من ١٢ جيجا = ٢.٤ جيجا، فـ٢٠ جلسة (≈٢ جيجا) قريبة من الحد — خد نسخة احتياطية من `sessions/` بره الصندوق.
- الـ Always Free في **home region** بس، و`out of host capacity` معناها مفيش مكان فاضي دلوقتي.
- تفاصيل إضافية عن الطبقات المجانية: [mrplanb](https://www.mrplanb.com/datacenter/free-vps-tiers)

### الاستضافة المدفوعة (لو زوّدنا لـ ٥٠ بعدين)

| المزوّد | الخطة | السعر (ديسمبر ٢٠٢٦) |
| --- | --- | --- |
| **Hetzner** | CX33 — ٤ vCPU / ٨ جيجا / ٨٠ جيجا NVMe | **€8.99/شهر** قبل الضريبة (~١٠ دولار) |
| **Contabo** | Cloud VPS 4 — ٤ vCPU / ٨ جيجا / ١٠٠ جيجا SSD | **€6.40/شهر** (~٧ دولار) |
| **DigitalOcean** | ٨ جيجا / ٤ vCPU | **$48/شهر** |

المصادر: [Hetzner](https://www.hetzner.com/cloud/cost-optimized/)، [Contabo](https://contabo.com/en/vps/)، [DigitalOcean](https://www.digitalocean.com/pricing/droplets)، [Fly.io](https://fly.io/docs/about/pricing/)، [Render](https://render.com/pricing)، [AWS](https://aws.amazon.com/free/)، [Google Cloud](https://cloud.google.com/free/docs/free-cloud-features).

### من ٥٠ لـ ١٠٠ (أو أي رقم)

السقف مجموع، فبتزوّد ووركرز:

```bash
# الصندوق الأول
MAX_SESSIONS=25
# الصندوق التاني
MAX_SESSIONS=25
# الكوردينيتور
MAX_TOTAL_SESSIONS=40      # أو 0 يعني "مجموع اللي موجود"
```

مثال ٤٠: Oracle Arm بـ ٢٠ + ماكينة AMD Micro (١ جيجا) بـ ٥ + تانية بـ ٥ + ووركر ١٠ على أي صندوق. مثال ٥٠: Oracle Arm بـ ٢٠ + صندوق Hetzner CX33 بـ ٣٠. أي ووركر جديد بيسجل نفسه لوحده، ومحتاجش تلمس الكوردينيتور.

## ٦. سر الجلسة وصفحة الإدارة

- بعد كل ربط ناجح، الكوردينيتور بيولّد **Session ID** و**Session Secret** عشوائيين (32 بايت من `crypto.randomBytes`).
- السر بيظهر **مرة واحدة** في صفحة الربط، ومش بيتخزن كنص: بيتحفظ **SHA-256 hash** بس في `data/management.json` (صلاحيات ٦٠٠).
- كل طلب لصفحة الإدارة لازم يبعت الـ ID **والسر مع بعض**، والمقارنة بتحصل بـ `timingSafeEqual` على الهاش. مفيش ID لوحده بيفتح حاجة، ومفيش طريقة من صفحة حد تشوف جلسة حد تاني — الاستعلام كله مقفول على الرقم المربوط بالسر.
- **سر جديد**: بيتمسح القديم فورًا (القديم بيرجع 401). **السر بيتبدل كمان** لو نفس الرقم اتربط من جديد.
- ضاع السر؟ اربط رقمك تاني من الموقع (محتاج الموبايل اللي عليه واتساب) وهتاخد سر جديد.
- محاولات الدخول محدودة (٤٠ محاولة / ١٠ دقايق لكل IP).

صفحة الإدارة `/manage`: الحالة لايف، السيرفر، مدة التشغيل، عدد الرسايل، إعادات الاتصال، ٣ إعدادات (اظهر أونلاين / إعادة اتصال تلقائي / ابلغني لو الجلسة وقعت)، تجديد السر، وقطع الاتصال.

## ٧. رسالة الترحيب

الووركر بيبعتها من رقم الشخص **لنفسه** مرة واحدة بعد ما الاتصال يتأكد، وبيحفظ إنها اتبعتت في `sessions/<الرقم>/gateway-meta.json` عشان ما تتكررش بعد restart.

بتتبني من المتغيرات دي: `BOT_NAME`، `BOT_PITCH`، `BOT_CATEGORIES`، `BOT_MENU_COMMAND`، `CHANNEL_LINK`، `DEVELOPER_NAME`، `DEVELOPER_PHONE`. أي بلوك فاضي بيتشال، وكارت التواصل بيتبعت كـ vCard.

شكل الرسالة النهائي:

```
🌙 أهلاً بيك في ARCANE

رقمك بقى متوصل والبوت جاهز

*بيعمل إيه*
مساعد ذكي على واتساب في الخاص والجروبات

*الأقسام*
• الذكاء الاصطناعي
• التحميل
• الترفيه
• الالعاب
و ٦ أقسام تانية في .اوامر

*المنيو*
ابعت .اوامر وهتلاقي كل حاجة

*المطور*
Eyad Wael
الكارت تحت 👇

*القناة*
https://whatsapp.com/channel/0029Vb9QSn0DzgT6GXjQLf0h

تحت أمرك في أي وقت 🌙
```

`WELCOME_ENABLED=true` افتراضيًا. الافتراضيات محفوظة في `src/shared/welcome.js`: المنيو `.اوامر`، والأقسام العشرة، ولينك القناة، وكارت المطور 201288075313.

## ٨. بوت تليجرام

1. `/newbot` من [@BotFather](https://t.me/BotFather) وخد التوكن.
2. حطه في `TELEGRAM_BOT_TOKEN` واعمل restart.
3. ابعت `/id` للبوت وحط الرقم في `TELEGRAM_ADMIN_ID`.

الأوامر: `/start` · `/status` · `/disconnect` · `/help` · `/id` · `/admin` (للأدمن: الووركرز + الجلسات + زرار قفل).

## ٩. لوحة الأدمن

`/admin` أو `GET /api/admin/sessions` بهيدر `x-admin-token`. بتعرض السقف الكلي، المستخدم، الفاضي، الووركرز وحالتهم وآخر نبضة، وكل الجلسات بالسيرفر بتاعها، وزرار قفل فوري.

## ١٠. دومين + HTTPS + systemd

```bash
sudo cp deploy/arcane-gateway.service /etc/systemd/system/       # للكوردينيتور
sudo cp deploy/arcane-worker.service /etc/systemd/system/        # للووركر
sudo systemctl enable --now arcane-gateway arcane-worker
sudo apt-get install -y nginx certbot python3-certbot-nginx
sudo cp deploy/nginx.conf /etc/nginx/sites-available/arcane-gateway
sudo ln -s /etc/nginx/sites-available/arcane-gateway /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d arcane.example.com
```

لو الووركر على صندوق تاني، حط `WORKER_PUBLIC_URL` بعنوان الشبكة الخاصة، وافتح البورت على جدار الحماية للكوردينيتور بس.

## ١١. الأمان

- مفيش باسوردات: الكود بس، وبيخلص.
- سراير الجلسات: SHA-256 hash بس، والملف بصلاحيات ٦٠٠.
- فولدرات الجلسات `sessions/<الرقم>` بصلاحيات ٧٠٠، ومستبعدة من git.
- الأرقام في الواجهة واللوج متخفية (`+201••••890`)، الكاملة في لوحة الأدمن بس.
- الووركر مقفول بـ `WORKER_SECRET`، والكوردينيتور بـ `COORDINATOR_TOKEN`؛ أي واحد فيهم غلط → 401.
- لو حد سحب الرقم من الأجهزة المرتبطة، الجلسة بتتمسح لوحدها.
- عملاء غير رسميين زي Baileys معرضين للحظر — استخدم أرقام احتياطية ومتبنيش على رقمك الشخصي.

## ١٢. واجهة الـ API

| المسار | الطريقة | الوصف |
| --- | --- | --- |
| `/api/pair` | POST `{number}` | يطلب كود، بيرجع `ticket` + `code` + `credentials{sessionId,secret}` مرة واحدة |
| `/api/session?ticket=` | GET | حالة الجلسة والكود |
| `/api/session/refresh-code` | POST `{ticket}` | كود جديد |
| `/api/session/disconnect` | POST `{ticket}` | فصل ومسح |
| `/api/manage/status` | POST `{sessionId,secret}` | حالة الجلسة لصاحبها |
| `/api/manage/settings` | POST `{sessionId,secret,settings}` | الإعدادات |
| `/api/manage/reset` | POST `{sessionId,secret}` | سر جديد (القديم يبطل) |
| `/api/manage/disconnect` | POST `{sessionId,secret}` | فصل |
| `/api/admin/sessions` | GET + توكن | كل الووركرز والجلسات |
| `/api/admin/sessions/:number/kill` | POST + توكن | قفل جلسة |
| `/internal/register` · `/internal/heartbeat` · `/internal/events` | POST + `COORDINATOR_TOKEN` | اتصال الووركر |
| `/healthz` | GET | فحص سريع |

## ١٣. الاختبارات

```bash
npm test               # ٢٠ اختبار: السقف، الطابور، التوزيع، الأسرار، الأدمن — من غير نت
npm run smoke:pair 201000000000   # طلب كود ربط حقيقي من واتساب (رقم تجريبي)
node --expose-gc scripts/memory-bench.js 3 201000000011 201000000012 201000000013
```

## ١٤. مشاكل شائعة

- **"Connection Closed" أول محاولة**: عادي، الكود بيعيد المحاولة لوحده لحد ٤ مرات.
- **"واتساب مرحبش بطلب الكود"**: الرقم غلط أو مش عليه واتساب.
- **"السيرفر واقع"**: الووركر مش بيبعت نبضة. اتأكد إن `COORDINATOR_URL` و`WORKER_PUBLIC_URL` صح والسراير متطابقة.
- **"الخدمة مليانة"**: السقف وصل. اقفل جلسة من لوحة الأدمن أو استنى الجلسات اللي مستنية كود تنتهي.
- **جلسة اختفت بعد restart**: `RESTORE_SESSIONS=true` لازم يكون مفعّل، وفولدر `sessions/` على ديسك ثابت.

الترخيص: MIT.

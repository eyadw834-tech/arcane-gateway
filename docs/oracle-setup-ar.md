# تشغيل ARCANE على Oracle Cloud المجاني — ٢٠ جلسة

الهدف: صندوق مجاني للأبد شايل ٢٠ جلسة واتساب، وراه لينك HTTPS، والبوت شغال عليه لوحده.

**قبل ما تبدأ:**
- كارت **كريدت** أو **دبت بيعمل زي الكريدت** (مفيش كروت مسبقة الدفع ولا فيزا افتراضية ولا دبت بـ PIN).
- إيميل ورقم موبايل.
- الوقت المتوقع: ٣٠–٤٠ دقيقة منك، وبعدها ٢٠ دقيقة مني.

---

## الجزء الأول — اللي بتعمله انت

### ١) الحساب
1. افتح [cloud.oracle.com](https://cloud.oracle.com) ودوس **Start for free**.
2. Country = Egypt، الاسم زي الباسبور، إيميلك، وباسورد قوي.
3. فعّل الإيميل (هيوصلك لينك).
4. **الكارت**: بيتحققوا بيه بس. بيتعمل حجز مؤقت حوالي ١ دولار بيتشال خلال ٣–٥ أيام، ومفيش سحب فعلي. لو الكارت اترفض، جرب كارت تاني.
5. **Home Region**: اختار منطقة قريبة وفيها Ampere متاح:
   - Germany Central (Frankfurt) — أسرع استجابة عادة
   - Saudi Arabia (Jeddah) أو UAE (Dubai)
   - **مهم جدًا: المنطقة دي مش بتتغير بعد كده.**
6. استنى تفعيل الحساب (من دقايق لساعات) وادخل الـ Console.

### ٢) الجهاز (Instance)
7. من القائمة: **Compute → Instances → Create instance**.
8. املأ كده:
   - **Name**: `arcane-1`
   - **Image**: Ubuntu 22.04 — لازم مكتوب عليها **Always Free eligible**
   - **Shape**: Ampere → **VM.Standard.A1.Flex** → **2 OCPU** و **12 GB** (ده كل الحد المجاني)
   - **Networking**: Create new virtual cloud network (default) + **Public IPv4 = Yes**
   - **SSH keys**: اختار **Generate a key pair for me** ونزّل **الملف الخاص (private key)**
   - **Boot volume**: 50 GB (الافتراضي)
9. دوس **Create**.
10. لو ظهر **Out of host capacity**: جرب Availability Domain تاني، أو استنى ساعة وجرب تاني. الحل النهائي إنك تعمل Upgrade لـ Pay As You Go (الـ Always Free بيفضل مجاني بعد الترقية).
11. بعد ٢–٣ دقايق خد **Public IP address** من صفحة الجهاز.

### ٣) البورتات (من الـ Console)
12. **Networking → Virtual Cloud Networks →** الـ VCN بتاعك **→ Security Lists → Default Security List → Add Ingress Rules**:
    - Source CIDR: `0.0.0.0/0` · IP Protocol: `TCP` · Destination Port: `80`
    - Source CIDR: `0.0.0.0/0` · IP Protocol: `TCP` · Destination Port: `443`
    - (بورت 22 موجود بالفعل، متلمسوش)

### ٤) الدومين (اختياري بس مستحسن)
13. لو معندكش دومين: [duckdns.org](https://www.duckdns.org) → سجّل دخول بجوجل → اعمل subdomain مثل `arcane-eyad` → حط الـ **Public IP** بتاع الجهاز → هيبقى عندك `arcane-eyad.duckdns.org` مجانًا.
14. لو عندك دومين: اعمل A record على نفس الـ IP.

### ٥) اللي بتبعته ليّا
15. الـ **Public IP** + الدومين (لو عملته).
16. **المفتاح الخاص (private key)**: متبعتهوش في الشات خالص. هبعتلك لينك خزنة تحطه فيه، وأنا أسحبه من هناك.

---

## الجزء التاني — اللي بعمله أنا

17. **دخول SSH** بالمفتاح على الجهاز.
18. **تحديث النظام** وتثبيت الأدوات الأساسية.
19. **فتح البورتات جوه الجهاز**: صور Ubuntu على Oracle بتيجي بقواعد `iptables` بتقفل كل حاجة غير 22، فبتتحل كده:
    ```bash
    sudo iptables -I INPUT -p tcp --dport 80 -j ACCEPT
    sudo iptables -I INPUT -p tcp --dport 443 -j ACCEPT
    sudo netfilter-persistent save
    ```
20. **تثبيت Node 20**:
    ```bash
    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
    sudo apt-get install -y nodejs git nginx certbot python3-certbot-nginx
    ```
21. **الكود**: `git clone` للريبو في `/opt/arcane-gateway` (أو رفع نسخة من عندي لحد ما الوصول لـ GitHub يتظبط) + `npm install --omit=dev`.
22. **الإعدادات** في `.env`: توليد `ADMIN_TOKEN` و`COORDINATOR_TOKEN` و`WORKER_SECRET`، و`MAX_TOTAL_SESSIONS=20`، و`MAX_SESSIONS=20`، و`PUBLIC_URL`، وتوكن تليجرام، وإيدي الأدمن.
23. **التشغيل الدايم**: خدمة systemd واحدة `arcane-gateway` (كوردينيتور + ووركر مدمج في نفس البروسيس) → `systemctl enable --now` وبعدها `status` و`journalctl` للتأكد.
24. **HTTPS**: nginx reverse proxy + `certbot --nginx` على الدومين.
25. **اختبار حقيقي**: `/healthz`، لوحة الأدمن، وبعدها ربط رقم تجريبي من الموقع (كود واتساب) للتأكد إن السلسلة كلها شغالة على الصندوق.
26. **نسخة احتياطية**: cron يومي لـ `sessions/` و`data/` في ملف مضغوط بره الصندوق، عشان سياسة سحب الأجهزة النايمة.
27. **تسليمك**: لينك الموقع، لينك لوحة الأدمن، وإزاي توقف/تشغّل الخدمة بأمر واحد.

---

## حاجات لازم تعرفها

- **الجهاز ممكن يتسحب** لو فضل "نايم" ٧ أيام: CPU (p95) أقل من ٢٠٪ **و** الشبكة أقل من ٢٠٪ **و** الرام أقل من ٢٠٪ (على A1 بس). ٢٠ جلسة بتستخدم حوالي ٢ جيجا من ١٢ (١٧٪)، فقريبة من حد الرام. الحل: نسخة احتياطية يومية بره الصندوق.
- **مفيش SLA** على الطبقة المجانية. مناسبة كبداية، ومش مكان تعتمد عليه لو الحاجة كبرت.
- **الترقية لـ Pay As You Go** مش بتخليهم يحاسبوك على الـ Always Free، بس بتحل مشكلة "Out of host capacity".
- **لو الـ A1 مش متاح في منطقتك**: البديل فورًا هو ماكينتين AMD Micro (١ جيجا كل واحدة) = حوالي ٥ جلسات لكل واحدة، أو صندوق Hetzner CX33 بـ ٩ يورو شهريًا يشيل ٢٠–٤٠.
- **الحساب بيتقفل** لو فضل فاضي ٣٠ يوم من غير أي نشاط، فالجهاز لازم يبقى شغال.

# MediCore

Diagnostic Center ও Clinic-এর জন্য multi-tenant cloud SaaS (বাংলা + English)।

## ফোল্ডারে কী আছে
| ফাইল | কী |
|---|---|
| `CLAUDE.md` | Claude Code-এর নিয়ম (সে নিজে থেকেই পড়বে) |
| `docs/` | PRD, architecture, database, security, UI, roadmap, খোলা প্রশ্ন |
| `apps/` | `web` (Next.js), `api` (NestJS), `worker` (BullMQ) |
| `db/` | `migrations/` (PostgreSQL schema) ও তার পরীক্ষা |
| `ui/mockup.html` | Browser-এ খুলে ক্লিক করে দেখার UI নমুনা (সব ডাটা কাল্পনিক) |
| `archive/` | পুরনো খসড়া; ব্যবহার করবেন না |

## চালানোর নিয়ম (প্রথমবার)
লাগবে: Node 24, pnpm 12, PostgreSQL 15+ (বা Docker), Redis (Windows-এ Memurai চলে)।

```powershell
pnpm install
```
```powershell
Copy-Item .env.example .env
```
Database চালু করুন (Docker না থাকলে):
```powershell
powershell -ExecutionPolicy Bypass -File scripts/dev-db.ps1 start
```
Docker থাকলে তার বদলে (PostgreSQL ও Redis দুটোই):
```powershell
docker compose -f infra/docker/compose.yml up -d
```
তারপর:
```powershell
pnpm db:setup
```
```powershell
pnpm dev
```
Web: http://localhost:3000 · API: http://localhost:3001/api/v1/health

এই drive ধীর হলে API চালু হতে কয়েক মিনিট লাগতে পারে। `pnpm dev` বা `pnpm check` হঠাৎ `VirtualAlloc failed` বা exit code `-1073740791` দিয়ে বন্ধ হলে মেশিনের memory শেষ হয়ে গেছে; কিছু app বন্ধ করে আবার চালান।

## প্রথম প্রতিষ্ঠান ও login
```powershell
pnpm platform:create-tenant --name "Demo Diagnostic" --slug demo --type diagnostic --email owner@example.test --owner "Demo Owner"
```
এখনও আসল email পাঠানো হয় না। Password সেট করার link (invite ও reset দুটোই) `.local/mail.log` ফাইলের শেষ লাইনে থাকে। সেটি browser-এ খুলে password দিন, sign in করুন, তারপর দুই ধাপের যাচাই চালু করুন (owner ও admin-এর জন্য বাধ্যতামূলক)।

সব পরীক্ষা (database ও Redis চালু থাকা অবস্থায়):
```powershell
pnpm check
```

## পরের ধাপের prompt
```
Read CLAUDE.md and the files it lists. Pick one blocker from docs/LAUNCH.md.
Show me the plan first, then build it, run the checks and report what passed.
```

Phase 0 (ভিত্তি) ও Phase 1 (login, দুই ধাপের যাচাই, প্রতিষ্ঠান, শাখা, কর্মী, permission) Phase 2 (রোগী, বিভাগ, ডাক্তার) Phase 3 (চেম্বার, সিরিয়াল, কিউ) এবং Phase 4 (টেস্ট ও মূল্য, রেফারার, বিল, টাকা গ্রহণ, রসিদ) তৈরি; Phase 5 (বারকোড, নমুনা, ফলাফল, যাচাই ও অনুমোদন) তৈরি; Phase 6 (PDF রিপোর্ট, সংশোধন, বকেয়ায় আটকানো, রোগীর portal) তৈরি। রিপোর্ট বানাতে মেশিনে Chrome বা Edge লাগে (অন্য জায়গায় থাকলে `CHROME_PATH`)। Pilot-এর আগে অন্তত একটি diagnostic center দেখে `docs/OPEN_QUESTIONS.md`-এর ১–৫ ঠিক করুন। Production-এর আগে আসল email service, clinical, আইনগত ও security যাচাই দরকার।
Phase 7 (কনসালটেশন, প্রেসক্রিপশন, addendum) তৈরি। ডাক্তার ব্যবহার করতে আগে "ডাক্তার" পাতায় তাঁর স্টাফ অ্যাকাউন্ট প্রোফাইলের সাথে যুক্ত করতে হবে।
Phase 8 (টাকা ফেরত, ক্যাশ ড্রয়ার, রেফারেল কমিশন, হিসাব পাতা, CSV, "রিপোর্ট প্রস্তুত" বার্তা) তৈরি। আসল SMS provider এখনও নেই।
Phase 9: code-এর অংশ (end-to-end ও isolation test, security header, restore drill: `pnpm db:restore-drill`) তৈরি। Launch gate **বন্ধ হয়নি**; কী বাকি তা `docs/LAUNCH.md`-এ।

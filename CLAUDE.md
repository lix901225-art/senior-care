# SeniorCareFinderBC — Project Rules

## What This Is

Greater Vancouver 养老院匹配平台。帮助家庭找到合适的养老院，从签约商家（养老院）赚 placement fee。

Two codebases (future): `~/apps/senior-care/api` (NestJS backend) and `~/apps/senior-care/web` (React frontend).
Scraper pipeline: `~/apps/senior-care/scraper` (Phase 1, built).

This is a **standalone project**. DO NOT touch `~/apps/dashboard` or `~/apps/api` (daycare project).

---

## Business Model

**Revenue: 向养老院收费，不向家庭收费。**

1. 家庭提交需求（地区、预算、语言、护理类型、特殊需求）
2. 平台 AI 匹配 → 推荐 3 家养老院
3. 家庭从 3 选 1，签约入住
4. 平台从签约养老院赚佣金（placement fee）

Same model as DaycareFinder — proven, just different vertical.

---

## Development Phases

### Phase 1 — Data Acquisition (DONE)
- [x] Multi-source scraper pipeline (7 sources)
- [x] BC Gov, Google Maps, Website (Claude AI), Reviews, Chinese platforms, Regulatory, LinkedIn
- [x] Deduplication & merge engine
- [x] Completeness scoring
- [x] Prisma schema
- [ ] Populate database with real data (needs API keys: GOOGLE_MAPS_API_KEY, ANTHROPIC_API_KEY)

### Phase 2 — Core Platform
- [ ] NestJS API (`~/apps/senior-care/api`, port 3001)
- [ ] React frontend (`~/apps/senior-care/web`, port 5174)
- [ ] Family request submission form
- [ ] AI matching algorithm (match request → top 3 facilities)
- [ ] Facility recommendation display (3-card comparison)
- [ ] Family selection flow (pick 1 of 3)
- [ ] Contact/booking initiation

### Phase 3 — Merchant Side
- [ ] Facility dashboard (claim/register listing)
- [ ] Lead management (view incoming family requests)
- [ ] Contract confirmation flow
- [ ] Placement fee billing
- [ ] Facility profile editor (photos, services, pricing)

### Phase 4 — Growth & Monetization
- [ ] CRM for tracking leads → signed contracts
- [ ] Commission tracking & invoicing
- [ ] Analytics dashboard (conversion funnel)
- [ ] SEO landing pages per region/service type
- [ ] WeChat mini-program (Chinese community)
- [ ] Multi-language UI (English, Simplified Chinese, Traditional Chinese)

---

## Tech Stack

- **Scraper**: TypeScript + tsx, Cheerio, Google Maps API, Claude API, Prisma
- **Backend** (Phase 2): NestJS 11 + Prisma + PostgreSQL
- **Frontend** (Phase 2): React + Vite (or Next.js) + Tailwind CSS
- **Database**: PostgreSQL `seniorcare_db` (separate from daycare)
- **AI**: Claude API for website extraction, review summarization, facility matching

---

## Key Differentiators vs Competitors

1. **BC Localization** — licensing data, health authority inspection records, BC funding programs
2. **Chinese Community Focus** — Mandarin/Cantonese staff signals, Chinese meal availability, 小红书 sentiment
3. **Trust Signals** — inspection violations, complaint history (no other platform shows this)
4. **AI-Powered Matching** — not just search, actual personalized recommendations

---

## Ports

- Scraper: CLI (no server)
- API: 3001
- Frontend: 5174

---

## Environment

- `~/apps/senior-care/scraper/.env` — scraper pipeline
- `~/apps/senior-care/api/.env` — backend (future)
- `~/apps/senior-care/web/.env` — frontend (future)

DO NOT share .env with daycare project. Copy API keys if needed, never import.

---

## Code Conventions

- BC English: "centre" not "center", "licence" not "license"
- All prices in CAD
- Regions: Vancouver, Richmond, Burnaby, Surrey, Coquitlam, North Vancouver, Delta, Langley, New Westminster, Maple Ridge, Fraser Valley
- Service types: assisted_living, long_term_care, independent_living, memory_care, adult_day_program

---

## Autonomous Execution Rules

Same as daycare project:
- NEVER stop early after a commit or summary
- After each unit, find next highest-value task and continue
- Only stop for: external actions needed, missing secrets, destructive operations, truly no work left
- Do not ask about: which file to edit, whether to commit, whether to continue

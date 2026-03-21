# SeniorCareFinderBC

Greater Vancouver senior care placement platform.

## Project Structure

- `scraper/` — Multi-source AI scraper pipeline (Phase 1)
- `api/` — NestJS backend (future)
- `web/` — React frontend (future)

## Quick Start

```bash
cd scraper
npm install
npx prisma generate
npx prisma db push
npm run scrape
```

## Data Sources

1. BC Government official websites
2. Google Maps Places API
3. Individual facility websites (Claude AI extraction)
4. Review mining (Google, Yelp, Facebook)
5. Chinese community platforms (小红书, WeChat, forums)
6. Regulatory & inspection data
7. LinkedIn staff signals

## Environment

Copy `.env.example` to `.env` and fill in API keys.

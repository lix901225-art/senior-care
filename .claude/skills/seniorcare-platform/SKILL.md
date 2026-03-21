---
name: SeniorCareFinderBC Platform
description: Determines current phase and enforces constraints for the senior care placement platform
---

# SeniorCareFinderBC Platform Skill

## Phase Detection

Check what exists to determine current phase:

- `scraper/` exists + `api/` empty → Phase 1 (Data Acquisition)
- `api/src/` exists + `web/` empty → Phase 2 (Core Platform)
- `api/src/` + `web/src/` exist → Phase 3+ (Full Platform)

## Phase 1 Constraints (Current)

- Focus on scraper pipeline completeness
- Ensure all 7 data sources are functional
- Database must be populated before moving to Phase 2
- DO NOT build API or frontend yet

## Phase 2 Constraints

- API must serve facility data from scraper database
- Family request → AI match → 3 recommendations pipeline
- Frontend must show comparison cards for 3 facilities
- Selection flow must track which facility was chosen

## Revenue Flow (All Phases)

Every feature must optimize for: Family Request → 3 Recommendations → Sign Contract → Earn Fee

## Hard Rules

- DO NOT touch ~/apps/dashboard or ~/apps/api
- DO NOT share database with daycare project
- All prices in CAD
- BC English spelling (centre, licence)
- Chinese community signals are a key differentiator — never deprioritize

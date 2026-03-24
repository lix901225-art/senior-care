---
name: BrightCare Platform
description: Determines current phase and enforces constraints for the BrightCare senior life support platform
---

# BrightCare Platform Skill

## Phase Detection

Check ~/apps/senior-care/ to determine current state:

- scraper/src/scrape-activities.ts exists → Data pipeline built
- api/src/activities/ exists → API built
- web/src/pages/Home.tsx exists → Frontend built
- web/src/pages/ChatRoom.tsx exists → Phase 2 (online entertainment)

## Two Core Features

1. **线下活动**: 找活动 → 了解活动 → 导航过去 → 安全回家
2. **线上娱乐**: 聊天室 + 游戏（第二版）

## Current State (2026-03-22)

- ✅ Data: 205 activities, 594 venues, 100% Chinese translation
- ✅ API: activities, venues, transit directions, sessions
- ✅ Frontend: Home page, Activity detail, embedded map, transit
- ⏳ Next: more data sources, phone login, AI recommendations, voice translation

## Hard Rules

- Port 3002 for API (NOT 3001, taken by daycare Docker)
- Port 5174 for frontend
- Port 5434 for PostgreSQL
- DO NOT touch ~/apps/api, ~/apps/web, ~/apps/dashboard
- DO NOT share database with daycare project
- Default language: Chinese (zh)
- Senior-friendly UI: 18px+ text, 48px+ touch targets, single column, high contrast
- Alert user before incurring API costs
- No video/voice calls, no mahjong, no chess, no medical advice

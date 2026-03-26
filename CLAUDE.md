# CareGo — Claude Code 主文档
> 每次开始新对话，先读这个文件

---

## 产品使命
帮助老年人（尤其是移民老人）在加拿大独立而有尊严地生活。
让老人不怕出门，让子女放心。

**老人得到：** 自主、尊严、不孤独
**子女得到：** 安心、连接、不愧疚

---

## 严格隔离规则（每次必读）
```
✅ 本项目位置：~/apps/senior-care
✅ 数据库：seniorcare_db（端口5434，Docker容器：seniorcare-postgres）
✅ 后端端口：3002（3001被Daycare Docker占用）
✅ 前端端口：5174

❌ 绝对不碰：~/apps/api（Daycare项目）
❌ 绝对不碰：~/apps/web（Daycare项目）
❌ 绝对不碰：~/apps/dashboard（Daycare项目）
❌ 绝对不碰：daycare数据库（端口5433，kindergarten）
```

---

## 技术栈
```
后端：NestJS 11 + Prisma 6 + PostgreSQL 16（Docker）
前端：React 19 + TypeScript + Vite + Tailwind CSS v4
地图：Google Maps JavaScript API（@vis.gl/react-google-maps，内嵌不跳转）
多语言：i18next + react-i18next（默认中文）
翻译：DeepSeek API（OpenAI兼容，不用Claude做翻译，省成本）
短信：Twilio（手机号验证码登录，待接入）
实时：WebSocket（聊天室和游戏预留）
爬虫：Playwright + Cheerio + Axios
包管理：npm（不是pnpm）
```

## API Keys 位置
```bash
# scraper 和 api 各有独立 .env
~/apps/senior-care/scraper/.env  # DATABASE_URL, GOOGLE_MAPS_API_KEY, DEEPSEEK_API_KEY
~/apps/senior-care/api/.env      # DATABASE_URL, PORT=3002, GOOGLE_MAPS_API_KEY
~/apps/senior-care/web/.env      # VITE_GOOGLE_MAPS_API_KEY
```

---

## 产品结构（两个核心功能）

### 功能一：线下活动
```
找到活动 → 了解活动 → 导航过去 → 安全回家
```

### 功能二：线上娱乐
```
聊天室（按语言/兴趣分组）
多人游戏（Rummy、Checkers、Dominoes、填字、数独）
注意：不做视频语音，不做麻将（太复杂），不做象棋（太局限）
```

---

## 用户端设计

### 老人端（主端）
```
登录：手机号 + 验证码（唯一方式，不做Google/Apple登录）
首页：
  - 自动签到 + 积分
  - 今日附近活动（按距离排序）
  - 系统推荐活动
  - 天气提示（好天气推线下，坏天气推线上）
活动详情：
  - 中文介绍
  - 内嵌地图（不跳转Google Maps）
  - 出行方案：公交/步行/骑车/驾车
  - 报名方式（无需报名直接导航/电话脚本/跳转报名页）
  - 固定底部"回家"按钮
线上娱乐：
  - 聊天室（English/中文/粤語/Punjabi/Filipino）
  - 多人游戏
  - 单人游戏
```

### 子女端（后做，第二版）
```
看老人今日活动记录
看老人当前位置
发消息给老人
帮老人报名活动
家庭关联：老人生成4位码，子女输入关联
```

---

## 注册流程（极简，4步）
```
步骤1：输入手机号
步骤2：输入6位验证码（5分钟有效）
步骤3：选择语言（中文/English/粤語/Punjabi/Filipino）
步骤4：选择地区（Vancouver/Richmond/Burnaby/Surrey/其他）
完成 → 直接进首页

不需要：用户名、密码、邮箱、个人资料
```

---

## 数据库（当前状态 2026-03-22）
```
✅ seniorcare_db 运行中（Docker端口5434）
✅ Prisma schema 已同步（scraper + api）
✅ 205 个活跃活动（100% 有中文翻译）
✅ 594 个场馆（大温11区全覆盖）

场馆分布：
  Vancouver: 163 | Surrey: 98 | Richmond: 62
  Coquitlam: 60 | Burnaby: 59 | New Westminster: 34
  North Vancouver: 33 | Delta: 30 | Langley: 23
  Maple Ridge/Other: 21 | West Vancouver: 11

活动来源：
  Vancouver Public Library: 118
  Richmond Public Library: 122
  SUCCESS BC（华人社区）: 14
  City of Vancouver Recreation (ActiveNet): 20
  North Vancouver City Library: 19
  City of New Westminster: 14

数据库表：
  Activity — 活动（标题、时间、分类、报名方式、多语言、数据新鲜度）
  ActivityVenue — 场馆（地址、坐标、语言、无障碍、公交线路）
  UserSession — 用户会话（家的位置、语言偏好、无需注册）
```

---

## 爬虫数据源（已配置）
```
已爬取：
  ✅ Vancouver Public Library（BiblioCommons）
  ✅ Richmond Public Library（BiblioCommons）
  ✅ SUCCESS BC（WordPress/JSON-LD）
  ✅ City of Vancouver Recreation（ActiveNet）
  ✅ North Vancouver City Library（HTML）
  ✅ City of New Westminster Events
  ✅ Google Maps 场馆搜索（594个场馆）

待爬取（BiblioCommons RSS 返回空，需换方式）：
  ⏳ Burnaby Public Library
  ⏳ Surrey Libraries
  ⏳ Coquitlam Public Library

待爬取（ActiveNet 页面未渲染，需调试 Playwright）：
  ⏳ Surrey Recreation
  ⏳ Coquitlam Recreation
  ⏳ Delta Recreation
  ⏳ Langley Recreation
  ⏳ North Vancouver Recreation

防止白跑机制：
  - lastVerifiedAt 字段（最后验证时间）
  - 活动结束自动 isActive=false
  - sourceUrl @unique 防重复
  - 用户可举报活动信息有误（reportCount）
```

---

## 爬虫脚本
```
~/apps/senior-care/scraper/src/
  scrape-activities.ts      — VPL + RPL + SUCCESS（主爬虫）
  scrape-municipal.ts       — ActiveNet + 图书馆 + 市政活动
  scrape-all-venues.ts      — Google Maps 场馆搜索
  batch-translate.ts        — DeepSeek 批量翻译
  fix-categories.ts         — 活动分类修正
  filter-senior-activities.ts — 过滤非老人活动
  import-to-db.ts           — 导入数据到数据库
```

---

## API 端点（已实现）
```
GET  /activities             — 按距离/类别/语言/日期筛选（含 Haversine 距离排序）
GET  /activities/:id         — 活动详情 + 场馆
GET  /activities/:id/transit — 公交/步行/开车三种方案（Google Directions，中文显示）
POST /activities/:id/report  — 举报信息有误
GET  /activities/categories  — 分类统计
GET  /venues                 — 场馆列表 + 活动数
GET  /venues/:id             — 场馆详情
POST /session                — 创建会话（保存家的位置，无需注册）
GET  /session/:token         — 获取会话
PUT  /session/:token         — 更新偏好
GET  /health                 — 健康检查
```

---

## 前端页面（已实现）
```
/                  — 首页：今日活动列表、分类筛选、距离排序
/activities/:id    — 活动详情 + 内嵌地图 + 出行方案 + 报名方式 + 回家导航

设计：
  - 默认中文，可切 English
  - 单列布局，max-width 640px
  - 字体 18-28px，高对比度
  - 触摸目标 48px+
  - mobile-first
```

---

## UI设计原则（老人友好）
```
字体：最小18px，标题24px以上
按钮：大，容易点击，间距足够
颜色：高对比度，主色 emerald-600
层级：不超过3层
每页：只做一件事
语音输入：所有文字输入框旁边放麦克风按钮
错误提示：用中文，不用技术术语
背景色：暖灰 #f5f5f0
卡片：白色，圆角，微阴影
字体栈：PingFang SC, Microsoft YaHei, Noto Sans SC, system-ui
```

---

## 当前开发进度（2026-03-22 晚间更新）
```
✅ 数据库（PostgreSQL Docker + Prisma 12个表）
✅ 数据（482活动 + 763场馆 + 大温11区 + 8族裔 + 10+数据源）
✅ 多语言翻译（粤语100% + 旁遮普/韩/他加禄/越南 进行中，本地Qwen $0）
✅ i18n 5语言UI（zh/en/yue/pa/tl 完整翻译文件）
✅ NestJS API（活动/场馆/出行/认证/签到/推荐/翻译/天气/聊天/家人/管理）
✅ React 前端 15个页面（登录/首页/活动/详情/娱乐/我的/聊天/家人/福利/落地/管理/数独/填字/纸牌/404）
✅ PWA（Service Worker + 离线缓存 + 安装提示 + iOS优化）
✅ Twilio真实短信（+1 778-949-9005）
✅ WebSocket聊天室（10个房间：5语言+5兴趣）
✅ 子女端（4位关联码 + 活动记录 + 双向消息）
✅ Google Maps内嵌地图 + 4种出行方案（公交/步行/骑车/开车）
✅ OpenWeatherMap真实天气 + 季节感知（赏樱/夏日/寒冷）
✅ AI推荐（本地Qwen + 规则引擎）+ AI分类
✅ 语音翻译助手（Web Speech API + DeepSeek）
✅ 签到积分 + 排行榜 + 活动参与追踪
✅ BC福利政策向导（OAS/GIS/BC补贴评估）
✅ 场馆照片/评分/营业时间/无障碍/停车场
✅ 搜索增强（最近搜索+热门标签+中英文）
✅ 离线收藏 + 最近浏览 + API缓存
✅ 欢迎引导 + 长按快捷操作 + 无障碍优化
✅ 管理后台（统计/举报/场馆/用户）
✅ 落地页（Funding展示）+ 机构合作页
✅ 紧急联系人（被动安全监护）
✅ 游戏：数独/填字/纸牌
✅ SR&ED日志（49个功能/~125小时）+ Funding文档
✅ 部署方案（Docker Compose + Dockerfile + nginx）

待开始：
→ 实际部署到VPS（OVH/DigitalOcean）
→ 域名注册（caregobc.com）
→ SSL证书配置
→ 更多游戏（Rummy/Checkers/Dominoes）
→ 微信小程序
```

---

## 商业模式
```
完全免费给用户（老人和子女）
收入来源：政府Funding为主

可申请Funding：
  - SR&ED退税（立刻开始记录研发日志）
  - New Horizons for Seniors
  - IRAP
  - Innovate BC
  - United Way BC
  - SUCCESS Foundation

三年Funding预估：$557,000-$1,200,000 CAD
年运营成本：约$3,000-4,000 CAD
```

---

## 运营成本（实际，截至 2026-03-22）
```
已花费：
  Google Maps Places API（场馆搜索+补充）: ~$18
  Google Maps Place Details（场馆数据补充）: ~$6
  Google Maps Directions API（出行测试）: ~$0.10
  Google Maps Geocoding API: ~$0.01
  DeepSeek API（翻译+描述生成）: ~$0.15
  本地 Ollama（翻译+分类+推荐）: $0
  OpenWeatherMap: $0（免费层）
  总计: ~$24

日常运营：
  爬虫（每周自动）: $0
  翻译（新活动）: ~$0.01/周
  Google Directions（用户导航）: ~$5/1000次
  PostgreSQL Docker: $0（本地运行）
  早期（<100用户/天）: 基本免费
```

---

## 常用命令
```bash
# 启动后端
cd ~/apps/senior-care/api && npm run start:dev

# 启动前端
cd ~/apps/senior-care/web && npm run dev

# 运行爬虫
cd ~/apps/senior-care/scraper && npx tsx src/scrape-activities.ts
cd ~/apps/senior-care/scraper && npx tsx src/scrape-municipal.ts
cd ~/apps/senior-care/scraper && npx tsx src/scrape-all-venues.ts

# 批量翻译
cd ~/apps/senior-care/scraper && npx tsx src/batch-translate.ts

# Prisma
cd ~/apps/senior-care/scraper && npx prisma studio  # 查看数据
cd ~/apps/senior-care/scraper && npx prisma db push  # 推送schema

# 同步schema到API
cp ~/apps/senior-care/scraper/prisma/schema.prisma ~/apps/senior-care/api/prisma/schema.prisma
cd ~/apps/senior-care/api && npx prisma generate

# 检查端口
lsof -i :3002  # API
lsof -i :5174  # 前端
lsof -i :5434  # PostgreSQL
```

---

## 绝对不做的事
```
❌ 视频/语音通话（成本高，老人不需要）
❌ 麻将（开发复杂）
❌ 象棋（太局限，只有华人玩）
❌ 医疗建议（法律风险）
❌ 复杂注册流程
❌ 跳转到外部地图APP
❌ 在首页放太多功能
❌ 碰 ~/apps/api 或 ~/apps/web（Daycare项目）
```

---

## 每次对话开始前 Claude Code 必须做
```
1. 读取本文件（CLAUDE.md）
2. 确认当前在 ~/apps/senior-care
3. 确认没有碰 ~/apps/api 或 ~/apps/web 或 ~/apps/dashboard
4. 查看当前开发进度
5. 产生费用前告诉用户
6. 只做用户要求的那一件事
```

---

## 自主执行规则
```
- NEVER stop early after a commit or summary
- After each unit, find next highest-value task and continue
- Only stop for: external actions needed, missing secrets, destructive operations, truly no work left
- Do not ask about: which file to edit, whether to commit, whether to continue
- 产生 API 费用时必须提前告诉用户
```

---

## 本地AI架构（Mac Mini Ollama）

### 模型
- qwen2.5:14b — 主力模型，翻译/推荐/内容生成
- deepseek-r1:14b — 复杂推理任务

### 已用本地AI完成
- ✅ 多语言翻译（中/粤/旁遮普/韩/他加禄/越南，482条×5语言）
- ✅ 活动中文描述生成（200+条）
- ✅ 活动个性化推荐（本地Qwen + 规则引擎fallback）
- ✅ 活动自动分类优化（替代关键词规则）

### 待迁移到本地AI
- ⏳ 电话脚本自动生成
- ⏳ 场馆中文介绍生成
- ⏳ 聊天室内容审核
- ⏳ 老人自然语言查询（"附近有没有免费太极课"）

### 调用方式
```
http://localhost:11434/api/generate
model: qwen2.5:14b
温度：0.3（翻译/分类），0.7（内容生成）
```

### 原则
```
外部API只用于：Google Maps导航、Twilio短信、天气
其他所有AI功能走本地，$0成本，数据不出本地
```

---

## SR&ED研发日志（每日必记）

每次完成任何功能，立刻追加到 `~/apps/senior-care/sred-log/YYYY-MM.md`

格式：
```
### YYYY-MM-DD
**功能：** [功能名称]
**技术挑战：** [遇到了什么技术问题]
**解决方案：** [如何解决的]
**研发性质：** [技术不确定性/新算法/新功能]
**工时：** [大概多少小时]
```

---

## Funding记录文档

每次完成功能，同时更新：
- `~/apps/senior-care/docs/impact-log.md` — 社会影响（解决什么问题，帮助哪些人）
- `~/apps/senior-care/docs/innovation-log.md` — 技术创新点
- `~/apps/senior-care/docs/partnership-log.md` — 社区合作记录
- `~/apps/senior-care/docs/data-log.md` — 数据增长记录（每周）

---

## 每次对话 Claude Code 必须做
```
1. 读取本文件（CLAUDE.md）
2. 确认当前在 ~/apps/senior-care
3. 确认没有碰 ~/apps/api 或 ~/apps/web 或 ~/apps/dashboard
4. 查看当前开发进度
5. 产生费用前告诉用户
6. 只做用户要求的那一件事
7. 完成功能后立刻写SR&ED日志
8. 更新impact-log.md（社会影响）
9. 更新innovation-log.md（技术创新）
```

---

## gstack

用 /browse 进行所有网页浏览，不使用 mcp__claude-in-chrome__* 工具。

可用技能：
/office-hours, /plan-ceo-review, /plan-eng-review, /plan-design-review,
/design-consultation, /review, /ship, /land-and-deploy, /canary, /benchmark,
/browse, /qa, /qa-only, /design-review, /setup-browser-cookies, /setup-deploy,
/retro, /investigate, /document-release, /codex, /cso, /autoplan, /careful,
/freeze, /guard, /unfreeze, /gstack-upgrade

如果技能不工作，运行：`cd ~/.claude/skills/gstack && ./setup`

技能说明：
- /office-hours — 产品想法头脑风暴，YC式逼问，挑战前提假设
- /plan-ceo-review — CEO视角审查计划，找到10星产品
- /plan-eng-review — 工程经理审查：架构、数据流、测试矩阵
- /review — Staff工程师代码审查，找生产级bug
- /qa — QA负责人：真实浏览器测试，找bug修bug
- /ship — 发布工程师：跑测试、推代码、开PR
- /cso — 首席安全官：OWASP Top 10 + STRIDE威胁模型
- /investigate — 系统性root cause调试
- /retro — 周回顾：提交统计、测试健康度

# CareGo 部署指南

## 环境变量清单

```bash
# 数据库
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/seniorcare_db

# 应用端口
PORT=3002

# Google Maps（必须）
GOOGLE_MAPS_API_KEY=your_key

# 天气（可选，无则用mock）
OPENWEATHER_API_KEY=your_key

# DeepSeek AI翻译（可选）
DEEPSEEK_API_KEY=your_key
DEEPSEEK_BASE_URL=https://api.deepseek.com

# Twilio 短信（可选，无则用console.log）
TWILIO_ACCOUNT_SID=your_sid
TWILIO_AUTH_TOKEN=your_token
TWILIO_PHONE_NUMBER=+17789499005

# 管理后台密码
ADMIN_PASSWORD=your_password
```

## 最低 VPS 配置

| 组件 | 最低配置 | 推荐配置 |
|------|---------|---------|
| CPU | 1 vCPU | 2 vCPU |
| RAM | 1 GB | 2 GB |
| 存储 | 20 GB SSD | 40 GB SSD |
| 带宽 | 1 TB/月 | 无限 |
| OS | Ubuntu 22.04 | Ubuntu 22.04 |

**注意：** 如果要在 VPS 上跑本地 Qwen AI，需要至少 16GB RAM + GPU。否则 AI 功能走 DeepSeek API（每月 ~$1）。

## 推荐 VPS 提供商

| 提供商 | 配置 | 月费 | 优势 |
|--------|------|------|------|
| **DigitalOcean** | 1vCPU/1GB/25GB | $6 USD/月 | 稳定，温哥华数据中心(SFO) |
| **Vultr** | 1vCPU/1GB/25GB | $6 USD/月 | 全球节点多，按小时计费 |
| **Hetzner** | 2vCPU/2GB/40GB | €3.79/月 | 性价比最高，欧洲数据中心 |
| **OVH** | 1vCPU/2GB/20GB | $4.20 USD/月 | 便宜，蒙特利尔数据中心（加拿大本地） |

**推荐：OVH 蒙特利尔**（数据留在加拿大，Funding 申请加分）或 **DigitalOcean SFO**（离温哥华最近）。

## Docker Compose

```yaml
# docker-compose.yml
version: '3.8'

services:
  postgres:
    image: postgres:16-alpine
    restart: always
    environment:
      POSTGRES_DB: seniorcare_db
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: ${DB_PASSWORD:-postgres}
    volumes:
      - pg_data:/var/lib/postgresql/data
    ports:
      - "5432:5432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 10s
      timeout: 5s
      retries: 5

  api:
    build:
      context: ./api
      dockerfile: Dockerfile
    restart: always
    depends_on:
      postgres:
        condition: service_healthy
    environment:
      DATABASE_URL: postgresql://postgres:${DB_PASSWORD:-postgres}@postgres:5432/seniorcare_db
      PORT: 3002
      GOOGLE_MAPS_API_KEY: ${GOOGLE_MAPS_API_KEY}
      OPENWEATHER_API_KEY: ${OPENWEATHER_API_KEY}
      DEEPSEEK_API_KEY: ${DEEPSEEK_API_KEY}
      DEEPSEEK_BASE_URL: ${DEEPSEEK_BASE_URL}
      TWILIO_ACCOUNT_SID: ${TWILIO_ACCOUNT_SID}
      TWILIO_AUTH_TOKEN: ${TWILIO_AUTH_TOKEN}
      TWILIO_PHONE_NUMBER: ${TWILIO_PHONE_NUMBER}
      ADMIN_PASSWORD: ${ADMIN_PASSWORD}
    ports:
      - "3002:3002"

  web:
    build:
      context: ./web
      dockerfile: Dockerfile
    restart: always
    depends_on:
      - api
    ports:
      - "80:80"
      - "443:443"

volumes:
  pg_data:
```

## Dockerfiles 需要创建

### api/Dockerfile
```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY dist/ ./dist/
COPY prisma/ ./prisma/
RUN npx prisma generate
EXPOSE 3002
CMD ["node", "dist/main.js"]
```

### web/Dockerfile
```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
```

### web/nginx.conf
```nginx
server {
    listen 80;
    server_name caregobc.com;
    root /usr/share/nginx/html;
    index index.html;

    # SPA fallback
    location / {
        try_files $uri $uri/ /index.html;
    }

    # API proxy
    location /api/ {
        proxy_pass http://api:3002/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
    }

    # WebSocket proxy
    location /socket.io/ {
        proxy_pass http://api:3002/socket.io/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
    }
}
```

## 部署步骤

```bash
# 1. 在VPS上
git clone [repo] ~/apps/senior-care
cd ~/apps/senior-care

# 2. 创建.env
cp api/.env.example api/.env
# 编辑填入所有API keys

# 3. 构建并启动
docker compose up -d

# 4. 初始化数据库
docker compose exec api npx prisma db push

# 5. 导入数据（从本地导出）
# 本地：pg_dump -p 5434 seniorcare_db > dump.sql
# VPS：cat dump.sql | docker compose exec -T postgres psql -U postgres seniorcare_db

# 6. 设置域名
# A记录 → VPS IP
# 配置SSL: certbot --nginx
```

## 预估月度成本

| 项目 | 成本 |
|------|------|
| VPS (OVH/DO) | $4-6/月 |
| 域名 (caregobc.com) | $15/年 ≈ $1.25/月 |
| Twilio | $1.15/月 + $0.01/短信 |
| Google Maps | $0（<$200免费额度内） |
| OpenWeatherMap | $0（免费层） |
| DeepSeek (翻译) | ~$0.10/月 |
| **总计** | **~$7-9/月** |

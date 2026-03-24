#!/bin/bash
# CareGo Deployment Script
# Run this on your Mac: bash ~/apps/senior-care/deploy.sh

set -e
SERVER="root@146.190.241.181"
REMOTE_DIR="/opt/carego"

echo "=== Step 1: Upload code to server ==="
rsync -avz --exclude node_modules --exclude .git --exclude dist --exclude .next \
  ~/apps/senior-care/ $SERVER:$REMOTE_DIR/

echo ""
echo "=== Step 2: Upload database dump ==="
docker exec seniorcare-postgres pg_dump -U postgres seniorcare_db > /tmp/carego-db-dump.sql
scp /tmp/carego-db-dump.sql $SERVER:$REMOTE_DIR/

echo ""
echo "=== Step 3: Run setup on server ==="
ssh $SERVER << 'REMOTE_SCRIPT'
set -e
cd /opt/carego

echo "--- Installing Docker ---"
if ! command -v docker &> /dev/null; then
  curl -fsSL https://get.docker.com | sh
  systemctl enable docker
  systemctl start docker
fi

echo "--- Installing Docker Compose ---"
if ! command -v docker-compose &> /dev/null; then
  apt-get update -qq
  apt-get install -y -qq docker-compose-plugin 2>/dev/null || true
fi

echo "--- Installing Nginx + Certbot ---"
apt-get update -qq
apt-get install -y -qq nginx certbot python3-certbot-nginx

echo "--- Setting up .env ---"
cp .env.production .env

echo "--- Building and starting containers ---"
docker compose down 2>/dev/null || true
docker compose up -d --build

echo "--- Waiting for PostgreSQL to be ready ---"
sleep 10
until docker compose exec -T postgres pg_isready -U postgres; do
  sleep 2
done

echo "--- Pushing Prisma schema ---"
docker compose exec -T api npx prisma db push --accept-data-loss 2>/dev/null || true

echo "--- Importing database ---"
cat carego-db-dump.sql | docker compose exec -T postgres psql -U postgres seniorcare_db 2>/dev/null || true

echo "--- Configuring Nginx ---"
cp nginx/carego.conf /etc/nginx/sites-available/carego
ln -sf /etc/nginx/sites-available/carego /etc/nginx/sites-enabled/carego
rm -f /etc/nginx/sites-enabled/default

# First start with HTTP only (for certbot challenge)
cat > /etc/nginx/sites-available/carego << 'NGINX_TEMP'
server {
    listen 80;
    server_name caregobc.com www.caregobc.com;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
    }

    location /api/ {
        rewrite ^/api/(.*) /$1 break;
        proxy_pass http://127.0.0.1:3002;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }

    location /socket.io/ {
        proxy_pass http://127.0.0.1:3002/socket.io/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
    }

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }
}
NGINX_TEMP

nginx -t && systemctl restart nginx

echo "--- Getting SSL certificate ---"
mkdir -p /var/www/certbot
certbot --nginx -d caregobc.com -d www.caregobc.com --non-interactive --agree-tos -m lix901225@gmail.com || echo "SSL setup needs DNS to be configured first"

echo ""
echo "=== Deployment complete! ==="
echo "HTTP:  http://146.190.241.181"
echo "HTTPS: https://caregobc.com (after DNS setup)"
echo ""
echo "Container status:"
docker compose ps
REMOTE_SCRIPT

echo ""
echo "=== Done! ==="
echo ""
echo "Next steps:"
echo "1. In Cloudflare, add these DNS records:"
echo "   A    caregobc.com      → 146.190.241.181 (Proxy OFF / DNS only)"
echo "   A    www.caregobc.com  → 146.190.241.181 (Proxy OFF / DNS only)"
echo ""
echo "2. Wait 5 minutes for DNS propagation"
echo ""
echo "3. SSH to server and run certbot:"
echo "   ssh root@146.190.241.181"
echo "   certbot --nginx -d caregobc.com -d www.caregobc.com"
echo ""
echo "4. Test: https://caregobc.com"

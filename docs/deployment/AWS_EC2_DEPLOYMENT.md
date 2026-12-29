# AWS EC2 Deployment Guide (Staging & Production)

> **Status:** Prepared blueprint only. No live AWS infrastructure has been provisioned or deployed in this repository session.

## 1. Recommended Topology
- **OS:** Ubuntu 24.04 LTS on EC2 (`t3.medium` or higher for production; `t3.small` for staging).
- **Runtime:** Node.js 22+ LTS (project tested on Node v24), PM2 process manager (`ecosystem.config.cjs`), Nginx reverse proxy with TLS 1.2/1.3 (Certbot or AWS ACM behind ALB).
- **Network:** Place EC2 in private/restricted subnets; allow inbound `443` from clients (or ALB), restrict SSH (`22`) to bastion/VPN or use AWS Systems Manager Session Manager. Never expose port `5000` or PostgreSQL `5432` publicly.

## 2. Host Preparation
```bash
sudo apt-get update && sudo apt-get install -y nginx curl ca-certificates git
# Install Node.js 22 LTS and PM2
npm install -g pm2
sudo mkdir -p /var/www/rajeev-erp /var/log/rajeev-erp
sudo chown -R ubuntu:ubuntu /var/www/rajeev-erp /var/log/rajeev-erp
```
Install AWS RDS CA bundle for strict PostgreSQL TLS verification:
```bash
sudo curl -fsSL https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem \
  -o /etc/ssl/certs/aws-rds-global-bundle.pem
sudo chmod 0644 /etc/ssl/certs/aws-rds-global-bundle.pem
```

## 3. Application Deployment Sequence
1. Pull the tagged release into `/var/www/rajeev-erp/releases/<release-id>`.
2. Load environment variables from AWS Secrets Manager / SSM Parameter Store into a `root`- or app-user-owned `0600` `.env` file (based on [`.env.production.example`](../../.env.production.example)).
3. Install dependencies, generate Prisma client, build TypeScript:
   ```bash
   npm ci
   npm run prisma:generate
   npm run build
   ```
4. **Take a verified RDS snapshot / `pg_dump` backup before migrating.**
5. Apply additive Prisma migrations only (never `migrate reset` or `db push`):
   ```bash
   npm run prisma:deploy
   ```
6. Symlink `/var/www/rajeev-erp/current` to the release directory.
7. Start or reload PM2 cleanly:
   ```bash
   pm2 startOrReload ecosystem.config.cjs --env production
   pm2 save
   ```
8. Verify `/health` via Nginx and localhost (`http://127.0.0.1:5000/health`).

## 4. Nginx & Cron Setup
- Adapt [`deploy/nginx/rajeev-erp.conf.example`](../../deploy/nginx/rajeev-erp.conf.example) with the actual domain, TLS cert paths, and `client_max_body_size 15m;`.
- Verify `TRUST_PROXY=1` matches the exact number of reverse proxy hops.
- Install cron jobs using [`deploy/cron/rajeev-erp.crontab.example`](../../deploy/cron/rajeev-erp.crontab.example) and [`deploy/cron/run-job.sh`](../../deploy/cron/run-job.sh) — see [`EC2_CRON_MASTER.md`](./EC2_CRON_MASTER.md).
- Ensure CI/CD deploys use the template [`.github/workflows/deploy.example.yml`](../../.github/workflows/deploy.example.yml) with environment protection rules for production approvals.

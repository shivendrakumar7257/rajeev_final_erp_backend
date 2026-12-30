# AWS EC2 Setup Guide — Dr. Rajeev's Abhi Healthcare ERP Backend

- **Region**: `ap-south-1` (Mumbai)
- **Recommended OS**: Ubuntu Server 24.04 LTS (64-bit x86_64)
- **Instance Sizing**:
  - Staging / Initial launch: `t3.medium` (2 vCPU, 4 GB RAM) — Note: building TypeScript directly on EC2 requires ~8 GB RAM (or swap file) because of the 16k-line Prisma Client types. Prefer building in GitHub Actions or configuring a 4–8 GB swap file / `t3.large` (8 GB RAM).
  - Recommended Production: `t3.large` (2 vCPU, 8 GB RAM) + 40 GB gp3 encrypted EBS volume.
- **Node.js**: Node.js 22 LTS (matching `package.json` `engines: >=22.0.0`).
- **Non-root User**: `erpapp` (no sudo during runtime).
- **Application Directory**: `/opt/rajeev-erp/backend`
- **Log Directory**: `/var/log/rajeev-erp` (owned by `erpapp`, rotated via `logrotate`).
- **Compiled Entrypoint**: `dist/server.js` (verified via `tsconfig.build.json`).

## Bootstrap Steps (run manually when authorized)

```bash
sudo apt-get update && sudo apt-get upgrade -y
sudo apt-get install -y git curl ca-certificates nginx certbot python3-certbot-nginx logrotate
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
sudo npm install -g pm2

sudo useradd --system --create-home --shell /bin/bash erpapp
sudo mkdir -p /opt/rajeev-erp/backend /var/log/rajeev-erp
sudo chown -R erpapp:erpapp /opt/rajeev-erp /var/log/rajeev-erp
```

## IAM Role (Recommended)
Attach an EC2 Instance Profile granting least-privilege access ONLY to the private S3 bucket and (optionally) AWS Secrets Manager / SSM Parameter Store and CloudWatch Logs. Leave `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` blank in `.env`.

## Security Group
- Inbound 80/443 from `0.0.0.0/0` (Nginx HTTP→HTTPS redirect + API/Socket.IO).
- Inbound 22 restricted to admin CIDR or disabled in favor of AWS SSM Session Manager.
- NEVER expose port 5000 directly to the internet.

## Verification
```bash
sudo -u erpapp bash -lc 'cd /opt/rajeev-erp/backend && NODE_OPTIONS=--max-old-space-size=8192 bash deploy/scripts/build.sh'
bash deploy/scripts/health-check.sh http://127.0.0.1:5000/health/ready
```

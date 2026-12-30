# Production Deployment Checklist

- [ ] RDS PostgreSQL 16 created in private subnet (`Publicly accessible = No`), `btree_gist` enabled, TLS CA bundle installed.
- [ ] Private S3 bucket created (`ap-south-1`), public access blocked, SSE encryption & versioning enabled, EC2 IAM role attached.
- [ ] Distinct cryptographic secrets generated (`npm run generate:secret`) and stored in Secrets Manager / 0600 `.env`.
- [ ] `NODE_ENV=production`, `STORAGE_PROVIDER=s3`, `SWAGGER_ENABLED=false`, `COOKIE_SECURE=true`, `RATE_LIMIT_STORE=postgres`, `TRUST_PROXY=1`.
- [ ] `TEST_DATABASE_URL` NOT present in production `.env`.
- [ ] Full automated regression suite executed on isolated test DB with zero unexplained failures.
- [ ] Pre-deployment RDS manual snapshot created and verified.
- [ ] `npx prisma migrate deploy` succeeded (all 23 migrations applied).
- [ ] PM2 running `deploy/ecosystem.config.cjs` (`rajeev-erp-api` in `fork` mode, `instances: 1`).
- [ ] Nginx config `deploy/nginx/api.drrajeevclinic.com.conf` validated (`nginx -t`), Certbot SSL issued, raw webhook bodies verified.
- [ ] Optional live integrations explicitly configured & verified in staging before enabling (`RAZORPAY_ENABLED`, `WHATSAPP_ENABLED`, `SMS_ENABLED`, `EMAIL_ENABLED`, `PUBLIC_BOOKING_ENABLED`).
- [ ] `GET /health/live` and `GET /health/ready` returning HTTP 200.

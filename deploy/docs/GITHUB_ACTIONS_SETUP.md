# GitHub Actions CI/CD Setup Guide

Workflows:
- `.github/workflows/backend-ci.yml`: Runs on PR/push against an isolated PostgreSQL 16 service container (`prisma validate`, `generate`, `migrate deploy`, `typecheck`, `lint`, `build`, `verify:test-database`, `test:unit`, `test:erp-e2e`).
- `.github/workflows/backend-deploy.yml`: Manual `workflow_dispatch` protected by GitHub `production` environment + explicit `confirm_backup_verified=YES` input.

## Required GitHub Production Environment Secrets
- `EC2_HOST`
- `EC2_USER`
- `EC2_SSH_PRIVATE_KEY`

## Safety Rules
- Never run `prisma migrate reset` or `prisma db push` in CI/CD production deploy.
- Never auto-reverse database migrations on app deploy failure; use `deploy/scripts/rollback-app.sh <tag>` for application-only rollback.
- Remember to configure `NODE_OPTIONS=--max-old-space-size=8192` if full `tsc --noEmit` runs in CI.

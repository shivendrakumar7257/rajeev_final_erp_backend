# PM2 Process Topology & Setup Guide

Config file: `deploy/ecosystem.config.cjs`

## Critical Architecture Note
- **rajeev-erp-api** runs in **`fork` mode (`instances: 1`)** because Socket.IO (`realtime.service.ts`) currently uses the in-memory adapter.
- Do **NOT** switch to PM2 `cluster` mode until `@socket.io/redis-adapter` and sticky sessions in Nginx are deployed.
- Scheduled worker scripts (`clinical-run-jobs.js`, `doctor-run-jobs.js`, `patient-run-jobs.js`) rely on PostgreSQL `ScheduledJobLock`, preventing overlapping executions.

## Commands
```bash
pm2 startOrReload deploy/ecosystem.config.cjs --update-env
pm2 save
pm2 startup systemd
pm2 status
pm2 logs rajeev-erp-api --lines 100
```

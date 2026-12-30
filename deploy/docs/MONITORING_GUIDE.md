# Monitoring, Health Checks & CloudWatch Guide

## Health Endpoints
- `GET /health` and `GET /health/live` — Liveness probe (process running, uptime, timestamp; no secrets).
- `GET /health/ready` — Readiness probe (executes `SELECT 1` against PostgreSQL; returns 503 if DB unreachable).

## Recommended CloudWatch Alarms
1. **API Availability**: Synthetic canary polling `https://api.drrajeevclinic.com/health/ready` every 1 min (alarm on 2 consecutive non-200).
2. **EC2**: CPU > 80% (5 min), Memory > 85%, Disk > 80%.
3. **RDS**: CPU > 80%, FreeStorageSpace < 20%, DatabaseConnections > 80% max.
4. **Application Logs** (CloudWatch Agent shipping `/var/log/rajeev-erp/*.log`): Alert on `"level":60` (fatal), `"level":50` (error spike), webhook signature failure bursts, failed communication outbox backlog, payment reconciliation mismatches.

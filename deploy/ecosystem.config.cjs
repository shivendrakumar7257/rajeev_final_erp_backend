/**
 * Production PM2 Ecosystem Configuration (AWS EC2 t3.small — 2 GB RAM, 4 GB Swap)
 *
 * Topology:
 *   - Main ERP API (`rajeev-erp-api`) runs as a SINGLE fork instance because
 *     Socket.IO uses the in-memory adapter (do NOT switch to cluster mode without
 *     @socket.io/redis-adapter and sticky sessions in Nginx).
 *   - Uses the atomic symlink `/var/www/rajeev-erp-backend/current` so PM2 reloads
 *     and rollbacks cleanly switch compiled releases without duplicate instances.
 *   - Scheduled worker entries execute compiled JS under `dist/scripts/*.js` and
 *     use PostgreSQL `ScheduledJobLock` to prevent overlapping executions.
 *   - Note: `doctor-run-jobs.js` REQUIRES `--job=<name>`. Passing `--job=expire-holds`
 *     prevents startup errors; daily expiry checks run via crontab.
 */
const APP_CWD = process.env.APP_CURRENT_DIR || '/var/www/rajeev-erp-backend/current';
const LOG_DIR = process.env.LOG_DIR || '/var/log/rajeev-erp';

module.exports = {
  apps: [
    {
      name: 'rajeev-erp-api',
      cwd: APP_CWD,
      script: 'dist/server.js',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--enable-source-maps --max-old-space-size=768',
      env: {
        NODE_ENV: 'production',
        PORT: 5000,
      },
      max_memory_restart: '900M',
      kill_timeout: 15000,
      listen_timeout: 10000,
      autorestart: true,
      max_restarts: 10,
      min_uptime: '10s',
      restart_delay: 4000,
      watch: false,
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      error_file: `${LOG_DIR}/api-error.log`,
      out_file: `${LOG_DIR}/api-out.log`,
    },
    {
      name: 'rajeev-erp-clinical-jobs',
      cwd: APP_CWD,
      script: 'dist/scripts/clinical-run-jobs.js',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=384',
      cron_restart: '*/5 * * * *',
      autorestart: false,
      max_memory_restart: '450M',
      watch: false,
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      env: {
        NODE_ENV: 'production',
      },
      error_file: `${LOG_DIR}/clinical-jobs-error.log`,
      out_file: `${LOG_DIR}/clinical-jobs-out.log`,
    },
    {
      name: 'rajeev-erp-doctor-jobs',
      cwd: APP_CWD,
      script: 'dist/scripts/doctor-run-jobs.js',
      args: '--job=expire-holds',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=384',
      cron_restart: '*/15 * * * *',
      autorestart: false,
      max_memory_restart: '450M',
      watch: false,
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      env: {
        NODE_ENV: 'production',
      },
      error_file: `${LOG_DIR}/doctor-jobs-error.log`,
      out_file: `${LOG_DIR}/doctor-jobs-out.log`,
    },
    {
      name: 'rajeev-erp-patient-jobs',
      cwd: APP_CWD,
      script: 'dist/scripts/patient-run-jobs.js',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=384',
      cron_restart: '0 * * * *',
      autorestart: false,
      max_memory_restart: '450M',
      watch: false,
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      env: {
        NODE_ENV: 'production',
      },
      error_file: `${LOG_DIR}/patient-jobs-error.log`,
      out_file: `${LOG_DIR}/patient-jobs-out.log`,
    },
  ],
};

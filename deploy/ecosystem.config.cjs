/**
 * Phase 26 — Production PM2 Ecosystem Configuration
 * Topology:
 *   - Main ERP API runs as SINGLE fork instance because Socket.IO currently uses
 *     the in-memory adapter (do NOT switch to cluster mode without Redis adapter
 *     and sticky sessions configured in Nginx).
 *   - Existing scheduled job scripts rely on PostgreSQL ScheduledJobLock so
 *     duplicate competing executions are prevented automatically.
 */
module.exports = {
  apps: [
    {
      name: 'rajeev-erp-api',
      script: 'dist/server.js',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--enable-source-maps',
      env: {
        NODE_ENV: 'production',
        PORT: 5000,
      },
      max_memory_restart: '1024M',
      kill_timeout: 15000,
      listen_timeout: 10000,
      autorestart: true,
      max_restarts: 10,
      restart_delay: 4000,
      watch: false,
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      error_file: '/var/log/rajeev-erp/api-error.log',
      out_file: '/var/log/rajeev-erp/api-out.log',
    },
    {
      name: 'rajeev-erp-clinical-jobs',
      script: 'dist/scripts/clinical-run-jobs.js',
      instances: 1,
      exec_mode: 'fork',
      cron_restart: '*/5 * * * *',
      autorestart: false,
      watch: false,
      env: {
        NODE_ENV: 'production',
      },
      error_file: '/var/log/rajeev-erp/clinical-jobs-error.log',
      out_file: '/var/log/rajeev-erp/clinical-jobs-out.log',
    },
    {
      name: 'rajeev-erp-doctor-jobs',
      script: 'dist/scripts/doctor-run-jobs.js',
      instances: 1,
      exec_mode: 'fork',
      cron_restart: '*/15 * * * *',
      autorestart: false,
      watch: false,
      env: {
        NODE_ENV: 'production',
      },
      error_file: '/var/log/rajeev-erp/doctor-jobs-error.log',
      out_file: '/var/log/rajeev-erp/doctor-jobs-out.log',
    },
    {
      name: 'rajeev-erp-patient-jobs',
      script: 'dist/scripts/patient-run-jobs.js',
      instances: 1,
      exec_mode: 'fork',
      cron_restart: '0 * * * *',
      autorestart: false,
      watch: false,
      env: {
        NODE_ENV: 'production',
      },
      error_file: '/var/log/rajeev-erp/patient-jobs-error.log',
      out_file: '/var/log/rajeev-erp/patient-jobs-out.log',
    },
  ],
};

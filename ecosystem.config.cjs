module.exports = {
  apps: [
    {
      name: 'rajeev-erp-backend',
      script: 'dist/server.js',
      instances: 'max',
      exec_mode: 'cluster',
      env: {
        NODE_ENV: 'production',
        PORT: 5000,
      },
      max_memory_restart: '768M',
      error_file: '/var/log/rajeev-erp/pm2-error.log',
      out_file: '/var/log/rajeev-erp/pm2-out.log',
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      kill_timeout: 10000,
      listen_timeout: 8000,
      autorestart: true,
      watch: false,
    },
  ],
};

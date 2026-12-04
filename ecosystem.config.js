module.exports = {
  apps: [
    {
      name: 'pm-it',
      cwd: __dirname,
      script: 'src/server.js',
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      autorestart: true,
      max_restarts: 10,
      restart_delay: 3000,
      env: {
        NODE_ENV: 'production',
        PORT: 3001,
      },
      out_file: './storage/logs/pm2-out.log',
      error_file: './storage/logs/pm2-error.log',
      merge_logs: true,
      time: true,
    },
  ],
};

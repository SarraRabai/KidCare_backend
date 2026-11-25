module.exports = {
  apps: [
    {
      name: "familyshield-api",
      script: "./dist/server.js",
      
      exec_mode: "cluster",

      instances: 6,

      node_args: "--enable-source-maps",

      autorestart: true,

      watch: false,

      max_memory_restart: "1G",

      kill_timeout: 5000,

      listen_timeout: 10000,

      restart_delay: 2000,

      exp_backoff_restart_delay: 100,

      merge_logs: true,

      time: true,

      log_date_format: "YYYY-MM-DD HH:mm:ss Z",

      error_file: "./logs/error.log",

      out_file: "./logs/out.log",

      env: {
        NODE_ENV: "production",
        PORT: 3000,
	DB_HOST: "localhost",
	DB_PORT: "5432",
	DB_NAME: "parental",
	DB_USER: "adam_parents",
	DB_PASSWORD: "HdeyFDejg#Xg5de457de54f",
	JWT_SECRET: "He6562HFEy#fnhgvde554fde555f7er"
      }
    }
  ]
};

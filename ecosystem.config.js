module.exports = {
  apps: [{ name: "blacky-bot", script: "index.js", max_memory_restart: "600M", env: { NODE_ENV: "production" } }],
};

# Deploy BLACKYWHATSAPP on a VPS (Ubuntu / Debian)

## 1. Install system dependencies
```bash
sudo apt -y update && sudo apt -y upgrade
sudo apt -y install git ffmpeg curl
curl -fsSL [https://deb.nodesource.com/setup_20.x](https://deb.nodesource.com/setup_20.x) | sudo -E bash -
sudo apt -y install nodejs
sudo npm install -g pm2
```

## 2. Clone & install
```bash
git clone [https://github.com/byronjustinex/BLACKYWHATSAPP.git](https://github.com/byronjustinex/BLACKYWHATSAPP.git)
cd BLACKYWHATSAPP
npm install
```

## 3. Configure .env
```bash
cp .env.example .env
nano .env
```
Fill in `SESSION_ID` (from the web pairer, or leave blank to scan a terminal QR code), `BOT_NAME`, `OWNER_NAME`, `OWNER_NUMBER`, and `WORK_TYPE`.

## 4. Run 24/7 with PM2
```bash
pm2 start ecosystem.config.js
pm2 save
pm2 startup
```

### Useful commands
- Logs: `pm2 logs`
- Restart: `pm2 restart all`
- Update: `git pull && npm install && pm2 restart all`

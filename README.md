<div align="center">
  <h1>BLACKY WHATSAPP BOT</h1>

  ![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?style=for-the-badge&logo=node.js&logoColor=white)
  ![Baileys](https://img.shields.io/badge/WhatsApp-Baileys-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)
  ![License](https://img.shields.io/badge/License-MIT-yellow?style=for-the-badge)

  <p><strong>Multi-feature WhatsApp bot with music & cover art, stickers with sound, TikTok packs, status tools, anti-delete, group moderation, local AI, and QR/Pairing-Code linking.</strong></p>

  <p>
    <a href="https://blackywhatsapp.onrender.com">
      <img src="https://img.shields.io/badge/PAIR_BOT-CODE_OR_QR-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="Pair Bot"/>
    </a>
  </p>
</div>

## Official Links & Owner Contact
| Platform | Link / Contact |
| --- | --- |
| Owner | 𝖁𝖞𝖗𝖔𝖓 𝕵𝖚𝖘𝖙𝖎𝖓𝖊𓅓 |
| WhatsApp Contact | https://wa.me/17282260157 |
| Email | byronjustinex@gmail.com |
| WhatsApp Channel | https://whatsapp.com/channel/0029VbBlYJI3AzNJtZ2Ud01r |
| Telegram Channel | https://t.me/blackytechx |
| Telegram Group | https://t.me/blackytechh |
| YouTube | https://www.youtube.com/@byronjustinex |
| GitHub | https://github.com/byronjustinex |

## Main Features
- **Music & Downloads:** `.song`, `.video`, `.tt`, `.ig`, `.fb`, `.x`, `.lyrics`
- **Stickers & Media:** `.s`, `.sv`, `.ttstk`, `.take`, `.toimg`, `.tomp3`, `.url`, `.vv`, `.getpp`
- **Group Moderation:** `.welcome`, `.goodbye`, `.antilink off|delete|warn|kick`, `.antibadword`, `.warn`, `.warns`, `.resetwarn`, `.kick`, `.add`, `.promote`, `.demote`, `.mute`, `.unmute`, `.tagall`, `.hidetag`, `.invite`
- **Privacy & Controls:** `.antidelete`, `.anticall`, `.antivo`, `.autoread`, `.autotyping`, `.autorecord`, `.afk`, `.mode`, `.addsudo`, `.lang en|sw`
- **Utilities & Owner:** `.qr`, `.weather`, `.currency`, `.setppbot`, `.setnamebot`, `.setbio`, `.cleartmp`, `.update`, `.owner`, `.channel`, `.links`, `.repo`, `.ping`, `.alive`, `.menu` / `.start`
- **AI Tools:** `ai` / `.ai`, `.tr`, `.summarize`, `.rewrite`, `.transcribe` (OpenAI-compatible APIs like OpenAI, Groq, OpenRouter, Gemini, or local Ollama / Whisper)

## Pairing Options
1. **SESSION_ID Web Pairer (`session-gen/server.js`):** Open the **Pair Bot** link above, choose **Pair Code** or **QR Code**, link WhatsApp, copy the `BLACKY~...` `SESSION_ID` sent to your *Message Yourself* DM, and paste it into `SESSION_ID` in `.env`.
2. **Self-Hosted Browser QR (`link_qr.js`):** Run `node link_qr.js` locally and open `http://127.0.0.1:8089`.
3. **Terminal QR:** Run `npm start` and scan the QR code in your terminal.
4. **Built-in Pair Code UI (`pair.html`):** Set `PAIR_PORT` and `PAIR_TOKEN` in `.env`.

## Quick Self-Host Install
Requires **Node.js 18+**, **npm**, and **FFmpeg** (`yt-dlp` optional).
```bash
git clone https://github.com/byronjustinex/BLACKYWHATSAPP.git
cd BLACKYWHATSAPP
npm install
cp .env.example .env
# Edit .env with SESSION_ID (or leave blank to scan QR), BOT_NAME, OWNER_*, and channel links
npm start
```
To run 24/7 with PM2:
```bash
npm install -g pm2
pm2 start ecosystem.config.js && pm2 save && pm2 startup
```

## Key Environment Variables
| Variable | Default | Purpose |
| --- | --- | --- |
| `SESSION_ID` | blank | `BLACKY~...` session string to boot without terminal QR |
| `BOT_NAME` / `BOT_LANG` | `BLACKY BOT` / `en` | Bot name & language (`en` or `sw`) |
| `OWNER_NAME` / `OWNER_NUMBER` / `OWNER_EMAIL` | blank | Owner contact card (`.owner` & welcome DM) |
| `WORK_TYPE` | `private` | `private`, `public`, `group`, or `inbox` |
| `WELCOME_ON_CONNECT` | `first` | Auto-send Ping, Owner & `.start` guide (`first`/`always`/`off`) |
| `CHANNEL_URL` / `CHANNEL_JID` / `GROUP_URL` | blank | WhatsApp channel/group links & newsletter badge |
| `TELEGRAM_URL` / `TELEGRAM_GROUP_URL` | blank | Telegram channel & group links |
| `YOUTUBE_URL` / `GITHUB_URL` / `REPO_URL` | blank | Social & repo links |
| `ANTI_DELETE` / `ANTI_CALL` | `false` | Optional privacy guards (off by default) |
| `COOLDOWN_MS` | `2000` | Per-user command cooldown in public mode |
| `PAIR_PORT` / `PAIR_TOKEN` | blank | Built-in `pair.html` server |
| `PAIR_WEB_HOST` / `PAIR_WEB_PORT` | `127.0.0.1` / `3000` | Standalone `session-gen/server.js` bind address |
| `SUDO_NUMBERS` | blank | Comma-separated sudo phone numbers (and optional `@lid` digits) that persist across restarts/redeploys |
| `PREFIXES` | `. ! /` | Space-separated command prefixes |
| `AI_API_KEY` / `AI_BASE_URL` / `AI_MODEL` | blank / `https://api.openai.com/v1` / `gpt-4o-mini` | Enables `.ai` & auto-reply (OpenAI, Groq, OpenRouter, Gemini OpenAI-compat, or local Ollama) |
| `MEDIA_API_KEY` / `MEDIA_BASE_URL` / `MEDIA_VISION_MODEL` | blank | Optional overrides for voice transcription, image generation, and image vision |
| `YTDLP_PROXY` / `YTDLP_COOKIES` | blank | Optional proxy or cookies file path if YouTube blocks a cloud host IP |

## Deploy (Railway, Heroku, or VPS)

Choose **Railway**, **Heroku**, or your own **VPS** to run **BLACKYWHATSAPP**.

<p align="left">
  <a href="https://railway.app/template/new?template=https://github.com/byronjustinex/BLACKYWHATSAPP">
    <img src="https://railway.app/button.svg" alt="Deploy on Railway" />
  </a>
  &nbsp;
  <a href="https://heroku.com/deploy?template=https://github.com/byronjustinex/BLACKYWHATSAPP">
    <img src="https://www.herokucdn.com/deploy/button.svg" alt="Deploy to Heroku" />
  </a>
</p>

### Required Environment Variables (Railway & Heroku)

| Variable | Description | Example |
| :--- | :--- | :--- |
| `SESSION_ID` | WhatsApp session string generated via pairing | `BLACKY~...` |
| `PLAYER_API` | Base URL for your Music API Gateway | `https://byronjustinex.blog/music-api` |
| `PLAYER_API_KEY` | Bearer API key issued for your deployment | `your-api-key` |

### Deploy on Your Own VPS (Ubuntu/Debian)

1. Clone and install: `git clone https://github.com/byronjustinex/BLACKYWHATSAPP.git && cd BLACKYWHATSAPP && npm install`
2. Create `.env` with `SESSION_ID`, `PLAYER_API`, and `PLAYER_API_KEY` (or `http://127.0.0.1:8088` locally).
3. Start with `node index.js` (or run under **systemd** / **PM2** for 24/7 uptime).

### AI Provider Presets (Optional)
| Provider | `AI_BASE_URL` | Notes |
| --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | Default `AI_MODEL=gpt-4o-mini`; works for chat, vision, `whisper-1`, and `dall-e-3` |
| Groq | `https://api.groq.com/openai/v1` | Set `AI_API_KEY` + active Groq chat model ID; STT defaults to `whisper-large-v3-turbo` |
| OpenRouter | `https://openrouter.ai/api/v1` | Set `AI_MODEL` to your chosen model slug (and `MEDIA_VISION_MODEL` for images) |
| Gemini (OpenAI-compat) | `https://generativelanguage.googleapis.com/v1beta/openai` | Chat/vision; set `MEDIA_API_KEY` + `MEDIA_BASE_URL` for voice/image generation |
| Local Ollama (VPS/PC) | `http://127.0.0.1:11434/v1` | Set `AI_API_KEY=ollama` and `AI_MODEL=qwen2.5:7b` |

> **Notes for Render Free:**
> - Instances sleep after ~15 minutes without HTTP traffic. Point a free uptime monitor at `https://your-service.onrender.com/health` every 5-10 minutes to stay awake, and keep `SESSION_ID` set so restarts stay logged in.
> - Runtime `.addsudo` edits are stored on temporary disk and reset on redeploy. Add `SUDO_NUMBERS` in **Environment** (comma-separated) so sudo access persists. If a sudo user uses a WhatsApp username (`@lid`) and arrives with an empty `alt` field, include their LID digits alongside their phone number (check `[auth-skip]` in logs to find it).
> - If you want AI chat/auto-reply enabled on Render, set `AI_API_KEY`, `AI_BASE_URL`, and `AI_MODEL` in **Environment**.
> - Redeploys briefly overlap the old and new containers (causing a harmless one-time `Connection Closed` / `1006`). After a redeploy, send one plain message (like `hi`) in a chat if an incoming message stalls on decryption while fresh Signal keys establish.
## Deploy

Choose **Railway**, **Heroku**, or your own **VPS** to run **BLACKYWHATSAPP**.

<p align="left">
  <a href="https://railway.app/template/new?template=https://github.com/byronjustinex/BLACKYWHATSAPP">
    <img src="https://railway.app/button.svg" alt="Deploy on Railway" />
  </a>
  &nbsp;
  <a href="https://heroku.com/deploy?template=https://github.com/byronjustinex/BLACKYWHATSAPP">
    <img src="https://www.herokucdn.com/deploy/button.svg" alt="Deploy to Heroku" />
  </a>
</p>

### Required Environment Variables (Railway & Heroku)

| Variable | Description | Example |
| :--- | :--- | :--- |
| `SESSION_ID`
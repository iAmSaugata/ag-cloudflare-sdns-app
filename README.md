# Cloudflare DoH/DoT/DoQ Alias Self‑Serve

A tiny self‑hosted web app that lets you **create, list, delete, and rename** personal DNS aliases for your DoH/DoT/DoQ endpoint. It talks to the **Cloudflare DNS API** and creates **CNAME** records like:

```
appa.<SUBDOMAIN_SUFFIX>.<BASE_DOMAIN>  CNAME  <DOH_TARGET>
```

These per‑user hostnames (e.g., `appa.doh.example.com`) allow you to tag/identify incoming DNS requests in tools like **AdGuard Home**.

---

## ✨ Features

- 🚀 One‑click **Create alias** → shows DoH/DoT/DoQ URLs with **Copy** buttons  
- 🧰 **List** existing aliases (checkboxes) + **bulk delete**
- ✏️ **Rename** alias (shows the same DoH/DoT/DoQ copy box as creation)
- 🔐 Optional **admin token** (landing screen) + **Sign out**
- 📱 **Mobile‑friendly** layout (rename stacks vertically)
- ⚙️ **No hard‑coded domains** — UI reads everything from the server:
  - `BASE_DOMAIN`, `SUBDOMAIN_SUFFIX`, `DOH_TARGET`
- 🛡️ **Write‑only rate limit** (POST routes), proxy‑aware
- 🎨 Favicon, small UX touches, countdown toast on creation (“Refreshing in 5…4…3…2…1”)

---

## 🧩 How it works

- The app creates **CNAME** records in your Cloudflare zone that point to a single target host (your DoH endpoint).  
- Example: `appa.doh.reddit.com → saugata.doh.reddit.com`  
- The UI and API are served from the same container (Node.js/Express), typically behind your reverse proxy / Cloudflare.

---

## 📦 Quick start (Docker Compose)

```yaml
services:
  aliasapp:
    build:
      context: .
      dockerfile: Dockerfile
    container_name: cf-alias-app
    ports:
      - "8080:8080"
    environment:
      # Cloudflare API
      CF_API_TOKEN: cf_xxx_your_token_here
      CF_ZONE_ID: xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx

      # Base domain + target
      BASE_DOMAIN: "reddit.com"
      SUBDOMAIN_SUFFIX: "doh"
      DOH_TARGET: "doh.reddit.com"

      # Optional admin token (leave blank to disable auth UI)
      ADMIN_SHARED_SECRET: please-change-me

      # Optional: write‑route rate limiting
      RATE_LIMIT_WINDOW_MS: 60000   # 1 minute
      RATE_LIMIT_MAX: 200           # 200 writes/min per IP
    restart: unless-stopped
```

```bash
docker compose build --no-cache
docker compose up -d
# open http://<server>:8080
```

> **Note:** The app listens on **PORT=8080** by default. Change the published port or put it behind a reverse proxy.

---

## 🔑 Cloudflare setup

1. **Get Zone ID**  
   Cloudflare Dashboard → your domain → **Overview** → **API → Zone ID**.

2. **Create a scoped API token**  
   Cloudflare Dashboard → **My Profile** → **API Tokens** → **Create Custom Token**  
   - **Permissions:**  
     - _Zone → DNS → Edit_ (minimum)  
     - (Optional) _Zone → Zone → Read_ if you prefer broader tokens  
   - **Zone Resources:** limit to your exact zone for safety.

3. Put the token into `CF_API_TOKEN` and the zone’s ID into `CF_ZONE_ID`.

---

## ⚙️ Environment variables

| Name | Required | Example | Description |
| --- | :--: | --- | --- |
| `CF_API_TOKEN` | ✅ | `cf_xxx…` | Cloudflare API token with **Zone:DNS:Edit** for your zone. |
| `CF_ZONE_ID` | ✅ | `6a62e5f…` | Zone ID of your domain. |
| `BASE_DOMAIN` | ✅ | `reddit.com` | Your base domain. |
| `SUBDOMAIN_SUFFIX` | ✅ | `doh` | The label inserted between alias and base domain, e.g. `appa.**doh**.example.com`. |
| `DOH_TARGET` | ✅ | `doh.reddit.com` | Target host the CNAME points to (your DoH endpoint). |
| `ADMIN_SHARED_SECRET` | ❌ | `super-secret` | If set, UI shows a **login** and all API writes require `Authorization: Bearer <token>`. |
| `RATE_LIMIT_WINDOW_MS` | ❌ | `60000` | Rate‑limit window for **write** routes. |
| `RATE_LIMIT_MAX` | ❌ | `200` | Max write requests per IP per window. |

> The UI auto‑derives text from these values. If `SUBDOMAIN_SUFFIX` is blank, it will be derived from `DOH_TARGET` (e.g., `doh.example.com` → `doh`).

---

## 🧭 UI basics

- **Create alias** → type a label (e.g., `appa`) → **Create**.  
  You’ll get Copy buttons for:  
  - **DoH** `https://appa.<suffix>.<domain>/dns-query`  
  - **DoT** `tls://appa.<suffix>.<domain>`  
  - **DoQ** `quic://appa.<suffix>.<domain>`
- **Existing aliases** → list with checkboxes. Use **Delete Selected**.
- **Rename alias** → enter **From** and **To** labels → **Rename**.  
  You’ll get the same Copy panel as creation.
- **Login / Sign out** → shown only if `ADMIN_SHARED_SECRET` is set.

---

## 🔒 Security notes

- Keep `CF_API_TOKEN` **scoped** to the single zone with **DNS:Edit** only.
- Set `ADMIN_SHARED_SECRET` in production to protect write operations.
- The app calls `app.set('trust proxy', 1)` so it respects the real client IP when behind Cloudflare/Nginx.
- DNS records are created with `proxied: false` and `ttl: 300` (tweak in `server.js` if needed).

---

## 🧯 Troubleshooting

**429 Too Many Requests**  
Increase limits in `docker-compose.yml`:
```yaml
RATE_LIMIT_WINDOW_MS: 60000
RATE_LIMIT_MAX: 200
```
> We only rate‑limit **POST** routes. If you still see 429, it may be Cloudflare API‑side; add simple backoff/retry.

**401 Unauthorized**  
Set `ADMIN_SHARED_SECRET` in Compose and pass `Authorization: Bearer <token>` from the UI or your client.

**Alias label rejected**  
Labels must match: `^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`

**UI still shows placeholders**  
Force refresh your browser (Ctrl/Cmd + Shift + R) to bust cache after upgrading static files.

---

## 🗺️ Roadmap (ideas)

- CSV export of aliases
- Per‑alias notes/owners
- Custom TTL / proxied setting via UI
- Optional Cloudflare Workers cache for API



---

## 🙌 Credits

Powered by **Cloudflare DNS API** • © iAmSaugata  
UI/Backend: Node.js + Express


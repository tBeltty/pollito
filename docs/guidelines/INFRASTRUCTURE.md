# Infrastructure & Deployment Standards

This document specifies the operational standards for hosting Pollito in production.

---

## 1. Zero Cloud Ingress Architecture & Reverse Proxy

Pollito connects to Slack through **HTTPReceiver** with Nginx reverse proxy and Cloudflare CDN:
- **Nginx Reverse Proxy**: Receives incoming Slack webhook traffic on port 443 and proxies to local port 3015.
- **TLS Termination**: Managed by Cloudflare CDN with Let's Encrypt certificates.
- **Cryptographic Verification**: HMAC-SHA256 signature verification on every incoming Slack payload via `SLACK_SIGNING_SECRET`.

---

## 2. Server Isolation & Multi-Project Safety

When co-hosting Pollito alongside other services on the same server:

1. **Dedicated Directory**: Pollito lives in its own root directory. It must never share files, node_modules, or virtualenvs with other projects.
2. **Process Supervision**:
   - Runs as a Docker Compose service. The status probe (`dist/status/probe.js`) runs once a minute in its own container.
   - Published by hand, see section 4. A push to `main` runs the tests and publishes nothing.
3. **Graceful Shutdown**:
   - Handles `SIGINT` and `SIGTERM` to cleanly close server listeners and Prisma database connections.

---

## 3. Database Durability (Embedded SQLite)

- **Storage Location**: `prisma/pollito.db`.
- **WAL Mode**: SQLite runs with Write-Ahead Logging (`PRAGMA journal_mode=WAL;`) enabled for high-concurrency read/write operations without table locking.
- **Backups**: Regular cron-based atomic backup (`sqlite3 /path/to/db ".backup '/path/to/backup.db'"`).

---

## 4. Publishing a Release

The maintainer publishes by hand with `bot-deploy.sh`, a script kept in the private operations repository. It takes a `git archive` of `main` and runs these steps on the server:

1. **`build`**: compiles in the same image and Node version that production runs.
2. **`compare`**: lists the files that differ from the installed version and prints a fingerprint.
3. **`rehearse`**: applies and rolls back on a copy, with no network and no secrets.
4. **`apply`**: accepts only that fingerprint, writes a backup, stops the bot and its probe, swaps the files and starts them. If `/healthz` does not answer 200, the previous version comes back by itself.
5. **`check`**: confirms the result.

A change to `prisma/schema.prisma` is refused and needs its own migration plan.

---

## 5. Slack Credentials

- **File**: `/app/.env` inside the `pollito` container, mounted read-only. On the server it lives outside the application folder, in a directory that only root can open. The probe container does not receive it.
- **Names**: `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, `SLACK_APP_TOKEN`, `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_STATE_SECRET` and `SLACK_HUDDLE_DISCOVERY_TOKEN`.
- **Changing one**: there is no script for it. The app reads the file at startup, so the `pollito` service needs a restart after a change.

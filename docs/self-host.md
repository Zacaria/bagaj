# Self-host and develop Bagaj

A self-hosted copy belongs to one person and is independent from bagaj.io.

- Sign-ups close after the first account, by email and with Google. You can [reopen them](#let-someone-else-register).
- Every account is unlimited. There is no plan and no payment.
- Nothing is sent to bagaj.io or HaveSomeCode: no Web Analytics, no failure reports, no feedback button.
- HaveSomeCode's legal pages are not published. If you open your copy to other people, publish your own.
- `/` is the sign-in page, and the Connect page gives your own `/mcp` address.

Install it [with Docker](#install-with-docker) on any machine, or [on Cloudflare](#install-on-cloudflare).

## Install with Docker

You need Git and Docker with Compose.

1. Get the code and write the address people will open, without a path:

   ```sh
   git clone https://github.com/Zacaria/bagaj.git && cd bagaj
   echo "APP_ORIGIN=http://localhost:8787" > .env
   ```

   `http://localhost:8787` is enough to try it on your own computer. For anything else, use the [HTTPS address](#give-it-an-https-address) of your server.

2. Start it:

   ```sh
   docker compose up -d
   ```

3. Open your `APP_ORIGIN` right away and create your account: the first person to register owns the copy, and sign-ups close behind them. Then follow the Connect page to add your copy to your AI.

Your account, your skills and the session secret are in the `bagaj_bagaj-data` Docker volume. They stay when the container is recreated or updated. `docker compose down -v` deletes them.

### Give it an HTTPS address

- **Claude and ChatGPT on the web, in the desktop app and on the phone** connect from their own servers: they need a public HTTPS address.
- **Claude Code, Codex and Gemini CLI** run on your computer: on that same computer, `http://localhost:8787` is enough.

Bagaj speaks HTTP on port 8787 and leaves HTTPS to a reverse proxy. With [Caddy](https://caddyserver.com/docs/install) on the same machine and a domain that points to it, this `Caddyfile` gets and renews the certificate:

```
bagaj.example.com {
	encode
	reverse_proxy 127.0.0.1:8787
}
```

Put this in `.env`, then run `docker compose up -d`:

```sh
APP_ORIGIN=https://bagaj.example.com
LISTEN=127.0.0.1:8787
TRUST_PROXY=true
```

- `LISTEN` keeps port 8787 closed to the outside, so everyone goes through the proxy.
- `TRUST_PROXY` reads the visitor's address from the last entry of `X-Forwarded-For`, for the sign-in limit. Turn it on only when nobody can reach Bagaj without the proxy: otherwise anyone can fake their address. Without it, all visitors behind the proxy share one limit of 20 attempts a minute.

If you cannot open a port on your network, an HTTPS tunnel to `http://localhost:8787` works too: use its address as `APP_ORIGIN`.

If you change `APP_ORIGIN` later, reconnect your AIs with the new address.

### Back up and restore

Stop Bagaj for a few seconds so the copy is complete:

```sh
docker compose stop
docker compose cp bagaj:/data/. ./bagaj-backup
docker compose start
```

The trailing `/.` copies the contents into the same folder on each run.
If an earlier backup created `bagaj-backup/data/`, keep a copy of both
folders and check which contains the skills you want. To restore the nested
copy, use `./bagaj-backup/data/.` as the source in the restore command below.
For a fresh snapshot without files deleted since the last backup, move the
old backup aside before copying.

The folder holds your skills, your password hash and the session secret: keep it private.

To restore it, on the same machine or a new one with the code and `.env` in place:

```sh
docker compose create
docker compose stop
docker compose cp ./bagaj-backup/. bagaj:/data
docker compose run --rm --user root bagaj chown -R node:node /data
docker compose up -d
```

### Update

Back up first, then:

```sh
git pull
docker compose up -d --build
```

Database changes are applied at start.

## Install on Cloudflare

Bagaj also runs on one Cloudflare Worker with a D1 database, which gives it an HTTPS address. The free Workers plan is enough to start; it stops a database at 500 MB, files of the skills included.

1. Install Node.js 22.12 or later, then get the code:

   ```sh
   git clone https://github.com/Zacaria/bagaj.git && cd bagaj
   npm install
   npx wrangler login
   ```

2. Create the database:

   ```sh
   npx wrangler d1 create bagaj
   ```

   Answer no when it offers to add the database to your configuration: it would edit `wrangler.jsonc`, the file of bagaj.io.

3. Fill in `wrangler.self-host.jsonc`:
   - `name`: your Worker name.
   - `database_id`: the id printed at step 2.
   - `APP_ORIGIN`: the exact address people will open, without a trailing slash. `https://<name>.<your-subdomain>.workers.dev` works as is; for your own domain (a zone on your Cloudflare account), also uncomment `routes`.

4. Set the session secret, then deploy:

   ```sh
   openssl rand -base64 48 | npx wrangler secret put AUTH_SECRET -c wrangler.self-host.jsonc
   npm run deploy:self-host  # build, apply D1 migrations, wrangler deploy
   ```

   The first command offers to create the Worker: answer yes.

Open your `APP_ORIGIN` right away and create your account: the first person to register owns the copy.

`npm run deploy:self-host` turns the self-hosted mode on for both the site (Vite mode `self-host`) and the Worker (`SELF_HOSTED` in `wrangler.self-host.jsonc`). To update, run `git pull`, `npm install`, then this command again.

If you deployed a copy before this mode existed, put the same Worker name, `database_id` and `APP_ORIGIN` in `wrangler.self-host.jsonc` and run `npm run deploy:self-host`: accounts and skills stay, every existing account can still sign in, and nobody new can register.

### Try the Worker locally

With `.dev.vars` from [Develop](#develop):

```sh
npm run build:self-host
npx wrangler d1 migrations apply DB --local -c wrangler.self-host.jsonc
npx wrangler dev -c wrangler.self-host.jsonc --var APP_ORIGIN:http://localhost:8787
```

## Run your copy

### Let someone else register

- **Docker**: add `SIGNUPS_OPEN=true` to `.env` and run `docker compose up -d`.
- **Cloudflare**: set `SIGNUPS_OPEN` to `"true"` in `wrangler.self-host.jsonc` and run `npm run deploy:self-host`.

Anyone who can open the address can then create an account, so set it back to `false` the same way once the person has registered. Each account has its own skills.

### Set a new password

Bagaj sends no email, so there is no « forgot password » link. From the folder you installed from:

```sh
docker compose exec bagaj node dist-server/set-password.js you@example.com   # Docker
npm run set-password:self-host -- you@example.com                            # Cloudflare
```

The command asks for the new password, then changes it in your database. Every browser is signed out; the AIs you connected stay connected. It also gives a password to an account that only used Google.

If you forgot which address you used:

```sh
# Docker
docker compose exec bagaj node -e 'console.log(new (require("node:sqlite").DatabaseSync)("/data/bagaj.db").prepare("SELECT email FROM user").all())'
# Cloudflare
npx wrangler d1 execute DB --remote -c wrangler.self-host.jsonc --command "SELECT email FROM user"
```

### Sign in with Google

`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` enable Google sign-in when both are set. Register `<APP_ORIGIN>/api/auth/callback/google` as a redirect URI with Google.

- **Docker**: add both to `.env` and run `docker compose up -d`.
- **Cloudflare**: `npx wrangler secret put <name> -c wrangler.self-host.jsonc` for each.

### If you modify Bagaj

The footer links to Bagaj's source code. If you modify Bagaj, change that link (`LegalFooter` in `web/src/App.tsx`) to your modified source: the AGPL requires you to offer it to your users.

## Develop

```sh
npm install
printf 'AUTH_SECRET=%s\n' "$(openssl rand -base64 48)" > .dev.vars
npm run db:migrate:local
npm run worker:dev        # http://localhost:8787
npm run dev               # Vite UI on :5173, proxies the API to :8787
npm test && npm run test:sqlite && npm run typecheck
```

## Secrets of bagaj.io

These only serve the plans of bagaj.io; a self-hosted copy does not need them:

- `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` enable the paid Plus plan. Limits are in `worker/plans.ts`.
- `ADMIN_EMAILS`: comma-separated verified addresses (case-insensitive) that see the `/admin` page, where they can add or remove addresses on the Unlimited plan, stored in the D1 `plan_grants` table. A granted address counts only once verified (for example via Google sign-in); these accounts are never offered Plus.

## Deploy from CI

To deploy from CI instead of `wrangler login`, use a Cloudflare token with Workers Scripts Write, D1 Write and Account Settings Read (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`).

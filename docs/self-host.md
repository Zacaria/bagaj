# Self-host and develop Bagaj

Bagaj runs on one Cloudflare Worker with a D1 database. The free Workers plan is enough to start.

## Develop

```sh
npm install
printf 'AUTH_SECRET=%s\n' "$(openssl rand -base64 48)" > .dev.vars
npm run db:migrate:local
npm run worker:dev        # http://localhost:8787
npm run dev               # Vite UI on :5173, proxies the API to :8787
npm test && npm run typecheck
```

## Self-host

1. Install Node.js 22.12 or later, then get the code:

   ```sh
   git clone https://github.com/Zacaria/bagaj.git && cd bagaj
   npm install
   npx wrangler login
   ```

2. Create the database and copy the `database_id` it prints into `wrangler.jsonc` (`d1_databases[0].database_id`):

   ```sh
   npx wrangler d1 create bagaj
   ```

3. Edit `wrangler.jsonc` for your address:
   - `name`: your Worker name.
   - `routes`: your own domain (it must be a zone on your Cloudflare account), or delete the line to serve from `https://<name>.<your-subdomain>.workers.dev`.
   - `vars.APP_ORIGIN`: the exact address people will open, without a trailing slash. Delete `vars.ALT_ORIGINS`.

4. Remove the Cloudflare Web Analytics tag from `index.html` and `vite.config.ts` (it reports to bagaj.io's analytics), or put your own beacon token in both. Remove the Hermes Signals tag (`frictions.havesomecode.io`) from `index.html` too: it reports failures to bagaj.io's publisher.

5. Set the session secret, then deploy:

   ```sh
   openssl rand -base64 48 | npx wrangler secret put AUTH_SECRET
   npm run deploy            # build, apply D1 migrations, wrangler deploy
   ```

Open your `APP_ORIGIN`, create an account, and add `<APP_ORIGIN>/mcp` as a connector in Claude, ChatGPT or Gemini.

## Optional Worker secrets

- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` enable Google sign-in when both are set. Register `<APP_ORIGIN>/api/auth/callback/google` as a redirect URI with Google.
- `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` enable the paid Plus plan. Without them Plus checkout is unavailable; free and granted Unlimited limits are in `worker/plans.ts`.
- `ADMIN_EMAILS`: comma-separated verified addresses (case-insensitive) that see the `/admin` page, where they can add or remove addresses on the Unlimited plan, stored in the D1 `plan_grants` table. A granted address counts only once verified (for example via Google sign-in); these accounts are never offered Plus.

## Deploy from CI

To deploy from CI instead of `wrangler login`, use a Cloudflare token with Workers Scripts Write, D1 Write and Account Settings Read (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`).

# Alavu

Leads, site measurements, quotes, production, installation and payments for interior designers and home-improvement trades.

## What is in this folder

| Path | What it is |
| --- | --- |
| `app/` | The web app. Plain HTML, CSS and JavaScript, no build step. |
| `server/server.js` | The server: sign-in, one shared set of data per company, photos. No packages to install. |
| `Dockerfile` | For hosting the server on any provider that runs containers. |
| `Alavu-single-file.html` | The app in one file. Works offline in one browser, without the server. |
| `data/` | Created by the server. `alavu.db` holds every company's data. **Back this file up.** |

## Run it on your computer

Needs Node.js 22.13 or newer.

```
node server/server.js
```

Open http://localhost:8080, choose "Create my business account", and answer the three questions.

Settings (environment variables): `PORT` (default 8080), `DATA_DIR` (default `./data`).

## Two ways the app runs

- **With the server** (opened from `server.js`): people sign in with mobile number and password. The whole team shares one set of data and sees each other's changes within a few seconds.
- **Without the server** (the single file, or `app/` on plain static hosting): no sign-in. Data stays in that one browser. This is the demo mode.

The app picks the mode by itself: it asks `/api/me`, and if no Alavu server answers it runs in demo mode.

## Put it on the internet

Any host that runs a container with a permanent disk works. The folder is set up for Railway (`railway.json`), whose free trial includes a disk. Render's free plan has no disk, so it would erase all data every time the app sleeps: do not use it for this.

1. Create a service from this folder using the `Dockerfile`.
2. Attach a permanent disk (volume) at `/data`. Without it, every redeploy erases all data.
3. Make sure the site is served over HTTPS. The sign-in cookie is marked secure when the host forwards HTTPS.
4. Open the address the host gives you and create the first business account.

### Free option: Cloudflare (Workers + D1)

`cloudflare/worker.js` is the same API written for Cloudflare, with the database in D1. Settings are in `wrangler.jsonc`.

```
npx wrangler login
npx wrangler d1 create alavu          # only for a new Cloudflare account: put the printed database_id into wrangler.jsonc
npx wrangler d1 migrations apply alavu --remote
npx wrangler deploy
```

Differences from the Node server, all because of the free plan's limits:

- Passwords are hashed with PBKDF2-SHA256 at 20,000 rounds (the plan allows about 10 ms of computing per request). Raise `PW_ITERATIONS` on a paid plan; existing passwords keep working.
- The app checks for teammates' changes every 20 seconds instead of 6, to stay under 100,000 requests a day.
- If a daily limit is reached, saving stops until midnight UTC.

To try it locally: `npx wrangler d1 migrations apply alavu --local` then `npx wrangler dev`.

### Free option: alwaysdata (asks to validate a card)

alwaysdata's free plan (1 GB disk, 256 MB RAM, an `alwaysdata.net` address, personal use) runs Node.js and keeps files, so the app works there unchanged.

1. In the admin, set **Environment > Node.js** to version 24.
2. Upload this folder to `~/alavu` over SSH or SFTP (`app/` and `server/` are enough).
3. **Web > Sites > Add a site**, type **Node.js**, command:
   `TRUST_PROXY=1 DATA_DIR=$HOME/alavu-data node $HOME/alavu/server/server.js`
4. The server reads the `IP` and `PORT` that alwaysdata provides.

## How team sign-in works

- The owner creates the business account (mobile number + password).
- In Setup > Team, the owner adds each person, ticks their roles, and types a password for them.
- Each person signs in with their own mobile number and that password, and sees only the screens for their roles.
- Removing a person ends their sign-in at once.
- A forgotten team password is reset by the owner. There is no reset for a forgotten owner password yet.

## What the server protects

- Passwords are stored hashed (scrypt), never as text. Sessions are random tokens in an HttpOnly cookie, valid 30 days.
- Every request is tied to the signed-in person's company; one company can never read another's data or photos.
- Only an owner can change business settings, rates, vendors and the team. Other roles can change jobs and expenses.
- Sign-in is limited to 10 tries per number in 15 minutes.

## Known limits

- **Two people editing the same job at the same moment:** the last save wins for that job. Different jobs never clash.
- **No internet:** the app warns and keeps changes while the page stays open, then saves when the connection returns. Closing the page while offline loses the unsaved changes.
- **Role checks on jobs are in the app, not the server:** any signed-in team member could technically change any job of their own company.
- **No password reset by SMS or email, no subscription billing, no automatic backups.** Copy `data/alavu.db` regularly.
- **GST rates and HSN codes** in the ready-made trades are placeholders. Have an accountant check them.
- One server process and one SQLite file is comfortable for hundreds of small businesses. Beyond that it needs a bigger database.

## Tests

`node --check` passes on every script. The server was checked with a 39-step script (accounts, team sign-in, permissions, company separation, file safety) and the screens were checked in a browser with two people sharing one company. The Docker image was built and run locally, and data survived a restart. It has not been deployed to a host yet.

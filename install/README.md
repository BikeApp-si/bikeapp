# Installing Bike on your own server

Bike runs as one company at one address on a machine you control. Your data stays on that machine.

**You need:** a Linux server (x86-64 or ARM) with 2 vCPUs, 4 GB of memory (the virus scanner takes about 1.5 GB) and
20 GB of disk; Docker with Compose; and an address for Bike, such as `bike.example.com`, pointing at the server.

## 1. Get Bike

```sh
git clone --branch v2.0.0 https://github.com/BikeApp-si/bikeapp.git
cd bikeapp/install
cp env.example .env
```

## 2. Fill in `.env`

Set `INSTANCE_URL` to Bike's address, and make three long random values for `DB_PASSWORD`, `APP_DB_PASSWORD` and
`SESSION_SECRET` (`openssl rand -hex 32` makes one). Keep `SESSION_SECRET` the same from then on.

- **Email:** set `SMTP_URL` to your mail relay and `EMAIL_FROM` to an address it may send for. Without a relay, admins
  find their sign-in codes in Bike's log (`docker compose logs bike`), and no one else can sign in.
- **AI:** add your company's Anthropic key here (`ANTHROPIC_API_KEY`) or later in Bike, in Settings › AI. Without one,
  building and changing apps from words is off; everything else works.

## 3. Start it

With HTTPS from Caddy beside Bike (ports 80 and 443 open to the internet, and `BIKE_PORT=127.0.0.1:3000`):

```sh
docker compose --profile https up -d --build
```

Behind your own proxy or load balancer, send Bike's address to `BIKE_PORT` and run `docker compose up -d --build`.

The first start builds Bike's image (a few minutes) and downloads the virus list; until the list is in, uploads are
refused. `docker compose ps` shows each part as healthy when it's ready.

## 4. First run: your company and its first admin

```sh
docker compose exec bike node --import tsx scripts/first-run.ts \
  --company "Acme Ltd" --name "Ana Ruiz" --email ana@acme.com --time-zone Asia/Kolkata
```

Ana then opens Bike's address, signs in with the code emailed to her, and sets the company up from Home. Bike holds
one company: first run refuses a second.

## Backups

The database is dumped to `./backups` when Bike starts and then once a day, and 14 days of dumps are kept. Copy that folder off the server.
Uploaded files are in the `files` volume (`docker run --rm -v bike_files:/f -v "$PWD":/b alpine tar czf
/b/files.tgz -C /f .` saves them).

To restore a dump into a fresh install, start it (step 3) but skip first run, then:

```sh
docker compose stop bike
docker compose exec -T postgres pg_restore -U bike -d bike --clean --if-exists < backups/bike-2026-12-08-0200.dump
docker compose start bike
```

## Updating

```sh
git fetch --tags && git checkout v<new version>
docker compose up -d --build
```

Bike brings its tables up to date as it starts; an update only adds tables and columns, so going back to the previous
version (`git checkout v<old version>`, then the same command) leaves your data readable. Take a backup first.

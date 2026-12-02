# TI4 Lab

TI4 lab is a Twilight Imperium 4 drafting and map building tool. It supports multiple draft formats, has browser notifications, discord integration, and many other fun things.

## Prerequisites

### Dependencies

- Node.js
- Sqlite3

### Environment setup

In your shell configuration, add the following

```
export TI4_LAB_DATABASE_PATH="file:///ABSOLUTE_PATH_HERE.sqlite"
```

_NOTE_: The path must be an absolute path.

## Installing / running

Assuming all the prerequisites are met, you can run the following commands to install and run the app:

```shell
npm install --global yarn
yarn install
yarn run dev
```

Open `http://localhost:3000/` in your browser.

## Self-hosting with Docker Compose

From the repository directory, set the public HTTP or HTTPS URL in a local
`.env` file, then run `docker compose up --build -d`.

```dotenv
BASE_URL=https://draft.example.org
HOST_PORT=8080
BIND_ADDRESS=127.0.0.1
```

For local use, the defaults are `http://localhost:8080` and port `8080`.
For HTTPS, route the dedicated hostname through your reverse proxy to
`127.0.0.1:8080`. Preserve the public Host header and allow WebSocket upgrades
on `/socket.io/`. Use the same port in `HOST_PORT` and the proxy upstream.

To share a hostname with another site, set `BASE_URL=https://example.org/ti4`
and rebuild the image. Forward only `/ti4/` to the app with its prefix intact.
Redirect `/ti4` to `/ti4/` and allow WebSocket upgrades at `/ti4/socket.io/`.
Set `ADMIN_PASSWORD` in `.env` before exposing the app publicly.

Compose mounts the named `sqlite` volume at `/data`. The app creates and
migrates `/data/sqlite.db` on startup, and container rebuilds reuse the volume.
Back up the volume before changing the deployment or removing volumes.
The Compose defaults serve generated PNGs directly and run without the Discord
bot or Cloudflare R2. Enable an integration by setting its `*_DISABLED` flag
to `false` and supplying its credentials in `.env`.

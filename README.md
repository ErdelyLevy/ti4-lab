# TI4 Lab

TI4 lab is a Twilight Imperium 4 drafting and map building tool. It supports multiple draft formats, has browser notifications, discord integration, and many other fun things.

## What this fork adds

This fork is based on [heisenbugged/ti4-lab at `2d71949`](https://github.com/heisenbugged/ti4-lab/commit/2d71949514df7a52454219394a71b75c589c7237). See the [full code comparison](https://github.com/ErdelyLevy/ti4-lab/compare/2d71949514df7a52454219394a71b75c589c7237...feature/large-drafts-6p).

### Large drafts for six players

The fork adds three options to **Draft style** for six players. Each map has 61 hexes, with four rings around Mecatol Rex and six home systems in the outer ring. The table shows how each slice draft allocates the other 54 systems.

| Draft style | Format ID | Systems per slice | Shared systems | Layout |
| --- | --- | ---: | ---: | --- |
| Milty Large | `milty6plarge` | 9 | 0 | Six blue and three red systems per slice |
| Milty EQ Large | `miltyeq6plarge` | 7 | 12 | Symmetric slices with two neutral positions between each pair of neighboring players, one in ring 2 and one in ring 4 |
| Nucleus Large | `heisen6plarge` | 6 | 18 | Shared inner two rings, with separate picks for seating and speaker order |

- **Slice settings.** Each format has its own generation defaults for resources, influence, and total slice value.
- **Texas Style.** All three Large formats support online Texas drafts. Each player gets six blue and three red systems and places them across all four rings. The selected tile sets must supply at least 36 distinct blue systems and 18 distinct red systems.
- **Map tools.** The 61-hex layout works in the map generator and can seed any of the three Large drafts. The map tools support importing and exporting Async TI4 and TTPG map strings.

### Large drafts for five players

The same three styles are available with five players. Ten fixed hyperlane tiles replace the sixth home and its slice. The remaining 45 systems are divided into five nine-system slices in Milty Large, five seven-system slices and ten shared systems in Milty EQ Large, or five six-system slices and a 15-system nucleus in Nucleus Large. The hyperlanes preserve the usual four-step distance between neighboring homes. Texas Style places all 45 systems.

To build the map with physical tiles, use eight hyperlane tiles from Prophecy of Kings and tiles 123A and 124A from Thunder’s Edge. The map generator lists the template as **Large 5p**.

### Self-hosting

The fork adds Docker Compose with persistent SQLite storage and a configurable `BASE_URL`. Deploy on a dedicated hostname or under a path such as `/ti4`. See [Self-hosting with Docker Compose](#self-hosting-with-docker-compose) for setup.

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

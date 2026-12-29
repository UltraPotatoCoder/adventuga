# Adventuga

Plan, store and share motorcycle adventures. Runs on your own machine.

What works today: accounts, importing GPX files, a map with terrain shading, distance, climb and
elevation profile, notes, and exporting GPX again. The track editor, trips, PDF export, garage and
journal come next.

## Install on Linux

You need Git and [Docker with the Compose plugin](https://docs.docker.com/engine/install/ubuntu/).

```sh
git clone https://github.com/UltraPotatoCoder/adventuga.git
cd adventuga
./setup.sh
docker compose up -d --build
```

Open `http://localhost:8080` on that machine, or `http://<its address>:8080` from another device on
your network. The app starts again by itself after a reboot, as long as Docker does
(`sudo systemctl enable docker`).

Do not open port 8080 to the internet. Without HTTPS, passwords would travel unprotected.

## Update

```sh
git pull
docker compose up -d --build
```

## Your data

Everything is in the `adventuga_db` Docker volume. `docker compose down` keeps it;
`docker compose down -v` deletes it. To save a copy:

```sh
docker compose exec -T db pg_dump -U adventuga -Fc adventuga > adventuga.dump
```

## Settings

They are in `.env`, which `setup.sh` creates. Run `docker compose up -d` after a change.

## Development

Needs Node.js 22.18 or newer and a PostgreSQL server.

```sh
npm install
DATABASE_URL=postgres://… npm run dev:server   # the API, on port 8080
npm run dev:web                                # the website, with live reload
npm run typecheck
TEST_DATABASE_URL=postgres://… npm test
```

| Folder | Contents |
| --- | --- |
| `server` | Fastify API, database migrations, GPX reading and writing |
| `shared` | Types and track calculations used by both sides |
| `web` | React website with MapLibre |

## Map data

Maps by [OpenFreeMap](https://openfreemap.org), © OpenMapTiles, data from
[OpenStreetMap](https://www.openstreetmap.org/copyright). Terrain from
[Terrain Tiles](https://registry.opendata.aws/terrain-tiles) with these
[credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).

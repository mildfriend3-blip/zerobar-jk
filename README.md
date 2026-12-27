# ZeroBar J&K — Offline-First Jammu Navigation, Transit & Emergency PWA

**ZeroBar J&K** is an offline-first, mobile-first Progressive Web App (PWA) for Jammu & surrounding areas (Jammu City, Jammu Tawi Station, Satwari Airport, Bari Brahmana, Vijaypur, Samba, CU Jammu, Nagrota, Jagti, and Katra).

Once a traveler downloads the Jammu Offline Pack on Wi-Fi, the application operates without mobile data, Wi-Fi, or an active SIM card—using local **PMTiles** vector maps stored in **OPFS / IndexedDB**, a **Web Worker A\*** road routing engine, **MapLibre GL JS**, **Dexie.js** offline database, **GNSS geolocation**, **Web Speech API**, and local **Emergency QR** generation.

---

## Architecture

- **Frontend (`/client`):** React + TypeScript + Vite + Tailwind CSS + `lucide-react` + `maplibre-gl` + `pmtiles` + `dexie` + OPFS + `vite-plugin-pwa` (Workbox) + `qrcode.react` + Web Speech API.
- **Backend (`/server`):** Node.js + Express + TypeScript + PostgreSQL/PostGIS (`pg` with `ST_DWithin`, `ST_Distance`, `ST_Intersects`, `ST_AsMVT`) + Martin Vector Tile Server proxy + Zod validation.
- **Database (`/database`):** PostgreSQL + PostGIS migrations (`001_init_postgis.sql`), MVT tile SQL functions (`001_mvt_functions.sql`), and OSM-to-PostGIS importer (`osm_to_postgis.ts`).
- **GIS Pipeline (`/scripts`, `/maps`):**
  - `scripts/ingest-osm.ts`: Queries OpenStreetMap Overpass API for Jammu POIs, hospitals, transit stops, roads, waterways, and railways.
  - `scripts/validate-pois.ts`: Validates Jammu bounding coordinates, OSM IDs, source URLs, and categories.
  - `scripts/build-offline-map.ts`: Slices GeoJSON into gzipped MVT vector tiles (`geojson-vt` + `vt-pbf`) and writes spec-compliant **PMTiles v3** archives.
  - `scripts/build-routing-graph.ts`: Builds the preprocessed directed OSM road graph respecting `oneway`, pedestrian/vehicle access, road classes, and speeds.
  - `scripts/package-offline-data.ts`: Computes real byte sizes and SHA-256 checksums for all selectable regions.

---

## Commands

### 1. Install Dependencies
```bash
npm run install:all
```

### 2. Run PostgreSQL + PostGIS + Martin (Docker Compose)
```bash
docker compose up -d
npm run db:migrate
npm run db:seed
```
> Note: If PostgreSQL/PostGIS is not running in a local workstation environment, the Express server logs a warning and falls back to the validated OpenStreetMap JSON extracts in `/maps/osm/` (without using SQLite).

### 3. Regenerate Real OpenStreetMap Data, PMTiles & Routing Graph
```bash
npm run prepare:gis
```

### 4. Development / Production Preview
```bash
npm run dev
# or build & preview production PWA + API:
npm run build
npm run preview
```

### 5. Run Tests
```bash
npm test
```

---

## Data Attribution & Privacy

- **Geographical & POI Data:** © OpenStreetMap contributors, available under the Open Database License (**ODbL**). Every record stores its `source`, `source_url`, and `verification_status` (`officially_verified`, `osm_sourced`, `community_reported`, `unverified`).
- **Estimated Fares & Helplines:** Transit fares are explicitly labeled **Estimated Fair Fare** and are not guaranteed official tariffs. Emergency dialing (e.g., `112`) without a SIM depends on device hardware and cellular tower support.
- **Privacy:** User GNSS location history is disabled by default, and Personal Emergency QR profiles are stored strictly locally in IndexedDB (with a one-tap Delete Profile action) and never transmitted to any server.

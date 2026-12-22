# Whiskeyjack
Ski day planner for Whistler Blackcomb. Static site in `site/`, served by Render from this branch.

- `site/engine.js`: route choices, legs, times, and the plan link format
- `site/app.js`: map, planner, publish dialog, ski mode
- `site/data.json`, `site/map.webp`: generated from OpenStreetMap lifts and runs (ODbL) and AWS Terrain Tiles by the scripts in `build/`

- `api/app.py`: plan codes (Postgres), crews (memory only, never written to disk) and live lift status (read from the resort status page, at most once every 2 minutes). Deployed by `render.yaml`

Optional: set `GITHUB_TOKEN` and `DATA_REPO` (owner/name) on the API service to mirror plans to a repo.
Render's free Postgres expires after 30 days, so do this to keep codes for the whole season.
The API pings itself every 10 minutes in ski hours; `.github/workflows/wake-whiskeyjack.yml` on `main` wakes it each morning. See `/health` for the last ping.
Changing `data.json` edge order breaks saved plans: bump `v` if you do.
Not affiliated with Whistler Blackcomb or Vail Resorts.

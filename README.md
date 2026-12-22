# Whiskeyjack
Ski day planner for Whistler Blackcomb. Static site in `site/`, served by Render from this branch.

- `site/engine.js`: route choices, legs, times, and the plan link format
- `site/app.js`: map, planner, publish dialog, ski mode
- `site/data.json`, `site/map.webp`: generated from OpenStreetMap lifts and runs (ODbL) and AWS Terrain Tiles by the scripts in `build/`

Published plans live entirely in their link, so there is no database. Changing `data.json` edge order breaks old links: bump `v` if you do.
Not affiliated with Whistler Blackcomb or Vail Resorts.

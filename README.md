# DinoWorld

A 3D dinosaur world simulator. Real satellite maps, real building extrusions,
70 species placed at their real fossil sites, day/night cycle, and synthesised
sounds. Built with Mapbox GL JS + Three.js + React.

## Quick start
```bash
npm install
# Add your Mapbox token to .env (free at https://account.mapbox.com)
cp .env.example .env
npm run dev
```

## Add real dinosaur models
1. Download the Quaternius Ultimate Dino pack (CC0):
   https://quaternius.com/packs/ultimatedino.html
2. Drop .glb files into public/models/
3. Uncomment lines in src/data/modelMap.ts
4. Reload — models auto-scale to real-world size

## Deploy to Vercel
```bash
npm install -g vercel
vercel
# Set VITE_MAPBOX_TOKEN as an environment variable in Vercel dashboard
```

## Tech stack
- Mapbox GL JS — satellite tiles, 3D buildings, globe projection
- Three.js — 3D dinosaur models, custom layer, day/night lighting
- React + Vite + TypeScript
- 70 species across 7 regions with real paleontological data

## Regions
Australia · North America · Mongolia/Asia · South America ·
Africa · Europe · India

## Phase roadmap
- ✅ Phase 1: World foundation
- ✅ Phase 2: Species database + spawn engine
- ✅ Phase 3: Day/night + globe view
- ✅ Phase 4: Beacons + labels + Find Dino
- ✅ Phase 5: Sounds + model pipeline + polish
- ✅ Phase 6: Real models + mobile + deploy

## Progressive Web App
DinoWorld ships a web manifest and a minimal service worker, so it can be
installed to a phone home screen / desktop. Icons live in `public/`
(regenerate with `node scripts/generate-icons.mjs`).

## Mobile
On touch devices / narrow screens a bottom action bar (Find / Globe / Info /
Time) appears, the info panel becomes a swipe-to-dismiss bottom sheet, and the
active-dino count plus per-frame work are reduced for performance.

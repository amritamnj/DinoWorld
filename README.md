# 🦖 DinoWorld

**The street outside your window used to shake.**
A 25-metre animal walked where the bus stop is now — and we paved over it and forgot.

Every city on Earth sits on an older one. Long before the harbour bridges and the flat whites, Sydney belonged to *Australotitan* — a creature so heavy the ground moved when it did. London had *Megalosaurus*. Montana had *T-Rex*. We didn't just lose them; we poured car parks over them. DinoWorld digs them back up. Not in a museum, not behind glass — walking down your actual street, at actual scale, on the actual map, in the world they actually lived in.

![DinoWorld — Australotitan walking past Sydney Harbour Bridge](./docs/hero.png)

*Australotitan cooperensis, ~25 m long, back where it belongs — Sydney Harbour, present day.*

## What you can do

Stand next to an Australotitan in Sydney and watch it out-height the building beside it. Catch a pack of Velociraptors sprinting across the Gobi at 3am under a real star field — the day/night cycle runs whether you're watching or not. Tap any dinosaur and read what made it genuinely *weird*: not a textbook paragraph, four sharp facts about an animal that really existed. Pull back to the globe and see which species ruled which continent. Then press a button and hear what a 67,000 kg animal might have sounded like — synthesised straight from its body mass, because nobody alive has ever heard one and we're not going to pretend otherwise.

## The science

We didn't scatter these animals for vibes. Every species spawns where paleontologists actually pulled its bones out of the ground — real fossil formations, real coordinates, which we sorted into region polygons around the places the digs keep happening. The Australian roster comes straight from the Queensland sites that sparked this whole idea: *Australotitan*, *Muttaburrasaurus*, *Australovenator*, *Diamantinasaurus* and the rest of the Winton fauna. If a dinosaur turns up in Sydney, it's because Australia is where it lived and died.

## Tech

```
Mapbox GL JS — real satellite world, real building heights, real terrain
Three.js — 3D models as a Mapbox CustomLayerInterface (the hard way, the right way)
70 species — real measurements, real fossil sites, 4 facts each
Day/night cycle — 24 real minutes = 1 Cretaceous day
Synthesised sounds — frequency scaled to body mass
React + Vite + TypeScript — zero backend, pure static, deploys in 44 seconds
```

## Run it locally

```bash
git clone https://github.com/amritamnj/DinoWorld.git
cd DinoWorld
npm install
cp .env.example .env
# Add your free Mapbox token: https://account.mapbox.com
npm run dev
```

## Adding real models

Drop a `.glb` into `public/models/` and add one line to `src/data/modelMap.ts` — the loader scales it to the species' real height for you. The CC0 [Quaternius Ultimate Dino pack](https://quaternius.com/packs/ultimatedino.html) and [Poly Pizza](https://poly.pizza) are the easiest starting points; full instructions live in [public/models/README.md](./public/models/README.md).

## The regions

> From the red dust of outback Queensland to the Gobi Desert, from the Scottish Lowlands to the Narmada Valley — 7 regions, 70 species, all placed where their bones were actually found.

## Roadmap

- [ ] **Prehistoric terrain mode** — swap the modern satellite skin for Cretaceous landscape textures
- [ ] **More species** — there are 1,000+ named dinosaurs and we have 70, so, some homework remains
- [ ] **Multiplayer** — watch other explorers move across the map in real time
- [ ] **AR mode** — point your phone down the street and meet them through the camera
- [ ] **Real acoustic references** — sample living relatives (birds, crocodilians) instead of pure synthesis

---

The world is far older than we act like it is. Go stand next to the proof. 🦴

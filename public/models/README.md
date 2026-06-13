# DinoWorld Models

Drop .glb files here. Then uncomment the matching line in src/data/modelMap.ts.

## Recommended: Quaternius "Ultimate Animated Dinosaurs" (CC0, rigged)

This pack is free, public-domain, low-poly, and already animated with clips
named Walk / Run / Idle / Attack / Death — which DinoWorld matches and
crossfades automatically.

1. Go to https://quaternius.com/packs/ultimatedino.html
2. Click "Download" (it's free / pay-what-you-want — you can enter 0).
3. Unzip the download. Inside, find the **glTF** (or **GLB**) versions of each
   dinosaur (e.g. `Trex.glb`, `Triceratops.glb`, `Raptor.glb`). If the pack
   ships `.gltf` + `.bin` + textures, either export a single `.glb` from Blender
   or keep the `.gltf` and point modelMap.ts at that filename.
4. Copy the files into this folder (`public/models/`), keeping the Quaternius
   filenames.
5. Open `src/data/modelMap.ts` and uncomment the matching lines, e.g.:
   ```ts
   'tyrannosaurus-rex':         'Trex.glb',
   'triceratops-horridus':      'Triceratops.glb',
   'velociraptor-mongoliensis': 'Raptor.glb',
   ```
6. Reload. Models auto-scale to each species' real height; walking dinos play
   the walk clip and idle/grazing dinos crossfade to the idle clip.

The ten species pre-mapped in modelMap.ts (T-rex, Triceratops, Velociraptor,
Brachiosaurus, Stegosaurus, Ankylosaurus, Parasaurolophus, Diplodocus,
Gallimimus, Spinosaurus) all exist in the Quaternius pack.

## Other free sources

### Poly Pizza (easiest, direct .glb download)
1. Go to https://poly.pizza
2. Search "dinosaur"
3. Click any result → Download → GLB
4. Rename to match the species id (e.g. tyrannosaurus-rex.glb)
5. Drop here, add to modelMap.ts

### Sketchfab
1. Go to https://sketchfab.com/search?q=dinosaur&licenses=cc-by&downloadable=true
2. Filter: Downloadable + Creative Commons
3. Download → glTF → extract the .glb or rename .gltf/.bin to .glb
4. Drop here, add to modelMap.ts

### Smithsonian 3D (real fossil scans, CC0)
1. Go to https://3d.si.edu/
2. Search e.g. "Triceratops"
3. Download → OBJ or GLB where available
4. Drop here, add to modelMap.ts

## Current model map
See src/data/modelMap.ts — uncomment a line to activate.

## Scale note
ModelLoader automatically scales any model so its bounding-box height
matches the species' real heightM. You don't need to pre-scale models.

## Robustness
ModelLoader falls back to the diet-coloured placeholder box (and logs the
reason to the console) if a model: is missing, fails to load, is empty
(zero vertices), or takes longer than 8 seconds. So a bad drop-in never
breaks the app — you'll just see the placeholder and a
`[DinoWorld] Using placeholder for <id>: <reason>` warning.

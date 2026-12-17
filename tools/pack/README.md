# Rebuilding the v3 assets

Normal development and Pages builds use the packed files in `public/` directly.
The separate packer only runs when replacing art or audio. Use Node 22 or newer.

The packer reads original assets from the ignored `resources/masters/` directory.
On a fresh clone, restore the v3 sources once from the last uncompressed revision.
Skip this step if you have working masters.

```powershell
New-Item -ItemType Directory -Path resources/masters
git archive --format=tar --output=resources/masters.tar a232e64:public
tar -xf resources/masters.tar -C resources/masters
```

From the project root, install the offline tools and generate the runtime files.

```sh
npm --prefix tools/pack ci
npm --prefix tools/pack run pack
npm run build
```

To update a subset, pass job names, e.g. `npm --prefix tools/pack run pack -- textures sprites`.

* `textures` keeps the 1K resolution and 4:4:4 channels. The packed material map stores ambient occlusion in red and roughness in green.
* `interiors` generates the two room material sheets procedurally. Each room uses one 512 × 768 cell, with 16 pixels of wrapped padding around both its floor and wall. The relief sheet stores normal slopes in red and green and roughness in blue.
* `grain` generates the eight material detail tiles used by decks, walls and props. The tile order matches `src/render/grain.ts` and the per-face material assignments in `tools/build_aftermath.py`.
* `props` packs the separate Aftermath GLB and validates the decoded assemblies. Generate this master with `blender --background --factory-startup --python-exit-code 1 --python tools/build_aftermath.py` before a full pack. See the [room guide](../../docs/v3.5-aftermath.md#rebuilding-the-sets).
* `sprites` builds the sheet from `src/render/atlas.json` and copies the standalone smoke images.
* `music` reads `main_menu.mp3`, `main_battle_theme.mp3` and `boss_fight.mp3` in `resources/masters/audio/`. Supply these separately from the older archive. Run `npm --prefix tools/pack run pack -- music` to encode the full stereo tracks as Ogg Opus at 48 kHz.
* `audio` encodes the ambience loop and bundles individual Ogg effects into `effects.bin`. The first line is a UTF-8 JSON object mapping the original clip IDs to byte lengths in payload order. Keep the IDs in sync with `src/core/sfx.ts`.
* `models` packs the four Blender GLBs with Draco and decodes each result to check the node names, material assignments, attribute sets and triangle counts. The renderer loads its decoder from the local Three.js dependency. Run `blender --background --python tools/build_grafted.py` before packing models to rebuild the bestiary and the current three crew suits from source. The archived model has the older crew.

Keep source masters for new assets alongside the original art files outside the deployment. Repack from those sources to avoid repeated lossy conversion.

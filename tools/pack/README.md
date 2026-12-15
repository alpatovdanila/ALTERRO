# Rebuilding the v1 assets

Normal development and Pages builds use the packed files in `public/` directly.
The separate packer only runs when replacing art or audio. Use Node 22 or newer.

The packer reads original assets from the ignored `resources/masters/` directory.
On a fresh clone, restore the v1 sources once from the last uncompressed revision.
Skip this step if you have working masters.

```powershell
New-Item -ItemType Directory -Path resources/masters
git archive --format=tar --output=resources/masters.tar 66c0abf:public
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
* `sprites` builds the sheet from `src/render/atlas.json` and copies the standalone smoke images.
* `audio` encodes full-length stereo Opus loops and bundles individual Ogg effects into `effects.bin`. The first line is a UTF-8 JSON object mapping the original clip IDs to byte lengths in payload order. Keep the IDs in sync with `src/core/sfx.ts`.

Keep source masters for new assets alongside the original art files outside the deployment. Repack from those sources to avoid repeated lossy conversion.

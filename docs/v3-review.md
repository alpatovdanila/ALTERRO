# Alterro v3 · design and performance review

The game still follows the 15-room descent. Pick a relic and a firing style, survive overlapping waves, harvest experience, take an upgrade and leave through the north door. The reactor, bridge and fire control lead to the two-phase Foreman. The Russian interface, two selectable relics, seven locked relics, 14 upgrades and one resurrection per run carry over from the project.

## How to run

Use `npm ci`, then `npm run dev`. Use `npm run build` and `npm run preview` to try the shipping bundle. F3 shows CPU, GPU and simulation timings. F4 opens ambient occlusion controls. The developer build also provides the full-charge checkbox and the browser automation hook.

Move with WASD, arrows or the left stick. Twin Barrel needs a stationary stance. Run and Gun and active Overload permit moving fire. Use Space, A or RT to trigger the relic, Esc or Start to pause, and 1–3 to select an upgrade.

## Reviewing the art

Run `npm run review:art` to capture a seeded Hard run. Open `shots/v3-review/index.html` to switch between the combat camera and an overhead view at the same tick. The arrow keys change rooms. Space switches the camera. The gallery skips between rooms and protects the marine from damage to inspect each set. It uses the live renderer and waits for the warmup to finish.

Run `npm run review:compare` with the local history available to capture 40 pairs. The script exports `main` at `3c43ab4` as v1 in a temporary directory, then captures the current v3 checkout. It never switches branches. It uses Normal difficulty and matches the seed, simulation tick and player position where the layout permits.

- `shots/comparison/` contains the 80 original PNGs, including `menu_v1.png`, `menu_v3.png`, `lvl1_v1.png` and `lvl1_v3.png`.
- `shots/comparison/side_by_side/` places v1 on the left of each pair. The files are 3840 × 1080 for gameplay and 2160 × 1080 for overhead plans.
- `shots/v1-v3/index.html` offers a split view and a slider. It also opens offline.

## What changed in each room

Two reviewers inspected the initial layouts and their revisions. Both then reviewed a fresh pair of captures from each of the 15 rooms after the lighting and material changes. They independently flagged the overlap between a barrel and loose plants in hydroponics. The plants now reserve their footprints, and the automated room sweep checks those footprints. Other revisions concentrated rust around traffic lanes and spills, varied the pressure of steam leaks, and made light from the reactor and foundry follow their moving surfaces.

| Hall | What happened and what changed |
| --- | --- |
| 01 · Crash site | A stranded rover and its tracks lead to the crew and a burning engine. Fire bends the air above the debris. |
| 02 · Debris field | A rolled rover, a buried turbine and separated wreck sections interrupt the route through the rocks. |
| 03 · Breach | Port-side plating folded inward. Sparking cables follow the torn ribs. Sheared mounts and rubble anchor the wall plates. |
| 04 · Cargo | Drifting stacks left scuffs and spilled canisters. A few crates retain their straps. |
| 05 · Damaged hold | The gantry fell across a storage bank. Smoke and a faulty warning light mark the operator's position. |
| 06 · Quarters | Overturned desks, loose papers and interrupted workstations tell the story around the bunks. The approach and overhead lights leave the marine in view. |
| 07 · Mess | A torn bench and overturned dining table break the seating pattern. Continuous collision spans follow the displaced furniture. |
| 08 · Hydroponics | Ruptured trays spill fluid and plants onto the deck. Intact trays retain live specimens. |
| 09 · Engines | Pistons cycle around an abandoned terminal. A reinforced foot braces the canted flywheel while the spokes turn. |
| 10 · Deep engines | One bank has seized. Its warning lights, broken rods and displaced operator distinguish it from the working room. |
| 11 · Cooling | Three damaged coolant runs leave different spills. Openings, valves and steam point to the route. |
| 12 · Reactor | A severed copper bus ends at a fallen pylon. Vents in the condenser crown bleed steam. Props and spawn locations avoid the raised conduits. |
| 13 · Bridge | The plot table still projects a rover, console displays scan and a chair lies on its side. |
| 14 · Fire control | Two damaged racks can detonate. Their collision shapes and geometry return on a retry. |
| 15 · Foundry | Slag flows past hot crucibles and a bolted turntable. The moving crane stays clear of the charge lane. The boss projects its charge and slam range onto the floor. |

The art check covers representative seeded views. Automatic checks cover the player route, loose props, spawn clearance and reserved scenery. They cannot rule out every possible mesh contact during movement and destruction.

## Materials and light

Four sets of [CC0 surface scans from Poly Haven](https://polyhaven.com/license) are stored in `public/pbr/recovery`. The loader reads albedo in sRGB and reads normals, occlusion and roughness as data. The game makes no requests to the asset provider at runtime.

| Source | In-game use |
| --- | --- |
| [Brown Mud 03](https://polyhaven.com/a/brown_mud_03) | Rutted terrain, including the ground beyond both crash sites |
| [Metal Plate 02](https://polyhaven.com/a/metal_plate_02) | Scratched steel and reflection variation on the interior decks |
| [Concrete Floor 02](https://polyhaven.com/a/concrete_floor_02) | Fine debris, dirt pockets, scuffed paint and wet marks |
| [Rusty Metal 04](https://polyhaven.com/a/rusty_metal_04) | Oxidation, abrasion and pitting on armor, machinery and cover |

Each room has a key direction, reflected light intensity and local light placements. A single projected atlas carries the shadows of overhead structures onto moving actors and scenery. The final pass keeps the image in focus with subdued saturation, localized glow and distortion just above hot surfaces. Steam, flame and soot use animated noise, depth-tested against the environment. Danger markings retain their simulation-driven boundaries and timing.

The follow camera keeps a short lead down the room and catches up quickly on reversals. It eases off near the hull. The field of view, camera angle and relic pullback are unchanged. The running marine keeps his movement heading through auto-fire. Drawing a fractional frame leaves the simulation pose intact.

Three instanced draws handle persistent flame, vapor and heat refraction. The last samples the opaque scene already available before the effects pass. Its motion is attached to each outlet and uses the same interpolated clock as the flame. It cannot warp the HUD or an attack marker. Burning oil uses the flame batch. The Breach, Damaged Hold, Deep Engines and Bridge have less overhead light, with individual power dips on the work lights. The Orbital Strike scan uses a circular band with a soft falloff inside both edges.

Detached joints switch to the underlying painted skin and dark lenses so a final hit flash or a charged attack cannot light the debris. A room reset restores the original materials and eye lights on each rig.

## Balance

Normal retains the original pace. Medical pickups restore 15 HP on Normal, 10 on Hard and 6 on Nightmare. The same difficulty multiplier applies to life steal. Armor upgrades and the single resurrection still refill health.

On Hard an opening Bombardier can appear in rooms 2, 4, 5, 8, 10, 11, 12 and 14. Nightmare adds rooms 3, 7, 9 and 13. The nest takes one ranged slot. Its marker locks a predicted point and the dashed line leads back to the attacker. A hit over a quarter of its maximum health interrupts the windup. Killing the nest stops its current attack and all future strikes for that room. Reinforcements do not replace it. The player can also draw a strike onto nearby enemies.

The warning lasts 1.38 seconds on Hard and 1.10 seconds on Nightmare. Attacks are at least 5.7 and 3.85 seconds apart respectively. Two ordinary hits are lethal at starting health on Nightmare. A checkpoint restores the entry build, health, charge, random rolls and card sequence. A spent resurrection remains spent. These checkpoints live only in the current run.

All 60 measured Overload campaigns used seeds 41–45 with both firing styles, the ordinary resurrection and no room retries. There were 495 room attempts and no timeouts. The expert policy reads internal positions and future movement to dodge. The slower reactive policy uses less information. These measurements compare difficulty curves. Human success rates remain unmeasured.

| Difficulty | Reactive mean room reached | Expert runs completed | Run and Gun wins | Twin Barrel wins |
| --- | ---: | ---: | ---: | ---: |
| Normal | 6.9 | 10/10 | 5/5 | 5/5 |
| Hard | 2.0 | 9/10 | 5/5 | 4/5 |
| Nightmare | 1.0 | 5/10 | 1/5 | 4/5 |

## Rendering and physics

The loader requests the four GLBs together. It builds 21 reusable room plans, submits real shadow, opaque, AO, effects, bloom and output passes, uploads the particle atlas, and exercises the physics solver before showing the menu. Rooms 1–5 and 11 have two fixed scenery arrangements each. A seeded run still chooses loose breakables, waves, drops and cards. The 21 painted floor masks stay resident alongside their geometry. This uses about 169 MiB of additional GPU memory for RGBA8 and mipmaps compared with one mask and avoids a canvas repaint and texture upload on room entry.

The renderer batches repeated fittings and reuses geometry, materials, lights, enemy rigs, projectiles, pickups, danger markers, discharges and particles. Detached limbs return to their original joints when the room clears. Loose parts use a separate rigid-body simulation capped at 68 bodies. Gameplay runs at 60 ticks per second and the renderer interpolates camera and object motion between ticks. Heavy hits keep the controls responsive throughout the animation.

## Verification

Run the following from the repository root with Chrome installed. Set `CHROME_PATH` to use another Chromium executable. Tests disable the AudioContext and use a local Vite server.

```powershell
npm test
npm run test:effects
npm run test:balance -- --bots reactive,expert --trait runandgun,twinbarrel --difficulty normal,hard,nightmare --seed 41 --runs 5 --limit 120
npm run test:balance -- --bots expert --trait runandgun,twinbarrel --relic deadhand --difficulty normal,hard,nightmare --seed 41 --runs 2 --retries 2 --limit 120
npm run test:performance
```

The scripted campaign checks camera framing at four aspect ratios, running and firing, Bombardier ownership and interrupts, detached materials, medical pickups, cover restoration, all nine relic implementations, 70 path checks, upgrades, both boss phases, victory and replay. The separate effects test compares the rendered fire, heat refraction and vapor at fixed time across an 80 × 48 pixel pan and measures the orbital glow at 32 angles.

The balance harness uses simulated input and earned upgrades. It checks the victory state after the boss dies. An additional 12 Orbital Strike campaigns with up to two retries per Nightmare room completed 176 attempts, including eight retries, without a timeout. Both traits cleared Nightmare with Orbital Strike and retries enabled. The five successful no-retry Nightmare runs with Overload took 6, 6, 7, 10 and 22 hits across 15 rooms.

### Frame pacing

Each profile loads all 15 rooms on Hard, detonates available barrels, activates the relic in rooms 4, 11 and 15 and accepts upgrades. The test samples a short fight in each room. It times direct room loads and protects the marine from damage. The default performance command uses Overload for 3.4 seconds per room. Use these commands in a new PowerShell session to reproduce the second profile.

```powershell
$env:BENCH_WIDTH = '2560'
$env:BENCH_HEIGHT = '1440'
$env:MS_PER_ROOM = '5400'
$env:RELIC = 'deadhand'
npm run test:performance
```

Measured on December 15, 2026 in headless Chrome with an NVIDIA GeForce RTX 5070 Ti using ANGLE and Direct3D 11. Startup runs from navigation until the menu becomes available. The frame columns show browser animation frame intervals. They include scheduling and display timing, so they do not measure raw GPU draw time. Results depend on the machine, drivers and browser.

| Viewport and relic | Startup | Frames | Median | 99th percentile | Longest | Frames over 33.4 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1600 × 900 · Overload | 8.152 s | 8,167 | 6.3 ms | 6.4 ms | 12.5 ms | 0 |
| 2560 × 1440 · Orbital Strike | 7.703 s | 12,965 | 6.3 ms | 6.4 ms | 12.5 ms | 0 |

Both profiles recorded 136 WebGL shader compilation calls by the end of startup, zero further compilations and zero further model, texture or font requests. At the end of every room, Three.js reported 686 geometries and 94 textures in use. The test fails if the game stops simulating, skips all relic activations, compiles new shaders or loads more visual assets.

The earlier build repainted and uploaded a 1152 × 1440 floor canvas when entering a room. Both profiles now switch to a preloaded mask for the selected layout. Orbital Strike uses a shared scan band, corner brackets and preloaded target reticles. The slowest frame interval measured in the cargo hold during the 1440p profile was 6.6 ms.

### Rebuilding the models

The four runtime GLBs are checked in. Blender is only needed to change them. The generators share `tools/atelier.py` and were exercised in Blender 5.2. Run each in a fresh background process. The scripts clear the Blender scene before building the asset.

```powershell
foreach ($asset in 'forge', 'marine', 'grafted', 'salvage') {
    blender --background --factory-startup --python-exit-code 1 --python "tools/build_$asset.py"
    if ($LASTEXITCODE -ne 0) { throw "Failed to build $asset" }
}
```

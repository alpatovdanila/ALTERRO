# Alterro v3 · design and performance review

The game still follows the 15-room descent. Pick a relic and a firing style, survive overlapping waves, harvest experience, take an upgrade and leave through the north door. The reactor, bridge and fire control lead to the two-phase Foreman. The Russian interface, two selectable relics, seven locked relics, 14 upgrades and one resurrection per run carry over from the project.

## How to run

Use `npm ci`, then `npm run dev`. Use `npm run build` and `npm run preview` to try the shipping bundle. F3 shows CPU, GPU and simulation timings. F4 opens ambient occlusion controls. The developer build also provides the full-charge checkbox and the browser automation hook.

Move with WASD, arrows or the left stick. Twin Barrel needs a stationary stance. Run and Gun and active Overload permit moving fire. Use Space, A or RT to trigger the relic, Esc or Start to pause, and 1–3 to select an upgrade.

## What changed in each room

Two independent art reviews covered each room from overhead and from the player camera. A second pass checked the changes. The selected visuals and responses are listed below.

| Hall | What happened and what changed |
| --- | --- |
| 01 · Crash site | A stranded rover and its tracks lead to the crew and a burning engine. Fire bends the air above the debris. |
| 02 · Debris field | A rolled rover and separated wreck sections interrupt the route through the rocks. |
| 03 · Breach | Port-side plating folded inward. Sparking cables follow the torn ribs. |
| 04 · Cargo | Load shifts left drag marks and spilled canisters, some rolled onto their sides. |
| 05 · Damaged hold | The gantry fell across a storage bank. Smoke and a faulty warning light mark the operator's position. |
| 06 · Quarters | Overturned desks, loose papers and interrupted workstations tell the story around the bunks. The approach and overhead lights leave the marine in view. |
| 07 · Mess | A torn bench and overturned dining table break the seating pattern. Continuous collision spans follow the displaced furniture. |
| 08 · Hydroponics | Ruptured trays spill fluid and plants onto the deck. Intact trays retain live specimens. |
| 09 · Engines | Pistons cycle around an abandoned terminal. A canted flywheel exposes the moving spokes. |
| 10 · Deep engines | One bank has seized. Its warning lights, broken rods and displaced operator distinguish it from the working room. |
| 11 · Cooling | Three damaged coolant runs leave different spills. Openings, valves and steam point to the route. |
| 12 · Reactor | A severed bus ends at a fallen pylon. Props and spawn locations avoid the raised conduits. |
| 13 · Bridge | The plot table still projects a rover, console displays scan and a chair lies on its side. |
| 14 · Fire control | Two damaged racks can detonate. Their collision shapes and geometry return on a retry. |
| 15 · Foundry | Slag flows past hot crucibles. The moving crane stays clear of the charge lane. The boss projects its charge and slam range onto the floor. |

The art check covers representative seeded views. Automatic checks cover the player route, loose props, spawn clearance and reserved scenery. They cannot rule out every possible mesh contact during movement and destruction.

## Balance

Normal retains the original pace. Hard adds crossfire, faster commitments and aimed hull discharges. Each discharge locks a predicted point, then shows the danger area before impact. Move clear or lure enemies into it. Nightmare reduces the warning to 0.96 seconds, shortens the interval to 3.85 seconds and makes two ordinary enemy hits lethal at starting health. The player can retry the failed room with the entry build, health, charge, random rolls and card sequence. A spent resurrection remains spent. These checkpoints live only in the current run.

All 60 measured Overload campaigns used seeds 41–45 with both firing styles, the ordinary resurrection and no room retries. There were 476 room attempts and no timeouts. The expert policy reads internal positions and future movement to dodge. The slower reactive policy uses less information. These measurements compare difficulty curves. Human success rates remain unmeasured.

| Difficulty | Reactive mean room reached | Expert runs completed | Run and Gun wins | Twin Barrel wins |
| --- | ---: | ---: | ---: | ---: |
| Normal | 7.2 | 10/10 | 5/5 | 5/5 |
| Hard | 2.5 | 9/10 | 5/5 | 4/5 |
| Nightmare | 1.0 | 2/10 | 1/5 | 1/5 |

## Rendering and physics

The loader requests the four GLBs together. It builds 21 reusable room plans, submits real shadow, opaque, AO, effects, bloom and output passes, uploads the particle atlas, and exercises the physics solver before showing the menu. Rooms 1–5 and 11 have two fixed scenery arrangements each. A seeded run still chooses loose breakables, waves, drops and cards. Keeping the room plans resident trades startup time and memory for fewer allocations in combat.

The renderer batches repeated fittings and reuses geometry, materials, lights, enemy rigs, projectiles, pickups, danger markers, discharges and particles. Detached limbs return to their original joints when the room clears. Loose parts use a separate rigid-body simulation capped at 68 bodies. Gameplay runs at 60 ticks per second and the renderer interpolates camera and object motion between ticks. Heavy hits keep the controls responsive throughout the animation.

## Verification

Run the following from the repository root with Chrome installed. Set `CHROME_PATH` to use another Chromium executable. Tests disable the AudioContext and use a local Vite server.

```powershell
npm test
npm run test:balance -- --bots reactive,expert --trait runandgun,twinbarrel --difficulty normal,hard,nightmare --seed 41 --runs 5 --limit 120
npm run test:balance -- --bots expert --trait runandgun,twinbarrel --relic deadhand --difficulty normal,hard,nightmare --seed 41 --runs 2 --retries 2 --limit 120
npm run test:performance
```

The general test uses a scripted, assisted campaign to check the interaction flow, all nine relic implementations, cover destruction and reset, path clearance across 70 room and seed combinations, upgrades, both boss phases, victory and replay. The balance harness uses simulated input and earned upgrades. An additional 12 Orbital Strike campaigns with up to two retries per Nightmare room completed 183 attempts, including four retries, without a timeout.

### Rebuilding the models

The four runtime GLBs are checked in. Blender is only needed to change them. The generators share `tools/atelier.py` and were exercised in Blender 5.2. Run each in a fresh background process. The scripts clear the Blender scene before building the asset.

```powershell
foreach ($asset in 'forge', 'marine', 'grafted', 'salvage') {
    blender --background --factory-startup --python-exit-code 1 --python "tools/build_$asset.py"
    if ($LASTEXITCODE -ne 0) { throw "Failed to build $asset" }
}
```

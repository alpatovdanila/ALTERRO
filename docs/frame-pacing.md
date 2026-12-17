# Frame pacing and profiling

Choose a quality preset in Settings before a run or while paused. A fresh browser with a coarse primary pointer starts on Mobile. Other devices start on Performance. A saved choice takes precedence. Anti-aliasing is independent and starts off.

| Quality | World pixel budget | Output pixel budget | Shadows | Ambient occlusion |
| --- | --- | --- | --- | --- |
| Balanced · Баланс | Canvas | Canvas | Dynamic 2048² | On |
| Performance · Скорость | 2560 × 1440 | Canvas | Dynamic 2048² | On |
| Lite · Лёгкий | 1920 × 1080 | 1920 × 1080 | Static 1024² | Off |
| Mobile · Мобильный | 1280 × 720 | 1280 × 720 | Static 1024² | Off |

Pixel budgets preserve aspect ratio and never enlarge a smaller canvas. Canvas resolution uses the display pixel ratio up to 2. Menus and the HUD use CSS pixels. F3 shows internal and output sizes when they differ. Switching windows pauses combat until the player resumes.

The simulation runs at 60 Hz. Desktop renders every browser frame. On touch devices the game targets 60 FPS across all presets, polling input on every callback and drawing on whole refreshes. When touch raises the browser from 60 to 120 Hz the game draws every second refresh. At a steady 90 Hz this gives 45 evenly spaced draws per second. The next draw includes the full elapsed time up to the existing six-tick recovery limit. The FPS monitor counts game draws and SIM counts simulation ticks.

On touch devices the camera rises to 1.12× its normal height in portrait (19.656 units) and returns to 17.55 in landscape. The desktop camera stays at 15.18. Rotation changes the view independently of graphics settings.

Add `?fps` to the game URL to try the experimental first-person camera during a run. Drag with the mouse or swipe in the upper half of the touch screen to look around. Movement follows the view, and the suit still fires automatically. Remove the parameter and reload to return to the overhead camera.

On Lite and Mobile, the directional shadow map updates on room entry or when switching from dynamic shadows. Moving actors keep their contact shadows. Doors, loose props, breakables and animated machinery are excluded from the fixed map. The 21 cached floor masks use 576 × 720 per layout instead of 1152 × 1440. Including mipmaps, their estimated RGBA8 footprint falls from 177 to 44 MiB. Switching between mask sizes releases the old cache and repaints layouts as they are visited.

When the browser supports parallel shader compilation, startup queues the room materials before drawing each layout. The real warmup draws are retained for texture uploads, effects and shadow variants.

## Rendering workload

These are median WebGL draw calls per frame in seeded combat, including shadows and postprocessing. The baseline uses the renderer from `89d777d`. The phone comparison includes the new portrait view and default preset. The notebook comparison holds both the camera and resolution fixed.

| Chrome viewport | Room 7 | Room 8 | Room 13 |
| --- | ---: | ---: | ---: |
| 390 × 844, DPR 3, previous default → Mobile | 627 → 323 | 569 → 275 | 668 → 289 |
| 1920 × 1080, DPR 1, Lite before → after | 805 → 446 | 742 → 400 | 918 → 429 |

For each room the probe started a fresh Nightmare run with seed 562, Missile Salvo and Twin Barrels, loaded the room, centered the player and camera, and disabled level-up interruptions. It advanced 80 simulation ticks, rendered 80 single steps at interpolation 0.5 and discarded the first 10 samples. The browser ran with audio disabled and a 4× CPU slowdown after loading. The GPU was a desktop RTX 5070 Ti. These counts measure submitted work. Frame times on a mobile GPU still need testing.

## Regression tests

Run `npm test` to exercise the loop with synthetic display timestamps from 60 through 240 Hz and to check graphics controls, combat, room traversal and shader warmup.

Run `npm run test:touch` for phone defaults, orientation changes, multitouch and shadow cache checks. This also checks the menu panels for overflow and 44 CSS pixel touch targets down to 320 × 568 and 568 × 320. Run the following in a fresh PowerShell session to exercise all 15 rooms at a phone viewport with a 4× CPU slowdown during gameplay.

```powershell
$env:BENCH_MOBILE='1'
$env:BENCH_WIDTH='390'
$env:BENCH_HEIGHT='844'
$env:BENCH_DPR='3'
$env:BENCH_CPU='4'
npm run test:performance
```

The test reports median draw calls, frame intervals, shader compiles and late asset requests. Set `BENCH_MODE` to override the default. For a notebook comparison, use a fresh session with 1920 × 1080, DPR 1 and compare `light` with `mobile`. CPU throttling starts after the menu loads. The host GPU still renders the game. Confirm sustained frame pacing and thermal behavior on real devices, especially late in room 7 and during the boss fight.

Run `npm run test:profile` for a fresh local Chrome session in fullscreen. It starts on the loadout screen, selects Hard, enters room 10, moves via keyboard, pauses and resumes, uses Overcharge, and takes upgrades. Web Audio runs with browser output muted. The default stress test simulates an upgraded run and extends health pools so there are hits and deaths throughout the sample. Set `NATURAL=1` for normal starting stats.

```powershell
$env:BENCH_ROOM='10'
$env:BENCH_MODE='balanced'
$env:BENCH_WIDTH='2560'
$env:BENCH_HEIGHT='1440'
$env:BENCH_DPR='1.5'
$env:BENCH_MS='50000'
npm run test:profile
```

The example renders at 3840 × 2160. Use the same dimensions, duration, room and other running applications when comparing `balanced`, `performance`, `light` and `mobile`. Set `F3=0` to measure without the panel. Run `npm run test:performance` with `STRESS_ROOM9=1` for the separate synthetic crossfire test.

The profiler counts intervals between successive active scene draws. It separates combat, damage windows and five-second segments, excludes the menu hold, and reports unexpected asset requests and shader compiles. These timings include browser delays between submissions. They do not measure physical scanout or total system latency.

# Frame pacing and profiling

Choose a quality preset in Settings before a run or while paused. A fresh browser with a coarse primary pointer starts on Mobile. Other devices start on Performance. A saved choice takes precedence. Anti-aliasing is independent and starts off.

| Quality | World pixel budget | Output pixel budget | Shadows | Ambient occlusion |
| --- | --- | --- | --- | --- |
| Balanced · Баланс | Canvas | Canvas | Cached scenery + live 2048² | On |
| Performance · Скорость | 2560 × 1440 | Canvas | Cached scenery + live 2048² | On |
| Lite · Лёгкий | 1920 × 1080 | 1920 × 1080 | Static 1024² | Off |
| Mobile · Мобильный | 1280 × 720 | 1280 × 720 | Static 1024² | Off |

Pixel budgets preserve aspect ratio and never enlarge a smaller canvas. Canvas resolution uses the display pixel ratio up to 2. Menus and the HUD use CSS pixels. F3 shows internal and output sizes when they differ. Switching windows pauses combat until the player resumes.

The simulation runs at 60 Hz. Desktop renders every browser frame. On touch devices the game targets 60 FPS across all presets, polling input on every callback and drawing on whole refreshes. When touch raises the browser from 60 to 120 Hz the game draws every second refresh. At a steady 90 Hz this gives 45 evenly spaced draws per second. The next draw includes the full elapsed time up to the existing six-tick recovery limit. The FPS monitor counts game draws and SIM counts simulation ticks.

On touch devices the camera rises to 1.12× its normal height in portrait (19.656 units) and returns to 17.55 in landscape. The desktop camera stays at 15.18. Rotation changes the view independently of graphics settings.

Add `?ots` to the game URL for a view over the suit's right shoulder or `?fps` for first person. The shoulder camera pulls in near walls and cover. Both views use mouse drag or swipes in the upper half of the touch screen to look around. Movement follows the view, and the suit still fires automatically. Remove the parameter and reload to return to the overhead camera.

On Lite and Mobile, the directional shadow map updates on room entry, when switching from dynamic shadows or when the light angle changes. Moving actors keep their contact shadows. Doors, loose props, breakables and animated machinery are excluded from the fixed map. The 21 cached floor masks use 576 × 720 per layout instead of 1152 × 1440. Including mipmaps, their estimated RGBA8 footprint falls from 177 to 44 MiB. Switching between mask sizes releases the old cache and repaints layouts as they are visited.

On Performance and Balanced the renderer caches the current room’s fixed casters. It restores the packed depth and the depth buffer before drawing moving shadows. This avoids submitting scenery twice on warm frames at the cost of one additional 2048² target (about 32 MiB) and a copy each frame. Incompatible shadow targets fall back to the standard Three.js pass. Switching to Lite or Mobile frees the extra target. Run `npm run test:shadows` to compare depth and colour against that standard pass in all 15 rooms.

F4 opens the lighting comparison panel. A and B share the same room layout, fixtures and camera. A uses the original light gains. B starts with ambient light off, sky and environment at 30%, direct light at 125% and material highlights at 100%. Shadow depth below 1 reduces the projected shadow. Above 1 it cuts more bounce where the key is blocked. GTAO is a separate screen-space effect. The panel disables those controls when the preset has GTAO off.

## Comparing v3 and v3.5

Use a new output directory for each snapshot. Run the following in PowerShell from the repository root with dependencies installed and Chrome available.

```powershell
$env:BENCH_DIR = 'shots/performance-' + (Get-Date -Format yyyyMMdd-HHmmss)
node tools/compare-performance.mjs --snapshot portrait/mobile portrait/light portrait/performance portrait/balanced landscape/mobile portrait/mobile/2 desktop/performance desktop/balanced
node tools/compare-memory.mjs
node tools/report-performance.mjs
```

Open `index.html` in the output directory. To resume an interrupted run, keep the same directory and omit `--snapshot`. The two trees contain the game files from the local v3 commit and the current working tree, including uncommitted art. The tests use the same local dependencies. Keep other GPU workloads idle. A repeat such as `portrait/mobile/2` reverses the order of the builds.

Each round runs Hard with seed 724, Run and gun and Weapon overcharge. It samples three seconds per room, including forced barrel detonations and ability triggers. A fresh browser runs each version with audio and anti-aliasing off. The phone profiles use a touch viewport, DPR 3 and a 4× CPU slowdown after loading. The GPU remains the host GPU. Treat this as a same-machine comparison. Memory figures count requested WebGL storage and exclude driver overhead, CPU-side copies and browser memory. Verify sustained play on physical phones before drawing conclusions about heat, power use or frame pacing on a mobile GPU.

When the browser supports parallel shader compilation, startup queues the room materials before drawing each layout. The real warmup draws are retained for texture uploads, effects and shadow variants.

### Results on 17 December 2026

The comparison used v3 commit `9e88d2d` and the v3.5 lighting revision on a Ryzen 7 7700 and RTX 5070 Ti. Each entry reads v3 → v3.5. The phone viewport was 390 × 844 or its landscape rotation. The desktop viewport was 2560 × 1440 at DPR 1.5. Performance rendered the world at 1440p and Balanced at 2160p on desktop. Portrait Mobile combines two rounds in opposite order. The other setups each had one round. The p99 column gives the interval between consecutive render starts at the 99th percentile. Lower is better.

| Setup | Rendered frames/s | p99 interval (ms) | Menu ready (s) |
| --- | ---: | ---: | ---: |
| Portrait Mobile | 52.83 → 52.29 | 25.5 → 28.2 | 8.56 → 10.52 |
| Portrait Lite | 53.13 → 52.84 | 23.6 → 25.7 | 9.10 → 10.61 |
| Portrait Performance | 52.68 → 52.62 | 27.6 → 27.2 | 9.01 → 10.89 |
| Portrait Balanced | 52.89 → 52.54 | 25.2 → 27.3 | 9.07 → 11.36 |
| Landscape Mobile | 52.78 → 52.66 | 25.4 → 25.6 | 8.93 → 10.92 |
| Desktop Performance | 159.95 → 158.44 | 7.0 → 9.9 | 9.67 → 13.31 |
| Desktop Balanced | 139.52 → 144.79 | 17.1 → 13.6 | 10.05 → 10.62 |

These are short captures. Differences between runs can be larger than differences between builds. In the second portrait Mobile run, 19 of the 22 intervals longer than 33.4 ms on v3.5 occurred in the Mess Hall. The spike occurred with fewer draws than in the first run, so draw count alone does not explain it. The table retains this run. After this comparison we grouped fixed furniture and tableware by half-room to reduce submission work while preserving the original geometry, shadow casters and breakable cups.

### Mobile retest after batching

We repeated Mobile with fresh snapshots and two pairs per orientation. Each orientation ran once in each order. The table pools the two rounds. The preset and script were unchanged. Both builds ran slower in the later landscape trials, so compare builds within this table.

| Mobile | Rendered frames/s | p99 interval (ms) | Frames over 33.4 ms | Menu ready (s) |
| --- | ---: | ---: | ---: | ---: |
| Portrait | 52.12 → 51.88 | 27.8 → 31.6 | 0.15% → 0.49% | 9.51 → 11.21 |
| Landscape | 47.63 → 46.58 | 35.7 → 39.0 | 1.85% → 3.85% | 9.83 → 13.15 |

Across the two v3.5 portrait rounds the Mess Hall recorded one slow interval, down from 20 in the earlier pair. Other rooms still hit slow frames. Landscape showed the larger regression. A 182.7 ms interval near the end of room 2 in the first v3.5 landscape run was retained. In the reverse order, the longest v3.5 interval was 54.3 ms. No new shaders compiled or visual assets loaded during the measured runs. The local menu timings include the studio intro and warmup.

The Mobile storage probe measured 284.58 MiB in v3 and 289.83 MiB in the retest. Single-channel skylight masks and two-channel occlusion, roughness and oxide maps save about 35 MiB of requested storage against the first v3.5 revision at the same resolution. On Performance and Balanced, the final cache test avoided 45% of the directional shadow draws across the 15 room samples.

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

# Frame pacing and profiling

The pause menu has three graphics settings. The choice is saved on this browser.
A fight never changes the setting, viewport budget or refresh target based on load.
Switching windows pauses an active run. Returning to the window leaves the pause screen open until you resume.

| Setting | 3D image | Presentation |
| --- | --- | --- |
| Баланс | Native canvas resolution | Fixed pacing |
| Скорость | Up to 3.69 million pixels, scaled for the current aspect ratio | Fixed pacing |
| Без лимита | Native canvas resolution | Every browser refresh |

Fixed pacing takes whole display intervals up to approximately 90 FPS. For example, on a 160 Hz display it renders every second refresh, giving an even 12.5 ms interval. At 60 or 120 Hz it renders at 60 FPS. The simulation always uses a 60 Hz clock. The final color pass, menus and HUD retain the full output size. The F3 monitor shows the internal size and the output size when they differ.

## Regression tests

Run `npm test` to exercise the loop with synthetic display timestamps from 60 through 240 Hz and to check graphics controls, combat, room traversal and shader warmup.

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

The example renders at 3840 × 2160. Use the same dimensions, duration, room and other running applications when comparing `balanced`, `performance` and `native`. Set `F3=0` to measure without the panel. Run `npm run test:performance` with `STRESS_ROOM9=1` for the separate synthetic crossfire test.

The profiler counts intervals between successive active scene draws. It separates combat, damage windows and five-second segments, excludes the menu hold, and reports unexpected asset requests and shader compiles. These timings include browser delays between submissions. They do not measure physical scanout or total system latency.

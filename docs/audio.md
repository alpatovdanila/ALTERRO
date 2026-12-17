# ALTERRO audio playbook

The player should be able to answer three questions during a fight. **Where is danger coming from? Did my shot land? Did I get hit?** Keep the gun and the weight of an impact, give nearby threats their own space, and let the room become quiet again after a barrage.

## First listening pass

Run `npm run dev` and open [Effects review](http://localhost:5173/tools/audio-review.html) on the printed Vite port. Pick **Crossfire** and press **Play**. At 1.9 seconds a warning on the right coincides with a blast on the left. At 2.4 seconds the player takes damage. Can you identify both events without watching the game?

Replay the same take with **Bypass hit trims**, then turn it off and try **Bypass EQ**. **Mono** works during playback. Stop with Escape. These controls are local to the page. The four takes use the packed effects, the game's processing, seed 724, default Effects at 75% and 48 kHz stereo. They exclude soundtrack, ambience, device processing and game rendering.

| Scene | Listen for | Investigate if it fails |
|---|---|---|
| Bearings | Three mortar launches left, center, right. The second impact should feel farther away. | Emitter position, listener, stereo fold, distance curve |
| Crossfire | Right warning survives the left explosion. Player pain is distinguishable from damage dealt. | Cooldowns, cue identity, masking in the first 200 ms |
| Overcharge | A distinct windup, then weapon rhythm and impacts during sustained fire | Attack offsets, shot tails, overload, fatigue |
| Salvo | Individual arrivals across the arena and a clear end to the barrage | Heavy layers, overlapping roars, release time |

These are scripted listening tests. A repeatable scene isolates a cause. Play a real room before approving the change.

## What informed the design

| Production evidence | Decision for this game |
|---|---|
| [Diablo IV sound supervisor Kris Giampa](https://news.blizzard.com/en-us/article/23731236/diablo-iv-quarterly-updateoctober-2021) describes limiting simultaneous instances in a busy isometric view while retaining variation. | Limit repeated layers by family. Keep each new attack and fade old tails first. |
| [Overwatch's GDC presentation, slides 13–20](https://media.gdcvault.com/gdc2016/Presentations/Lawlor_Neumann_Overwatch_Play_by_Sound.pdf#page=14) shows how threat and distance inform sound priority. | Give a charging enemy and metal debris different playback rules even when both use the same recordings. |
| [VALORANT's audio director](https://playvalorant.com/en-us/news/game-updates/ask-valorant-6/) describes the tradeoff between hearing an enemy at range and estimating its distance. | Use a shallower distance curve for actionable cues. Judge detection and distance separately. |
| [Audiokinetic's automated audio testing talk](https://media.gdcvault.com/gdc2012/slides/Audio%20Track/Rodrigue_Bernard_AutomatedAudioTesting.pdf) separates seeded offline comparisons from real-time performance testing. | Repeat event lists, compare actual audio and voice decisions, then test on hardware. |

The numbers below are starting choices for ALTERRO. They can change with listening evidence.

## Position and priority

The 24 × 30 arena has fixed screen axes. [Game](../src/game/game.ts) binds its moving player position on room entry and detaches it on teardown. [Spatial mixing](../src/core/spatial.ts) samples both XZ positions when a one-shot starts. Right is +X. Facing, camera shake, camera lift and device orientation do not spin or move the listener. A blast stays at its initial pan through its tail.

| Intent | Current treatment |
|---|---|
| Player gun, steps, pain, guard, UI, global ability cues | Stay in their authored stereo image. No world pan or distance loss. Player damage has a separate cooldown from heavy hits. |
| Enemy launches, ram and boss warnings, exit | Full distance gain for the first 2 units, falling to −6 dB at 20 units. Opposite-side warnings have independent retrigger windows. |
| Hits, kills, breaking props, blasts, allied cannon and missile impacts | Full distance gain for the first 2 units, falling to −16 dB at 20 units. Nonlethal silent damage ticks skip the impact sound. |
| Music and ambience | Keep their own levels and stereo image. Both pass through the shared low-pass, EQ and focus mute. |

Distance gain stays at the floor beyond 20 units. Pan approaches ±0.8 with a soft transition through center. Only positioned emitters fold to mono before [Web Audio equal-power panning](https://www.w3.org/TR/webaudio-1.0/#stereopanner-algorithm). This avoids a recorded stereo bias pointing the wrong way. Center pan sends a mono source to each speaker at about −3 dB. The model communicates side and range. Front and back at the same range sound alike. There is no occlusion, moving-loop tracking or binaural elevation.

The [sound library](../src/core/sfx.ts) limits automatic shots to four tails, world light and heavy hits to six each, world clanks to three and world roar layers to two. The oldest excess tail fades over 20 ms, so the count can briefly exceed a limit. Warning, player damage and UI cues bypass these limits. Other sound families retain their existing trigger rules. There is no global voice cap.

## Repeatable change cycle

1. **Define the decision.** Name the event, emitter, listener, expected action and competing sounds. For example, a ram windup must be recognizable from its side before the charge, even if a barrel detonates. Record the current failure time, room, difficulty, seed, device and settings.
2. **Reproduce it.** Run `npm run test:mix` and retain the previous report outside its output path. Add a short timeline to [audio-scenes.mjs](../tools/audio-scenes.mjs) when the bug has no fixture. Each row gives time in seconds, a public effect method and its arguments. Include a quiet control and the worst plausible overlap. Use the fixed timeline for one-shots. Browser timers and full run transitions need integration tests.
3. **Check the source first.** Review clip boundaries, variants, relative level, pitch, mono loss and decay. Start from the original master and [repack only the affected assets](../tools/pack/README.md). Run the audit on the shipped decode. Preserve intentional swells and differences between sound families.
4. **Mix one cause at a time.** Start with player fire, damage and warnings. Add impacts and kills, then spectacle, room bed and soundtrack. Fix late starts, duplicate triggers and excessive tails before gain. If a cue disappears only during a blast, try lowering or shortening the competing layer first. Use EQ on the offending family when listening identifies spectral overlap. Keep player EQ separate from authoring decisions.
5. **Verify and listen.** Repeat the fixtures on the same browser build, inspect changes, then compare in context. Record which cue was missed and when. Update the technical references in [check-mix.mjs](../tools/check-mix.mjs) only for an intentional, reviewed change. Never regenerate pass criteria from the failing build.

### What a script or Codex can do

| When | Command | Evidence |
|---|---|---|
| Every sound change and v3 push | `npm run test:mix` | Decoded bank audit, stereo probes, competing cues, default and bypass EQ, four scripted scenes × four audio seeds. Runs in isolated Chrome via Playwright. Set `CHROME_PATH` for another local Chrome executable. |
| Gameplay or emitter change | `npm test` | Real seeded game with audio device disabled. Checks the ram's warning origin, listener binding, silent burn and direct hit alongside combat regressions. |
| Mixer or settings change | `npm run test:audio` | Existing live Web Audio integration suite for channel state, track routing, mute, pause, recovery and EQ. Its short analyser samples cannot establish master loudness. |
| Before release | `npm run meter:audio -- "shots/audio/gameplay.wav"` | Whole-capture integrated loudness, true peak, loudness range, duration and a short-capture flag. |

The mix test uses an [OfflineAudioContext](https://www.w3.org/TR/webaudio-1.0/#OfflineAudioContext) with the production one-shot signal path. It fixes the audio clock and random choices independently of simulation randomness. It does not need the ignored masters, FFmpeg or a GPU. It writes local files under the ignored `shots/audio/` directory.

- **mix.json** contains raw clip measurements, raw and adjusted family statistics, per-scene peaks and times, stereo balance, mono loss, overlap, and seed-724 voice decisions including source, start, end, rate, offset, pan, gain and early fades. Look up voices spanning `peakMs / 1000` to investigate a spike. Voice gain is before bus gain, EQ and the panner's channel split.
- **impact-trims.json** is a candidate for comparison with the [runtime table](../src/core/impact-trims.json). Generating it never changes the game. It considers only numbered impacts. It leaves 10 ms before the earlier of the first −40 dBFS crossing and the strong onset. It suggests cuts in 0.5 dB steps to keep the loudest 50 ms RMS at or below −7 dBFS before game gains. Review the differences and audition both ways. Runtime skips the quiet lead-in and applies a 2 ms fade-in. Playback speed scales the remaining delay.

**Hard checks** include bad or missing clips, silence, incorrect left/right or distance response, lost protected cues, unstable seeded replay, an impact offset cutting into the attack, and overload at or above 0 dBFS sample peak. The light-hit family must stay within 6 dB spread and 100 ms maximum strong onset after trims at native speed. Each scripted scene has an overlap budget and must lose less than 3 dB in mono. The primary seed also checks attack count and a 1.5 dB tolerance around its 12-second RMS reference.

**Review flags** include other families with more than 6 dB raw spread, long attacks and weak mono compatibility. Strong onset is the first sample reaching 10% of that clip's peak. A decoded float peak above 0 dBFS can be attenuated later. Neither that source peak nor a 50 ms RMS measurement establishes perceived loudness, device latency or output clipping.

## Initial technical baseline

The packed bank has 77 effects, including 52 stereo recordings. The 18 light-hit variants span 12.23 dB in loudest 50 ms RMS. Playback trims reduce the calculated spread to 5.59 dB and the latest strong onset from 270 to 96 ms before pitch changes. Step variants, pickups and vocals still warrant listening. Their dynamics may be intentional.

| Scene | Seed 724 starts | Peak simultaneous voices | Default sample peak | Highest peak across seeds and both EQ states |
|---|---:|---:|---:|---:|
| Bearings | 5 | 1 | −10.96 dBFS | −10.60 dBFS |
| Crossfire | 20 | 9 | −4.03 dBFS | −1.28 dBFS |
| Overcharge | 66 | 14 | −4.19 dBFS | −2.83 dBFS |
| Salvo | 40 | 19 | −4.08 dBFS | −1.47 dBFS |

Seeds are 724, 1, 5 and 2026. Before the tail limits, the same positioned Overcharge and Salvo takes reached 29 and 32 voices respectively. These counts include decays, even quiet ones. The peaks above cover **effects only**. Headroom for the complete game remains unverified.

**First listening priority** is the ram warning in Crossfire. Seed 724 picks `clank2.wav` for both the explosion layer and the warning at 1.90 s, at different rates. The test renders a second pass with only the warning signal omitted, checks that both passes made identical voice decisions, then subtracts the two outputs. During the first 200 ms, the warning is 3.94 dB below the remaining effects in the right channel and 8.31 dB below them in mono. The report's `warning` section tracks this ratio across seeds. It is a broadband measure of competition. Listen for recognition before raising gain or changing the cue. If a nonlinear processor is added later, measure the two parts before that processor.

## Human review and release measurement

1. With the same listening volume, compare one change at a time. Include headphones, laptop speakers and a real phone. Check mono and low volume. Match perceived level for tone comparisons, then repeat at the actual shipping gain. The page's bypasses preserve the gain differences.
2. Play room 1 for the quiet reference, room 7 or 10 for sustained pressure and room 15 for boss warnings. Include an offscreen threat, a charge through gunfire, damage, a full pickup rush, both starter abilities, a room transition, pause and return. Check missed attacks, repeated sounds, ringing tails, pumping, fatigue and performance. Verify warning timing against [the design goal](../DESIGN.md#62-enemy-design-rules) of at least 0.5 seconds of advance notice. An emitted voice alone cannot prove recognition.
3. Review a representative 30-minute digital stereo capture at shipping defaults, after final EQ and output gain, including soundtrack and ambience. Use lossless PCM WAV/AIFF or FLAC, with no microphone, system effects, normalization or clipped capture stage. Prefer float PCM for headroom inspection. Save settings, build and scene timestamps alongside it. The meter accepts an existing file and does not record the browser.
4. Install the optional meter dependency once with `npm --prefix tools/pack ci` or provide FFmpeg on PATH. The [meter](../tools/meter-audio.mjs) uses [FFmpeg ebur128](https://ffmpeg.org/ffmpeg-filters.html#ebur128) with true-peak measurement. It reports a whole-file result. Inspect distinct 30-minute sections separately for longer sessions. Null means unavailable or silent. Check phase transitions and loud moments separately.

Use the [WHO/ITU game-audio guidance, p. 23](https://www.itu.int/dms_pub/itu-t/opb/joint/T-JOINT-WHO-2025-1-PDF-E.pdf#page=39) as a provisional release reference. Its example places a 30-minute upper loudness reference at −23 LUFS with ±2 LU tolerance and a −1 dBTP ceiling. Leave quiet rooms quiet. Integrated loudness and oversampled true peak are different measures, described in [ITU-R BS.1770-5](https://www.itu.int/rec/R-REC-BS.1770-5-202311-I/en). If isolated peaks exceed the ceiling, inspect the simultaneous layers before considering light peak protection. Verify any change for latency, transients and audible pumping.

### Review record

| Build, seed, scene and time | Device and settings | Expected cue and action | What was heard or missed | Metric change | Keep, revise or revert |
|---|---|---|---|---|---|
| Example · 724 · Crossfire · 1.90 s | Headphones · default | Identify the right-side warning through the left blast | Pending listening | Both cues scheduled | Pending |

Codex can run the tests, compare reports, trace a bad onset to an asset or call site, propose one adjustment, re-run the same fixtures, and summarize the delta. A listener decides whether the attack is recognizable, satisfying and sustainable. Preserve the review record with the change.

### Next passes

1. Audit warning coverage at windup. Turret, shocker, spitter and melee paths in [behavior.ts](../src/game/behavior.ts) can enter windup without a distinct sound. The ram warning and the later collision also share a clank family. Check identification before adding more simultaneous cues.
2. Capture actual event times, source coordinates, chosen variants and suppression reasons from seeded room runs. Replay those traces alongside the short fixtures. Profile real-time audio on mobile separately.
3. If masking persists, split effects internally into threat, player, impact, spectacle and UI buses beneath the existing Effects slider. Measure each in isolation and together. Try a short, selective reduction of competing detail during warnings, then review the return to normal. Keep global processing for the final pass.

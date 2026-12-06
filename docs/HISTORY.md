# webvoltex — project history (condensed)

Condensed from the full Lovable record: **185 user messages, 185 assistant replies, 170 edits/commits**, 2026-04-11 → 2026-05-11 (active work), plus a GitHub-connect step on 2026-12-06. Times are Melbourne local (AEST). The verbatim user prompts are in [`lovable-prompts.md`](lovable-prompts.md); this file is the digest. `P#` = prompt number in that file.

> Project start was **2026-04-11 21:08**, not 04-17 (04-17 is when the big "phase" planning prompts started). Active work: 04-11 → 05-07, then one unfinished request on 05-11. Nothing was built between 05-11 and 12-06 except the GitHub connection.

Commit hashes (7 chars) are the Lovable edit commits and exist in the GitHub history.

---

## Phase 0 — Bootstrap (04-11 21:08–21:52) · P1–P7
- P1 asked to "build a webapp from Drewol/unnamed-sdvx-clone"; Lovable pointed out USC is a C++ desktop game, so P2 re-scoped it: **a web-based rhythm game inspired by USC**, same note-timing/scoring logic, SDVX-like visuals, import charts from local files. (`a9c131c`, `c3d0d5f`)
- First build: 6-lane canvas highway, KSH parser (BT/FX chip+hold, lasers, BPM, time signatures), SDVX scoring windows (S-CRIT ±21ms, CRIT ±46, NEAR ±92, ERROR), 10M max score, D/F/J/K + C/M keys.
- P3 (prototype test feedback): highway column must be **angled/perspective, driven by chart camera data**; **knob (laser) input**; persistent settings with offset calibration, rebindable keys, gamepad (BT/FX) + joystick (knobs); **import/play from ksm.dev (Nautica)** with caching. Answers (P4): *full USC camera system; knob keys Q/W (left) O/P (right); KSM.dev via backend proxy on Lovable Cloud* (P5: Enable Cloud → Supabase project `xnshkcppprzikozlveil`, `522bebc`).
- P6: first edge-function deploy failed (`@supabase/supabase-js/cors` import not valid in Deno) → hard-coded CORS headers (`6abbe20`).
- P7: EXCEED GEAR theme; HI-SPEED/CONSTANT lane-speed options (default HI-SPEED); HUD with lane speed, BPM, title/artist, score, EX, max chain; gauge types per sdvx.org compendium (EFFECTIVE, EXCESSIVE, EXCESSIVE+ARS, MAXXIVE, MAXXIVE+ARS).

## Phase 1 — Layout, input and settings (04-11 22:06–23:51) · P8–P19
- ZIP import for charts. HUD decoupled from the 3D camera (separate canvas layers). Dynamic CSS-scale to fill any viewport (iPad portrait/landscape) (`9bc6927`).
- "Highway too shallow": `rotateX` 55°→42°, `perspective` 800→520px (later re-tuned many times — see Camera).
- Gamepad: detection-based binding (BT, FX, knob axes), continuous rAF polling (browsers only expose a pad after a first button press), YuanCon SDVX Lite 3 troubleshooting, raw input visualiser (gamepad axes/buttons + keyboard keys).
- **Input modes**: keyboard · mouse+keyboard · **mouse-poll** (position polled each frame; horizontal→one knob, vertical→the other; sensitivity slider, invert toggles). Defaults later: horizontal→L knob, vertical→R knob (vertical inverted by default), sensitivity ×9 (P27, P34).
- Demo chart: metronome click (Web Audio square wave, only when no audio loaded), laser intro, 4-beat lead-in, FX holds; esc pause menu (rebindable); default hi-speed 1.0 (P18).
- **Laser gameplay was wrong** (P19): lasers were "any knob movement in the right direction"; user demanded USC position-based behaviour.

## Phase 2 — Scoring and the laser engine (04-12 00:04–01:21) · P20–P31 — *the most iterated area*
- P20: scoring aligned to sdvx.org + USC; **laser counts toward score**; terminology standardised to **CHIP / LONG / TSUMAMI**; results screen accuracy table (CHIP/LONG/TSUMAMI × S-CRIT/CRIT/NEAR/ERROR) plus early/late counts and mean deviation ms. Formula: `10,000,000 × (CRIT + NEAR×0.5) / TOTAL`, TOTAL = chips + longs + tsumami ticks. Grades: S ≥ 9.9M, AAA+ ≥ 9.8M, AAA ≥ 9.7M, AA+ ≥ 9.5M, AA ≥ 9.3M, A+ ≥ 9.0M, A ≥ 8.7M, B ≥ 7.5M, C ≥ 6.5M, else D.
- Laser engine rewrites, in order: direction-based → "cursor drifts away" (wrong) → **USC position-based** (cursor moved by knob delta; hit when `|cursor−target| ≤ 0.286`; entry snap + lerp assist) → removed ongoing lerp (it auto-hit lasers; user scored AA doing nothing on the laser demo, P23/P26) → P29 faithful port of USC `Scoring.cpp m_UpdateLasers`: **direction-aware input clamping** (cursor can never overshoot target in the correct direction) so one sensitivity tracks both slow and fast sweeps. "Closeness to USC logic is No.1 priority" (P29).
- Laser-only debug chart (blue-only, red-only, combined; slow/fast sweeps, slams); instant restart.
- Slam detection first used a 10 ms threshold (missed all real slams); changed to `≤130 ms && Δ>0.1`, later replaced by BPM-aware ~1/32 beat rule (see Slams).
- FX long bug: every non-`0` FX char other than `2` starts a hold; `2` is a chip. Camera events were parsed but array was empty (fixed `c5bdad5`).

## Phase 3 — Nautica / ksm.dev integration (04-12 01:24–01:43, patched 04-18→05-06) · P32–P37, P173, P174, P180
- Edge function `ksm-proxy` (search / download). Bugs fixed: HTML response parsed as JSON; wrong endpoint (`/api/songs` → real `https://ksm.dev/app/songs?page=&search=`); React error rendering `difficulty` objects.
- Tab renamed **Nautica**; no fetch until "CHECK LATEST CHARTS" pressed or a query is typed; client-side filtering because server-side search only returned recent uploads; "LOAD MORE" pagination (707 pages / 7,061 charts at the time).
- Later: three buttons per Nautica result (save to device / local cache / cloud); `Maximum call stack size exceeded` when base64-ing big zips (spread of huge arrays → chunked, `f735da4`); cloud saves now extract **all difficulties** with shared audio+jacket (`b016116`); `Nautica charts do not play audio` — root cause: the extractor picked the first audio file in the zip, often `preview.wav`; now prefers OGG/MP3 and skips `preview*` (`f10ea88`). Existing cloud charts saved before the fix need re-download.

## Phase 4 — Camera & laser visuals (04-12 01:59–13:32, again 04-13→04-27) · P39–P52, P57, P59–P61, P69, P74, P87–P94, P153–P170
Camera (from USC `Camera.cpp`): `ZOOM_POW=1.65`, `MAX_ROLL_ANGLE=10°`, `PITCH_UNIT=15°`; laser positions roll the highway (target positions, not cursor, to avoid input jitter; exponential follow, `FOLLOW_RATE=12`); KSH `tilt=` is a **mode** (`zero/normal/bigger/biggest` = 0/1/1.5/2× roll) — default must be *normal* (a default of zero killed laser roll, `deed356`); interpolation between camera events (step interpolation for `duration=0` events + a post-smoothing `CAM_FOLLOW_RATE=5` so instant KSH cues ease in like USC, `dd141ec`). Clamps: pitch 35–62°, roll ±20°, perspective 400–1000px; base `rotateX 56°`, `perspective 620px`.
Slam camera: tried spring-damper → exponential + `slamRoll` impulse (~280 ms) → "no visible kick" (P154 answer) → flat per-side offset ~100 ms → inertia → **P169 reverted all slam camera changes**: the real problem was un-smoothed KSH camera cues. Bugs found on the way: `dt` was already in seconds but divided by 1000 again; render `dt≈0` because the shared timestamp was stamped just before use.
Highway geometry: `HW_H` 800→1000→1400→1750→2400 px (more lookahead, repeated user requests); `TRACK_W=360` split into **6 columns [laser|BT×4|laser]** like USC; laser overflow margin `LASER_OVERFLOW=180` to draw out-of-bounds (`laserrange=2x`) lasers; landscape zoom default **1.3×** (slider 1.0–1.5) with HUD snapped to screen edges; lane-press highlight fades within the bottom 1/5.
Laser drawing evolved: perpendicular-normal width → **USC fixed-horizontal-width trapezoids** (`LASER_BODY_HALF_W = LANE_W/2`) → single Path2D per laser with outline glow (colour-matched, white pulse on every 16th beat) → offscreen stroke layer with `destination-out` to hide same-colour seams → **fixed black-artifact bug caused by opposite path winding** (sweep polygons CCW vs `rect()` CW under nonzero fill cancelled to a hole, `dd141ec`). Centre line removed. White "overlap shader" on laser×note intersections was too harsh → transparent.

## Phase 5 — Slams (04-12→05-03) · P30, P40–P49, P62–P75, P83, P90–P97, P104–P110, P136, P140–P143, P147, P155–P157, P163–P166 — *longest-running visual problem*
- Rules the user insisted on: slams are **perpendicular bars** (not zigzags, not smoothed); slam→sweep must connect **with no gap and no extra stub**; terminal/isolated slams get a short tail (36 px, doubled from 18); straight segment between chained slams stays; arrows: a **detached up-pointing lead-in arrow below the laser head** (not left/right, not on the laser), no end-of-laser arrow, flashing off-screen incoming-laser arrows (1.5 s window).
- Slam detection history: 10 ms → 130 ms → ~1/32-beat BPM-aware → parser-level "adjacent value chars with no `:`" → shared helper `isSlamSegment()` in `laserEngine.ts` (`≤ 60000/bpm/8 ms`, value changes) used by renderer/scoring/camera; engine additionally treats segments ≤16 ms as instant slams. Parser: `:` continuation must not add sample points (that created fake slams).
- Final join method (plan P156, `.lovable/plan.md`): project the continuation vector back to the slam body's top edge and start the sweep there; sweep entering a slam is likewise projected up to slam top (fixes the dark band, `05ce683`). **Reverted along the way**: bridge fills (3 times), nub-tail, `flatCap`.
- Scoring: slams **require directional input in a ±67 ms window and no longer auto-play** (P176).

## Phase 6 — Cloud, import, song select (04-12 13:06 → 04-20) · P53–P58, P103, P134, P137–P140, P171–P172
- **Lovable Cloud auth + `charts`/`scores` tables**, email/password at `/auth`; save/load charts, local-import → cloud upload; scores saved on result when signed in; sort by title/artist/level/date/score/grade/last played; group by artist/level/grade/radar; grid/list views; song jackets (folder + zip import, per-difficulty `jk_<diff>_*`); same-song difficulties merged into one entry with pills.
- Cloud audio stored as hex-encoded `audio_data bytea`; jackets stored as **data URLs in `jacket_url` / `jacket_thumb` text columns**; list queries exclude heavy columns (`CLOUD_LIST_COLS`/`CLOUD_INDEX_COLS`); legacy thumbs >30 KB ignored (they were 1 MB+ and were the main slowness cause, `d1543f5`); server-side pagination (12/page; hidden when grouped), LRU audio cache ~100 MB.
- 05-01: duplicate check on upload (title+artist+difficulty+source; replaces older copy), `chart_source` ('local'|'nautica') column, drag-and-drop (zip/folder) for local and cloud, slim cloud **index** loaded up front (up to 5000 rows) so groups/search see the whole library.
- Cloud settings sync (`user_settings` JSONB, debounced push, pull on login).
- Music preload: countdown removed; loading bar then immediate start (20 s safety cap).

## Phase 7 — Practice mode & feature phases (04-17 22:11 →) · P62, P76–P82
User dropped a ~25-item list; Lovable split it into phases (answers P77/P80): *Phase 1 Practice (USC parity)*, *2 Visual+cloud polish*, *3 Menu overhaul*, *4 Input rework*. Practice: bar start/end (0 = whole song), ± ms fine offsets, lead-in, playback speed (audio+chart), section loop (off / section-end / on-failure with lead-in default 4 bars), success metrics (none/grade/score/errors/nears/miss+good), auto speed-up after N successes, fail behaviour maintain/decrease. Opened with **P** in-game; launched from a PRACTICE button on the focused song (the start-menu entry was removed).
Also: **signups disabled** ("hard block at backend"), framerate cap (60/120/144/240/uncapped, default uncapped), difficulty ordering NOV→ADV→EXH→MXM then INF/GRV/HVN/VVD/XCD/ULT with filename hints overriding numeric KSH indices.

## Phase 8 — Timing/desync fixes (04-18) · P83, P101–P105
- Parser now advances **tick-by-tick with the current BPM** and pre-scans each measure for `beat=` before computing measure length (bar 1 was 4 beats instead of 3 → cumulative 210 ms drift). Header `t=165-188` takes the last number.
- KSH `o=` offset sign fixed (`chartTime = audioTime − o`). **visualOffset** sign fixed (UI said negative = notes earlier, render did the opposite); default −30 ms.
- **MMOD** lane speed added (peak-BPM ceiling; at MMOD ×4 the peak-BPM section scrolls like ×4 hi-speed). BPM-aware lane speed via cumulative `beatsAt(t)` keeps notes locked through BPM changes.
- Barlines now taken from `chart.bars` (fixed flicker, non-4/4).

## Phase 9 — Menu overhaul, backgrounds, radar (04-18 00:19–10:59 → 04-21) · P84–P99, P116–P135, P139, P141–P146
- Start menu (Play / Settings / Sign-in; USC structure, no multiplayer); per-input-mode default bindings; menu-nav bindings with keyboard+gamepad pairs; laser colour picker (+ reset); chain display position (center/upper/upper+/judge-line; **decoupled from highway, rendered flat on the HUD canvas**, P178); start-button binding; the owner chose "favourites + radar stored in cloud when logged in, localStorage fallback" — **radar was built; favourites, A–Z sidebar and clear/rank sort/group were agreed but never implemented** (not in `SongSelect.tsx` on main).
- "Maximalist arcade" design system: `menu/MenuShell`, `NeonPanel`, `HexButton`, `HudHeader` + CSS keyframes.
- **Chart radar** (USC-style): notes / peak / tsumami / tricky / handtrip / onehand, client-computed and cached; ring threshold ≤0.66 (0.08→0.16 floor, vertex dots removed); inflation complaints led to repeated weight reductions (P140–P143) — **never confirmed matching SDVX**.
- **Backgrounds** (`SongBackground.tsx`): KSH `bg`/`layer` field if present, else deterministic random of forest / fireworks(tunnel) / sea / stadium / horizon, particles synced to BPM×hi-speed; sea waves independent of BPM; stadium → football bowl → concert stage; horizon eclipsed sun with thin occluded rays; `bgDim` wired.
- **Nemsys** booth HUD (P143–P152; user's word for the controller visualisation "Nemesis"): SVG booth below the judgement line with VOL dials (glow only), 4 BT + 2 FX pads, START; direct DOM updates; moved ~6 times, final: top anchored at the judge line, drawn on top, coupled to highway camera.
- Hit particles: first inline in `GameCanvas`; `hitEffects.ts` (S-CRIT white+rainbow, CRIT gold, NEAR blue/pink) was written but **never imported**. 05-04/05: BT/FX particle bursts (18/14/8 by judgement); 05-07: circular splash, no gravity (P182).

## Phase 10 — Gauge & laser-assist tuning (04-12 13:28, 05-02, 05-03, 05-04) · P56, P175–P177
- Gauge rose far too fast: laser judgment ran every frame (~70× too many ticks) → frame-rate-scaled → **USC tick model**: `tickInterval = wholeNote / (16 / 2^max(floor(log2 bpm) − 7, 0))`, `shortGaugeGain/tickGaugeGain/missDrain` computed from the chart's total singles/ticks (`computeGaugeParams`), laser judgments only at tick cadence (`processLaserScoringTicks`), holds too.
- Laser assist (see AGENTS.md for constants): the long argument of 04-19 → 05-03. 04-19 added a direction-change assist bonus + 80 ms input-grace; **05-03 removed both** so that logic matches USC exactly (assist only recharges when `inputDir == moveDir` and cursor within leniency; no input = assist decays) and slams no longer auto-play; wiggling the knob should now work like USC. 05-04: mouse sensitivity max ×10 → **×50** because sweeps after direction changes were still too hard.

## Phase 11 — Last requests (05-04 → 05-11)
- BT long: inset 15% → **12%** each side so FX long shows under it; Nautica audio fix; circular particles.
- **05-11 P183: "Fix firefox lag — add Volforce system when playing official SDVX chart (check if official chart) REFER USC"**. Lovable asked two questions (how to detect an official chart: title/effect tag, cloud flag, or all charts; where Firefox lags: gameplay, song select, both). User skipped the questions (P184), the run was stopped. **Nothing was implemented.**
- 12-06: Lovable connected to GitHub `gey1/webvoltex` (`5c953a5`) and a README was added (`a6cd873`). The Lovable agent also committed dev-server plugin deps (`lovable-tagger`, `@lovable.dev/vite-plugin-*`).

---

## Cross-cutting decisions (answers to Lovable question cards)
| When | Decision |
|---|---|
| 04-11 | Full USC camera system; knob keys Q/W & O/P; KSM.dev via backend proxy |
| 04-17 | Long-note scoring: USC-faithful ticks; slam visuals: USC strict; laser entry indicators: both; backgrounds: KSH `bg` else random |
| 04-17 | Practice: full USC parity; signups: hard block at backend; build in phases |
| 04-17 | Audio storage: keep `audio_data bytea`, populate on upload; framerate default uncapped; landscape zoom USC-style (~1.3×) |
| 04-18 | Start menu = Play/Practice/Settings/Quit (no multiplayer); favourites+radar in cloud w/ localStorage fallback; port USC radar |
| 04-18 | S-CRIT particles match USC; laser sensitivity 0.1–10; allow & render out-of-bounds lasers |
| 04-18 | Pagination 12/page; memory cap ~100 MB evict oldest; grouping artist/level/grade; low-quality jacket by render-time downscale |
| 04-19 | `jacket_thumb` column (~96 px WebP) + backfill; save-to-device = cloud-only, single .zip bundle; skip countdown, show loading bar |
| 04-21 | Nemsys = full SVG booth; knob viz glow only |
| 04-23 | Slam camera: "no visible kick at all" (later overruled by P167–P169 reverting to USC style) |

## Known reversals (don't re-introduce)
Gamepad-binding revert (`7a17afb`); horizontal-invert toggle revert (`441c258`, re-added later); laser end-cap extension (`71873bf`); slam bridge/tail variants (`f050b60`, `a502c28`, `3836176`…); `flatCap` after slams (`b95c799`); lead-in arrows left/right (restored to straight up, `9788cb0`); hand-trip/one-hand radar multiplier changes (reverted 04-21); all slam-camera work (P169); laser direction-change assist + input grace (05-03).

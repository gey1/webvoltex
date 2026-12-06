# AGENTS.md — webvoltex

Handover brief for coding agents. Development has moved from **Lovable** to **Cursor**. Read §2 before changing anything, and this file fully before changing gameplay code. Longer context: [`docs/HISTORY.md`](docs/HISTORY.md) (what was built, tuned and reverted) and [`docs/lovable-prompts.md`](docs/lovable-prompts.md) (every prompt the owner ever sent, verbatim).

## 1. What this is
**webvoltex** ("Cloud SDVX" in the README, "SDVX WEB" in the UI) is a browser rhythm game: a web clone of **Unnamed SDVX Clone (USC)**, itself a clone of KShootMania / SOUND VOLTEX. It plays KShoot `.ksh` charts, imports local files/zips/folders and charts from Nautica (ksm.dev), and stores charts, scores and settings in the cloud.

- Repo: `gey1/webvoltex` (GitHub, private). Lovable project id `bc2dfc65-cd50-4ca5-9d12-7942e40a616a`. Live Lovable build: https://webvoltex.lovable.app . Intended Pages URL: https://gey1.github.io/webvoltex/ (workflow is in this repo; the site stays offline until GitHub Pages is turned on — see §9).
- Stack: Vite 5 + React 18 + TypeScript + Tailwind + shadcn/ui (Radix) + react-router (BrowserRouter) + TanStack Query (barely used) + `jszip`; Supabase (**Lovable Cloud**, project `xnshkcppprzikozlveil`) for auth, Postgres and one Deno edge function.
- Hosting: `.github/workflows/deploy-pages.yml` builds with `VITE_BASE=/webvoltex/` and deploys `dist/` via `actions/deploy-pages`. `VITE_BASE` is not in `.env`, so Lovable and a plain `npm run build` stay at `/`. Database, auth, storage columns, and `ksm-proxy` stay on Lovable Cloud. Routing and the email redirect helper live in `src/lib/publicBase.ts` — change them together with `vite.config.ts`.

## 2. Development workflow

**All code changes go through GitHub branches and pull requests (Cursor agents).** Do not implement features in the Lovable editor. Lovable stays connected so it can sync `main`, and so a person with the editor can apply backend changes that Git sync will not apply by itself.

**The backend stays on Lovable Cloud** for now: Supabase project `xnshkcppprzikozlveil` (`https://xnshkcppprzikozlveil.supabase.co`). A move to a Supabase project the owner controls is **planned and not decided**. Do not start that migration, do not provision a second database, and do not change `VITE_SUPABASE_*` until the owner says the move has started.

Lovable two-way-syncs **one branch**, `main` (More → Developer → Git). From [Lovable's Git sync docs](https://docs.lovable.dev/integrations/git-sync-overview), read 2026-12-06:

- Edits made in Lovable are committed and pushed to the synced branch.
- Commits that reach `main` show up in the Lovable project. Other branches do not, until they merge.
- **Sync copies files. It does not run migrations and it does not deploy edge functions.** Lovable's docs say this outright: it does not run a migration file added through Git, and it does not deploy a changed Edge Function when commits sync. Publishing the Lovable site is also separate from the database and functions.
- That behavior was **not** watched on this project's live Cloud dashboard. Agents have no Lovable or Supabase admin login, so the docs are the rule until someone confirms a push on this project.

### Schema and edge functions

Schema changes are **new files** in `supabase/migrations/`. Do not edit a migration already on `main`. Files already here are named `YYYYMMDDHHMMSS_<uuid>.sql` (example: `20260501121142_70ffa430-76d4-4e48-b6b7-b2d691a9e971.sql`). Match that shape. Later files use idempotent SQL (`IF NOT EXISTS`); do the same.

Edge function changes are files under `supabase/functions/<name>/index.ts`. The only function today is `ksm-proxy` (`Deno.serve`, `Access-Control-Allow-Origin: *`). `supabase/config.toml` is only `project_id = "xnshkcppprzikozlveil"`; this repo has no per-function config block.

After the PR merges to `main`:

1. Wait until Lovable's sync status shows GitHub and Lovable in sync. The SQL or function source is now in the project, and the live database / deployed function is still the old one.
2. A person in the [Lovable project chat](https://lovable.dev/projects/bc2dfc65-cd50-4ca5-9d12-7942e40a616a) has to ask Lovable to apply those migration files in filename order, and to deploy the named edge functions from the repository code even if the dashboard looks current. Migrations can instead be run in Lovable's SQL editor (More → Database). Check functions under More → Database → Manage → Edge functions.
3. When Lovable applies a migration it normally rewrites `src/integrations/supabase/types.ts` and commits that. `client.ts` and `types.ts` are generated. If the app must compile against new columns before that rewrite, update `types.ts` to match the migration and expect Lovable to overwrite it. Do not hand-edit `client.ts` or `previewAuthStorage.ts` for a schema change.
4. Agents cannot perform step 2. Do not describe a migration or function as live just because the file merged.

Auth redirect URLs, the sign-up block, and email templates are Lovable Cloud settings, not repo files. They stay a manual step in the Cloud panel.

### Access and conflicts

- Agents have **no direct database or admin access**. The repo has no service-role key. `.env` holds only the public anon/publishable key (`VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PROJECT_ID`). **Never commit a service-role key**, a database password, or any other secret, and do not put one in GitHub Actions.
- Do not edit this project in the Lovable editor while a Cursor branch is open on the same files. If both sides commit, Lovable treats them as diverged, pushes its side to a `lovable-sync` branch instead of `main`, and the next GitHub sync replaces Lovable's copy. Do not force-push, rebase, or squash commits that are already on `main`. Lovable keeps its own copy of that branch; rewriting it makes the next sync replace Lovable's copy (it saves a backup first).
- The README still says "Continue developing this project in the Lovable editor". That pitch is stale. Implementation is GitHub PRs. Lovable remains the control plane that applies SQL and deploys functions until the backend move is decided.

## 3. Project knowledge (verbatim from Lovable — this was the project prompt)
```
Purpose: A game based on Unnamed SDVX clone, itself based on KShootMania and SDVX

Rule
- when planning/implementing gameplay features, refer to USC code to make the feature as close to the USC equivalent as possible (clone the logic as is where possible)

External references
- USC documentation: https://unnamed-sdvx-clone.readthedocs.io/en/latest/index.html
- USC git repository: https://github.com/Drewol/unnamed-sdvx-clone
- SDVX terminology: https://www.sdvx.org/en/terminology/termsandvocab
- .ksh chart format documentation: https://www.sdvx.org/en/charting/kshfile
- charting documentation: https://www.sdvx.org/en/charting/guide 

Intended scope of features
- Completely skinnable GUI
- Keyboard/controller based menu navigation
- OGG/MP3 Audio streaming (with preloading for gameplay performance)
- Uses KShoot charts (*.ksh) (1.6 supported)
- Functional gameplay and scoring
- Saving of local scores
- Autoplay
- controller support
- Changeable settings and key mapping
- Supports new sound FX method (real-time sound FX) and old sound FX method (separate NOFX & sound effected music files)
- Song database cache for near-instant game startup (sqlite3)
- Song database searching
- Song select UI/Controls to change HiSpeed and other game settings
```

### The core rule
> **When planning or implementing gameplay features, refer to USC's code and clone its logic as closely as possible.**
The owner repeats this as **"REFER USC"** on almost every gameplay request and once said *"Closeness to the original USC logic is No.1 priority."* Before changing timing, scoring, lasers, camera, gauge, practice mode or radar: open the matching USC source (`Main/src/Scoring.cpp`, `Camera.cpp`, `BeatmapPlayback`, `Game.cpp`, the radar code) at https://github.com/Drewol/unnamed-sdvx-clone, port the logic, and say in your commit/PR which USC file/function you matched. Don't "invent" assist, smoothing or grace mechanics — several such inventions were the cause of bugs that had to be reverted (see §8).
Visual references the owner uses: SDVX EXCEED GEAR look; sdvx.org compendium (gauge options, scoring); sdvx.in / sdvxindex.com for chart references.

## 4. How to run / test
```bash
npm i            # bun.lock and package-lock.json are both committed; npm is fine
npm run dev      # Vite on http://localhost:8080 (host "::")
npm run build    # production build (also: build:dev)
npm run lint     # eslint (many pre-existing warnings, ignore)
npx tsc --noEmit -p tsconfig.app.json   # type check (Lovable ran this after every change)
npm test         # vitest: publicBase, gameSettings (offset, sensitivity, effect gain), cameraController.
VITE_BASE=/webvoltex/ npm run build && VITE_BASE=/webvoltex/ npm run preview
                 # Pages build. Open http://localhost:4173/webvoltex/
```
- `.env` is committed and holds only public values (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` anon key, `VITE_SUPABASE_PROJECT_ID`). No secrets are needed to run the app. Cloud features (sign-in, saved charts, Nautica) hit the live Lovable Cloud backend.
- **There are essentially no automated tests.** Gameplay logic (`laserEngine`, `gameEngine`, `kshParser`, `cameraController`, `chartRadar`, `practiceMode`) is pure TypeScript with no DOM, so it is easy to unit-test with vitest. Adding regression tests for the parser and laser/gauge engines is the highest-value infrastructure task (most past bugs were silent timing/parse errors).
- Dev checklist for gameplay changes: load the built-in demo chart and the laser-only debug chart (both generated in code), import a real chart zip (an ogg + `.ksh` + `jk_*` jacket), test keyboard, mouse-poll and gamepad modes, and test portrait + landscape (the owner plays on an iPad, also phone and desktop Firefox/Chrome).

## 5. Architecture map
```
src/
  main.tsx, App.tsx          BrowserRouter basename from lib/publicBase.ts (unset at `/`, `/webvoltex` when Vite base is `/webvoltex/`). Routes: "/" -> Index, "/auth" -> Auth, "*" -> NotFound
  pages/Index.tsx            screen state machine: start -> select -> game -> result.
                             SongSelect stays mounted (display:none) during game/result so loaded lists persist.
  pages/Auth.tsx             email+password sign in / sign up ("Continue without account"). signUp emailRedirectTo = authRedirectUrl()
  hooks/useAuth.ts           Supabase session hook
  components/
    StartMenu.tsx            Play / Settings / Sign in (USC-style); keyboard + gamepad navigation
    SongSelect.tsx  (~97KB)  Local / Cache / Cloud / Nautica sources, import (files, zip, folder, drag&drop),
                             search, sort, group (artist/level/grade/radar), list/grid, pagination, favourites,
                             inline START / PRACTICE / UPLOAD / DELETE on the focused song
    GameCanvas.tsx  (~93KB)  THE game: game loop, input wiring, audio, judging, highway + laser + HUD rendering,
                             camera application, practice-mode loop, pause menu, preload bar. One giant component.
    ResultScreen.tsx         grade, score, EX, accuracy table (CHIP/LONG/TSUMAMI), early/late, mean ms; saves score
    SettingsMenu.tsx (~61KB) tabs: Input / Menu Nav / Game / Audio / Calibration(Offset); rebinding; raw input visualiser
    PracticeMenu.tsx         in-game practice panel (press P)
    SongBackground.tsx       animated vector backgrounds: forest, fireworks(tunnel), sea, stadium(stage), horizon
    NemsysHud.tsx            SVG controller "booth" under the judgement line (BT/FX pads, VOL dials)
    RadarChart.tsx, LazyJacket.tsx, PagerBar.tsx, menu/{MenuShell,NeonPanel,HexButton,HudHeader}.tsx
    ui/                      shadcn components (generated)
  lib/
    kshParser.ts             KSH -> Chart (notes, laser segments, bars, bpmChanges, camera events, meta). Key file.
    gameEngine.ts            judging, score/EX/grade, gauge (USC gauge params), hold + laser tick scoring
    laserEngine.ts           USC-faithful laser cursor/assist/slam scoring (port of Scoring.cpp m_UpdateLasers)
    cameraController.ts      KSH camera events (zoom_top, zoom_bottom, tilt, rotation_speed) + laser roll + CSS transform
    inputManager.ts          keyboard / mouse+keyboard / mouse-poll / Gamepad API -> BT, FX, knob deltas
    settings.ts              GameSettings, defaults, per-input-mode bindings, localStorage key `sdvx-web-settings`
    practiceMode.ts          practice settings, success/fail evaluation, auto speed-up
    chartRadar.ts            6-axis radar (notes, peak, tsumami, tricky, handtrip, onehand)
    chartCache.ts            IndexedDB (`sdvx-web-charts`) cache of imported/Nautica charts
    cloudCharts.ts           Supabase charts/scores access, audio LRU cache, thumbs, index, upload/dedupe, sort
    cloudSettings.ts         pull/push `user_settings` (debounced 800 ms)
    imageCompress.ts         WebP ~96px thumbnail generator
    laserInput.ts            button vs laser clocks, key/controller knob scale (USC Input.cpp / Scoring.cpp)
    effectAudio.ts           master × effectVolume gain; fx-l_se sample names; song vs sample split
    effectPlayer.ts          slam / clap / FX-chip playback (USC Game.cpp InitSFX). Skin wavs in src/assets/sfx/
    publicBase.ts            Vite BASE_URL -> React Router basename + Supabase email redirect URL
  integrations/supabase/     client.ts, types.ts (GENERATED - don't hand-edit), previewAuthStorage.ts (Lovable preview shim)
supabase/
  config.toml                only `project_id = "xnshkcppprzikozlveil"`
  functions/ksm-proxy/       Deno edge function (Nautica proxy)
  migrations/                5 SQL files (below)
.github/workflows/deploy-pages.yml   push to main -> build with VITE_BASE=/webvoltex/ -> deploy-pages
vite.config.ts               base from VITE_BASE (default `/`). Production build copies dist/index.html to dist/404.html
.lovable/plan.md             last plan Lovable wrote (slam join geometry) - historical
```

### Game loop & timing
- Chart time is audio-driven: while an `<audio>` element exists, time = `audio.currentTime` (+ offsets). A past bug used `performance.now` once audio paused/ended and froze the last bars; `audioEndedRef` now lets time advance after `ended` so the chart can finish and go to results.
- Logic runs every frame; **rendering can be throttled** by `framerateCap` (0 = uncapped; 60/120/144/240). Input/scoring must stay frame-accurate regardless.
- Offsets (`settings.ts`): `audioOffset` (inside chart time), `inputOffset` (buttons only), `laserOffset` (laser cursor, slam window and laser ticks only — USC `Scoring.cpp` `m_laserOffset`, same sign as the button offset), `visualOffset` (default −30 ms; **negative = notes drawn earlier**; this sign was inverted once). KSH `o=` offset: larger `o` makes judgments later → `chartTime = audioTime − o`. Visuals do not use `laserOffset`.
- Lane speed: `HI-SPEED` (default; hi-speed 1.0), `CONSTANT`, `MMOD` (target 4.0, peak-BPM ceiling). Scroll position uses cumulative `beatsAt(t)` so BPM changes don't desync.
- No countdown: song start waits for audio preload (progress bar, 20 s safety cap). Restart is instant.

### Chart parsing (`kshParser.ts`)
- Handles BT chips/holds, FX chips/holds (`2` = chip, other non-`0` = hold start), lasers (`0-9A-Za-z` 51-step alphabet `LASER_CHARS`; `:` continuation; `laserrange_l/r=2x` → `wide` out-of-bounds lasers), `beat=`, `t=` (ranges take last number), inline BPM, camera commands, `bg`/`layer`, `o`, difficulty normalisation, jackets.
- Time advances **tick-by-tick using the current BPM** and each measure is **pre-scanned for `beat=`** before its length is computed (a past desync of 210 ms/bar came from getting this wrong).
- Difficulty names: numeric KSH index 0/1/2/3/4 → NOV/ADV/EXH/INF/INF, aliases map to NOV, ADV, EXH, MXM, INF, GRV, HVN, VVD, XCD, ULT; filename hints in SongSelect override. Display order NOV→ADV→EXH→MXM→INF/GRV/HVN/VVD/XCD/ULT.
- Not parsed/implemented: split/invisible lane specials, real-time sound-FX parameters (`fx-l`, `filtertype`, etc.), stops.

### Scoring (`gameEngine.ts`)
- Windows (ms): S-CRITICAL 21.5, CRITICAL 46, NEAR 92, ERROR 150. Score = `10,000,000 × (CRIT-weighted + NEAR×0.5) / total objects` where total = CHIP + LONG + TSUMAMI ticks. EX: S-CRIT/CRIT 2, NEAR 1. Grades: S ≥ 9.9M, AAA+ 9.8M, AAA 9.7M, AA+ 9.5M, AA 9.3M, A+ 9.0M, A 8.7M, B 7.5M, C 6.5M, D.
- Terminology in UI must be **CHIP / LONG / TSUMAMI**.
- Gauge types: EFFECTIVE, EXCESSIVE, EXCESSIVE+ARS, MAXXIVE, MAXXIVE+ARS with ARS fallbacks. `computeGaugeParams(chart)` precomputes `shortGaugeGain`, `tickGaugeGain`, `missDrain` from `countMapTotals` (USC `MapTotals`).
- **Tick model (USC `m_CalculateTicks`)**: `tickInterval = 4·(60000/bpm) / (16 / 2^max(floor(log2 bpm) − 7, 0))` ms. Hold ticks and laser ticks both fire on this cadence (`processHoldTicks`, `processLaserScoringTicks`). Never score lasers per frame (that made the gauge rise ~70× too fast).

### Lasers (`laserEngine.ts`) — read the header comment
- Constants (USC): `LASER_DISTANCE_LENIENCY = 1/3.5 ≈ 0.286`, `ASSIST_LEVEL 1.05` → `ASSIST_TIME ≈ 0.105 s`, `ASSIST_PUNISH 1.7`, `ASSIST_CHANGE_EXPONENT 1.5`, `ASSIST_CHANGE_PERIOD 100 ms`, `SLAM_HIT_WINDOW ±67 ms`.
- Behaviour: knob delta moves a cursor (0–1); input in the correct direction is **clamped so the cursor can't overshoot the target**; assist timer recharges only when `inputDir == moveDir` and cursor is within leniency, drains otherwise; straight sections lock to target; hit = `|cursor − target| < leniency`; **slams need the correct direction within the window and are never auto-tracked**.
- `isSlamSegment(a,b,bpm)` is the single shared slam classifier (≤ `60000/bpm/8` ms and value changes). Renderer, scoring and camera must all use it.
- Sensitivity: `mouseSensitivity` default ×9 (slider to ×50) for mouse knobs only. `keyLaserSensitivity` default 3 (USC `Key_Sensitivity`, slider 0–20) scales the keyboard step; 3 keeps the old 0.05 per key press (one step, not hold-to-spin). `laserSensitivity` default 1 (USC `Controller_Sensitivity`, slider 0–20) scales the gamepad axis delta; 1 keeps the old ×0.1.

### Camera (`cameraController.ts` + `GameCanvas.tsx`)
- Port of USC `Camera.cpp` `Tick` / `SetTargetRoll` / `SetSpin` / `PitchScaleFunc` / `GetZoomedTransform`, plus `LineGraph::ValueAt`. `ZOOM_POW 1.65`, `MAX_ROLL_ANGLE 10°`, `PITCH_UNIT 15°`, base viewing pitch `rotateX 56°`, perspective `620px`.
- Zoom (`zoom_top` / `zoom_bottom` / `zoom_side`) and `center_split` are **linear graphs** between commands (chart integer / 100). Two commands on the same tick are a slam. There is no `;duration` and no post-smoothing layer. `zoom_top` is pitch (positive stands the highway up). `zoom_bottom` is a dolly (`translateZ`). `zoom_side` shifts the track. `center_split` opens a one-lane gap per 100.
- Laser roll uses **chart** laser positions, not the cursor. USC contribution: left `-pos`, right `1-pos`. Crit-line and highway roll ease at a constant speed (`LerpTo`, `rollSpeed 4`), not an exponential snap. Tilt modes: `zero` / `normal` / `bigger` / `biggest` = 0 / 1 / 1.75 / 2.5 × the 10° roll. Default is **normal**. `keep_*` holds the extreme. Numeric `tilt=` is manual tilt (1 = −10°), lerped, and a same-tick pair snaps. Deprecated `big` and `keep` follow the KSH spec (`bigger`, `keep_bigger`).
- Terminal slams kick the roll toward the tail for ~100ms, then the roll is ignored for another ~100ms (USC `SetSlamAmount`). Spins are the lane-spin suffix on the slam tick: `@(`, `@)`, `@<`, `@>`, `S<`, `S>` (and `S(` / `S)`). Laser bank is a 3D roll **after** pitch (`rotateZ(laser) … rotateX(pitch)`). The lane spin is a separate screen-space `rotate()` **outside** the perspective, around the judgement line, so the lane stays face-up instead of turning edge-on. The EXCEED GEAR deck and the highway canvas (metal judgement bar, its end orbs, and the CRITICAL/NEAR/ERROR hit effects) are children of that spin wrapper and of the pitch/zoom group, anchored on the critical line, so the deck stays with the bar through roll, zoom and spin. Nemsys (classic skin) stays outside the spin, on its own pitch and laser roll. Do not clamp roll to ±20°. Do not fold the spin back into `rotateX() rotateZ()` on the raw 2400px plane — that sends it off screen.
- Where USC and EXCEED GEAR differ, EG wins. The differences are commented at the top of `cameraController.ts` (spin on the chart clock even if the slam is missed, half-spin degrees, rotation count, swing defaults, deprecated tilt names, float `center_split`, pre-167 zoom clamp).

### Rendering (`GameCanvas.tsx`)
- Two separately scaled layers: **highway** (CSS 3D transform from camera, including the EXCEED GEAR deck) and **HUD** (flat; gauge, score, BPM, title, jacket, chain; snaps to viewport edges in landscape). HUD must never inherit the camera transform. Nemsys is drawn with the highway's pitch and laser roll, but it is not inside the lane spin.
- Geometry constants: `TRACK_W 360` = 6 columns `[laser|BT×4|laser]`, `LANE_W = TRACK_W/6`, `HW_H 2400` (long highway = more lookahead; user kept asking for more), `JUDGE_Y = HW_H − 60`, `LASER_OVERFLOW 180` (room for out-of-bounds lasers), `LASER_BODY_HALF_W = LANE_W/2` (USC fixed horizontal width, not perpendicular normals), `SLAM_TAIL_PX 36`. Landscape zoom default 1.3 (1.0–1.5).
- Z-order: FX under BT, FX chips drawn after BT longs (BT chip must stay readable), BT longs inset 12% each side and translucent (~0.78 idle/0.9 held) so lasers show through, slam arrow on top of lasers.
- Laser drawing: one `Path2D` body per laser (sweep polygons + slam rects + tail nub as ONE closed shape; **mind winding order** — opposite winding under `nonzero` fill creates holes), colour-matched glow, white pulse on each 16th, same-colour seams removed via offscreen layer + `destination-out`. Slam is a perpendicular bar with a straight segment; slam→sweep join starts at slam top edge along sweep tangent.

### Input (`inputManager.ts`, `settings.ts`)
- Modes: `keyboard` (BT SDKL, FX C ",", knobs W/E and O/P, pause Esc, start Space), `mouse+keyboard` (BT DFJK, FX CM, knobs Q/W/O/P), `mouse+keyboard-poll` (per-frame mouse position poll: horizontal→L knob, vertical→R knob, vertical inverted by default, sensitivity ×9), `gamepad` (Gamepad API; BT 0–3, FX 4–5, axes 0/1; deadzone 0.15; the pad is only exposed after a first button press; owner uses a YuanCon SDVX Lite 3 in HID mode).
- Per-input-mode binding sets (`perInputModeBindings`), menu-nav bindings with keyboard+gamepad pairs, rebinding by detection.
- **Gotcha:** saved settings in `localStorage['sdvx-web-settings']` override new defaults (merged by `mergeWithDefaults`). When you change a default, tell the user to reset settings or add a migration.

### Audio
- HTMLAudioElement streaming of OGG/MP3 with preload progress; `masterVolume` applied to the song only. `effectVolume` (default 80) scales slam, clap and FX-chip samples under master: gain = master × effect × per-chip volume (USC `SetGlobalVolume(Master)` × `FXVolume` × `SlamVolume`; FXVolume has no USC slider and stays 1, so this slider is the slam/clap control). Samples: built-in skin set (`laser_slam`, `clap` / `clap_impact` / `clap_punchy`, `snare`, `snare_lo`) plus other names from local folder/zip files that are not the song. **No real-time FX** (no `fx-l=` DSP). Custom samples are not stored in the cloud. The no-audio metronome click is separate and does not use `effectVolume`.

### Practice mode (`practiceMode.ts`, `PracticeMenu.tsx`)
Press **P** in-game (only when launched in practice). Start bar / end bar (0 = to end), ±ms fine offsets, lead-in, playback speed (audio + chart), disable lane-speed changes, loop mode off / section-end / on-failure (lead-in default 4 bars), success metric none/grade/score/errors/nears/miss+good, speed-up after N consecutive successes, fail maintain/decrease.

### Radar (`chartRadar.ts`)
Notes / peak (highest 4 s density) / tsumami / tricky (16th-grid irregularity) / handtrip / onehand. Computed client-side, cached per chart; used for grouping ("By Radar" = dominant axis). Weights were lowered several times and **do not match SDVX radar values yet**.

### Backend (Supabase / Lovable Cloud)
Tables (all RLS on):
- `charts`: `id, user_id, title, artist, difficulty, level, bpm, ksh_content, audio_data BYTEA (hex-encoded ogg/mp3), jacket_url TEXT (data URL), jacket_thumb TEXT (~96px WebP data URL), source_url, note_count, chart_source ('local'|'nautica'), created_at, updated_at`. SELECT for any authenticated user; INSERT/UPDATE/DELETE own rows only. Indexes on user_id, title, artist, level, created_at, chart_source, (user_id,title,artist).
- `scores`: `id, user_id, chart_id→charts ON DELETE CASCADE, score, grade, ex_score, max_combo, gauge, gauge_type, cleared, judgments JSONB, created_at, last_played_at`. Own rows only (select/insert/delete; no update).
- `user_settings`: `user_id PK, settings JSONB, timestamps`. Own row only.
- No Storage buckets are used: audio and jackets live inside Postgres columns. List queries must **not** select `ksh_content`/`audio_data` (use `CLOUD_LIST_COLS`/`CLOUD_INDEX_COLS`, lazy per-id fetchers); legacy thumbs >30 KB are ignored.
- Edge function `ksm-proxy` (`verify_jwt` is the platform default, config.toml has no override): `{action:'search', query, page}` → `https://ksm.dev/app/songs?page=&search=`; `{action:'download', chartId}` → song details → `cdn_download_url` zip returned **base64 in JSON**. Exists because ksm.dev has no CORS for browsers. Nautica's server-side search is unreliable (returns recent uploads), so SongSelect filters client-side over loaded pages.
- Auth: email/password via Supabase Auth. `Auth.tsx` still contains a sign-up form, but **new sign-ups were "hard blocked at backend"** on 2026-04-17 (a Lovable Cloud auth setting; not visible in the repo, verify before relying on it).

## 6. Conventions and gotchas learned in Lovable history
1. **USC first** (see core rule). If USC source is not at hand, the previous agent guessed from docs and was wrong at least twice (it first claimed USC was direction-based, then position-based).
2. One shared source of truth per concept (slam classification, tick intervals). Duplicated heuristics between renderer, engine and camera caused repeated "fixed it again" loops.
3. Visual fixes the owner asked for are very specific; read his wording in `lovable-prompts.md` before touching laser/slam visuals. Slam seams took ~30 attempts.
4. Don't patch symptoms for rendering seams (tails, bridges) — fix the geometry/winding. Three bridge variants were reverted.
5. Camera: never let the highway leave the viewport (clamps), never couple HUD to camera.
6. `integrations/supabase/client.ts` and `types.ts` are generated by Lovable. Schema changes are new migration files plus a Lovable chat apply step (§2). Agents have no Supabase CLI credentials for this project, so do not try to regenerate types with the CLI. Update `types.ts` only so the client compiles, and expect Lovable to overwrite it when it applies the migration.
7. Prefer fast paths in the frame loop: Nemsys updates the DOM directly (no React state per frame). Keep per-frame React re-renders out of `GameCanvas`.
8. Large `Uint8Array` → base64 must be chunked (32 KB) — spreading into `String.fromCharCode` overflows the stack (hit twice: edge function and client).
9. TS lib mismatch: `Uint8Array<ArrayBufferLike>` is not a `BlobPart`; cast (`as BlobPart`).
10. Lovable had a `.lovable/plan.md` + question-card workflow; ignore it in Cursor but keep the plan for the slam-join design.
11. Dates in the docs are Melbourne time. The owner is in Australia/Melbourne.

## 7. Feature status vs the intended scope
Intended scope (from project knowledge) → status:
| Intended feature | Status |
|---|---|
| Completely skinnable GUI | **Not started.** Look is hard-coded (arcade/neon theme + 5 song backgrounds). Lovable noted "no theme system exists". |
| Keyboard/controller menu navigation | **Mostly** — menu-nav bindings (KB+gamepad pairs) and start menu done; song-select focus handling not verified |
| OGG/MP3 streaming w/ preload | **Done** (HTMLAudioElement + preload bar). Cloud audio is fetched lazily with a ~100 MB LRU. |
| KSH charts (1.6) | **Mostly.** Missing: split/invisible lane specials, FX/filter parameters, stops; other 1.6 fields unverified |
| Functional gameplay & scoring | **Done, still being tuned** (see §8 open items) |
| Saving local scores | **Partial.** Scores save to Supabase only when signed in; there is no local-only score store (IndexedDB holds charts, not scores) |
| Autoplay | **Done** — OFF / LASER / BUTTON / ALL |
| Controller support | **Done** (Gamepad API, detection-based binding, raw input visualiser, YuanCon troubleshooting) |
| Changeable settings & key mapping | **Done** (cloud-synced when signed in) |
| Real-time sound FX / old NOFX method | **Not started** |
| Song DB cache (sqlite3) | **Replaced:** IndexedDB chart cache + Supabase `charts` index. No sqlite. |
| Song DB searching | **Done** (local filter, cloud index search) |
| Song select to change HiSpeed & game settings | **Partial** — settings menu is reachable from song select, but no hi-speed control on the song-select screen itself (grep finds none) |
Beyond scope, built: practice mode, chart radar, Nautica browser, cloud library, difficulty grouping, backgrounds, Nemsys HUD, start menu, per-input-mode bindings, framerate cap, MMOD.

**Requested in the 04-17/18 menu-overhaul list but never built** (checked against `SongSelect.tsx` on `main`): **favourite songs** (and favourite sort), sort by clear/not-clear and rank (current sorts: date added, title, artist, level, score, grade, last played; asc/desc toggle exists), group by clear (current groups: none, artist, level, grade, radar), the **A–Z / 20–1 side-scrollbar** with click-to-snap letters, radar-attribute grouping is done but "group by highest attribute" UI is only partly verified, split/invisible-lane `.ksh` specials, **Volforce**. Pagination (12/page) exists for ungrouped lists.

Code present but **not effective** (grep of `src/` on this branch, 2026-12-06, updated after the settings wiring):

- `.ksh` `wide` lasers: the parser stores `laser.wide` from `laserrange_l/r`, and `GameCanvas` `laserToX` stretches the drawing by that multiplier. `laserEngine.ts` never reads `wide`, so assist and hit tests stay on the raw 0–1 sample. Not "wired in the engine". Not play-tested here.
- Real-time FX (`fx-l=` / `fx-r=` DSP on the song) is still not implemented. `fx-l_se` / `fx-r_se` chip samples are. Chart-header `chokkakuvol` is not applied to the slam sample (USC stores it on the beatmap; the sample path uses the user slam/FX volume).

## 8. Known open bugs, unresolved requests and user complaints
1. **Volforce + Firefox lag (last request, 2026-05-11, never done).** Owner wants (a) fix Firefox lag (unknown where: gameplay highway vs song select — Lovable asked, got no answer), (b) a **Volforce** system for *official* SDVX charts, "REFER USC", with the "is this chart official" test undecided (options offered: tag in title/effect, a cloud `official` flag, or all charts). Lovable's formula notes (unverified): VF ≈ level × score-coefficient × clear-coefficient × grade-coefficient; top-50 sum ≈ 23 at max.
2. **Cloud list refreshes after a song** — the owner asked for no refresh after play (score updated in place); Lovable's 04-20 reply said this was **not finished**, plus: batch-load KSH for visible groups when radar grouping is on (otherwise un-fetched groups sort under "Unknown"), and regenerate oversized legacy thumbs for existing rows. Never revisited.
3. **Radar values don't match SDVX** (tsumami / tricky / hand-trip / one-hand inflated; reduced 04-20 and 04-21, never confirmed).
4. **Slam→sweep rendering and same-colour overlap artefacts** were still being reworked on 04-27 (winding-order fix `dd141ec`); no later confirmation. Re-test dense slam charts (e.g. bar 46 of the chart in prompt 170).
5. **Laser assist feel / gauge speed** — final changes on 05-03 made assist match USC exactly (no grace window, no direction-change bonus) and fixed laser ticks to the BPM cadence; the owner then widened mouse sensitivity (×50) instead of reporting success. Treat as "believed fixed, unconfirmed". Verify gauge against USC for a few charts, and that wiggling the knob behaves like USC.
6. **`wide` lasers** are drawn, not scored, with the multiplier. `laserOffset`, `keyLaserSensitivity`, `laserSensitivity` and `effectVolume` are wired (see §5). Not play-tested. Keyboard lasers are still one step per key press, not USC's hold-to-spin.
7. **Camera**: lane spin, zoom graphs, tilt keep/manual and slam kick now follow USC `Camera.cpp` with the EG differences listed in `cameraController.ts`. Phone framing of a full spin was checked with a projected-point test (far end stays inside ~450px) plus the `/camera-lab` stills; it has not been played on a physical phone.
8. **Existing cloud charts saved before 05-06** have wrong audio if the zip contained `preview.wav` first (needs re-download). Legacy `jacket_thumb` rows copied from full-size `jacket_url` (the backfill migration just copied) are huge.
9. **Cloud integrity**: Nautica→cloud saving only logs a warning when audio/jacket are missing (05-02).
10. **Security notes**: any authenticated user can SELECT every chart row including `audio_data`; `.env` with the anon key is committed (normal for Supabase anon keys, but RLS is the only protection). Sign-ups blocked in the backend (unverified).
11. Auth redirect: `signUp` calls `authRedirectUrl()` in `src/lib/publicBase.ts`. Base `/` still sends `window.location.origin` (no trailing slash), so the existing Lovable allow-list entry still matches. A Pages build sends `https://gey1.github.io/webvoltex/`. **Adding that URL in Lovable Cloud / Supabase Authentication → URL Configuration is still a manual step** (`https://gey1.github.io/webvoltex/**`, and keep `https://webvoltex.lovable.app/**`). The code cannot do it. Sign-ups may also still be hard-blocked in Lovable Cloud (item not visible in the repo; not re-checked against the live project).
12. BrowserRouter deep links: the production build copies `index.html` to `404.html`, and the router basename follows Vite `base`. A direct load of `/webvoltex/auth` and `/webvoltex/missing-page` was checked against a Pages-style static server (404 status, SPA HTML, in-app 404, Return to Home stays under `/webvoltex`). `vite preview` serves the same routes with its own history fallback. This does not go live until Pages source is GitHub Actions and the private-repo plan allows Pages (see §9).
13. Tests: `example.test.ts` is still a stub. `publicBase.test.ts` covers basename and the email redirect URL. `gameSettings.test.ts` covers laser offset, knob sensitivity and effect gain. `cameraController.test.ts` covers zoom, tilt, roll and spins. Gauge and assist still have no tests.

## 9. Lovable-only dependencies and migration notes
- **Lovable Cloud = Supabase project `xnshkcppprzikozlveil`.** Auth config (sign-up block, redirect URLs, email templates), migration apply, and edge-function deploy are done through Lovable, not from this repo's CI. Pushes to `main` sync the files into Lovable and stop there (§2). There is no Supabase CLI access in the repo. Moving off Lovable Cloud is planned and not decided; Lovable documents no automatic migration to a Supabase project the owner owns.
- **No Lovable AI gateway usage** (no AI calls in the app). No Lovable-hosted storage; no secrets.
- Dev-only Lovable packages: `lovable-tagger` (Vite dev plugin in `vite.config.ts`), `@lovable.dev/vite-plugin-dev-server-bridge`, `@lovable.dev/vite-plugin-hmr-gate`. Safe to remove once Lovable editing is abandoned.
- `src/integrations/supabase/previewAuthStorage.ts` brokers auth to the Lovable editor via postMessage on `lovable.app`/`lovableproject.com` hosts and falls back to `localStorage` elsewhere — harmless on GitHub Pages.
- README still opens with the Lovable editor pitch. It also has a **GitHub Pages** section (workflow, `VITE_BASE`, private-repo / GitHub Pro requirement, and the redirect-URL manual step).
- Build hosts: https://webvoltex.lovable.app (Lovable publish, base `/`) and, after Pages is enabled, https://gey1.github.io/webvoltex/ . The Pages workflow is `.github/workflows/deploy-pages.yml` on push to `main`. One-time: Settings → Pages → Source = GitHub Actions. This repo is private, so GitHub Free will not serve it; a personal account needs GitHub Pro, or the repo has to be public. A Pro site is still public. The anon key in `.env` is already a public client key.

## 10. The owner's working style
- Very terse, imperative prompts; lots of lower-case and typos; frequently several unrelated asks in one bullet list; often "investigate and fix?" and "find why & fix" — wants **root cause**, not another patch (e.g. "find out why earlier fix does not work and fix").
- Says **REFER USC** constantly; judges quality by "does it feel/look like the real USC/SDVX".
- Iterates visually in rapid small steps (many consecutive prompts ≈ minutes apart) and reports precisely what he sees ("lasers at slams too thin… half as thin as normal lasers", "move nemsys down… top of nemsys needs to sit just under the line").
- Plays on **iPad** (portrait and landscape), also phone and desktop; uses a **YuanCon SDVX Lite 3** controller and a **mouse-poll** mode (mouse as knobs); cares about Firefox performance.
- Will answer multiple-choice questions fast and expects a decision; vague asks (e.g. "Nemesis design", "continue menu overhaul") stall — ask one clarifying question or propose a concrete default.
- Wants big features phased but done "in one pass, all items"; expects regressions to be reverted cleanly when he says "revert …".
- Lovable's workspace knowledge made its agent reply in terse "caveman" style (not a requirement for Cursor).
- Keep replies short and factual; show what changed and how to verify.

## 11. Suggested next steps for a Cursor agent
1. Finish Pages by hand: enable GitHub Actions as the Pages source, satisfy the private-repo plan (Pro, or make the repo public), and add `https://gey1.github.io/webvoltex/**` to the Lovable Cloud auth redirect list. The code for base, basename, `404.html`, and `emailRedirectTo` is already on this branch.
2. Add vitest coverage for `kshParser` (BPM/time-signature/offset cases), `laserEngine` (assist/slam), `gameEngine` (tick intervals, gauge).
3. Close §8 items 1, 2 and the remaining part of 6 (Volforce + Firefox profiling, cloud list refresh, score `wide` lasers). `laserOffset` / key and controller sensitivity / `effectVolume` are wired.
4. Split `GameCanvas.tsx` (≈2,100 lines) into render/loop/input modules once tests exist.
5. Leave the backend on Lovable Cloud. A move to an owner-controlled Supabase project is planned and not decided (§2). Do not start it.

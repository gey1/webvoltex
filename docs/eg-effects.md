# Exceed Gear laser and hit effects

## What the Pulse Laser frames show

28 cropped frames from a phone filming an arcade cabinet playing Pulse Laser EXH (`7JmApbRCo4g`). They are soft, and they are separate notes, not a timed burst. The area under the monitor is the physical controller, not an in-game deck render. Slam, a missed laser, and a rolled or spun highway were not in this batch.

- **Critical line.** A thick metal bar across the lanes, bright along the middle, with a coloured orb at each end. Lasers meet that bar. A small white triangle sits on the bar as the cursor.
- **Held laser.** Nearly solid cyan or pink, a white core, a wide bloom, and a spark burst where it touches the bar. An approaching laser is the same colour but the cursor is a separate arc, not yet on the body.
- **BT critical.** The word CRITICAL above a yellow-white orb on the bar, with a bright column up that lane.
- **FX critical.** A tall orange column, wider than a BT lane, plus the same kind of orb. The orange stays up the lane, not a short flash.
- **Near.** The word NEAR, and a dimmer blue-white orb. Smaller than a critical.
- **Error.** The word ERROR in the lane. The one frame still has a neighbour's orange beam, so it is not a clean "nothing else" miss.
- **Hold.** The orbs stay on the bar while the long note is held. An orange FX column stays lit.
- **Chain.** Large digits in the middle of the highway, with CHAIN above them. The gauge is a thin bar on the right.

The timings below are still USC's, which is what the code uses. The frames changed the shapes: metal bar, white core, word plus orb, tall orange FX column, hold orb.

Frame timings below are the ones this skin draws. They come from Unnamed SDVX Clone’s renderer (`Main/src/Track.cpp`, `Main/include/Track.hpp`, `Main/src/TrackEffects.cpp`, `Main/src/Game.cpp`, `Main/src/LaserTrackBuilder.cpp`, `bin/skins/Default/shaders/laser.fs`), which is the project’s required reference and which comments the arcade states by name. A direct download of arcade footage was blocked (YouTube asked for a sign-in, and the public Piped/Invidious mirrors did not serve the file), so these notes are from that source rather than from a frame grab of a cabinet capture. RemyWiki’s EXCEED GEAR page only adds that the Valkyrie model’s “note beams, explosions, and analog chains” are a cosmetic layer on top of the same judgements.

60fps frame = 16.7ms. USC writes the button-beam timings as fractions of 60.

## Laser body

| State | USC signal | What you see | This skin |
|---|---|---|---|
| Not yet at the critical line | `objectGlow = 0.6`, `hitState = 1` | Solid colour, medium glow, no strobe | alpha 0.55, soft glow |
| Cursor on the laser | `objectGlow` triangle 0.5–1.0 every 100ms (10Hz), `hitState` 2/3 | Bright ribbon, white core, glow breathes | alpha 0.78–0.98, white core, wide glow |
| Cursor off a laser that has already started | `objectGlow = 0.4`, `hitState = 0` | Dim, and the shader comment says a 20Hz flicker | alpha flips 0.40 / 0.14 every 25ms |

Colour stays the user’s laser colours (default cyan left, magenta right). The body is still the existing fixed-width ribbon. Glow is drawn around it, stronger while held.

## Head, cursor, tail

- **Entry tail.** USC `GenerateTrackEntry` hangs a tail off the first point, length = texture aspect × laser width. Drawn only when the segment has no previous piece. This skin adds a short tail above the existing start cap.
- **Exit tail.** USC draws an exit only on a slam with no next segment (`GenerateTrackExit`). The existing 36px slam nub is that tail.
- **Cursor.** A triangle on the critical line, apex up the highway. While tracking it is opaque with a white inner triangle. While the laser is active but missed it strobes with the 20Hz miss. After the laser ends, USC fades the pointer with `1 - clamp(timeSinceLaserUsed/0.5 - 1, 0, 1)`: full for 0.5s, then gone over the next 0.5s.
- **Slam shape.** A bar perpendicular to the highway, thickness `slamDuration = 50ms × SlamThicknessMultiplier`, plus corner wedges so the bar meets the sweep. Unchanged geometry. On a tracked slam a white flash sits on the bar for 50ms (about 3 frames) and an explosion bursts along the bar (USC `CreateExplosionEmitter`: 0.2s, life 0.22–0.3s, scale 1→0.4).

## Sparks while tracking

USC `CreateTrailEmitter`, only while `IsLaserHeld`:

- about 250–300 particles/second
- life 0.17–0.2s
- start size 0.25–0.4, scale 2→1
- colour = laser colour × 0.7
- velocity up the track, slight gravity

This skin spawns the same life and colour at the cursor, capped so a long hold does not allocate without bound. Hold notes use `CreateHoldEmitter`: BT white, FX orange (`HSV 20°, 0.7, 1`), 50–100/s, life 0.10–0.15s, for as long as the lane is held.

## Chip and long hit marks

USC `ButtonHitEffect` (the lane beam), delayed-fade mode, which is the SDVX-style setting:

| | BT | FX |
|---|---|---|
| Full brightness | 4/60 s (67ms) | 3/60 s (50ms) |
| Then linear fade | 4/60 s | 3/60 s |
| Beam height | 2× | 1× |
| Peak alpha scale | 0.6, rising toward 0.85 at high lane speed | 0.45, and the shader halves it again (`yMult/2`) |

So an FX hit is wider (two lanes), shorter, and dimmer than a BT hit. The beam grows out of the critical line and fades up the lane.

The judgement mark (`ButtonHitRatingEffect`) is separate from the beam:

- Critical / S-Critical: 0.30s. Size starts at 1.4× and shrinks with `1 + 0.4 t (2-t)` where `t` is remaining life. Brightness wobbles `cos(t × 12) × 0.5 + 1` (about two cycles). Alpha fades with remaining life.
- Near: same family, shorter (0.20s here) and a smaller start scale. Colour is violet rather than white/gold.
- Error: 0.40s, no scale pop, drawn on only when `floor(t × 6) % 2 == 1` (six flickers). Red cross. No lane beam.

S-Critical uses the critical timing with a larger start scale and a second ring 40ms later. That second ring is the Valkyrie-style extra explosion; USC has one rating sprite, so the extra ring is this skin’s reading of the wiki note, not a second USC constant.

Long notes do not keep the chip beam. The beam plays once; while the hold is held, the hold emitter keeps throwing sparks and a short dim beam stays in the lane.

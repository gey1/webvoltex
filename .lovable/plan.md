
Goal

Fix visual gap after slam when next segment becomes sweep. Match USC look.

Root cause

- `src/lib/kshParser.ts` collapses adjacent-tick slam by giving second point same `time` as previous point.
- `src/components/GameCanvas.tsx` breaks sweep run at every slam (`currentRun = null`), draws thick slam bar centered on slam Y, then restarts next sweep from slam center point.
- Bridge code only covers:
  - terminal stationary tail
  - post-slam straight hold
- Angled post-slam sweep gets no join geometry.
- Result: top edge of thick slam bar sits above resumed sweep start, so visible notch/gap appears.
- Previous fixes failed because they patched tail cases, not real seam. They added/removes tail pieces, but never changed where post-slam sweep actually starts.
- Extra weakness: renderer guesses slams with its own BPM-threshold logic instead of using one shared source of truth. That makes fixes brittle and case-dependent.

Build

1. Unify slam truth
- Move slam classification into shared helper used by render, gameplay, camera.
- Prefer parser truth for instant edges/equal-time slam edges.
- Stop duplicating separate slam heuristics in render path.

2. Rebuild slam join geometry in `src/components/GameCanvas.tsx`
- For slam followed by non-slam continuation, compute continuation vector from `b -> next`.
- Project continuation back to top edge of slam body.
- Start resumed sweep from projected edge point, not slam centerline point.
- Use same projected join for fill polygon and center stroke.

3. Keep correct special cases
- Terminal slam: keep short tail nub.
- Slam into stationary section: keep vertical nub if USC-equivalent.
- Slam into straight continuation: route through same join helper, not separate branch.

4. Remove failed patch branches
- Remove special-case `nextIsStraight` bridge as main fix.
- Remove symptom-hiding tail suppression rules that only affect last stationary segment.
- Replace with one consistent geometry pipeline:
  - slam only
  - slam + stationary tail
  - slam + continuation sweep

5. QA
- Test patterns:
  - slam -> angled sweep
  - slam -> straight hold tail
  - slam -> chained slam
  - dense curve with fast point spacing but no real slam
- Confirm:
  - no gap after slam
  - no extra post-slam line
  - no fake slam splits
  - camera/scoring behavior unchanged except still reacting to real slams

Technical details

- Files likely touched:
  - `src/components/GameCanvas.tsx`
  - `src/lib/kshParser.ts` or shared laser helper
  - `src/lib/laserEngine.ts` if shared slam helper replaces local logic

- Join math:
```text
slamCenterY = yA
slamTopY = yA - SLAM_BODY_H / 2

continuation = (xNext - xB, yNext - yB)
t = (slamTopY - yB) / (yNext - yB)
joinX = lerp(xB, xNext, clamp(t, 0, 1))
```

Use `(joinX, slamTopY)` as first visible point of resumed sweep.

Desired result
```text
###########   slam bar
        \
         \
```

Not this
```text
###########
      gap
        \
```

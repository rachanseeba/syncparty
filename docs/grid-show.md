# Grid show: Pepper's-ghost phone grid

30–60 phones lie flat, screens up, on a numbered floor mat under a 45° acrylic
sheet. Each phone draws only its own rectangle of one shared canvas, so the grid
reads as one display floating in the glass. Pure black (`#000`) reads as transparent.

Show flow: **Act 1** beat-synced electric light patterns → **reveal** (black
hold, then the figure powers on piece by piece) → **Act 2** dance that cuts
between scales. An audience **finale** (QR on screen, the room joins and
pulses, then fireworks and the finale text, default "HAPPY / NEW YEAR /
<year>") is optional: a timeline only has one if it ends with a finale
segment, and the host can trigger it by hand under **Audience finale**.

Look: electric palette (cyan, blue, violet, magenta, white-hot flashes,
lightning bolts). The figure is a **neon suit** after the film's invisible
man: a glowing outline of a baggy jacket, flared trousers and loafers, a red
scarf and a white hat, with no head or hands. **Style** on the host cycles
neon suit → neon stick figure → hat, gloves and shoes only.

## Pages

| Page | Who opens it | What it does |
|---|---|---|
| `show.html` | host laptop | Creates the room, loads timeline + audio, plays, live toggles, tests, finale/QR, slot health, metric |
| `grid.html?room=CODE` | each mat phone | Pick slot → big slot number → pre-show checklist → renders its slot |
| `finale.html?room=CODE` | audience phones (QR) | Joins as `crowd`, pulses to the beat, flashes with the fireworks |
| `author.html` | host, before the day | Waveform, tap beats/hits, segment/pose/scale lanes, presets, readability warnings, preview, save/send |
| `sim.html?room=CODE` | rehearsal / testing | Simulated grid of `grid.html` iframes with injected clock skew; measures sync and cut landing |

Code lives in `js/show/`: `layout.js` (slot geometry, slot-aligned sections,
ghost flip/mirror), `figure.js` (skeleton, poses, signature moves, hat actions,
neon/invisible drawing, readability maths), `effects.js` (Act 1),
`timeline.js` (segments, scale modes, ripple/mirror, presets, sample show),
`render.js` (one frame, drawn in a single pass), `player.js`, `clock.js`,
`link.js`, `wakelock.js`.

## Permanent links (one room for every show)

Pick a fixed 4-letter code once on the host page (**Open or create this
code**, e.g. `VIBE`). Its links never change:

| Link | For |
|---|---|
| `turnonthevibe.party/g/VIBE` | grid phones: open it, then **Add to Home Screen** once |
| `turnonthevibe.party/j/VIBE` | audience (the finale QR uses it) |
| `turnonthevibe.party/h/VIBE` | host |

The host page reopens the last room it hosted, so you don't make a new room
by accident. **Other room** switches rooms. Between runs press **■ Stop**: the
phones go back to their slot numbers, ready for the next **Play**. The short
links come from `_redirects` (Cloudflare Pages).

## The Muqabala show (`shows/muqabala.json`)

A ready-made timeline for *Muqabala Muqabala* (Humse Hai Muqabala, 5:24). Its
beats and hits were detected from the track itself. The audio is not in the
repo: load your own copy once on the host page (it is remembered per show).

| Time | Section | What the grid does |
|---|---|---|
| 0:00–0:16 | soft intro | slow cyan/blue breathing washes |
| 0:16–0:22 | build | sweeps getting brighter |
| 0:22–4:16 | song (120 bpm) | Act 1 patterns, section by section; strobe, lightning and sparkle on the big hits |
| 4:05–4:16 | drop | washes fade out |
| 4:16.5 | slower dance section (117.5 bpm) | black hold |
| 4:20.6 / 4:21.5 / 4:22.1 | first hits | the figure powers on: head + hat, then arms, then body and legs |
| 4:22.6–4:45 | accent run | pops on every hit, hat tip, rubber legs, hat toss (4:31.3, caught 4:32.9), float slide, freeze, hat spin (4:39.4), kicks |
| 4:44–4:45 | first drum roll | 16th-note cyan/magenta blinking over the whole grid |
| 4:45–4:49 | loud final section | full-grid pops on the beat |
| 4:49–5:06 | double time | moves go twice as fast: every phone in unison → ripple of rubber legs → mirrored kicks → build back → jumps. Each drum roll (4:48, 4:52, 4:56, 5:00, 5:04) blinks the grid |
| 5:06–5:19.5 | ending | hat toss on 5:06.5 caught on 5:07.5, pops, freezes, arms up on the stop-hits, bow on the last one. Then the show is over: no finale |

When it ends the host shows "show over". **▶ Play / Replay** runs it again,
or pick another show under **Show & song**.

To use it: on the host page, **Muqabala show**, then **Load audio file** (the
same track). The host browser remembers the song for that show, so next time
(or after switching shows) it is already loaded. Use **Play from** `250` to
rehearse just the dance. On the
authoring page, **Muqabala show** loads it for fine-tuning.

Chrome decodes the AAC with the same timing as the analysis. Safari may start
up to about 50 ms late; correct it with **Nudge**.

## How sync works

- No frames are streamed. The host writes `startAt` (shared-clock ms) into
  `rooms.show_state`. Every phone computes the frame locally from the timeline:
  `t = sharedNow − startAt − nudge`.
- **Shared clock** = the Supabase server clock (`rpc sp_now()`). Each phone and
  the host run NTP-style sampling: a burst of 10, follow-ups at +3 s and +6 s,
  then 3 samples every ~12–14 s. They keep the lowest-RTT samples, with a small
  age penalty for drift, and slew small corrections rather than jumping. A phone
  stays black until its first sync lands.
- **Why HTTP and not the realtime channel:** on the Supabase Free plan every
  realtime delivery counts toward a 100 events/s cap, and the project gets
  disconnected above it. One broadcast to a 48-phone grid already costs about
  49 events, so per-phone ping/pong would get the whole grid disconnected.
  Realtime carries only state changes, coalesced to at most one broadcast per
  1.2 s.
- Crowd phones never open a realtime connection. They poll `show_state` every
  2 s, so a large crowd can't hit the 200-connection cap.

## Metric: did the demo turn watchers into participants?

`show_joins` gets one row per device per role (`grid` | `crowd`) per room,
mirroring the existing `rooms` / `devices` pattern. The view `show_metrics`
gives, per room, the distinct grid devices, the distinct finale crowd devices,
and the crowd-per-grid ratio. The host page shows both, plus the raw rows.

```sql
select * from show_metrics where code = 'ABCD';
select role, device_id, slot, joined_at from show_joins j join rooms r on r.id = j.room_id where r.code = 'ABCD';
```

## Test results (cloud container, Dec 2026)

Simulated 6×8 grid (48 `grid.html` instances), each with a random ±5 s local
clock skew. The phones were spread over 12 browser contexts so each had its own
connection pool, as separate real phones would. Host and click track played the
sample show end to end, with live toggles mid-show and 3 crowd phones in the
finale.

- Clock spread across all 48 phones: **6–8 ms** for the whole show.
- Every cut landed on all 48 phones within **30 ms** (most of it is one 16.7 ms
  display frame): act 1 5 ms, reveal 6/8/18/5 ms, grid 7 ms, quadrants 18 ms,
  cell unison 20 ms, ripple 21 ms, mirror 19 ms, build 21 ms, finale 21 ms,
  celebration 30 ms.
- Metric (room S576): 48 grid devices, 3 crowd devices.
- Readability warning fires on the 2×2-slot "build" step (hat 0.55–0.63 slots).

Caveats:
- All simulated phones shared one container and one network path, so this
  understates real-world jitter.
- Real-device sync and wake lock still need a run on actual phones (see the
  rehearsal plan).
- When all 48 phones share one browser tab (`sim.html` alone), they share 6
  HTTP connections. Sync then takes longer and can be biased while that queue
  is full. That is a limit of the simulator, not of the show.

### Readability by grid size (slot aspect 2, slot width = 1)

| grid | grid mode | 2×2 quadrants | 1×3 | 2×2-slot blocks | cell |
|---|---|---|---|---|---|
| 4×5 (20) | hat 2.05 / glove 0.60 (parts ×1.5) | 0.55 ⚠ | 0.27 ⚠ | 0.27 ⚠ | full phone each |
| 4×6 (24) | 2.05 / 0.60 (×1.25) | 0.82 ⚠ | 0.55 ⚠ | 0.55 ⚠ | full phone each |
| 5×6 (30) | 2.05 / 0.60 (×1.25) | 0.82 ⚠ | 0.55 ⚠ | 0.47 ⚠ | full phone each |
| 6×8 (48) | 2.19 / 0.64 | 1.09 ✓ | 0.55 ⚠ | 0.55 ⚠ | full phone each |

Grid mode holds the 2-slot hat / 0.6-slot glove minimum at every size by
scaling the parts up. Section modes only become comfortable around 6×8. On
smaller mats, keep sections to brief "build" steps, or skip them.

## Known limits

- **iOS Safari:** Screen Wake Lock needs iOS 16.4+; on home-screen web apps it
  only works reliably from iOS 18.4. Where it fails, the checklist tells the
  person to set Auto-Lock to Never. The Battery API doesn't exist on iOS, so
  the dashboard shows no battery level for iPhones. Fullscreen is not available
  for iPhone web pages, so Safari's toolbars stay. In a Safari tab the bars
  also squash the phone's slot, differently per phone (the address bar can be
  at the top or the bottom). Fix: open `grid?room=CODE`, then **Share → Add
  to Home Screen**, and run **Grid** from the home screen. It opens that room
  full screen (the checklist explains this on iPhone). Reuse the same room
  for rehearsals so the icon keeps working; **Change room** switches it.
  Only the iOS status bar (time, battery) stays visible at the top. Put grid
  phones in portrait with orientation lock on.
- **Caching:** turnonthevibe.party tells browsers to keep JS and CSS for 4
  hours, but always re-fetches HTML. A deploy could therefore load a new page
  with old modules, and the page went blank. Every show page now has an
  import map that versions each module (`?v=<stamp>`). After changing
  anything in `js/` or `css/`, run `python3 tools/stamp-assets.py` before
  committing. Alternatively, set Browser Cache TTL to "Respect existing
  headers" in the Cloudflare dashboard.
- **Android Chrome:** Wake Lock (Chrome 84+) and the Battery API are both
  supported.
- **Free plan:** realtime is capped at 200 concurrent connections. Grid phones
  use one each; crowd phones use none. The project also auto-pauses after a week
  of inactivity: restore it in the Supabase dashboard a day before any rehearsal
  or show.
- **Security:** rooms and joins use the same permissive anon RLS as the existing
  MVP, so anyone with a room code could change the show state.

## Rehearsal plan: 20–30 phone home dry run

1. **Backend (day before).** Check that the SyncParty Supabase project is active
   (it pauses after 7 days idle). Open `show.html` → **Create show room**.
2. **Grid size.** Pick 4×5 (20), 4×6 (24) or 5×6 (30). Set rows and cols in
   **Grid** and keep slot aspect 2 (most phones are about 2:1). In `author.html`,
   set the same rows and cols and check the warnings panel: on these sizes,
   quadrant and 1×3 sections will warn (see the table above).
3. **Timeline.** In `author.html`, load the pre-edited audio and play it. Tap
   **B** on every beat for a bar or two, then **Fill marks from BPM** from the
   first beat. Tap **H** on the big hits. Add segments: pattern (then **Auto-fill
   effects**), reveal, figure, finale. Build Act 2 with **Fill move** and
   **Shatter & Rebuild**, and fix poses and hat actions in the inspector. Then
   **Send to room**, or **Load from Authoring** on the host page.
4. **Mat.** Use cardboard or a print with a numbered grid. Number slots
   left-to-right, top row first, with **slot 1 at the edge nearest the
   audience**, top-left as the audience sees it. Make each cell your largest
   phone plus 1 cm.
5. **Phones.** Scan the grid QR on the host page, tick through the checklist
   (brightness max, Do Not Disturb on, portrait with the top edge toward the
   audience), tap **Ready** and place each phone on its number. Use **Identify
   slots** on the host to flash every phone's number and fix misplacements. Look
   for duplicates (red) or stale slots (amber) on the dashboard.
6. **Glass.** Clear acrylic at 45°, its lower edge at the audience-side edge of
   the mat, leaning away from the audience. View from about seated eye height in
   a dark room. Black around the sheet (a black cloth backdrop) helps a lot.
7. **Orientation calibration (about 10 s).** Turn on **Readability test**
   (grid). If the figure looks upside down in the glass, toggle **Flip vertical**.
   If the hat tilts the wrong way or text reads mirrored (use the finale text
   to check), toggle **Mirror horizontal**.
8. **Brightness and intensity.** All phones at max brightness, with True Tone
   or auto-brightness off. Judge bloom through the glass with the readability
   test. Lower the **Intensity cap** (default 80%) if the neon lines smear. Switch
   the test to 2×2 and cell to see how the smaller figures hold up from the
   back of the room.
9. **Sync check.** Use **Sync flash test**: all phones flash on each whole
   second while a cyan bar sweeps across the whole grid. Film it in slow motion
   (240 fps); the bar should cross the phone gaps without stepping. The
   dashboard shows each phone's offset and RTT. Phones with RTT above about
   300 ms or a stale tile should reload `grid.html`.
10. **Nudge calibration.** Use **Use click track from marks** (or the real
    audio) and **Play from start**. Watch the Act 1 washes against the speaker
    hits. If the visuals lead the sound (common with Bluetooth speakers), press
    **+10** until they line up, then **±1** to fine-tune. Note the value; it
    depends on the speaker, so recalibrate on the day.
11. **Full run.** Play from start. Check that the reveal black hold is fully
    black on every phone, that each scale cut is clean (try **Black flash on
    cuts** on and off), and that the hat toss lands on the catch beat. Unplug a
    phone mid-show: its slot goes black and the show continues.
12. **Finale.** At the end of the dance the finale starts and the host shows
    the QR full screen (or press **Trigger finale + QR**). Have 3–5 people scan
    it, then press **Celebrate in 2 beats**. Check the metric panel: grid devices vs
    finale crowd devices.

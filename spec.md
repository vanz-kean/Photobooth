# Ctrl + Snap Booth App: Technical Spec

Status: Draft 1
Companion document: `requirements.md` (what the app must do). Requirement IDs such as `FR-GST-02` point there.
Technology choices marked **(proposed)** are suggestions to confirm, not decisions.

---

## 1. Overview

A Windows laptop runs the booth app. The Canon DSLR plugs into the laptop over USB and the Brother printer connects to it by USB or Wi-Fi. The app shows a full-screen **guest view** for the public and a separate **operator view** for the Ctrl + Snap attendant. It replaces LumaBooth and works fully offline, uploading photos to a cloud gallery later.

```
        Guest (touch, mouse, or arcade button)
                      |
        +-------------v--------------+        +--------------------+
        |   Guest view (browser,     |        |  Operator view     |
        |   full screen)             |        |  (browser, same    |
        +-------------+--------------+        |   laptop)          |
                      |  HTTP + WebSocket     +---------+----------+
        +-------------v-------------------------------v----------+
        |                  Booth server (Node.js)                |
        |  session engine | camera driver | composer | print     |
        |  event + sales  | SQLite        | upload   | queue     |
        +------+----------------+---------------+-------+--------+
               |                |               |       |
          Canon DSLR       Local disk      Cloud     Brother
          (USB)            (photos, db)    gallery   printer
                                           (later)
```

**Why a local server plus a browser.** A web interface is the quickest way to build a polished, animated touch screen, and the browser handles layout, motion, and fonts well. A Node.js server on the same laptop does the things a browser cannot: control the camera, print silently, and write to disk.

## 2. Technology (proposed)

| Concern | Choice | Why |
|---|---|---|
| Server | Node.js with Express | JavaScript end to end, well documented, good for a first backend |
| Live updates | WebSocket (`ws`) | Pushes camera, printer, and session state to the screens instantly |
| Database | SQLite (`better-sqlite3`) | One file, no server, easy to back up, works offline |
| Image composing | `sharp` | Fast, runs locally, handles overlays, resizing, and 300 dpi output |
| QR codes | `qrcode` | Generates a QR as an image, offline |
| Camera | digiCamControl command line and web API, or Canon EDSDK | See 4. To be validated in Milestone 1 |
| Printing | Windows print spooler through a Node library such as `pdf-to-printer` | Silent printing without a dialog |
| Guest and operator UI | HTML, CSS, and ES modules in plain JavaScript (no framework for v1) | Smallest learning load, no build step, easy to restyle |
| Fonts and sounds | Bundled in the app folder | Required for offline operation (NFR-OFF-02) |
| Launch | A `start-booth.bat` that starts the server and opens Chrome in kiosk mode on the guest view | One double-click to open the booth |
| Cloud gallery | To be chosen (see 13) | Needs storage, a domain, and a simple page |

## 3. Project Layout

```
ctrl-snap/
  server/
    index.js              starts HTTP, WebSocket, and all services
    session/              session state machine and rules
    camera/
      camera.js           camera interface (the only thing the rest of the app sees)
      digicam.js          digiCamControl driver
      mock.js             mock driver for development
    compose/              builds the strip and 4x6 sheet
    print/                print queue and printer status
    upload/               background upload queue
    db/                   schema, migrations, queries
    routes/               HTTP API
  public/
    guest/                guest view
    operator/             operator view
    shared/               brand tokens, fonts, sounds, helpers
  data/                   created at run time
    booth.db
    events/<event-id>/
      sessions/<session-id>/
        shots/            full-resolution originals
        strip.jpg         finished layout
        thumbs/
      assets/             overlays, logos
    logs/
  layouts/                layout definition files (JSON)
  start-booth.bat
```

Backing up an event means copying `data/events/<event-id>` plus `data/booth.db` (NFR-MNT-03).

## 4. Camera Control

### 4.1 Interface

All camera access goes through one interface so drivers can be swapped (NFR-MNT-01):

```
camera.connect()               -> status
camera.status()                -> connected | disconnected | error
camera.startLiveView()         -> stream of JPEG frames
camera.stopLiveView()
camera.capture(path)           -> saved file path
camera.on('status', fn)
```

### 4.2 Drivers

- **`digicam.js` (proposed first driver).** digiCamControl is a free Windows tool that supports many Canon EOS bodies, live view, and remote capture through a command line and a local web interface. The driver calls it from Node.
- **Canon EDSDK (alternative).** Canon's own SDK is the most direct route and gives full control, but requires a developer registration with Canon and native bindings, which is harder for a first backend project.
- **`mock.js`.** Returns frames from a folder of sample images and fake captures. This lets the guest flow, layouts, printing, and sales screens be built and demonstrated without the camera (FR-CAM-06).

**Validation needed (Milestone 1).** Confirm on the actual 1300D or 1500D that the chosen driver gives live view, capture, and reconnect over the real USB cable and the ACK-E10 power adapter. If live view is unreliable, the fallback is a short "pose" screen showing a webcam feed, followed by the DSLR capture.

### 4.3 Live preview delivery

The server reads preview frames from the driver and sends them to the guest view as an MJPEG stream on `/camera/live`. The guest view shows the stream in an `<img>` tag, mirrored horizontally so it behaves like a mirror (the saved photo is not mirrored). The target is 15 frames per second or better (NFR-PER-01).

### 4.4 Capture flow

1. Guest taps Snap.
2. Server starts a countdown (default 3 seconds) and broadcasts each tick.
3. At zero, the server pauses live view if the driver needs it, calls `camera.capture()`, and writes the original to `shots/shot-N.jpg` (FR-CAM-04).
4. The server makes a screen-size copy and sends it to the guest view for review.
5. Live view resumes for the next shot.

### 4.5 Failure handling

- Camera lost: the server marks the camera `disconnected`, the guest view shows a friendly pause message, the operator view shows a red camera status, and the driver reconnects automatically every few seconds (FR-CAM-05).
- Capture timeout (no file after 5 seconds): retry once, then ask the guest to tap Snap again. The shot number does not advance until a file exists.

## 5. Session Engine

The server owns the session state. The guest view only displays state and sends taps, so a browser refresh never loses a session.

### 5.1 State machine

```
IDLE (attract screen)
  | operator: New Session + payment (FR-SES-01, FR-SES-02)
  v
READY            session ID and gallery code created
  | guest: picks layout (FR-GST-01)
  v
WAIT_SNAP  <------------------------+
  | guest: taps Snap (FR-GST-02)    |
  v                                 |
COUNTDOWN --guest cancels---------->+
  | reaches zero
  v
CAPTURE
  v
REVIEW_SHOT
  | Keep (more shots needed)  -----> WAIT_SNAP
  | Retake (if allowed)       -----> WAIT_SNAP (same shot number)
  | Keep (last shot)
  v
REVIEW_STRIP     composed strip, extra copies offered (FR-GST-06, FR-GST-07)
  | guest: Print
  v
PRINTING         queued; guest sees progress and QR (FR-PRT-03)
  v
DONE             thank-you screen, returns to IDLE after a short time
```

Side exits:

- **Idle timeout** (60 seconds without a tap, with a 10-second warning): `ABANDONED`. Photos taken so far stay on disk. If at least one shot exists, the operator can finish the session from the operator view (FR-GST-08).
- **Operator void** before printing (FR-SES-06).
- **Crash recovery:** on startup, any session not in `DONE` or `VOIDED` shows in the operator view as "interrupted" with Finish or Discard (NFR-REL-02).

### 5.2 Who controls capture

The only transition into `COUNTDOWN` is the guest's Snap tap. The server rejects any other source unless the operator turns on the **operator override** for that session. Input sources for Snap are:

- Touch or mouse tap on the on-screen button.
- Space bar.
- A wired USB arcade button configured to send the space bar (FR-GST-04). No special software is needed.

## 6. Layouts and Composition

### 6.1 Layout definition

Layouts are JSON files in `layouts/` (FR-LAY-04):

```json
{
  "id": "strip-4",
  "name": "Classic Strip",
  "sheet": { "widthIn": 4, "heightIn": 6, "dpi": 300 },
  "shots": 4,
  "slots": [
    { "x": 60,  "y": 60,   "w": 480, "h": 360 },
    { "x": 60,  "y": 450,  "w": 480, "h": 360 },
    { "x": 60,  "y": 840,  "w": 480, "h": 360 },
    { "x": 60,  "y": 1230, "w": 480, "h": 360 }
  ],
  "footer": { "x": 60, "y": 1620, "w": 480, "h": 150 },
  "qr": { "x": 440, "y": 1640, "size": 110 },
  "duplicateOnSheet": false
}
```

Slot coordinates above are illustrative. Final numbers come from the design pass.

### 6.2 Proposed starting layouts (FR-LAY-01)

| ID | Name | Shots | Sheet |
|---|---|---|---|
| `strip-4` | Classic Strip | 4 | One 2x6 strip, on a 4x6 sheet |
| `strip-3` | Short Strip | 3 | One 2x6 strip, on a 4x6 sheet |
| `single` | Big Group Shot | 1 | Landscape or portrait 4x6, wide framing for up to 6 people |
| `grid-4` | 2x2 Grid | 4 | 4x6 sheet |

`duplicateOnSheet` puts two identical strips on one 4x6 sheet so one print yields two cut strips. Whether this is the default depends on open decision 3 in `requirements.md`.

### 6.3 Composition steps

For each session, the composer:

1. Crops each original to its slot's aspect ratio, centered, with a face-safe margin.
2. Places the photos into the layout slots.
3. Draws the event overlay (PNG with transparency) above the photos.
4. Draws the footer: Ctrl + Snap brand, event name or sponsor logo, and the QR code.
5. Saves `strip.jpg` at 300 dpi for printing and a smaller web copy for the gallery.

The QR code encodes `https://<gallery-domain>/g/<gallery-code>`. The code is created when the session starts, so the QR is correct even though the photos upload later (FR-DIG-01, FR-DIG-04).

### 6.4 Overlay rules

- Overlay files are PNGs sized to the sheet at 300 dpi (1200 x 1800 for 4x6).
- The app shows an overlay preview with sample photos before the event (FR-EVT-07).
- Mismatched overlay sizes are rejected with a clear message at upload.

## 7. Printing

### 7.1 Print queue

- Finished sheets are queued in a table (`prints`) with state `queued`, `printing`, `done`, or `failed`.
- A worker sends one sheet at a time to the Brother printer through the Windows spooler, with a borderless 4x6 photo paper profile (FR-PRT-01, FR-PRT-02).
- Because an inkjet sheet takes 45 to 90 seconds (business plan, Section 5.1), the queue lets the next guest start their session while a print finishes (FR-PRT-04).

### 7.2 Printer status

The server polls the spooler and reports `ready`, `printing`, `paper out`, `offline`, or `error` to the operator view (FR-PRT-05). Where the Brother driver does not report a specific fault, the app shows a generic "check printer" state with a retry button.

### 7.3 Failure handling

- A failed job is retried once automatically, then marked `failed` and flagged to the operator (FR-PRT-06).
- The operator can retry, or mark the print as handled by hand.
- The session and photos are never affected by print failures. The guest can still reach the gallery through the QR code.

### 7.4 Setup checks

First-run setup asks the operator to pick the printer and paper size, run a test print, and confirm the result looks right. The chosen printer is stored in the app settings.

## 8. Data Model

SQLite tables (columns abbreviated):

| Table | Purpose | Key columns |
|---|---|---|
| `events` | One row per event | `id`, `name`, `date`, `venue`, `mode` (`per_session` or `package`), `session_price`, `copy_price`, `retake_limit`, `colors`, `welcome_text`, `created_at` |
| `event_layouts` | Layouts enabled for an event | `event_id`, `layout_id`, `is_default`, `overlay_path` |
| `sessions` | One row per guest session | `id`, `event_id`, `gallery_code`, `layout_id`, `state`, `started_at`, `ended_at`, `voided_reason` |
| `shots` | Photos in a session | `id`, `session_id`, `shot_no`, `file_path`, `kept`, `taken_at` |
| `payments` | Every payment entry | `id`, `session_id`, `type` (`session`, `extra_copies`, `package`), `method` (`cash`, `gcash`), `amount`, `copies`, `note`, `created_at`, `voided` |
| `payment_history` | Corrections to payments | `payment_id`, `old_value`, `new_value`, `changed_at` |
| `prints` | Print jobs | `id`, `session_id`, `copies`, `state`, `attempts`, `queued_at`, `printed_at` |
| `uploads` | Upload tracking | `id`, `session_id`, `state`, `attempts`, `last_error`, `done_at` |
| `settings` | App settings | `key`, `value` |

Rules:

- A session and its gallery code are written before the guest sees anything (FR-SES-05).
- Rows are never deleted by normal use. Voids and corrections are flags and history rows, so sales totals can be audited (FR-PAY-07).
- Deleting a session or event removes files and rows, and queues cloud deletion (FR-DIG-05, NFR-SEC-04).

## 9. Guest and Operator Interfaces

### 9.1 Guest screens

| Screen | What the guest sees | Primary action |
|---|---|---|
| Attract | Event logo, welcome text, looping preview or sample strips | None (waiting for the operator to start) |
| Pick a layout | Large cards showing each enabled layout | Tap a layout |
| Get ready | Live preview, short tip such as "Everyone in the frame", the shot counter | **Snap** |
| Countdown | Huge animated number over the live preview | Cancel (small, secondary) |
| Shot review | The photo that was just taken | **Keep** (big), Retake (secondary, shows retakes left) |
| Strip review | Finished strip | **Print** (big), Add copies (secondary) |
| Printing | Progress message, expected wait, QR code to scan while waiting | None |
| Thank you | Short message and the booking link | Auto-returns to Attract |
| Paused | "Back in a moment" | None |

Rules for every guest screen (FR-GST-09, NFR-USE-01 to NFR-USE-03): one primary action, text of at least 24 px, touch targets of at least 64 px high, and no operator controls.

### 9.2 Operator views

- **Status bar** (always visible): camera, printer, free disk space, upload state (FR-OPR-02).
- **Booth tab:** New Session, current session state, pause, void, finish interrupted sessions.
- **Payment dialog** (opens on New Session): method (cash or GCash), amount prefilled from the event, optional note, Confirm.
- **Events tab:** create, duplicate, edit, set layouts, upload overlays and logos, preview strip.
- **Sales tab:** per-event totals, revenue by method, extra copies, sessions, export CSV (FR-PAY-03 to FR-PAY-05).
- **Gallery tab:** upload status per event, delete session or event.
- **Setup tab:** camera and printer selection, test shot, test print, sound mute, retake limit.

### 9.3 Operator access

The operator view is served only on `localhost`, so it cannot be opened from a guest's phone on the venue network (NFR-SEC-02). A PIN is possible later (FR-OPR-05).

## 10. Visual Design

### 10.1 Direction

The plan calls for "custom pop / vibrant." The guest screen should feel like a sticker sheet: bright flat color blocks, thick rounded shapes, oversized type, and motion that reacts to every tap. The photo is always the hero, so the live preview takes the largest area and chrome stays at the edges.

### 10.2 Design tokens (proposed, set in one file)

```css
:root {
  --pop-pink:   #ff3d8b;
  --pop-yellow: #ffd23f;
  --pop-blue:   #2b6bff;
  --pop-mint:   #3ddbb0;
  --ink:        #1b1530;
  --paper:      #fff8ec;
  --radius:     28px;
  --shadow:     0 6px 0 var(--ink);   /* hard, sticker-style shadow */
}
```

Events can override colors, and the welcome text and logo, from event setup (FR-EVT-04, NFR-VIS-03). Final colors come from a design pass with the brand logo.

### 10.3 Type and assets

- One rounded display face for headings and numbers, one clean sans for body text. Both are bundled as local font files (NFR-OFF-02).
- Sounds (shutter, countdown ticks) are small local files, with a mute control.
- No icon font from a CDN. Icons are inline SVG.

### 10.4 Motion

- The countdown number scales in with a bounce on each tick.
- A white flash fades over the screen at capture, with the shutter sound.
- The kept photo flies into its strip slot on the review screen.
- Confetti on the thank-you screen.
- A reduced-motion setting turns these into simple fades (NFR-VIS-02).

### 10.5 The Snap button

- The largest element on the Get Ready screen, centered below the preview.
- At least 120 px tall, high contrast, with a pressed state that moves the hard shadow.
- Disabled, with a clear reason, if the camera is not ready.
- A short debounce prevents double taps from starting two countdowns.

## 11. Digital Gallery and Upload

### 11.1 Upload queue

- After a session ends, the server queues it in `uploads`.
- A worker checks for internet every 30 seconds. When online, it uploads the finished strip, the web-size shots, and the session record, oldest first.
- Failures retry with increasing delay. Partial uploads resume (FR-DIG-03).
- The operator sees status per event and a "retry now" button (FR-DIG-07).

### 11.2 Gallery page

- Address: `https://<gallery-domain>/g/<gallery-code>`.
- The page shows the strip and individual photos with download buttons and a Ctrl + Snap booking link (FR-DIG-02, FR-DIG-06).
- Before upload completes, it shows "Your photos are on the way. Check back soon" (FR-DIG-04).
- The gallery code is long enough to be unguessable, and no page lists sessions (FR-DIG-08).
- The cloud side needs file storage, a small API for the upload, and a static page. The host is not yet chosen (see 13).

### 11.3 Consent

An optional consent line, set by the operator, can appear on the printing screen and on the printed footer, for example "Photos are uploaded to your private link. Ask the attendant to delete them anytime" (NFR-SEC-03).

## 12. Quality, Reliability, and Operations

### 12.1 Reliability rules

1. Write the original photo to disk before doing anything else with it (NFR-REL-01).
2. Write the session row before showing the guest anything.
3. Keep all work idempotent: restarting the app never duplicates a print or a payment.
4. Log every state change, camera event, print event, and upload event to `data/logs/` (NFR-MNT-02).

### 12.2 Test plan

| Area | How it is tested |
|---|---|
| Guest flow | Full runs with the mock camera, then with the real camera |
| Capture control | Confirm nothing captures without a guest tap, including during a refresh, double tap, and cancel |
| Camera loss | Unplug the USB cable mid-session and reconnect |
| Printer faults | Pull paper, turn the printer off, and send a bad job |
| Power loss | Pull the laptop plug during a session and during composition, then restart |
| Offline | Run a full event with Wi-Fi off, then connect and watch uploads |
| Usability | Five first-time guests, no instructions, observe where they hesitate (NFR-USE-01) |
| Soak | 60 to 80 sessions in a row without a restart (NFR-REL-04) |
| Payments | Totals match a hand-counted sample event |

### 12.3 Operator checklist (shown in the Setup tab)

Camera on and connected, printer has paper and ink, test shot looks right, test print looks right, event overlay preview looks right, disk space is above a safe level, sound level is set.

## 13. Open Decisions

| # | Decision | Needed by |
|---|---|---|
| 1 | Camera driver: digiCamControl or Canon EDSDK, confirmed on the real camera | Milestone 1 |
| 2 | Guest screen device: laptop only, or iPad as a second screen later | Milestone 2 |
| 3 | Cloud host, monthly budget, and gallery domain | Milestone 6 |
| 4 | Whether one print is one 4x6 sheet or two strips per sheet (`duplicateOnSheet` default) | Milestone 4 |
| 5 | Operator PIN | Milestone 5 |
| 6 | Whether to store GCash reference numbers | Milestone 5 |
| 7 | Consent notice wording and placement | Milestone 6 |
| 8 | Default retake limit (proposed: 2) | Milestone 3 |
| 9 | Final colors, fonts, and logo for the guest screen | Milestone 3 |

## 14. Build Order

Each milestone ends with something that runs.

| # | Milestone | Done when |
|---|---|---|
| 1 | **Camera spike** | A Node script gets live view, captures a photo, and survives a replug on the real Canon. Mock driver exists. |
| 2 | **Session core** | Server, SQLite, session state machine, and a plain guest screen where a tap starts a countdown and saves a photo. The only way to capture is the guest's tap. |
| 3 | **Guest experience** | Layout picker, countdown, review and retake, the full strip on screen, brand styling, motion, and sound. |
| 4 | **Composition and printing** | Layouts compose to 4x6, overlays and footer with QR, silent printing, print queue, printer status. |
| 5 | **Operator and money** | Operator view, New Session with payment, event setup and overlays, payment log, sales totals, CSV export. |
| 6 | **Gallery** | Upload queue, cloud gallery page, QR page states, delete, consent notice. |
| 7 | **Hardening** | Crash recovery, soak test, usability test, operator checklist, packaging with `start-booth.bat`. |

The first event can run after Milestone 5 using printed strips only, with Milestone 6 following soon after, because the QR code is already correct from the start.

# Ctrl + Snap Booth App: Requirements

Status: Draft 1
Companion document: `spec.md` (how the app is built)
Source: *Ctrl + Snap: Comprehensive Business Model & Operational Strategy*, Section 7 of that plan, and the decisions made while planning the app.

---

## 1. Purpose

Ctrl + Snap is a photobooth service in Davao City: a Canon DSLR, a Brother ink tank printer, and a vibrant "custom pop" look, sold at ₱150 per session plus ₱30 per extra print copy. This app is the booth software. It **replaces LumaBooth completely** and runs on the booth laptop, where it controls the camera and the printer.

Two groups use it:

- **Guests** run their own photo session. They are in control of the capture button.
- **The operator** sets up events, takes payment, and reviews sales.

## 2. Goals

1. **Guests are in control.** Nothing is captured until a guest taps the capture button.
2. **Easy enough to use without instructions.** A first-time guest finishes a session without help.
3. **Looks like the brand.** Bright, playful, and photo-first, not a utility screen.
4. **Never loses a photo.** A crash, power cut, or printer jam does not cost a guest their session.
5. **Works fully offline at events.** Internet is only needed to upload photos afterward.
6. **Cheap to run.** No per-month booth software fee once it replaces LumaBooth.

## 3. Users and Roles

| Role | Who | What they need |
|---|---|---|
| Guest | Students, event attendees, up to 6 people per session | A clear, fast, fun flow with a large capture button |
| Operator | The Ctrl + Snap owner or attendant | Fast event setup, simple payment logging, clear status of camera and printer |
| Event client (indirect) | School org, tech meetup, private host | Their branding on the strips; no direct access to the app in v1 |

## 4. Scope

### 4.1 In the first version

Layouts and templates, countdown and live preview, event setup (branding and overlays), automatic printing, QR code and guest download page, payment log (cash and GCash), sales tracking.

### 4.2 Out of the first version

- Print queue management and reprints (automatic printing is in; reprint tools are not).
- Online booking page and online payments.
- GCash integration (payments are logged by the operator, not processed by the app).
- Video, GIF, or boomerang capture.
- SMS and AirDrop delivery (the plan's original instant-sharing channels).
- Multi-booth management (Phase 2 in the business plan).
- Support for dye-sublimation printers (Phase 2 in the business plan), though the app should not make adding one hard.

## 5. Assumptions

| # | Assumption | Impact if wrong |
|---|---|---|
| A1 | The booth laptop runs Windows 10 or 11 | Camera and printer drivers change |
| A2 | The camera is a Canon EOS 1300D or 1500D connected over USB | Camera driver choice changes |
| A3 | The printer is a Brother DCP-T420W or T520W | Print settings and paper profiles change |
| A4 | The guest screen is the laptop display, touch if available, with mouse, keyboard, or a wired button otherwise | Interface sizing and input rules change |
| A5 | One print means one 4x6 sheet at about ₱4.50 variable cost, as in the business plan | Pricing and consumable tracking change |

A4 needs your confirmation: Section 7 of the business plan describes the iPad as the guest screen, while this brief says the app runs on the laptop.

## 6. Functional Requirements

Priority: **Must** (first version), **Should** (first version if time allows), **Could** (later).

### 6.1 Camera control

| ID | Requirement | Priority |
|---|---|---|
| FR-CAM-01 | The app detects the connected Canon camera and shows its status (connected, disconnected, error) to the operator. | Must |
| FR-CAM-02 | The app shows a live preview from the camera to the guest. | Must |
| FR-CAM-03 | The app triggers a capture only in response to a guest action (see 6.3), or an explicit operator override. | Must |
| FR-CAM-04 | Every captured full-resolution image is saved to disk immediately, before any processing. | Must |
| FR-CAM-05 | The app recovers automatically when the camera is unplugged and replugged, without restarting. | Must |
| FR-CAM-06 | A mock camera mode lets the whole app run without hardware, for development and demos. | Should |
| FR-CAM-07 | The operator can adjust basic exposure settings from the app (for example, brightness compensation). | Could |

### 6.2 Session and payment

| ID | Requirement | Priority |
|---|---|---|
| FR-SES-01 | The operator starts a session from the operator panel after taking payment. The guest screen stays on an attract screen until then. | Must |
| FR-SES-02 | Starting a session records the payment method (cash or GCash) and the amount, defaulting to the event's session price (₱150). | Must |
| FR-SES-03 | Events can be set to **pay-per-session** or **flat-rate package**. In package mode, sessions start without a per-session payment entry. | Must |
| FR-SES-04 | Extra print copies (₱30 each) can be added during the session and are recorded against it, with their own payment entry. | Must |
| FR-SES-05 | Every session gets a unique ID and a short, unguessable gallery code at the moment it starts, with no internet needed. | Must |
| FR-SES-06 | The operator can void a session that has not printed, with a recorded reason. | Should |
| FR-SES-07 | The operator can add a free or comped session with a recorded reason. | Should |

### 6.3 Guest experience (capture control)

| ID | Requirement | Priority |
|---|---|---|
| FR-GST-01 | The guest chooses a layout from the layouts enabled for the event. | Must |
| FR-GST-02 | For each shot, the guest taps a large **Snap** button to start a countdown. Nothing is captured before the tap. | Must |
| FR-GST-03 | The countdown (default 3 seconds) is large, animated, and cancelable with a **Cancel** tap before capture. | Must |
| FR-GST-04 | The Snap button also responds to the space bar and to a wired USB button that sends a key press. | Should |
| FR-GST-05 | After each shot, the guest sees the photo and can **Keep** or **Retake** it. Retakes per session are limited by an event setting (default 2). | Must |
| FR-GST-06 | After the last shot, the guest sees the finished strip and confirms with **Print**. | Must |
| FR-GST-07 | The guest can add extra copies on the result screen, shown with the ₱30 price. The operator confirms payment. | Must |
| FR-GST-08 | If the guest does nothing for a set time (default 60 seconds), the session ends safely: captured photos are kept, and the screen returns to the attract screen after a warning. | Must |
| FR-GST-09 | Every screen has one obvious primary action, text of at least 24 px on the guest screen, and no operator controls. | Must |
| FR-GST-10 | The guest interface is available in English, with strings kept separate so Filipino can be added. | Should |
| FR-GST-11 | A shutter sound and a screen flash accompany capture. The operator can mute the sound. | Should |

### 6.4 Layouts and templates

| ID | Requirement | Priority |
|---|---|---|
| FR-LAY-01 | The app ships with a small set of layouts (proposed: 4-shot 2x6 strip, 3-shot 2x6 strip, single large 4x6, 2x2 grid on 4x6). | Must |
| FR-LAY-02 | Each layout defines photo slots, dimensions, shot count, and where overlays and the footer sit. | Must |
| FR-LAY-03 | The operator can enable or disable layouts per event and set the default. | Must |
| FR-LAY-04 | Layout definitions are plain data files, so a new layout does not need code changes. | Should |
| FR-LAY-05 | Layouts work for groups of up to 6 people (wide framing for single-photo layouts). | Must |

### 6.5 Event setup and branding

| ID | Requirement | Priority |
|---|---|---|
| FR-EVT-01 | The operator creates an event with a name, date, venue, mode (pay-per-session or package), session price, and extra copy price. | Must |
| FR-EVT-02 | The operator uploads a frame overlay (PNG with transparency) per layout, and a logo for the event. | Must |
| FR-EVT-03 | Each strip prints with a footer carrying the Ctrl + Snap brand, the event name or sponsor logo, and the session QR code. | Must |
| FR-EVT-04 | The operator sets the event colors and welcome message shown on the guest screen. | Should |
| FR-EVT-05 | Sponsor logos can be added to the footer and the guest attract screen (for tech meetup activations). | Should |
| FR-EVT-06 | The operator can duplicate a past event as a starting point. | Should |
| FR-EVT-07 | The operator sees a preview of the strip with the event's overlay before the event starts. | Must |

### 6.6 Printing

| ID | Requirement | Priority |
|---|---|---|
| FR-PRT-01 | The finished layout prints automatically to the Brother printer without a print dialog. | Must |
| FR-PRT-02 | The printed result matches the on-screen strip in framing, orientation, and borderless 4x6 sizing. | Must |
| FR-PRT-03 | The guest sees a print progress message with an expected wait (the plan's 45 to 90 seconds on the ink tank printer), and an activity to do while waiting, such as scanning the QR code. | Must |
| FR-PRT-04 | A print queue runs in the background so the next guest can start while a print finishes. | Must |
| FR-PRT-05 | The operator sees the printer state (ready, printing, paper out, error) and the count of prints in the queue. | Must |
| FR-PRT-06 | A failed print is retried once automatically, then flagged to the operator with a retry button. The session is never lost. | Must |
| FR-PRT-07 | The app counts prints made since the last paper and ink refill, so the operator knows when to restock. | Could |
| FR-PRT-08 | Reprint of a past session. | Could (out of v1) |

### 6.7 Digital copies and gallery

| ID | Requirement | Priority |
|---|---|---|
| FR-DIG-01 | Each printed strip carries a QR code that opens that session's gallery page. | Must |
| FR-DIG-02 | The gallery page shows the finished strip and the individual photos, with download buttons. | Must |
| FR-DIG-03 | Photos upload to the cloud automatically when the laptop has internet, in the background, and resume after interruptions. | Must |
| FR-DIG-04 | Before upload completes, the QR page shows a friendly "your photos are on the way" message rather than an error. | Must |
| FR-DIG-05 | Photos are kept until the operator deletes them. The operator can delete a session or a whole event, locally and in the cloud. | Must |
| FR-DIG-06 | The gallery page carries a Ctrl + Snap booking link, so each guest is a lead (the plan's "viral photo strips"). | Should |
| FR-DIG-07 | The operator sees upload status per event (waiting, uploading, done, failed). | Must |
| FR-DIG-08 | The gallery link is unguessable and does not list other guests' sessions. | Must |

### 6.8 Payments and sales tracking

| ID | Requirement | Priority |
|---|---|---|
| FR-PAY-01 | Every payment is logged with session ID, method (cash or GCash), amount, type (base session or extra copies), and timestamp. | Must |
| FR-PAY-02 | The operator can add an optional note to a payment (for example a GCash reference number). | Should |
| FR-PAY-03 | The operator sees per-event totals: sessions, extra copies, revenue by method, and average copies per session. | Must |
| FR-PAY-04 | The operator sees running totals during an event, and an end-of-event summary. | Must |
| FR-PAY-05 | The sales log can be exported as a CSV file. | Should |
| FR-PAY-06 | The app estimates variable cost per print (default ₱4.50) and shows an estimated margin per event. | Could |
| FR-PAY-07 | Payment entries can be corrected by the operator, with the original value kept in a history. | Should |

### 6.9 Operator panel

| ID | Requirement | Priority |
|---|---|---|
| FR-OPR-01 | The operator panel is separate from the guest screen and never visible to guests. | Must |
| FR-OPR-02 | A status bar shows camera, printer, storage space, and upload state at a glance. | Must |
| FR-OPR-03 | The operator can run a test shot and a test print before opening the booth. | Must |
| FR-OPR-04 | The operator can pause the booth (guest screen shows a "back in a moment" message). | Should |
| FR-OPR-05 | The operator panel can be locked with a PIN. | Could (decision pending) |

## 7. Non-Functional Requirements

### 7.1 Usability

| ID | Requirement |
|---|---|
| NFR-USE-01 | A first-time guest completes a session with no verbal instructions. This is tested with at least five people who have never seen the booth. |
| NFR-USE-02 | Touch targets on the guest screen are at least 64 px high. Text is high contrast and readable at arm's length. |
| NFR-USE-03 | The guest flow has no more than one decision per screen. |
| NFR-USE-04 | The operator can create an event and open the booth in under 10 minutes on a first run, and under 3 minutes by duplicating a past event. |

### 7.2 Performance (targets, to be measured in the first camera test)

| ID | Requirement |
|---|---|
| NFR-PER-01 | Live preview looks smooth enough for guests to pose (target 15 frames per second or better). |
| NFR-PER-02 | After a capture, the photo appears on screen within 2 seconds. |
| NFR-PER-03 | The finished strip is composed and ready to print within 5 seconds of the last Keep. |
| NFR-PER-04 | Starting the app to a ready booth takes under 60 seconds. |

### 7.3 Reliability

| ID | Requirement |
|---|---|
| NFR-REL-01 | Photos and session data are written to disk before the next step begins, so a crash or power loss after capture loses at most the shot in progress. |
| NFR-REL-02 | On restart, the app resumes in a safe state and offers to finish or discard any interrupted session. |
| NFR-REL-03 | The booth keeps running through camera, printer, and internet interruptions, and shows the operator what happened. |
| NFR-REL-04 | A full day of events (the plan's 50 to 80 sessions) runs without a restart and without slowing down. |

### 7.4 Offline operation

| ID | Requirement |
|---|---|
| NFR-OFF-01 | Everything on the guest and operator screens works with no internet connection. |
| NFR-OFF-02 | No fonts, scripts, images, or sounds load from the internet. All assets are bundled with the app. |
| NFR-OFF-03 | Uploads are queued locally and sent when a connection appears. |

### 7.5 Privacy and security

| ID | Requirement |
|---|---|
| NFR-SEC-01 | Guest photos stay on the booth laptop until uploaded, and are served online only through unguessable links. |
| NFR-SEC-02 | The operator panel is reachable only from the booth laptop itself. |
| NFR-SEC-03 | The app can show a short consent notice before photos are uploaded online, with the wording set by the operator. This supports compliance with the Philippine Data Privacy Act. |
| NFR-SEC-04 | The operator can delete a guest's photos on request, locally and in the cloud. |

### 7.6 Visual design

| ID | Requirement |
|---|---|
| NFR-VIS-01 | The interface follows the plan's "custom pop / vibrant" look: bold color, rounded shapes, big type, and playful motion. |
| NFR-VIS-02 | Motion (countdown, flash, transitions) feels smooth on a mid-range laptop. A reduced-motion setting is available. |
| NFR-VIS-03 | Brand colors, fonts, and logo are set in one place so events and sponsors can re-skin the guest screen. |

### 7.7 Maintainability

| ID | Requirement |
|---|---|
| NFR-MNT-01 | Camera and printer access sit behind interfaces, so a different camera driver or printer can be added without rewriting the app. |
| NFR-MNT-02 | The app writes a plain-text log file that the operator can send for troubleshooting. |
| NFR-MNT-03 | Backing up an event means copying one folder. |

## 8. Constraints

- Runs on one Windows laptop with the Canon DSLR and Brother printer attached.
- Build effort is one developer who is comfortable with JavaScript and new to backend work, so the stack should stay small and well documented.
- No recurring software subscription for the booth itself. Cloud hosting for the gallery is the only new running cost, and its amount is not yet estimated.

## 9. Traceability to the Business Model

| Business plan section | What it says | Requirements |
|---|---|---|
| 1, 4.3 Pricing | ₱150 base session, ₱30 per extra copy | FR-SES-02, FR-SES-04, FR-GST-07, FR-PAY-01 |
| 1, 4.3 Event packages | Flat-rate event rentals | FR-SES-03, FR-EVT-01 |
| 2.1 Group of up to 6 | Group shots drive extra print sales | FR-LAY-05, FR-GST-07 |
| 2.1 Custom pop look | Vibrant, high contrast | NFR-VIS-01 to NFR-VIS-03 |
| 3.1 Booth Software row | LumaBooth does live view, templates, print spools | FR-CAM-02, FR-LAY-01, FR-PRT-01, FR-PRT-04 |
| 3.2 Data flow | Camera, server, print pipeline | FR-CAM-01 to FR-CAM-05, FR-PRT-01 |
| 4.2 Cost per print | About ₱4.50 | FR-PAY-06 |
| 5.1 Print speed | 45 to 90 seconds per sheet | FR-PRT-03, FR-PRT-04 |
| 5.2 Offline venues | No reliance on venue Wi-Fi | NFR-OFF-01 to NFR-OFF-03 |
| 6.1 Sponsorships | Sponsor logos on frames | FR-EVT-02, FR-EVT-05 |
| 6.1 Viral photo strips | QR footer on every strip | FR-EVT-03, FR-DIG-01, FR-DIG-06 |
| Section 7.2 | First version features | Section 4.1 of this document |

## 10. Open Decisions

1. **Guest screen device.** Laptop display only, or an iPad as a second screen later (A4).
2. **Cloud host and budget.** Which service stores the gallery, the monthly cost, and the domain for the QR links.
3. **One print = one sheet?** Whether a 2x6 strip layout prints once on a 4x6 sheet, or twice (two strips per sheet, cut in half), which changes what "1 print" and "extra copy" mean for cost.
4. **Operator PIN.** Whether the operator panel needs one.
5. **GCash reference numbers.** Whether to store them.
6. **Consent notice wording.** And whether it appears on the guest screen or only on the printed strip.
7. **Retakes.** The default limit per session (proposed: 2).
8. **Reprints.** When to add them after the first version.

# Ctrl + Snap Project Notes

## Recent work

### GitHub synchronization

- The local `main` branch had a commit that was not visible on GitHub.
- The local branch initially had no upstream configured. GitHub's `main` also had newer README commits and a separate history, so a regular push would not work.
- To preserve both histories, GitHub's `main` was merged with the local history using `--allow-unrelated-histories`. The merge was pushed successfully, and `main` now tracks `origin/main`.
- The current synchronized branch tip is `e5e2a8c` (`Merge remote-tracking branch 'origin/main'`). It includes local commit `bed2ad0`.
- Four files were already modified locally at the time of the push. They were not included in that push. Three have since been edited for the Test Booth work; `ctrl-snap/public/operator/index.html` remains a pre-existing, untouched local modification.

### Standalone Test Booth

The guest page previously had an uncommitted camera-preview flow. It has been changed into a local test session, accessible from the **Test Booth** button on the guest start screen. The normal operator-controlled session flow remains available separately.

- Uses the laptop browser's camera (`getUserMedia`) instead of the server-connected booth camera.
- Does not create a server session or require operator-side actions.
- Loads photo layouts from `/api/layouts`, with built-in fallback layouts if loading fails.
- Shows a five-second countdown before each capture, including between shots.
- Builds a final image in the browser using the selected layout's slots, accent colors, and footer. The `3 Photos + Card` layout captures three photos and renders its fourth slot as a designed card.
- Offers **Download Photo**, **Retake Photos**, and **Back to Start** actions.
- Ignores operator WebSocket state messages while Test Booth is active. The camera is stopped when the tab is hidden and reacquired when the user returns.
- Browser camera access requires `localhost` or a secure HTTPS origin. The application server still needs to be running to serve the guest page and layout data.

Files changed for the Test Booth:

- `ctrl-snap/public/guest/index.html`
- `ctrl-snap/public/guest/guest.js`
- `ctrl-snap/public/guest/guest.css`

### Template gallery improvements

- Expanded the Test Booth picker from five to nine layouts with four new compositions: **Portrait Pair**, **Big Moment + Two**, **Six Snapshot Grid**, and **Wide Three Panel**.
- Added larger SVG previews, layout descriptions, and photo-count badges. The picker shows three columns on desktop, two on tablet, and one on narrow mobile screens; short screens use compact previews so the first row remains visible.
- The new JSON layouts are marked `testOnly` so normal operator sessions continue using layouts supported by the existing session and operator configuration.
- Preserved the concurrently added local Test Gallery. Captured layouts remain saved in browser storage, and gallery thumbnails now contain the full design rather than cropping wide layouts.

### Template alignment and sizing fixes

- Corrected layout canvas bounds to include balanced outer margins and honor each template's sheet dimensions and DPI. SVG previews now explicitly preserve aspect ratio and center the artboard.
- Adjusted the single-photo, 2x2 grid, portrait pair, hero, six-grid, and wide-panel geometry to fit their intended sheet sizes with even margins.
- Updated fallback template geometry to match the layout files so the picker remains consistent if the layouts API is unavailable.

## Verification

- `node --check ctrl-snap/public/guest/guest.js` passed.
- `git diff --check` passed.
- Tested in the browser at `http://localhost:3000/guest/`. Both the 2x2 grid and 3-photo-plus-card flows completed and rendered their final images.
- Verified that all nine layouts display in three columns at a 1207px viewport and that the first card is fully visible at 460px screen height; the mobile-width picker switches to one column.
- Captured the new **Portrait Pair** layout successfully; the final image was 1140 × 1800 and appeared in the Test Gallery.
- Rechecked all nine template previews and confirmed each content area has balanced 60px margins. Browser captures now render **Big Group Shot** at 1800 × 1200 and **Portrait Pair** at 1200 × 1800.
- All layout JSON files parsed successfully.
- An attempt to start another local server found port `3000` already in use; the existing server was used for browser testing.
- Added a Test Booth inter-shot pause: each captured still and a “Photo captured / Next” cue play through a subtle 900ms transition before the next five-second countdown. Leaving the session or hiding the tab cancels or safely resumes the transition.
- Browser-tested a two-photo Portrait Pair: the captured still and cue appeared while the countdown was hidden, the next countdown started after the transition, and the final 1200 × 1800 design rendered.
- `node --check ctrl-snap/public/guest/guest.js` and `git diff --check` passed after the transition changes.

## Current repository state

- Branch: `main`, synchronized with `origin/main`.
- The Test Booth, template gallery, documentation, and recent related changes are local and have not been committed or pushed.
- During the template work, `ctrl-snap/Clnotes.md`, the operator JS/CSS, and server DB/session files also had uncommitted changes. They were preserved and not modified for this task.
- As of the latest check, `ctrl-snap/public/operator/index.html`, operator JS/CSS, and `ctrl-snap/server/index.js` are also modified locally and were left untouched by the template-alignment fix.

## Ongoing notes

- After each future task in this repository, append a timestamped entry in local time using `YYYY-MM-DD HH:mm:ss ±HH:MM`. Include what changed and how it was verified. Keep existing notes and add entries rather than replacing history.

## Activity log

- **2026-12-05 15:31:29 +08:00** — Investigated why the local commit was missing from GitHub; found that the local and remote branches had separate histories.
- **2026-12-05 15:32:34 +08:00** — Preserved both histories with a merge, pushed `main`, and verified that the local and remote branch tips matched.
- **2026-12-05 15:39:03 +08:00** — Started the standalone Test Booth work: laptop-camera capture, five-second countdowns, layout-based final preview, download and retake.
- **2026-12-05 15:49:25 +08:00** — Created this project-notes file with the GitHub sync, Test Booth details, verification, and worktree notes.
- **2026-12-05 15:50:35 +08:00** — Added the ongoing instruction to update these notes after repository tasks.
- **2026-12-05 15:50:49 +08:00** — Added timestamps to the activity history and specified the timestamp format for future entries.
- **2026-12-05 16:13:53 +08:00** — Expanded the Test Booth to nine layouts, redesigned the responsive picker, preserved and checked the local gallery flow, and recorded the verification results.
- **2026-12-05 16:24:37 +08:00** — Fixed asymmetric template bounds and sheet geometry; verified balanced previews and correctly sized final captures.
- **2026-12-05 16:42:01 +08:00** — Added an animated captured-photo break between Test Booth shots, paused the countdown during the transition, handled cancel/tab visibility, and verified a two-photo capture through the final design.
- **2026-12-06 21:22:28 +08:00** — Removed 13 accidentally flattened empty folders from the repository root and replaced the placeholder root README with a map to the app and its requirements/specification. Verified the actual app files remain organized under `ctrl-snap/`.
- **2026-12-06 22:36:08 +08:00** — Added Sharp-based session photo composition with layout crops, event branding, PNG overlays, QR codes, print/web outputs, and persistent shot records; connected composition to guest review and documented the current gallery URL configuration. Verified all nine layouts and six focused tests; JavaScript syntax and `git diff --check` passed.

## Usage

1. Start the Ctrl + Snap application and open the guest page.
2. Select **Test Booth** and allow camera access.
3. Choose a photo layout. Captures start automatically after the five-second countdown.
4. Download the finished design, retake the session, or return to the start screen.

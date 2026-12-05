# Ctrl + Snap Booth App

Photobooth software for **Ctrl + Snap** — replaces LumaBooth, runs on Windows laptop with Canon DSLR + Brother printer, guest view on iPad.

## Architecture

```
iPad (Guest View)          Laptop (Server + Operator View)
     │                            │
     │  HTTP + WebSocket          │  Canon DSLR (USB)
     └──────────────┬─────────────┘       │
                    ▼                     ▼
            ┌───────────────┐      ┌─────────────┐
            │  Node.js      │      │  Brother    │
            │  Server       │      │  Printer    │
            │  (Port 3000)  │      │  (USB/WiFi) │
            └───────┬───────┘      └─────────────┘
                    │
            ┌───────┴───────┐
            │  SQLite DB    │
            │  (booth.db)   │
            └───────────────┘
```

## Quick Start

### Prerequisites
- **Node.js 20+** — [Download](https://nodejs.org/)
- **Windows 10/11** (for camera/printer drivers)
- **Canon EOS 1300D/1500D** with ACK-E10 power adapter
- **Brother DCP-T420W/T520W** printer
- **iPad** (9th/10th gen) for guest screen

### Installation

```bash
cd ctrl-snap
npm install
npm run db:init
```

### Development (Mock Camera)

```bash
# Terminal 1: Start server
npm run dev

# Terminal 2: Test camera
npm run camera:test

# Or test with mock driver (default)
npm run camera:test mock
```

Open in browser:
- **Guest view (laptop)**: http://localhost:3000/guest
- **Operator view**: http://localhost:3000/operator

### Production (Real Camera)

1. Install **digiCamControl** on the laptop: https://digicamcontrol.com/
2. Connect Canon DSLR via USB, verify it works in digiCamControl
3. Configure camera driver in Operator → Setup → Camera → select "digiCamControl"
4. Set install path if not default: `C:\Program Files (x86)\digiCamControl`

### Launch at Event

Double-click `start-booth.bat` — starts server + opens Chrome in kiosk mode on guest view.

**iPad connection**: Connect iPad to laptop's Wi-Fi hotspot, open `http://<laptop-ip>:3000/guest`

## Project Structure

```
ctrl-snap/
├── server/
│   ├── index.js              # Main entry: Express + WebSocket
│   ├── camera/
│   │   ├── camera.js         # Camera interface (abstract)
│   │   ├── mock.js           # Mock driver (dev)
│   │   └── digicam.js        # digiCamControl driver
│   ├── session/
│   │   └── session.js        # Session state machine
│   ├── db/
│   │   └── schema.js         # SQLite schema + queries
│   ├── compose/              # (TODO) Layout composition
│   ├── print/                # (TODO) Print queue
│   └── upload/               # (TODO) Upload queue
├── public/
│   ├── guest/                # Guest view (iPad)
│   │   ├── index.html
│   │   ├── guest.css
│   │   └── guest.js
│   ├── operator/             # Operator view (laptop)
│   │   ├── index.html
│   │   ├── operator.css
│   │   └── operator.js
│   └── shared/               # Shared assets
│       ├── tokens.css        # Design tokens (Y2K/NewJeans vibe)
│       ├── styles.css        # Base styles
│       ├── qr.js             # QR code generator
│       ├── fonts/            # Font files (add yours)
│       └── sounds/           # tap.mp3, shutter.mp3, countdown.mp3
├── layouts/                  # Layout definitions (JSON)
│   ├── strip-4.json
│   ├── strip-3.json
│   ├── single.json
│   ├── grid-4.json
│   └── card-3-1.json
├── data/                     # Runtime data (gitignored)
├── scripts/
│   ├── test-camera.js
│   └── init-db.js
├── start-booth.bat           # Production launcher
├── package.json
└── README.md
```

## Session Flow

1. **Operator** clicks "New Session" → selects event, layout, payment
2. **Guest** sees layout picker → taps a layout
3. **Guest** sees live view → taps **Snap** → 3s countdown → 📸 capture
4. **Guest** reviews shot → **Keep** or **Retake** (max 2 retakes)
5. Repeat for all shots in layout
6. **Guest** sees composed strip → adds extra copies (₱30 each) → **Print**
7. **Print queue** processes in background, guest scans QR while waiting
8. **Thank you** screen → auto-returns to attract

## Key Features

| Feature | Status |
|---------|--------|
| Mock camera driver | ✅ Done |
| digiCamControl driver | 🟡 Skeleton |
| Session state machine | ✅ Done |
| SQLite database | ✅ Done |
| WebSocket live updates | ✅ Done |
| Guest view (Y2K theme) | ✅ Done |
| Operator panel | ✅ Done |
| Layout system (JSON) | ✅ 5 layouts |
| QR code generation | ✅ Client + server |
| Print queue | 🟡 Stub |
| Composition (sharp) | 🟡 TODO |
| Upload queue | 🟡 TODO |
| Sales tracking + CSV | 🟡 Partial |

## Design System

**Theme**: Modern Y2K / NewJeans vibe
- Colors: `--pop-pink`, `--pop-yellow`, `--pop-blue`, `--pop-mint`
- Font: PP Neue Machina (display) + Inter (body) — add `.woff2` files to `public/shared/fonts/`
- Rounded shapes (`--radius: 28px`), hard shadows (`--shadow: 0 6px 0 var(--ink)`)
- Bouncy animations (`cubic-bezier(0.34, 1.56, 0.64, 1)`)

## Camera Drivers

| Driver | Use Case | Status |
|--------|----------|--------|
| `mock` | Development, demos, CI | ✅ Working |
| `digicam` | Production (Canon via digiCamControl) | 🟡 Needs validation on real hardware |

**To validate digiCamControl driver (Milestone 1)**:
1. Install digiCamControl on laptop
2. Connect Canon 1300D/1500D via USB + ACK-E10
3. Run `npm run camera:test digicam`
4. Verify: live view ~15fps, capture saves file, auto-reconnect on unplug

## Commands

```bash
npm run dev          # Start server with file watching
npm start            # Start server (production)
npm run db:init      # Initialize SQLite database
npm run camera:test  # Test camera (mock driver)
npm run camera:test digicam  # Test digiCamControl driver
```

## Next Milestones

| # | Milestone | Target |
|---|-----------|--------|
| 1 | Camera spike | Validate digiCamControl on real Canon |
| 2 | Session core | Full guest flow with mock camera |
| 3 | Guest experience | Countdown, review, retake, branding, sounds |
| 4 | Composition & printing | sharp layouts, overlays, QR, print queue |
| 5 | Operator & money | Payments, events, overlays, sales CSV |
| 6 | Gallery | Upload queue, cloud gallery, QR states |
| 7 | Hardening | Crash recovery, soak test, packaging |

## License

Proprietary — Ctrl + Snap internal use only.
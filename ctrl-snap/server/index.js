/**
 * Ctrl + Snap Booth Server
 * Main entry point — starts HTTP, WebSocket, and all services.
 */

import express from 'express';
import { WebSocketServer } from 'ws';
import { createServer } from 'http';
import { join, resolve } from 'path';
import { readdir, readFile } from 'fs/promises';
import { fileURLToPath } from 'url';
import QRCode from 'qrcode';

import { createDB } from './db/schema.js';
import { SessionManager, SessionState, SessionAction } from './session/session.js';
import { createCameraDriver, CameraStatus } from './camera/camera.js';
import { createComposer, createGalleryUrl } from './compose/composer.js';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '..');
const PUBLIC_DIR = join(PROJECT_ROOT, 'public');
const DATA_DIR = join(PROJECT_ROOT, 'data');
const LAYOUTS_DIR = join(PROJECT_ROOT, 'layouts');

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0'; // Listen on all interfaces for iPad access

// ---- Global State ----

let db = null;
let sessionManager = null;
let camera = null;
let cameraType = 'mock'; // 'mock' | 'digicam'
let wss = null;
let wsClients = new Set(); // Guest view WebSocket connections
let operatorWsClients = new Set(); // Operator view WebSocket connections

// ---- Express App ----

const app = express();
const server = createServer(app);

// Middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve static files
app.use('/guest', express.static(join(PUBLIC_DIR, 'guest')));
app.use('/operator', express.static(join(PUBLIC_DIR, 'operator')));
app.use('/shared', express.static(join(PUBLIC_DIR, 'shared')));
app.use('/layouts', express.static(LAYOUTS_DIR));

// ---- WebSocket Server ----

wss = new WebSocketServer({ server });

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const isOperator = url.pathname.startsWith('/operator');

  if (isOperator) {
    operatorWsClients.add(ws);
    console.log('[WS] Operator client connected');
  } else {
    wsClients.add(ws);
    console.log('[WS] Guest client connected');
  }

  // Send current state on connect
  sendState(ws);

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString());
      handleWSMessage(ws, msg, isOperator);
    } catch (e) {
      console.warn('[WS] Invalid message:', e.message);
    }
  });

  ws.on('close', () => {
    wsClients.delete(ws);
    operatorWsClients.delete(ws);
    console.log('[WS] Client disconnected');
  });

  ws.on('error', (err) => {
    console.error('[WS] Error:', err.message);
  });
});

function broadcast(message, targets = 'all') {
  const data = JSON.stringify(message);
  const send = (ws) => {
    if (ws.readyState === 1) ws.send(data); // OPEN
  };

  if (targets === 'all' || targets === 'guest') {
    wsClients.forEach(send);
  }
  if (targets === 'all' || targets === 'operator') {
    operatorWsClients.forEach(send);
  }
}

function sendState(ws) {
  const state = {
    type: 'state',
    camera: camera?.status || CameraStatus.DISCONNECTED,
    session: sessionManager?.getCurrentSession() || null,
    printer: { state: 'ready', queueLength: 0 }, // TODO: real printer status
    upload: { state: 'idle' },
    disk: { free: '∞' }
  };
  if (ws.readyState === 1) ws.send(JSON.stringify(state));
}

async function handleWSMessage(ws, msg, isOperator) {
  switch (msg.type) {
    case 'ping':
      ws.send(JSON.stringify({ type: 'pong' }));
      break;

    case 'guest:snap':
      if (!isOperator) await handleSnap();
      break;

    case 'guest:cancel':
      if (!isOperator) await handleCancel();
      break;

    case 'guest:keep':
      if (!isOperator) await handleKeep();
      break;

    case 'guest:retake':
      if (!isOperator) await handleRetake();
      break;

    case 'guest:print':
      if (!isOperator) await handlePrint(msg.extraCopies || 0);
      break;

    case 'guest:pickLayout':
      if (!isOperator) await handlePickLayout(msg.layoutId);
      break;

    // Operator actions
    case 'operator:startSession':
      if (isOperator) await handleStartSession(msg);
      break;

    case 'operator:voidSession':
      if (isOperator) await handleVoidSession(msg.reason);
      break;

    case 'operator:finishAbandoned':
      if (isOperator) await handleFinishAbandoned();
      break;

    case 'operator:discardAbandoned':
      if (isOperator) await handleDiscardAbandoned();
      break;

    case 'operator:testShot':
      if (isOperator) await handleTestShot();
      break;

    case 'operator:testPrint':
      if (isOperator) await handleTestPrint();
      break;

    default:
      console.warn('[WS] Unknown message type:', msg.type);
  }
}

// ---- Guest Flow Handlers ----

async function handlePickLayout(layoutId) {
  const session = sessionManager.getCurrentSession();
  if (!session || session.state !== SessionState.READY) return;

  await sessionManager.pickLayout(layoutId);
  broadcastState();
}

async function handleSnap() {
  const session = sessionManager.getCurrentSession();
  if (!session || session.state !== SessionState.WAIT_SNAP) return;

  await sessionManager.snap();
  broadcastState();
}

async function handleCancel() {
  const session = sessionManager.getCurrentSession();
  if (!session || session.state !== SessionState.COUNTDOWN) return;

  await sessionManager.cancel();
  broadcastState();
}

async function handleKeep() {
  const session = sessionManager.getCurrentSession();
  if (!session || session.state !== SessionState.REVIEW_SHOT) return;

  try {
    await sessionManager.keep();
  } catch (error) {
    broadcast({ type: 'error', message: error.message }, 'guest');
    return;
  }
  broadcastState();
}

async function handleRetake() {
  const session = sessionManager.getCurrentSession();
  if (!session || session.state !== SessionState.REVIEW_SHOT) return;

  try {
    await sessionManager.retake();
    broadcastState();
  } catch (e) {
    // Retake limit reached
    wsClients.forEach(ws => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: e.message }));
    });
  }
}

async function handlePrint(extraCopies) {
  const session = sessionManager.getCurrentSession();
  if (!session || session.state !== SessionState.REVIEW_STRIP) return;

  await sessionManager.print(extraCopies);
  broadcastState();

  // Trigger print queue (async)
  processPrintQueue().catch(console.error);
}

// ---- Operator Handlers ----

async function handleStartSession(data) {
  const { eventId, layoutId, payment } = data;

  try {
    await sessionManager.startSession(eventId, layoutId, payment);
    broadcastState();
    operatorWsClients.forEach(ws => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'success', message: 'Session started' }));
    });
  } catch (e) {
    operatorWsClients.forEach(ws => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: e.message }));
    });
  }
}

async function handleVoidSession(reason) {
  try {
    await sessionManager.void(reason);
    broadcastState();
  } catch (e) {
    operatorWsClients.forEach(ws => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: e.message }));
    });
  }
}

async function handleFinishAbandoned() {
  try {
    await sessionManager.finishAbandoned();
    broadcastState();
  } catch (e) {
    operatorWsClients.forEach(ws => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: e.message }));
    });
  }
}

async function handleDiscardAbandoned() {
  try {
    await sessionManager.discardAbandoned();
    broadcastState();
  } catch (e) {
    operatorWsClients.forEach(ws => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: e.message }));
    });
  }
}

async function handleTestShot() {
  if (!camera || camera.status !== CameraStatus.CONNECTED) {
    operatorWsClients.forEach(ws => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: 'Camera not connected' }));
    });
    return;
  }

  try {
    const testPath = join(DATA_DIR, 'test-shot.jpg');
    await camera.capture(testPath);
    operatorWsClients.forEach(ws => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'success', message: 'Test shot saved', path: testPath }));
    });
  } catch (e) {
    operatorWsClients.forEach(ws => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: e.message }));
    });
  }
}

async function handleTestPrint() {
  // TODO: Implement test print
  operatorWsClients.forEach(ws => {
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'success', message: 'Test print queued (not implemented)' }));
  });
}

// ---- Camera Status Broadcasting ----

let lastCameraStatus = null;
setInterval(async () => {
  if (camera) {
    const status = await camera.status();
    if (status !== lastCameraStatus) {
      lastCameraStatus = status;
      broadcast({ type: 'cameraStatus', status });
    }
  }
}, 2000);

function broadcastState() {
  const session = sessionManager.getCurrentSession();
  broadcast({
    type: 'state',
    camera: camera?.status || CameraStatus.DISCONNECTED,
    session: session ? {
      id: session.id,
      state: session.state,
      layoutId: session.layoutId,
      currentShot: session.currentShot,
      shotsNeeded: session.shotsNeeded,
      shots: session.shots,
      retakesUsed: session.retakesUsed,
      canRetake: session.canRetake,
      extraCopies: session.extraCopies,
      galleryCode: session.galleryCode,
      stripPath: session.stripPath
    } : null,
    printer: { state: 'ready', queueLength: 0 },
    upload: { state: 'idle' },
    disk: { free: '∞' }
  });
}

// ---- Camera Live View (MJPEG over HTTP) ----

app.get('/camera/live', async (req, res) => {
  if (!camera || camera.status !== CameraStatus.CONNECTED) {
    return res.status(503).send('Camera not connected');
  }

  res.setHeader('Content-Type', 'multipart/x-mixed-replace; boundary=frame');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Connection', 'close');

  try {
    for await (const frame of camera.startLiveView()) {
      if (res.writableEnded) break;

      res.write('--frame\r\n');
      res.write('Content-Type: image/jpeg\r\n');
      res.write(`Content-Length: ${frame.length}\r\n\r\n`);
      res.write(frame);
      res.write('\r\n');

      // Small delay to prevent overwhelming the client
      await new Promise(r => setTimeout(r, 33)); // ~30 fps max
    }
  } catch (err) {
    console.error('[Camera] Live view error:', err.message);
  } finally {
    if (!res.writableEnded) res.end();
  }
});

// ---- REST API (for operator panel) ----

app.get('/api/events', (req, res) => {
  res.json(db.getEvents());
});

app.post('/api/events', (req, res) => {
  const event = req.body;
  event.id = event.id || crypto.randomUUID();
  try {
    const created = db.createEvent(event);
    res.status(201).json(created);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/events/:id', (req, res) => {
  const event = db.getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Not found' });
  res.json(event);
});

app.put('/api/events/:id', (req, res) => {
  try {
    const updated = db.updateEvent(req.params.id, req.body);
    res.json(updated);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.delete('/api/events/:id', (req, res) => {
  db.deleteEvent(req.params.id);
  res.status(204).send();
});

app.get('/api/events/:id/layouts', (req, res) => {
  res.json(db.getEventLayouts(req.params.id));
});

app.put('/api/events/:id/layouts', (req, res) => {
  db.setEventLayouts(req.params.id, req.body);
  res.json({ success: true });
});

app.get('/api/layouts', (req, res) => {
  // List available layout files
  import('fs/promises').then(async ({ readdir }) => {
    try {
      const files = await readdir(LAYOUTS_DIR);
      const layouts = [];
      for (const file of files.filter(f => f.endsWith('.json'))) {
        const content = await import('fs/promises').then(fs => fs.readFile(join(LAYOUTS_DIR, file), 'utf-8'));
        layouts.push(JSON.parse(content));
      }
      res.json(layouts);
    } catch {
      res.json([]);
    }
  });
});

app.get('/api/sessions', (req, res) => {
  const { eventId, state } = req.query;
  let sessions = [];

  if (eventId) {
    sessions = db.getSessionsByEvent(eventId);
  } else if (state === 'interrupted') {
    sessions = db.getInterruptedSessions();
  } else {
    // All sessions (paginated in production)
    const events = db.getEvents();
    for (const e of events) {
      sessions.push(...db.getSessionsByEvent(e.id));
    }
  }

  res.json(sessions);
});

app.get('/api/sessions/:id', (req, res) => {
  const session = db.getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Not found' });
  res.json(session);
});

app.get('/api/session/:id/shot/:shotNo', (req, res) => {
  const shotNo = Number(req.params.shotNo);
  if (!Number.isInteger(shotNo) || shotNo < 1) {
    return res.status(400).json({ error: 'Invalid shot number' });
  }
  const shot = db.getShots(req.params.id).filter(item => item.shot_no === shotNo).at(-1);
  if (!shot) return res.status(404).json({ error: 'Photo not found' });
  sendImage(res, shot.file_path);
});

app.get('/api/session/:id/strip', (req, res) => {
  const session = db.getSession(req.params.id);
  if (!session?.stripPath) return res.status(404).json({ error: 'Photo strip not found' });
  sendImage(res, session.stripPath);
});

app.get('/api/session/:id/qr', async (req, res) => {
  const session = db.getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  try {
    const qr = await QRCode.toBuffer(createGalleryUrl(getGalleryBaseUrl(), session.galleryCode), {
      type: 'png',
      width: 320,
      margin: 1,
      errorCorrectionLevel: 'H'
    });
    res.type('png').send(qr);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/sessions/:id/resume', async (req, res) => {
  try {
    const result = await sessionManager.resumeInterrupted(req.params.id);
    broadcastState();
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/gallery', async (req, res) => {
  try {
    const { eventId, limit = 50, offset = 0 } = req.query;
    let sessions = [];

    if (eventId) {
      sessions = db.getSessionsByEvent(eventId);
    } else {
      const events = db.getEvents();
      for (const e of events) {
        sessions.push(...db.getSessionsByEvent(e.id));
      }
    }

    sessions = sessions
      .filter(s => s.state === 'done' && s.shots && s.shots.some(sh => sh.kept))
      .sort((a, b) => new Date(b.endedAt || b.updatedAt) - new Date(a.endedAt || a.updatedAt))
      .slice(Number(offset), Number(offset) + Number(limit));

    const enriched = await Promise.all(sessions.map(async (session) => {
      const shots = db.getShots(session.id).filter(sh => sh.kept);
      const event = db.getEvent(session.eventId);
      return {
        ...session,
        shots,
        eventName: event?.name || session.eventId,
        eventDate: event?.date,
        layoutName: getLayoutName(session.layoutId)
      };
    }));

    res.json(enriched);
  } catch (e) {
    console.error('[API] Gallery error:', e);
    res.status(500).json({ error: e.message });
  }
});

function getLayoutName(layoutId) {
  const names = {
    'strip-4': 'Classic Strip (4)',
    'strip-3': 'Short Strip (3)',
    'single': 'Big Group Shot (1)',
    'grid-4': '2x2 Grid (4)',
    'card-3-1': '3 Photos + Card (4)'
  };
  return names[layoutId] || layoutId;
}

function getGalleryBaseUrl() {
  return db.getSetting('gallery_base_url') || process.env.GALLERY_BASE_URL || `http://localhost:${PORT}`;
}

function sendImage(res, filePath) {
  res.sendFile(resolve(filePath), error => {
    if (error) {
      console.error('[Image] Could not serve image:', error.message);
      if (!res.headersSent) res.status(error.statusCode || 500).json({ error: 'Could not load image' });
    }
  });
}

async function loadLayoutShotCounts() {
  const files = (await readdir(LAYOUTS_DIR)).filter(file => file.endsWith('.json'));
  const definitions = await Promise.all(files.map(async file => {
    const layout = JSON.parse(await readFile(join(LAYOUTS_DIR, file), 'utf8'));
    if (!layout.id || !Array.isArray(layout.slots)) {
      throw new Error(`Invalid layout definition in ${file}`);
    }
    return [layout.id, layout.slots.filter(slot => slot.type !== 'card').length];
  }));
  return Object.fromEntries(definitions);
}

app.get('/api/sales/:eventId', (req, res) => {
  res.json(db.getEventSales(req.params.eventId));
});

app.get('/api/sales/:eventId/export', (req, res) => {
  // TODO: CSV export
  res.json({ error: 'Not implemented' });
});

app.get('/api/settings', (req, res) => {
  // Return all settings
  const rows = db.db.prepare('SELECT * FROM settings').all();
  res.json(Object.fromEntries(rows.map(r => [r.key, r.value])));
});

app.put('/api/settings/:key', (req, res) => {
  db.setSetting(req.params.key, req.body.value);
  res.json({ success: true });
});

app.get('/api/printer/status', (req, res) => {
  // TODO: Real printer status
  res.json({ state: 'ready', queueLength: 0 });
});

// ---- Camera Driver Management ----

async function initCamera(type = 'mock') {
  cameraType = type;
  camera = await createCameraDriver(type);

  camera.on('status', (status) => {
    broadcast({ type: 'cameraStatus', status });
  });

  try {
    await camera.connect();
    console.log(`[Camera] Connected (${type})`);
  } catch (err) {
    console.warn(`[Camera] Connection failed: ${err.message}`);
    // Don't throw — app should work in mock mode
  }

  return camera;
}

async function switchCamera(type) {
  if (camera) {
    await camera.disconnect();
  }
  return initCamera(type);
}

// ---- Print Queue (stub) ----

async function processPrintQueue() {
  // TODO: Implement print queue worker
  console.log('[Print] Queue processing not yet implemented');
}

// ---- Startup ----

async function start() {
  console.log('[Boot] Starting Ctrl + Snap Booth Server...');

  // Initialize database
  db = await createDB(DATA_DIR);
  console.log('[DB] Initialized');

  const composeSession = createComposer({
    db,
    layoutsDir: LAYOUTS_DIR,
    dataDir: DATA_DIR,
    galleryBaseUrl: getGalleryBaseUrl()
  });
  const layoutShotCounts = await loadLayoutShotCounts();

  // Initialize session manager
  sessionManager = new SessionManager(db, { composeSession, layoutShotCounts });

  sessionManager.on('stateChange', ({ session, oldState, newState }) => {
    console.log(`[Session] ${oldState} -> ${newState}`);
    broadcastState();
  });

  sessionManager.on('countdownTick', (remaining) => {
    broadcast({ type: 'countdown', remaining });
  });

  sessionManager.on('countdownComplete', async () => {
    const session = sessionManager.getCurrentSession();
    if (!session) return;

    const shotsDir = join(DATA_DIR, 'events', session.eventId, 'sessions', session.id, 'shots');
    await sessionManager.capture(camera, shotsDir);
    broadcastState();
  });

  sessionManager.on('idleWarning', (seconds) => {
    broadcast({ type: 'idleWarning', seconds });
  });

  // Initialize camera (mock by default, switch via API)
  await initCamera('mock');

  // Start HTTP server
  server.listen(PORT, HOST, () => {
    console.log(`[Server] Listening on http://${HOST}:${PORT}`);
    console.log(`[Server] Guest view: http://<laptop-ip>:${PORT}/guest`);
    console.log(`[Server] Operator view: http://localhost:${PORT}/operator`);
  });
}

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n[Boot] Shutting down...');
  if (camera) await camera.disconnect();
  if (db) db.close();
  server.close(() => process.exit(0));
});

start().catch(console.error);

// Export for testing
export { app, server, db, sessionManager, camera, initCamera, switchCamera };
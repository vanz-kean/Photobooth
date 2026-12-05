/**
 * Guest View — Main Controller
 * Handles WebSocket communication, screen transitions, and user interactions.
 */

import { createQRCode } from '/shared/qr.js';

// ---- State ----

let ws = null;
let currentScreen = 'attract';
let session = null;
let countdownInterval = null;
let layouts = [];

// ---- DOM Elements ----

const screens = {
  attract: document.getElementById('attract'),
  layoutPicker: document.getElementById('layoutPicker'),
  getReady: document.getElementById('getReady'),
  countdown: document.getElementById('countdown'),
  reviewShot: document.getElementById('reviewShot'),
  reviewStrip: document.getElementById('reviewStrip'),
  printing: document.getElementById('printing'),
  thankYou: document.getElementById('thankYou'),
  paused: document.getElementById('paused')
};

const elements = {
  // Attract
  attractStart: document.getElementById('attractStart'),
  camDot: document.getElementById('camDot'),
  printerDot: document.getElementById('printerDot'),
  welcomeText: document.getElementById('welcomeText'),

  // Layout picker
  layoutGrid: document.getElementById('layoutGrid'),

  // Get ready
  shotCounter: document.getElementById('shotCounter'),
  liveView: document.getElementById('liveView'),
  countdownOverlay: document.getElementById('countdownOverlay'),
  countdownNumber: document.getElementById('countdownNumber'),
  flashOverlay: document.getElementById('flashOverlay'),
  tipText: document.getElementById('tipText'),
  snapBtn: document.getElementById('snapBtn'),
  cancelBtn: document.getElementById('cancelBtn'),

  // Countdown fullscreen
  countdownFullNumber: document.getElementById('countdownFullNumber'),
  countdownCancel: document.getElementById('countdownCancel'),

  // Review shot
  reviewShotNo: document.getElementById('reviewShotNo'),
  reviewTotalShots: document.getElementById('reviewTotalShots'),
  reviewImage: document.getElementById('reviewImage'),
  retakesLeft: document.getElementById('retakesLeft'),
  retakesCount: document.getElementById('retakesCount'),
  keepBtn: document.getElementById('keepBtn'),
  retakeBtn: document.getElementById('retakeBtn'),

  // Review strip
  stripImage: document.getElementById('stripImage'),
  copiesControl: document.getElementById('copiesControl'),
  copiesDec: document.getElementById('copiesDec'),
  copiesInc: document.getElementById('copiesInc'),
  copiesValue: document.getElementById('copiesValue'),
  printBtn: document.getElementById('printBtn'),

  // Printing
  qrWrap: document.getElementById('qrWrap'),

  // Thank you
  bookingLink: document.getElementById('bookingLink')
};

// ---- Screen Management ----

function showScreen(name) {
  // Hide all
  Object.values(screens).forEach(s => s?.classList.add('hidden'));
  // Show target
  screens[name]?.classList.remove('hidden');
  currentScreen = name;
  console.log('[Guest] Screen:', name);
}

function updateCameraStatus(connected) {
  elements.camDot.classList.toggle('connected', connected);
  elements.camDot.classList.toggle('error', !connected);
  elements.snapBtn.disabled = !connected;
  elements.attractStart.disabled = !connected;
}

function updatePrinterStatus(ready) {
  elements.printerDot.classList.toggle('connected', ready);
  elements.printerDot.classList.toggle('error', !ready);
}

// ---- WebSocket ----

function connectWS() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${location.host}`;
  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    console.log('[WS] Connected');
    ws.send(JSON.stringify({ type: 'ping' }));
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      handleWSMessage(msg);
    } catch (e) {
      console.warn('[WS] Parse error:', e);
    }
  };

  ws.onclose = () => {
    console.log('[WS] Disconnected, reconnecting in 3s...');
    setTimeout(connectWS, 3000);
  };

  ws.onerror = (err) => {
    console.error('[WS] Error:', err);
  };
}

function sendWS(type, payload = {}) {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, ...payload }));
  }
}

function handleWSMessage(msg) {
  switch (msg.type) {
    case 'state':
      handleState(msg);
      break;
    case 'cameraStatus':
      updateCameraStatus(msg.status === 'connected');
      break;
    case 'countdown':
      handleCountdownTick(msg.remaining);
      break;
    case 'countdownComplete':
      handleCountdownComplete();
      break;
    case 'idleWarning':
      // Could show warning overlay
      break;
    case 'pong':
      // Connection alive
      break;
    case 'error':
      alert(msg.message); // Simple error handling for now
      break;
  }
}

function handleState(msg) {
  session = msg.session;
  updateCameraStatus(msg.camera === 'connected');

  if (!session) {
    showScreen('attract');
    return;
  }

  // Screen routing based on session state
  switch (session.state) {
    case 'ready':
      showScreen('layoutPicker');
      renderLayouts();
      break;
    case 'wait_snap':
      showScreen('getReady');
      updateGetReady();
      break;
    case 'countdown':
      showScreen('countdown');
      break;
    case 'review_shot':
      showScreen('reviewShot');
      updateReviewShot();
      break;
    case 'review_strip':
      showScreen('reviewStrip');
      updateReviewStrip();
      break;
    case 'printing':
      showScreen('printing');
      updatePrinting();
      break;
    case 'done':
      showScreen('thankYou');
      break;
    case 'abandoned':
      // Operator handles this
      break;
    default:
      showScreen('attract');
  }
}

function handleCountdownTick(remaining) {
  elements.countdownNumber.textContent = remaining;
  elements.countdownFullNumber.textContent = remaining;

  // Trigger pop animation
  elements.countdownNumber.style.animation = 'none';
  elements.countdownFullNumber.style.animation = 'none';
  void elements.countdownNumber.offsetWidth; // Force reflow
  elements.countdownNumber.style.animation = 'countdownPop 1s cubic-bezier(0.34, 1.56, 0.64, 1)';
  elements.countdownFullNumber.style.animation = 'countdownPop 1s cubic-bezier(0.34, 1.56, 0.64, 1)';
}

function handleCountdownComplete() {
  // Flash effect
  elements.flashOverlay.hidden = false;
  elements.flashOverlay.style.animation = 'none';
  void elements.flashOverlay.offsetWidth;
  elements.flashOverlay.style.animation = 'flashFade 300ms ease-out';

  // Play shutter sound
  playSound('shutter');
}

// ---- Screen Updates ----

function updateGetReady() {
  if (!session) return;
  elements.shotCounter.textContent = `Shot ${session.currentShot} of ${session.shotsNeeded}`;
  startLiveView();
}

function updateReviewShot() {
  if (!session) return;

  const shot = session.shots[session.shots.length - 1];
  elements.reviewShotNo.textContent = session.currentShot;
  elements.reviewTotalShots.textContent = session.shotsNeeded;
  elements.reviewImage.src = `/api/session/${session.id}/shot/${shot.shotNo}?t=${Date.now()}`;

  elements.retakesLeft.hidden = !session.canRetake;
  elements.retakesCount.textContent = session.retakesUsed;
  elements.retakeBtn.disabled = !session.canRetake;
}

function updateReviewStrip() {
  if (!session) return;

  elements.stripImage.src = `/api/session/${session.id}/strip?t=${Date.now()}`;

  // Show copies control if extra copies allowed
  elements.copiesControl.hidden = false;
  elements.copiesValue.textContent = session.extraCopies || 0;
}

function updatePrinting() {
  if (!session) return;

  // Generate QR code for gallery link
  const galleryUrl = `${location.origin.replace(location.port, '3001')}/g/${session.galleryCode}`;
  // For now, use a placeholder - real QR generated by server
  elements.qrWrap.innerHTML = '';

  // We'll fetch the QR from server
  fetch(`/api/session/${session.id}/qr`)
    .then(r => r.blob())
    .then(blob => {
      const img = document.createElement('img');
      img.src = URL.createObjectURL(blob);
      img.alt = 'Gallery QR Code';
      elements.qrWrap.appendChild(img);
    })
    .catch(() => {
      // Fallback: generate client-side
      const canvas = document.createElement('canvas');
      canvas.width = 200;
      canvas.height = 200;
      createQRCode(galleryUrl, canvas);
      elements.qrWrap.appendChild(canvas);
    });
}

// ---- Live View ----

let liveViewImg = null;

function startLiveView() {
  if (liveViewImg) return;

  liveViewImg = new Image();
  liveViewImg.src = '/camera/live';
  liveViewImg.onload = () => {
    elements.liveView.src = liveViewImg.src;
  };
  liveViewImg.onerror = () => {
    // Retry after delay
    setTimeout(startLiveView, 1000);
  };
}

function stopLiveView() {
  if (liveViewImg) {
    liveViewImg.onload = null;
    liveViewImg.onerror = null;
    liveViewImg.src = '';
    liveViewImg = null;
  }
  elements.liveView.src = '';
}

// ---- Layout Rendering ----

async function renderLayouts() {
  if (layouts.length === 0) {
    try {
      const res = await fetch('/api/layouts');
      layouts = await res.json();
    } catch (e) {
      console.error('[Guest] Failed to load layouts:', e);
      layouts = getDefaultLayouts();
    }
  }

  elements.layoutGrid.innerHTML = '';

  for (const layout of layouts) {
    const card = document.createElement('button');
    card.className = 'layout-card';
    card.type = 'button';
    card.innerHTML = `
      <div class="layout-preview" data-layout="${layout.id}">
        ${renderLayoutPreview(layout)}
      </div>
      <h3>${layout.name}</h3>
    `;
    card.addEventListener('click', () => pickLayout(layout.id));
    elements.layoutGrid.appendChild(card);
  }
}

function renderLayoutPreview(layout) {
  const slots = layout.slots || [];
  return slots.map((slot, i) => `
    <div class="layout-slot ${slots.length === 1 ? 'single' : 'strip'}"
         style="width:${slot.w}px;height:${slot.h}px;left:${slot.x}px;top:${slot.y}px;position:absolute;"></div>
  `).join('');
}

function getDefaultLayouts() {
  return [
    { id: 'strip-4', name: 'Classic Strip', shots: 4, slots: [
      { x: 60, y: 60, w: 480, h: 360 },
      { x: 60, y: 450, w: 480, h: 360 },
      { x: 60, y: 840, w: 480, h: 360 },
      { x: 60, y: 1230, w: 480, h: 360 }
    ]},
    { id: 'strip-3', name: 'Short Strip', shots: 3, slots: [
      { x: 60, y: 60, w: 480, h: 480 },
      { x: 60, y: 570, w: 480, h: 480 },
      { x: 60, y: 1080, w: 480, h: 480 }
    ]},
    { id: 'single', name: 'Big Group Shot', shots: 1, slots: [
      { x: 60, y: 60, w: 1080, h: 1620 }
    ]},
    { id: 'grid-4', name: '2x2 Grid', shots: 4, slots: [
      { x: 60, y: 60, w: 510, h: 780 },
      { x: 600, y: 60, w: 510, h: 780 },
      { x: 60, y: 870, w: 510, h: 780 },
      { x: 600, y: 870, w: 510, h: 780 }
    ]},
    { id: 'card-3-1', name: '3 Photos + Card', shots: 4, slots: [
      { x: 60, y: 60, w: 480, h: 360 },
      { x: 60, y: 450, w: 480, h: 360 },
      { x: 60, y: 840, w: 480, h: 360 },
      { x: 60, y: 1230, w: 480, h: 360 }
    ]}
  ];
}

function pickLayout(layoutId) {
  sendWS('guest:pickLayout', { layoutId });
}

// ---- Event Handlers ----

elements.attractStart.addEventListener('click', () => {
  // Operator starts session, guest just waits
});

elements.snapBtn.addEventListener('click', () => {
  sendWS('guest:snap');
  playSound('tap');
});

elements.cancelBtn.addEventListener('click', () => {
  sendWS('guest:cancel');
  playSound('tap');
});

elements.countdownCancel.addEventListener('click', () => {
  sendWS('guest:cancel');
  playSound('tap');
});

elements.keepBtn.addEventListener('click', () => {
  sendWS('guest:keep');
  playSound('tap');
});

elements.retakeBtn.addEventListener('click', () => {
  sendWS('guest:retake');
  playSound('tap');
});

elements.copiesInc.addEventListener('click', () => {
  const val = parseInt(elements.copiesValue.textContent) + 1;
  elements.copiesValue.textContent = val;
  playSound('tap');
});

elements.copiesDec.addEventListener('click', () => {
  const val = Math.max(0, parseInt(elements.copiesValue.textContent) - 1);
  elements.copiesValue.textContent = val;
  playSound('tap');
});

elements.printBtn.addEventListener('click', () => {
  const extra = parseInt(elements.copiesValue.textContent) || 0;
  sendWS('guest:print', { extraCopies: extra });
  playSound('tap');
});

// Keyboard support (space bar = snap)
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.target.matches('input, button, textarea')) {
    e.preventDefault();
    if (currentScreen === 'wait_snap' || currentScreen === 'getReady') {
      elements.snapBtn.click();
    } else if (currentScreen === 'countdown') {
      elements.countdownCancel.click();
    }
  }
});

// Prevent context menu on long press
document.addEventListener('contextmenu', e => e.preventDefault());

// ---- Sound ----

const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
const sounds = {};

async function loadSound(name, url) {
  try {
    const res = await fetch(url);
    const arrayBuffer = await res.arrayBuffer();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    sounds[name] = audioBuffer;
  } catch (e) {
    console.warn(`[Sound] Failed to load ${name}:`, e);
  }
}

function playSound(name) {
  const buffer = sounds[name];
  if (!buffer || audioCtx.state === 'suspended') return;

  const source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.connect(audioCtx.destination);
  source.start(0);
}

// Load sounds
loadSound('tap', '/shared/sounds/tap.mp3');
loadSound('shutter', '/shared/sounds/shutter.mp3');
loadSound('countdown', '/shared/sounds/countdown.mp3');

// Resume audio context on first interaction
document.addEventListener('click', () => {
  if (audioCtx.state === 'suspended') audioCtx.resume();
}, { once: true });

// ---- Init ----

connectWS();
showScreen('attract');

// Fetch welcome text from settings
fetch('/api/settings/welcome_text')
  .then(r => r.json())
  .then(data => {
    if (data.value) elements.welcomeText.textContent = data.value;
  })
  .catch(() => {});

// Handle page visibility (pause live view when hidden)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopLiveView();
  } else if (currentScreen === 'getReady') {
    startLiveView();
  }
});

console.log('[Guest] Initialized');
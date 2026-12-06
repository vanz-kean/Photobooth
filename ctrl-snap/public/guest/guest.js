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
let testModeActive = false;
let testStream = null;
let testCountdownTimer = null;
let testCountdownPaused = false;
let testTransitionPending = false;
let testTransitionPaused = false;
let selectedTestLayout = null;
let testShots = [];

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
  paused: document.getElementById('paused'),
  testLayoutPicker: document.getElementById('testLayoutPicker'),
  testCapture: document.getElementById('testCapture'),
  testReview: document.getElementById('testReview'),
  testGallery: document.getElementById('testGallery')
};

const elements = {
  // Attract
  attractStart: document.getElementById('attractStart'),
  camDot: document.getElementById('camDot'),
  printerDot: document.getElementById('printerDot'),
  welcomeText: document.getElementById('welcomeText'),
  testSessionBtn: document.getElementById('testSessionBtn'),

  // Layout picker
  layoutGrid: document.getElementById('layoutGrid'),
  testLayoutGrid: document.getElementById('testLayoutGrid'),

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
  bookingLink: document.getElementById('bookingLink'),

  // Local test session
  testVideo: document.getElementById('testVideo'),
  testCaptureHeading: document.getElementById('testCaptureHeading'),
  testCaptureCounter: document.getElementById('testCaptureCounter'),
  testCountdownOverlay: document.getElementById('testCountdownOverlay'),
  testCountdownNumber: document.getElementById('testCountdownNumber'),
  testFlashOverlay: document.getElementById('testFlashOverlay'),
  testCapturedImage: document.getElementById('testCapturedImage'),
  testCaptureTransition: document.getElementById('testCaptureTransition'),
  testCaptureTransitionMessage: document.getElementById('testCaptureTransitionMessage'),
  testCaptureNextMessage: document.getElementById('testCaptureNextMessage'),
  testResultImage: document.getElementById('testResultImage'),
  testExitBtn: document.getElementById('testExitBtn'),
  testCancelBtn: document.getElementById('testCancelBtn'),
  testDownloadBtn: document.getElementById('testDownloadBtn'),
  testRetakeBtn: document.getElementById('testRetakeBtn'),
  testDoneBtn: document.getElementById('testDoneBtn'),
  testGalleryBtn: document.getElementById('testGalleryBtn'),
  testGalleryGrid: document.getElementById('testGalleryGrid'),
  testGalleryBackBtn: document.getElementById('testGalleryBackBtn'),
  testGalleryClearBtn: document.getElementById('testGalleryClearBtn')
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
  if (testModeActive) return;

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

async function loadLayouts() {
  if (layouts.length === 0) {
    try {
      const res = await fetch('/api/layouts');
      if (!res.ok) throw new Error(`Layout request failed: ${res.status}`);
      layouts = await res.json();
      if (!Array.isArray(layouts) || layouts.length === 0) {
        layouts = getDefaultLayouts();
      }
    } catch (e) {
      console.error('[Guest] Failed to load layouts:', e);
      layouts = getDefaultLayouts();
    }
  }
}

async function renderLayouts() {
  await loadLayouts();
  elements.layoutGrid.innerHTML = '';

  for (const layout of layouts.filter(item => !item.testOnly)) {
    elements.layoutGrid.appendChild(createLayoutCard(layout, () => pickLayout(layout.id)));
  }
}

function createLayoutCard(layout, onSelect) {
  const card = document.createElement('button');
  card.className = 'layout-card';
  card.type = 'button';
  card.innerHTML = `
    <div class="layout-preview" data-layout="${layout.id}">
      ${renderLayoutPreview(layout)}
    </div>
  `;
  const details = document.createElement('div');
  details.className = 'layout-card-details';
  const name = document.createElement('h3');
  name.textContent = layout.name;
  const summary = document.createElement('div');
  summary.className = 'layout-card-summary';
  const shotCount = getPhotoCount(layout);
  const count = document.createElement('span');
  count.className = 'layout-photo-count';
  count.textContent = `${shotCount} ${shotCount === 1 ? 'photo' : 'photos'}`;
  const description = document.createElement('p');
  description.className = 'layout-card-description';
  description.textContent = layout.description || 'A custom Ctrl + Snap photo layout';
  summary.append(count);
  details.append(name, summary, description);
  card.append(details);
  card.setAttribute('aria-label', `${layout.name}, ${count.textContent}. ${description.textContent}`);
  card.addEventListener('click', onSelect);
  return card;
}

function renderLayoutPreview(layout) {
  const slots = layout.slots || [];
  const { width, height } = getLayoutBounds(layout);
  const slotMarkup = slots.map((slot, index) => {
    const label = slot.type === 'card' ? 'CARD' : String(index + 1).padStart(2, '0');
    const fontSize = Math.max(28, Math.round(Math.min(slot.w, slot.h) * 0.13));
    return `
      <g>
        <rect class="${slot.type === 'card' ? 'layout-slot-card' : 'layout-slot-shape'}"
              x="${slot.x}" y="${slot.y}" width="${slot.w}" height="${slot.h}"
              rx="${Math.min(slot.w, slot.h) * 0.04}" />
        <text class="layout-slot-label" x="${slot.x + slot.w / 2}" y="${slot.y + slot.h / 2}"
              font-size="${fontSize}">${label}</text>
      </g>
    `;
  }).join('');
  const footer = layout.footer ? `
    <rect class="layout-footer-shape" x="${layout.footer.x}" y="${layout.footer.y}"
          width="${layout.footer.w}" height="${layout.footer.h}" rx="${layout.footer.h * 0.2}" />
    <text class="layout-footer-label" x="${layout.footer.x + layout.footer.w / 2}"
          y="${layout.footer.y + layout.footer.h / 2}" font-size="${Math.max(24, layout.footer.h * 0.35)}">CTRL + SNAP</text>
  ` : '';

  return `
    <svg class="layout-artboard" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      <rect class="layout-artboard-background" x="0" y="0" width="${width}" height="${height}" rx="${Math.min(width, height) * 0.025}" />
      ${slotMarkup}
      ${footer}
    </svg>
  `;
}

function getLayoutBounds(layout) {
  const slots = layout.slots || [];
  const positionedElements = [...slots, layout.footer].filter(Boolean);
  if (positionedElements.length === 0) return { width: 1, height: 1 };

  const insetX = Math.max(0, Math.min(...positionedElements.map(item => item.x)));
  const insetY = Math.max(0, Math.min(...positionedElements.map(item => item.y)));
  const contentWidth = Math.max(...positionedElements.map(item => item.x + item.w));
  const contentHeight = Math.max(...positionedElements.map(item => item.y + item.h));
  const dpi = layout.sheet?.dpi || 0;
  const sheetWidth = layout.sheet?.widthIn ? layout.sheet.widthIn * dpi : 0;
  const sheetHeight = layout.sheet?.heightIn ? layout.sheet.heightIn * dpi : 0;

  return {
    width: Math.ceil(Math.max(sheetWidth, contentWidth + insetX)),
    height: Math.ceil(Math.max(sheetHeight, contentHeight + insetY))
  };
}

function getDefaultLayouts() {
  return [
    { id: 'strip-4', name: 'Classic Strip', shots: 4, slots: [
      { x: 60, y: 60, w: 1080, h: 720 },
      { x: 60, y: 840, w: 1080, h: 720 },
      { x: 60, y: 1620, w: 1080, h: 720 },
      { x: 60, y: 2400, w: 1080, h: 720 }
    ], footer: { x: 60, y: 3180, w: 1080, h: 200 }},
    { id: 'strip-3', name: 'Short Strip', shots: 3, slots: [
      { x: 60, y: 60, w: 1080, h: 960 },
      { x: 60, y: 1080, w: 1080, h: 960 },
      { x: 60, y: 2100, w: 1080, h: 960 }
    ], footer: { x: 60, y: 3120, w: 1080, h: 200 }},
    { id: 'single', name: 'Big Group Shot', shots: 1, sheet: { widthIn: 6, heightIn: 4, dpi: 300 }, slots: [
      { x: 60, y: 60, w: 1680, h: 945 }
    ], footer: { x: 60, y: 1035, w: 1680, h: 105 }},
    { id: 'grid-4', name: '2x2 Grid', shots: 4, sheet: { widthIn: 4, heightIn: 6, dpi: 300 }, slots: [
      { x: 60, y: 60, w: 510, h: 720 },
      { x: 630, y: 60, w: 510, h: 720 },
      { x: 60, y: 840, w: 510, h: 720 },
      { x: 630, y: 840, w: 510, h: 720 }
    ], footer: { x: 60, y: 1620, w: 1080, h: 120 }},
    { id: 'card-3-1', name: '3 Photos + Card', shots: 3, slots: [
      { x: 60, y: 60, w: 1080, h: 720 },
      { x: 60, y: 840, w: 1080, h: 720 },
      { x: 60, y: 1620, w: 1080, h: 720 },
      { x: 60, y: 2400, w: 1080, h: 720, type: 'card' }
    ], footer: { x: 60, y: 3180, w: 1080, h: 200 }},
    { id: 'duo-portrait', name: 'Portrait Pair', description: 'Two full-height portraits side by side', testOnly: true, shots: 2, sheet: { widthIn: 4, heightIn: 6, dpi: 300 }, slots: [
      { x: 60, y: 60, w: 510, h: 1560 },
      { x: 630, y: 60, w: 510, h: 1560 }
    ], footer: { x: 60, y: 1650, w: 1080, h: 90 }},
    { id: 'hero-three', name: 'Big Moment + Two', description: 'One large feature photo with two smaller moments below', testOnly: true, shots: 3, slots: [
      { x: 60, y: 60, w: 1080, h: 840 },
      { x: 60, y: 960, w: 510, h: 690 },
      { x: 630, y: 960, w: 510, h: 690 }
    ], footer: { x: 60, y: 1680, w: 1080, h: 60 }},
    { id: 'six-grid', name: 'Six Snapshot Grid', description: 'Six square moments arranged in two columns', testOnly: true, shots: 6, slots: [
      { x: 60, y: 60, w: 510, h: 480 },
      { x: 630, y: 60, w: 510, h: 480 },
      { x: 60, y: 570, w: 510, h: 480 },
      { x: 630, y: 570, w: 510, h: 480 },
      { x: 60, y: 1080, w: 510, h: 480 },
      { x: 630, y: 1080, w: 510, h: 480 }
    ], footer: { x: 60, y: 1620, w: 1080, h: 120 }},
    { id: 'triple-wide', name: 'Wide Three Panel', description: 'Three portrait photos in a wide landscape strip', testOnly: true, shots: 3, slots: [
      { x: 60, y: 60, w: 540, h: 960 },
      { x: 630, y: 60, w: 540, h: 960 },
      { x: 1200, y: 60, w: 540, h: 960 }
    ], footer: { x: 60, y: 1050, w: 1680, h: 90 }}
  ];
}

function pickLayout(layoutId) {
  if (testModeActive) {
    selectedTestLayout = layouts.find(layout => layout.id === layoutId);
    if (selectedTestLayout) startTestCapture().catch(handleTestCameraError);
    return;
  }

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

// Local test session — uses the laptop camera without creating a server session.
elements.testSessionBtn.addEventListener('click', async () => {
  testModeActive = true;
  testShots = [];
  selectedTestLayout = null;

  try {
    await startTestCamera();
    await loadLayouts();
    elements.testLayoutGrid.innerHTML = '';
    for (const layout of layouts) {
      elements.testLayoutGrid.appendChild(createLayoutCard(layout, () => {
        selectedTestLayout = layout;
        startTestCapture().catch(handleTestCameraError);
      }));
    }
    showScreen('testLayoutPicker');
  } catch (err) {
    testModeActive = false;
    stopTestCamera();
    handleTestCameraError(err);
  }
});

elements.testExitBtn.addEventListener('click', endTestSession);
elements.testCancelBtn.addEventListener('click', () => {
  stopTestCountdown();
  stopTestTransition();
  testCountdownPaused = false;
  testTransitionPaused = false;
  testShots = [];
  showScreen('testLayoutPicker');
});
elements.testRetakeBtn.addEventListener('click', () => {
  startTestCapture().catch(handleTestCameraError);
});
elements.testDoneBtn.addEventListener('click', endTestSession);
elements.testDownloadBtn.addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = elements.testResultImage.src;
  link.download = `ctrl-snap-${Date.now()}.png`;
  link.click();
});
elements.testGalleryBtn.addEventListener('click', () => {
  renderTestGallery();
  showScreen('testGallery');
});
elements.testGalleryBackBtn.addEventListener('click', () => {
  showScreen('attract');
});
elements.testGalleryClearBtn.addEventListener('click', () => {
  if (confirm('Clear all test photos? This cannot be undone.')) {
    clearTestGallery();
    renderTestGallery();
  }
});

elements.testCapturedImage.addEventListener('animationend', event => {
  if (event.animationName !== 'testCaptureStill' || !testTransitionPending) return;
  testTransitionPending = false;
  stopTestTransition();
  if (document.hidden) {
    testTransitionPaused = true;
  } else if (testModeActive && currentScreen === 'testCapture') {
    startTestCountdown();
  }
});

async function startTestCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera access requires localhost or a secure HTTPS connection.');
  }
  if (testStream?.getTracks().some(track => track.readyState === 'live')) return;

  stopTestCamera();
  testStream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false
  });
  elements.testVideo.srcObject = testStream;
  await elements.testVideo.play();
}

function stopTestCamera() {
  if (testStream) {
    testStream.getTracks().forEach(track => track.stop());
    testStream = null;
  }
  elements.testVideo.srcObject = null;
}

async function startTestCapture() {
  if (!selectedTestLayout) return;
  await startTestCamera();
  stopTestCountdown();
  stopTestTransition();
  testCountdownPaused = false;
  testTransitionPaused = false;
  testShots = [];
  elements.testCaptureCounter.textContent = `Photo 1 of ${getPhotoCount(selectedTestLayout)}`;
  showScreen('testCapture');
  startTestCountdown();
}

function getPhotoCount(layout) {
  const photoSlots = (layout.slots || []).filter(slot => slot.type !== 'card');
  return photoSlots.length || layout.shots || 1;
}

function startTestCountdown() {
  stopTestTransition();
  let remaining = 5;
  elements.testCountdownNumber.textContent = remaining;
  elements.testCountdownOverlay.hidden = false;
  elements.testCaptureHeading.textContent = `Photo ${testShots.length + 1} of ${getPhotoCount(selectedTestLayout)}`;
  elements.testCaptureCounter.textContent = `Photo ${testShots.length + 1} of ${getPhotoCount(selectedTestLayout)}`;
  testCountdownTimer = setInterval(() => {
    remaining -= 1;
    if (remaining === 0) {
      stopTestCountdown();
      captureTestPhoto().catch(handleTestCameraError);
    } else {
      elements.testCountdownNumber.textContent = remaining;
    }
  }, 1000);
}

function stopTestCountdown() {
  if (testCountdownTimer) {
    clearInterval(testCountdownTimer);
    testCountdownTimer = null;
  }
  elements.testCountdownOverlay.hidden = true;
}

function showTestCaptureTransition(shotNumber, totalShots) {
  elements.testCapturedImage.src = testShots[testShots.length - 1];
  elements.testCaptureTransitionMessage.textContent = `Photo ${shotNumber} captured`;
  elements.testCaptureNextMessage.textContent = `Next: Photo ${shotNumber + 1} of ${totalShots}`;
  elements.testCaptureHeading.textContent = `Photo ${shotNumber} captured`;
  elements.testCaptureCounter.textContent = `${shotNumber} of ${totalShots} photos captured`;
  elements.testCapturedImage.hidden = false;
  elements.testCaptureTransition.hidden = false;
  elements.testCaptureTransition.classList.remove('capture-feedback-transition');
  elements.testCapturedImage.classList.remove('test-capture-still-transition');
  void elements.testCapturedImage.offsetWidth;
  testTransitionPending = true;
  elements.testCaptureTransition.classList.add('capture-feedback-transition');
  elements.testCapturedImage.classList.add('test-capture-still-transition');
}

function stopTestTransition() {
  testTransitionPending = false;
  elements.testCapturedImage.classList.remove('test-capture-still-transition');
  elements.testCapturedImage.hidden = true;
  elements.testCapturedImage.removeAttribute('src');
  elements.testCaptureTransition.classList.remove('capture-feedback-transition');
  elements.testCaptureTransition.hidden = true;
}

async function captureTestPhoto() {
  const video = elements.testVideo;
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth || !video.videoHeight) {
    throw new Error('The camera is not ready yet. Please try the test session again.');
  }

  const capture = document.createElement('canvas');
  capture.width = video.videoWidth;
  capture.height = video.videoHeight;
  capture.getContext('2d').drawImage(video, 0, 0, capture.width, capture.height);
  testShots.push(capture.toDataURL('image/jpeg', 0.92));
  playSound('shutter');

  const requiredShots = getPhotoCount(selectedTestLayout);
  if (testShots.length < requiredShots) {
    showTestCaptureTransition(testShots.length, requiredShots);
    return;
  }

  stopTestTransition();
  elements.testCaptureCounter.textContent = `${requiredShots} photos captured`;
  const designDataUrl = await createTestDesign(selectedTestLayout, testShots);
  elements.testResultImage.src = designDataUrl;
  addToTestGallery(selectedTestLayout.id, designDataUrl, requiredShots);
  stopTestCamera();
  showScreen('testReview');
}

async function createTestDesign(layout, photos) {
  const slots = layout.slots || [];
  if (slots.length === 0) throw new Error('This photo design has no image slots.');

  const footer = layout.footer;
  const { width, height } = getLayoutBounds(layout);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const palette = getDesignPalette(layout.id);
  context.fillStyle = palette.background;
  context.fillRect(0, 0, width, height);

  const images = await Promise.all(photos.map(loadImage));
  let photoIndex = 0;
  for (const slot of slots) {
    context.fillStyle = '#ffffff';
    context.fillRect(slot.x, slot.y, slot.w, slot.h);
    if (slot.type === 'card') {
      drawDesignCard(context, slot, palette);
      continue;
    }
    drawPhotoCover(context, images[photoIndex], slot);
    photoIndex += 1;
    context.strokeStyle = palette.accent;
    context.lineWidth = Math.max(8, Math.round(width / 150));
    context.strokeRect(slot.x, slot.y, slot.w, slot.h);
  }

  if (footer) {
    context.fillStyle = palette.accent;
    context.fillRect(footer.x, footer.y, footer.w, footer.h);
    context.fillStyle = '#ffffff';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = `700 ${Math.max(32, Math.round(footer.h * 0.38))}px Arial, sans-serif`;
    context.fillText('CTRL + SNAP  •  GOOD TIMES, ALWAYS', footer.x + footer.w / 2, footer.y + footer.h / 2);
  }

  return canvas.toDataURL('image/png');
}

function getDesignPalette(layoutId) {
  const palettes = {
    'strip-4': { background: '#fff4f7', accent: '#e85d8f' },
    'strip-3': { background: '#fff8ee', accent: '#e78655' },
    single: { background: '#fff8d9', accent: '#d49b20' },
    'grid-4': { background: '#edf7ff', accent: '#4d91c6' },
    'card-3-1': { background: '#f5efff', accent: '#8663ad' },
    'duo-portrait': { background: '#fff1f5', accent: '#d95684' },
    'hero-three': { background: '#edf7ff', accent: '#3e83bb' },
    'six-grid': { background: '#eff8ef', accent: '#5e9d67' },
    'triple-wide': { background: '#fff8df', accent: '#c89426' }
  };
  return palettes[layoutId] || { background: '#fff4f7', accent: '#e85d8f' };
}

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not load a captured photo into the final design.'));
    image.src = source;
  });
}

function drawPhotoCover(context, image, slot) {
  const scale = Math.max(slot.w / image.width, slot.h / image.height);
  const width = slot.w / scale;
  const height = slot.h / scale;
  const x = (image.width - width) / 2;
  const y = (image.height - height) / 2;
  context.drawImage(image, x, y, width, height, slot.x, slot.y, slot.w, slot.h);
}

function drawDesignCard(context, slot, palette) {
  context.fillStyle = '#ffffff';
  context.fillRect(slot.x, slot.y, slot.w, slot.h);
  context.fillStyle = palette.accent;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = `700 ${Math.max(48, Math.round(slot.h * 0.22))}px Arial, sans-serif`;
  context.fillText('Ctrl + Snap', slot.x + slot.w / 2, slot.y + slot.h * 0.43);
  context.font = `600 ${Math.max(26, Math.round(slot.h * 0.09))}px Arial, sans-serif`;
  context.fillText('MADE WITH MEMORIES', slot.x + slot.w / 2, slot.y + slot.h * 0.72);
}

function endTestSession() {
  stopTestCountdown();
  stopTestTransition();
  stopTestCamera();
  testModeActive = false;
  testCountdownPaused = false;
  testTransitionPaused = false;
  selectedTestLayout = null;
  testShots = [];
  showScreen('attract');
}

// ---- Test Gallery Storage ----

const TEST_GALLERY_KEY = 'ctrl-snap-test-gallery';
const MAX_TEST_GALLERY = 20;

function getTestGallery() {
  try {
    const data = localStorage.getItem(TEST_GALLERY_KEY);
    return data ? JSON.parse(data) : [];
  } catch {
    return [];
  }
}

function saveTestGallery(gallery) {
  try {
    localStorage.setItem(TEST_GALLERY_KEY, JSON.stringify(gallery));
  } catch (e) {
    console.warn('[Guest] Failed to save test gallery:', e);
  }
}

function addToTestGallery(layoutId, imageDataUrl, shotCount) {
  const gallery = getTestGallery();
  gallery.unshift({
    id: crypto.randomUUID(),
    layoutId,
    imageDataUrl,
    shotCount,
    timestamp: Date.now(),
    date: new Date().toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  });
  // Keep only latest
  if (gallery.length > MAX_TEST_GALLERY) gallery.length = MAX_TEST_GALLERY;
  saveTestGallery(gallery);
}

function clearTestGallery() {
  saveTestGallery([]);
}

function renderTestGallery() {
  const gallery = getTestGallery();
  elements.testGalleryGrid.innerHTML = '';

  if (gallery.length === 0) {
    elements.testGalleryGrid.innerHTML = `
      <div class="test-gallery-empty">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <path d="M21 15l-5-5L5 21" />
        </svg>
        <p>No test photos yet.<br>Tap "Test Booth" to create one!</p>
      </div>
    `;
    return;
  }

  for (const item of gallery) {
    const card = document.createElement('div');
    card.className = 'test-gallery-item';
    card.innerHTML = `
      <img class="test-gallery-image" src="${item.imageDataUrl}" alt="Test photo - ${item.layoutId}" />
      <div class="test-gallery-info">
        <span class="test-gallery-layout">${item.layoutId.replace('-', ' ').toUpperCase()}</span>
        <span class="test-gallery-meta">${item.shotCount} photo${item.shotCount > 1 ? 's' : ''} • ${item.date}</span>
      </div>
    `;
    card.addEventListener('click', () => openTestGalleryItem(item));
    elements.testGalleryGrid.appendChild(card);
  }
}

function openTestGalleryItem(item) {
  // Show the selected test design in review screen
  elements.testResultImage.src = item.imageDataUrl;
  showScreen('testReview');
}

function handleTestCameraError(error) {
  console.error('[Guest] Test session failed:', error);
  alert(`Could not complete the test session: ${error.message}`);
}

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
    if (testModeActive) {
      testCountdownPaused = Boolean(testCountdownTimer);
      testTransitionPaused = testTransitionPaused || testTransitionPending;
      stopTestCountdown();
      stopTestTransition();
      stopTestCamera();
    }
  } else if (currentScreen === 'getReady') {
    startLiveView();
  } else if (testModeActive && ['testLayoutPicker', 'testCapture'].includes(currentScreen)) {
    startTestCamera()
      .then(() => {
        const totalShots = selectedTestLayout ? getPhotoCount(selectedTestLayout) : 0;
        if (testTransitionPaused && totalShots > testShots.length) {
          testTransitionPaused = false;
          showTestCaptureTransition(testShots.length, totalShots);
        } else if (testCountdownPaused) {
          testCountdownPaused = false;
          startTestCountdown();
        }
      })
      .catch(handleTestCameraError);
  }
});

console.log('[Guest] Initialized');
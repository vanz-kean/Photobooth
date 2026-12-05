/**
 * Operator View — Main Controller
 * Handles WebSocket communication, event management, sales tracking, and setup.
 */

import { createQRCode } from '/shared/qr.js';

// ---- State ----

let ws = null;
let currentTab = 'booth';
let events = [];
let selectedEventId = null;
let salesData = null;
let uploads = [];
let printers = [];
let cameraDriver = 'mock';

// ---- DOM Elements ----

const tabs = {
  booth: document.getElementById('tab-booth'),
  events: document.getElementById('tab-events'),
  sales: document.getElementById('tab-sales'),
  gallery: document.getElementById('tab-gallery'),
  setup: document.getElementById('tab-setup')
};

const navBtns = document.querySelectorAll('.nav-btn');

const elements = {
  // Status bar
  camStatus: document.getElementById('camStatus'),
  camStatusText: document.getElementById('camStatusText'),
  printerStatus: document.getElementById('printerStatus'),
  printerStatusText: document.getElementById('printerStatusText'),
  diskStatus: document.getElementById('diskStatus'),
  diskStatusText: document.getElementById('diskStatusText'),
  uploadStatus: document.getElementById('uploadStatus'),
  uploadStatusText: document.getElementById('uploadStatusText'),
  pauseBoothBtn: document.getElementById('pauseBooth'),
  settingsBtn: document.getElementById('settingsBtn'),
  lockBtn: document.getElementById('lockBtn'),

  // Booth tab
  newSessionBtn: document.getElementById('newSessionBtn'),
  currentSessionCard: document.getElementById('currentSessionCard'),
  sessionStateBadge: document.getElementById('sessionStateBadge'),
  sessionInfo: document.getElementById('sessionInfo'),
  sessionActions: document.getElementById('sessionActions'),
  voidSessionBtn: document.getElementById('voidSessionBtn'),
  finishInterruptedBtn: document.getElementById('finishInterruptedBtn'),
  discardInterruptedBtn: document.getElementById('discardInterruptedBtn'),
  interruptedList: document.getElementById('interruptedList'),
  testShotBtn: document.getElementById('testShotBtn'),
  testPrintBtn: document.getElementById('testPrintBtn'),

  // Events tab
  newEventBtn: document.getElementById('newEventBtn'),
  eventsTableBody: document.querySelector('#eventsTable tbody'),

  // Sales tab
  salesEventSelect: document.getElementById('salesEventSelect'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  salesSummary: document.getElementById('salesSummary'),
  statSessions: document.getElementById('statSessions'),
  statRevenue: document.getElementById('statRevenue'),
  statCash: document.getElementById('statCash'),
  statGcash: document.getElementById('statGcash'),
  statExtraCopies: document.getElementById('statExtraCopies'),
  statAvgCopies: document.getElementById('statAvgCopies'),
  salesTableBody: document.querySelector('#salesTable tbody'),

  // Gallery tab
  uploadTableBody: document.querySelector('#uploadTable tbody'),
  galleryGrid: document.getElementById('galleryGrid'),
  galleryEmpty: document.getElementById('galleryEmpty'),
  galleryEventSelect: document.getElementById('galleryEventSelect'),

  // Setup tab
  cameraDriverSelect: document.getElementById('cameraDriverSelect'),
  digicamConfig: document.getElementById('digicamConfig'),
  digicamPath: document.getElementById('digicamPath'),
  connectCameraBtn: document.getElementById('connectCameraBtn'),
  cameraHint: document.getElementById('cameraHint'),
  printerSelect: document.getElementById('printerSelect'),
  refreshPrintersBtn: document.getElementById('refreshPrintersBtn'),
  printerHint: document.getElementById('printerHint'),
  muteSound: document.getElementById('muteSound'),
  retakeLimit: document.getElementById('retakeLimit'),
  backupDataBtn: document.getElementById('backupDataBtn'),
  openDataFolderBtn: document.getElementById('openDataFolderBtn'),

  // Modals
  modalOverlay: document.getElementById('modalOverlay'),
  modal: document.getElementById('modal'),
  modalTitle: document.getElementById('modalTitle'),
  modalBody: document.getElementById('modalBody'),
  modalFooter: document.getElementById('modalFooter'),
  modalClose: document.getElementById('modalClose')
};

// ---- Modal Event Listeners ----
elements.modalClose?.addEventListener('click', closeModal);
elements.modalOverlay?.addEventListener('click', (e) => {
  if (e.target === elements.modalOverlay) closeModal();
});

// Escape key closes modal
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

// ---- WebSocket ----

function connectWS() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${protocol}//${location.host}`);

  ws.onopen = () => {
    console.log('[Operator WS] Connected');
    ws.send(JSON.stringify({ type: 'ping' }));
    refreshAll();
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      handleWSMessage(msg);
    } catch (e) {
      console.warn('[Operator WS] Parse error:', e);
    }
  };

  ws.onclose = () => {
    console.log('[Operator WS] Disconnected, reconnecting...');
    setTimeout(connectWS, 3000);
  };

  ws.onerror = (err) => {
    console.error('[Operator WS] Error:', err);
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
      updateStatusBar(msg);
      updateBoothTab(msg.session);
      break;
    case 'cameraStatus':
      updateCameraStatus(msg.status);
      break;
    case 'pong':
      break;
    case 'success':
      showToast(msg.message, 'success');
      break;
    case 'error':
      showToast(msg.message, 'error');
      break;
  }
}

function updateStatusBar(msg) {
  const connected = msg.camera === 'connected';
  elements.camStatus.classList.toggle('connected', connected);
  elements.camStatus.classList.toggle('error', !connected);
  elements.camStatusText.textContent = connected ? 'Connected' : 'Disconnected';

  // Printer status (mock for now)
  elements.printerStatus.classList.toggle('connected', true);
  elements.printerStatusText.textContent = 'Ready';

  // Disk & upload (mock)
  elements.diskStatusText.textContent = '∞';
  elements.uploadStatusText.textContent = 'Idle';
}

function updateCameraStatus(status) {
  const connected = status === 'connected';
  elements.camStatus.classList.toggle('connected', connected);
  elements.camStatus.classList.toggle('error', !connected);
  elements.camStatusText.textContent = connected ? 'Connected' : 'Disconnected';
}

function updateBoothTab(session) {
  if (!session) {
    elements.sessionInfo.innerHTML = '<p class="session-empty">No active session. Click "New Session" to start.</p>';
    elements.sessionStateBadge.textContent = 'IDLE';
    elements.sessionStateBadge.className = 'badge';
    elements.sessionActions.hidden = true;
    elements.voidSessionBtn.hidden = true;
    elements.finishInterruptedBtn.hidden = true;
    elements.discardInterruptedBtn.hidden = true;
    return;
  }

  elements.sessionStateBadge.textContent = session.state.toUpperCase();
  elements.sessionStateBadge.className = `badge ${getStateBadgeClass(session.state)}`;

  // Build session detail view
  let html = `
    <div class="session-detail">
      <div class="session-detail-row">
        <span class="session-detail-label">Event</span>
        <span class="session-detail-value">${session.eventId?.slice(0, 8) || '—'}</span>
      </div>
      <div class="session-detail-row">
        <span class="session-detail-label">Layout</span>
        <span class="session-detail-value">${session.layoutId || '—'}</span>
      </div>
      <div class="session-detail-row">
        <span class="session-detail-label">Shot</span>
        <span class="session-detail-value">${session.currentShot || 1} / ${session.shotsNeeded || 4}</span>
      </div>
      <div class="session-detail-row">
        <span class="session-detail-label">Gallery Code</span>
        <span class="session-detail-value">${session.galleryCode || '—'}</span>
      </div>
      <div class="session-detail-row">
        <span class="session-detail-label">Retakes Used</span>
        <span class="session-detail-value">${session.retakesUsed || 0} / ${session.retakeLimit || 2}</span>
      </div>
    </div>
  `;

  if (session.shots?.length) {
    html += '<div class="session-shots">';
    session.shots.forEach(shot => {
      if (shot.kept) {
        html += `<img class="session-shot" src="/api/session/${session.id}/shot/${shot.shotNo}?t=${Date.now()}" alt="Shot ${shot.shotNo}" />`;
      }
    });
    html += '</div>';
  }

  elements.sessionInfo.innerHTML = html;

  // Actions based on state
  elements.sessionActions.hidden = false;
  elements.voidSessionBtn.hidden = !['ready', 'wait_snap', 'countdown', 'review_shot', 'review_strip'].includes(session.state);
  elements.finishInterruptedBtn.hidden = session.state !== 'abandoned';
  elements.discardInterruptedBtn.hidden = session.state !== 'abandoned';
}

// ---- Tab Navigation ----

navBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    switchTab(btn.dataset.tab);
  });
});

function switchTab(tabName) {
  // Update nav
  navBtns.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });

  // Update panels
  Object.values(tabs).forEach(panel => panel.classList.remove('active'));
  tabs[tabName]?.classList.add('active');

  currentTab = tabName;

  // Load tab data
  switch (tabName) {
    case 'events': loadEvents(); break;
    case 'sales': loadSalesEvents(); break;
    case 'gallery':
      loadUploads();
      loadGallery();
      break;
    case 'setup': loadSetup(); break;
  }
}

// ---- Data Loading ----

async function refreshAll() {
  await Promise.all([
    loadEvents(),
    loadInterruptedSessions()
  ]);
}

async function loadEvents() {
  try {
    const res = await fetch('/api/events');
    events = await res.json();
    renderEventsTable();
    updateSalesEventSelect();
  } catch (e) {
    console.error('[Operator] Failed to load events:', e);
    showToast('Failed to load events', 'error');
  }
}

async function loadInterruptedSessions() {
  try {
    const res = await fetch('/api/sessions?state=interrupted');
    const sessions = await res.json();
    renderInterruptedSessions(sessions);
  } catch (e) {
    console.error('[Operator] Failed to load interrupted sessions:', e);
  }
}

async function loadSalesEvents() {
  try {
    const res = await fetch('/api/events');
    const evts = await res.json();
    elements.salesEventSelect.innerHTML = '<option value="">Select Event</option>';
    evts.forEach(e => {
      const opt = document.createElement('option');
      opt.value = e.id;
      opt.textContent = e.name;
      elements.salesEventSelect.appendChild(opt);
    });
  } catch (e) {
    console.error('[Operator] Failed to load sales events:', e);
  }
}

async function loadSales(eventId) {
  if (!eventId) {
    elements.salesSummary.hidden = true;
    elements.salesTableBody.innerHTML = '';
    return;
  }

  try {
    const [summaryRes, paymentsRes] = await Promise.all([
      fetch(`/api/sales/${eventId}`),
      fetch(`/api/events/${eventId}`) // Get event for payments
    ]);

    const summary = await summaryRes.json();
    const event = await paymentsRes.json();

    // Update summary cards
    elements.statSessions.textContent = summary.sessions;
    elements.statRevenue.textContent = formatCurrency(summary.revenue);
    elements.statCash.textContent = formatCurrency(summary.byMethod.cash || 0);
    elements.statGcash.textContent = formatCurrency(summary.byMethod.gcash || 0);
    elements.statExtraCopies.textContent = summary.extraCopies;
    elements.statAvgCopies.textContent = summary.avgCopiesPerSession?.toFixed(1) || '0';
    elements.salesSummary.hidden = false;

    // Load payments for table
    const payments = await fetch(`/api/events/${eventId}/payments`).then(r => r.json()).catch(() => []);
    renderSalesTable(payments);

  } catch (e) {
    console.error('[Operator] Failed to load sales:', e);
    showToast('Failed to load sales data', 'error');
  }
}

async function loadUploads() {
  try {
    const res = await fetch('/api/uploads');
    uploads = await res.json();
    renderUploadsTable();
  } catch (e) {
    console.error('[Operator] Failed to load uploads:', e);
  }
}

async function loadGallery() {
  try {
    const eventId = elements.galleryEventSelect.value || undefined;
    const res = await fetch(`/api/gallery${eventId ? `?eventId=${eventId}` : ''}`);
    const sessions = await res.json();
    renderGallery(sessions);
    updateGalleryEventSelect();
  } catch (e) {
    console.error('[Operator] Failed to load gallery:', e);
    showToast('Failed to load gallery', 'error');
  }
}

async function loadSetup() {
  // Load printers
  try {
    const res = await fetch('/api/printers');
    printers = await res.json();
    renderPrinterSelect();
  } catch (e) {
    // Printers API not implemented yet
    elements.printerHint.textContent = 'Printer detection not yet implemented';
  }

  // Load saved settings
  const savedDriver = localStorage.getItem('cameraDriver') || 'mock';
  elements.cameraDriverSelect.value = savedDriver;
  elements.digicamConfig.hidden = savedDriver !== 'digicam';

  const savedPath = localStorage.getItem('digicamPath') || '';
  elements.digicamPath.value = savedPath;

  const savedMute = localStorage.getItem('muteSound') === 'true';
  elements.muteSound.checked = savedMute;

  const savedRetake = localStorage.getItem('retakeLimit') || '2';
  elements.retakeLimit.value = savedRetake;
}

// ---- Rendering ----

function renderEventsTable() {
  elements.eventsTableBody.innerHTML = '';

  if (events.length === 0) {
    elements.eventsTableBody.innerHTML = `
      <tr><td colspan="8" class="session-empty" style="text-align:center;padding:40px;">No events yet. Click "New Event" to create one.</td></tr>
    `;
    return;
  }

  events.forEach(event => {
    const layouts = event.layouts || [];
    const row = document.createElement('tr');
    row.innerHTML = `
      <td><strong>${escapeHtml(event.name)}</strong></td>
      <td>${formatDate(event.date)}</td>
      <td>${escapeHtml(event.venue || '—')}</td>
      <td><span class="badge ${event.mode === 'package' ? 'badge-warning' : 'badge-primary'}">${event.mode}</span></td>
      <td>${formatCurrency(event.sessionPrice)}</td>
      <td>${formatCurrency(event.copyPrice)}</td>
      <td>${layouts.map(l => l.layout_id).join(', ') || '—'}</td>
      <td>
        <button class="btn btn-ghost btn-sm" onclick="editEvent('${event.id}')">Edit</button>
        <button class="btn btn-ghost btn-sm" onclick="duplicateEvent('${event.id}')">Duplicate</button>
        <button class="btn btn-ghost btn-sm" style="color:var(--pop-pink)" onclick="deleteEvent('${event.id}')">Delete</button>
      </td>
    `;
    elements.eventsTableBody.appendChild(row);
  });
}

function renderInterruptedSessions(sessions) {
  if (sessions.length === 0) {
    elements.interruptedList.innerHTML = '<p class="session-empty">No interrupted sessions.</p>';
    return;
  }

  elements.interruptedList.innerHTML = '';
  sessions.forEach(session => {
    const event = events.find(e => e.id === session.eventId);
    const keptShots = session.shots?.filter(s => s.kept).length || 0;
    const isVoided = session.state === 'voided';

    const item = document.createElement('div');
    item.className = `interrupted-item ${isVoided ? 'voided' : ''}`;

    if (isVoided) {
      item.innerHTML = `
        <div class="interrupted-info">
          <span class="interrupted-event">${escapeHtml(event?.name || session.eventId)}</span>
          <span class="interrupted-meta">Gallery: ${session.galleryCode} • ${keptShots} shots kept</span>
          <span class="interrupted-meta voided-reason">Voided: ${escapeHtml(session.voidedReason || 'No reason given')}</span>
        </div>
        <div class="interrupted-actions">
          <span class="badge badge-error">VOIDED</span>
        </div>
      `;
    } else {
      item.innerHTML = `
        <div class="interrupted-info">
          <span class="interrupted-event">${escapeHtml(event?.name || session.eventId)}</span>
          <span class="interrupted-meta">Gallery: ${session.galleryCode} • ${keptShots} shots kept</span>
        </div>
        <div class="interrupted-actions">
          <button class="btn btn-primary btn-sm" onclick="finishInterrupted('${session.id}')">Finish</button>
          <button class="btn btn-secondary btn-sm" onclick="discardInterrupted('${session.id}')">Discard</button>
        </div>
      `;
    }
    elements.interruptedList.appendChild(item);
  });
}

function renderSalesTable(payments) {
  elements.salesTableBody.innerHTML = '';

  if (!payments.length) {
    elements.salesTableBody.innerHTML = '<tr><td colspan="9" class="session-empty" style="text-align:center;padding:40px;">No payments recorded.</td></tr>';
    return;
  }

  payments.forEach(p => {
    const row = document.createElement('tr');
    row.innerHTML = `
      <td>${formatDateTime(p.created_at)}</td>
      <td>${p.session_id?.slice(0, 8) || '—'}</td>
      <td><span class="badge ${p.type === 'session' ? 'badge-primary' : p.type === 'extra_copies' ? 'badge-success' : 'badge-warning'}">${p.type}</span></td>
      <td><span class="badge ${p.method === 'cash' ? 'badge-primary' : 'badge-success'}">${p.method}</span></td>
      <td>${formatCurrency(p.amount)}</td>
      <td>${p.copies}</td>
      <td>${escapeHtml(p.note || '—')}</td>
      <td>${escapeHtml(p.gcash_ref || '—')}</td>
      <td>
        <button class="btn btn-ghost btn-sm" onclick="editPayment('${p.id}')">Edit</button>
        <button class="btn btn-ghost btn-sm" style="color:var(--pop-pink)" onclick="voidPayment('${p.id}')">Void</button>
      </td>
    `;
    elements.salesTableBody.appendChild(row);
  });
}

function renderUploadsTable() {
  elements.uploadTableBody.innerHTML = '';

  if (!uploads.length) {
    elements.uploadTableBody.innerHTML = '<tr><td colspan="7" class="session-empty" style="text-align:center;padding:40px;">No pending uploads.</td></tr>';
    return;
  }

  uploads.forEach(u => {
    const row = document.createElement('tr');
    const statusBadge = {
      waiting: 'badge-warning',
      uploading: 'badge-primary',
      done: 'badge-success',
      failed: 'badge-error'
    }[u.state] || 'badge';

    row.innerHTML = `
      <td>${u.event_id?.slice(0, 8) || '—'}</td>
      <td>${u.session_id?.slice(0, 8) || '—'}</td>
      <td><code>${u.gallery_code || '—'}</code></td>
      <td><span class="badge ${statusBadge}">${u.state}</span></td>
      <td>${u.attempts}</td>
      <td>${escapeHtml(u.last_error || '—')}</td>
      <td>
        ${u.state === 'failed' ? `<button class="btn btn-primary btn-sm" onclick="retryUpload('${u.id}')">Retry</button>` : ''}
      </td>
    `;
    elements.uploadTableBody.appendChild(row);
  });
}

function renderGallery(sessions) {
  elements.galleryGrid.innerHTML = '';

  if (!sessions.length) {
    elements.galleryGrid.classList.add('hidden');
    elements.galleryEmpty.classList.remove('hidden');
    return;
  }

  elements.galleryGrid.classList.remove('hidden');
  elements.galleryEmpty.classList.add('hidden');

  for (const session of sessions) {
    const shots = session.shots || [];
    if (!shots.length) continue;

    const item = document.createElement('div');
    item.className = 'gallery-item';
    item.innerHTML = `
      <img class="gallery-item-image" src="/api/session/${session.id}/shot/${shots[0].shot_no}?t=${Date.now()}" alt="Session ${session.id.slice(0, 8)}" />
      <div class="gallery-item-info">
        <span class="gallery-item-event">${escapeHtml(session.eventName || session.eventId)}</span>
        <div class="gallery-item-meta">
          <span class="gallery-item-badge">${session.layoutName || session.layoutId}</span>
          <span>${shots.length} photo${shots.length > 1 ? 's' : ''}</span>
          <span>${formatDate(session.eventDate || session.endedAt || session.createdAt)}</span>
          <span>Gallery: <code>${session.galleryCode}</code></span>
        </div>
      </div>
    `;
    item.addEventListener('click', () => openGallerySession(session));
    elements.galleryGrid.appendChild(item);
  }
}

function openGallerySession(session) {
  // Show session details with all shots in a modal
  const shots = session.shots || [];
  elements.modalTitle.textContent = `${session.eventName} — ${session.layoutName}`;
  elements.modalBody.innerHTML = `
    <div class="gallery-modal-grid">
      ${shots.map(shot => `
        <img class="gallery-modal-image" src="/api/session/${session.id}/shot/${shot.shot_no}?t=${Date.now()}" alt="Shot ${shot.shot_no}" />
      `).join('')}
    </div>
    <div class="gallery-modal-info">
      <p><strong>Event:</strong> ${escapeHtml(session.eventName || session.eventId)}</p>
      <p><strong>Date:</strong> ${formatDate(session.eventDate || session.endedAt || session.createdAt)}</p>
      <p><strong>Layout:</strong> ${session.layoutName || session.layoutId}</p>
      <p><strong>Gallery Code:</strong> <code>${session.galleryCode}</code></p>
      <p><strong>Session ID:</strong> <code>${session.id}</code></p>
    </div>
  `;
  elements.modalFooter.innerHTML = `
    <button class="btn btn-secondary" onclick="closeModal()">Close</button>
  `;
  openModal();
}

function updateGalleryEventSelect() {
  const currentValue = elements.galleryEventSelect.value;
  elements.galleryEventSelect.innerHTML = '<option value="">All Events</option>';
  events.forEach(e => {
    const opt = document.createElement('option');
    opt.value = e.id;
    opt.textContent = e.name;
    elements.galleryEventSelect.appendChild(opt);
  });
  elements.galleryEventSelect.value = currentValue;
}

function renderPrinterSelect() {
  elements.printerSelect.innerHTML = '<option value="">Select Printer</option>';
  printers.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.name;
    opt.textContent = p.name;
    elements.printerSelect.appendChild(opt);
  });
}

function updateSalesEventSelect() {
  const currentValue = elements.salesEventSelect.value;
  elements.salesEventSelect.innerHTML = '<option value="">Select Event</option>';
  events.forEach(e => {
    const opt = document.createElement('option');
    opt.value = e.id;
    opt.textContent = e.name;
    elements.salesEventSelect.appendChild(opt);
  });
  elements.salesEventSelect.value = currentValue;
}

// ---- Event Handlers ----

// Booth tab
elements.newSessionBtn.addEventListener('click', () => openNewSessionModal());
elements.voidSessionBtn.addEventListener('click', () => voidCurrentSession());
elements.finishInterruptedBtn.addEventListener('click', () => finishInterruptedSession());
elements.discardInterruptedBtn.addEventListener('click', () => discardInterruptedSession());
elements.testShotBtn.addEventListener('click', () => sendWS('operator:testShot'));
elements.testPrintBtn.addEventListener('click', () => sendWS('operator:testPrint'));

// Events tab
elements.newEventBtn.addEventListener('click', () => openEventModal());
elements.salesEventSelect.addEventListener('change', (e) => loadSales(e.target.value));
elements.exportCsvBtn.addEventListener('click', exportSalesCSV);
elements.galleryEventSelect.addEventListener('change', (e) => loadGallery());

// Setup tab
elements.cameraDriverSelect.addEventListener('change', (e) => {
  cameraDriver = e.target.value;
  elements.digicamConfig.hidden = cameraDriver !== 'digicam';
  localStorage.setItem('cameraDriver', cameraDriver);
});

elements.connectCameraBtn.addEventListener('click', async () => {
  const path = elements.digicamPath.value.trim();
  if (cameraDriver === 'digicam' && path) {
    localStorage.setItem('digicamPath', path);
  }
  localStorage.setItem('cameraDriver', cameraDriver);
  await sendWS('operator:switchCamera', { type: cameraDriver, path });
  showToast(`Switching to ${cameraDriver} driver...`, 'info');
});

elements.refreshPrintersBtn.addEventListener('click', loadSetup);

elements.muteSound.addEventListener('change', (e) => {
  localStorage.setItem('muteSound', e.target.checked);
});

elements.retakeLimit.addEventListener('change', (e) => {
  localStorage.setItem('retakeLimit', e.target.value);
});

elements.backupDataBtn.addEventListener('click', () => {
  showToast('Backup feature not yet implemented', 'info');
});

elements.openDataFolderBtn.addEventListener('click', () => {
  showToast('Open folder feature not yet implemented', 'info');
});

// Modal close
elements.modalClose.addEventListener('click', closeModal);
elements.modalOverlay.addEventListener('click', (e) => {
  if (e.target === elements.modalOverlay) closeModal();
});

// Pause booth
elements.pauseBoothBtn.addEventListener('click', () => {
  const paused = elements.pauseBoothBtn.textContent === 'Pause Booth';
  elements.pauseBoothBtn.textContent = paused ? 'Resume Booth' : 'Pause Booth';
  sendWS('operator:pause', { paused });
  showToast(paused ? 'Booth paused' : 'Booth resumed', paused ? 'warning' : 'success');
});

// Lock
elements.lockBtn.addEventListener('click', () => {
  showToast('PIN lock not yet implemented', 'info');
});

// ---- Modals ----

function openNewSessionModal() {
  if (!events.length) {
    showToast('Create an event first', 'warning');
    return;
  }

  elements.modalTitle.textContent = 'New Session';
  elements.modalBody.innerHTML = `
    <div class="form-group">
      <label class="label">Event</label>
      <select class="input" id="modalEventSelect">
        ${events.map(e => `<option value="${e.id}">${escapeHtml(e.name)}</option>`).join('')}
      </select>
    </div>
    <div class="form-group">
      <label class="label">Layout</label>
      <select class="input" id="modalLayoutSelect">
        <option value="strip-4">Classic Strip (4 shots)</option>
        <option value="strip-3">Short Strip (3 shots)</option>
        <option value="single">Big Group Shot (1 shot)</option>
        <option value="grid-4">2x2 Grid (4 shots)</option>
        <option value="card-3-1">3 Photos + Card (4 shots)</option>
      </select>
    </div>
    <div class="form-group">
      <label class="label">Payment Method</label>
      <select class="input" id="modalPaymentMethod">
        <option value="cash">Cash</option>
        <option value="gcash">GCash</option>
      </select>
    </div>
    <div class="form-group" id="modalGcashRefGroup" hidden>
      <label class="label">GCash Reference #</label>
      <input class="input" id="modalGcashRef" type="text" placeholder="Optional" />
    </div>
    <div class="form-group">
      <label class="label">Amount (₱)</label>
      <input class="input" id="modalAmount" type="number" step="0.01" min="0" value="150" />
    </div>
    <div class="form-group">
      <label class="label">Note</label>
      <input class="input" id="modalNote" type="text" placeholder="Optional" />
    </div>
  `;

  elements.modalFooter.innerHTML = `
    <button class="btn btn-secondary" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="confirmNewSession()">Start Session</button>
  `;

  // Show/hide GCash ref based on payment method
  document.getElementById('modalPaymentMethod').addEventListener('change', (e) => {
    document.getElementById('modalGcashRefGroup').hidden = e.target.value !== 'gcash';
  });

  // Pre-fill amount from selected event
  document.getElementById('modalEventSelect').addEventListener('change', (e) => {
    const event = events.find(ev => ev.id === e.target.value);
    if (event) {
      document.getElementById('modalAmount').value = (event.sessionPrice / 100).toFixed(2);
    }
  });

  // Trigger initial amount fill
  const firstEvent = events[0];
  if (firstEvent) {
    document.getElementById('modalAmount').value = (firstEvent.sessionPrice / 100).toFixed(2);
  }

  openModal();
}

function confirmNewSession() {
  const eventId = document.getElementById('modalEventSelect').value;
  const layoutId = document.getElementById('modalLayoutSelect').value;
  const method = document.getElementById('modalPaymentMethod').value;
  const amount = Math.round(parseFloat(document.getElementById('modalAmount').value) * 100);
  const note = document.getElementById('modalNote').value;
  const gcashRef = document.getElementById('modalGcashRef').value;

  const payment = {
    type: 'session',
    method,
    amount,
    note,
    gcashRef
  };

  sendWS('operator:startSession', { eventId, layoutId, payment });
  closeModal();
}

function openEventModal(event = null) {
  const isEdit = !!event;
  elements.modalTitle.textContent = isEdit ? 'Edit Event' : 'New Event';

  const layouts = [
    { id: 'strip-4', name: 'Classic Strip (4 shots)' },
    { id: 'strip-3', name: 'Short Strip (3 shots)' },
    { id: 'single', name: 'Big Group Shot (1 shot)' },
    { id: 'grid-4', name: '2x2 Grid (4 shots)' },
    { id: 'card-3-1', name: '3 Photos + Card (4 shots)' }
  ];

  elements.modalBody.innerHTML = `
    <div class="form-group">
      <label class="label">Event Name *</label>
      <input class="input" id="modalEventName" type="text" placeholder="e.g., UPMin Foundation Day" value="${escapeHtml(event?.name || '')}" required />
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="label">Date *</label>
        <input class="input" id="modalEventDate" type="date" value="${event?.date || new Date().toISOString().split('T')[0]}" required />
      </div>
      <div class="form-group">
        <label class="label">Venue</label>
        <input class="input" id="modalEventVenue" type="text" placeholder="e.g., UPMin Gym" value="${escapeHtml(event?.venue || '')}" />
      </div>
    </div>
    <div class="form-group">
      <label class="label">Mode</label>
      <select class="input" id="modalEventMode">
        <option value="per_session" ${event?.mode === 'per_session' ? 'selected' : ''}>Pay per Session (₱150/session)</option>
        <option value="package" ${event?.mode === 'package' ? 'selected' : ''}>Flat-rate Package</option>
      </select>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="label">Session Price (₱)</label>
        <input class="input" id="modalSessionPrice" type="number" step="0.01" min="0" value="${event ? event.sessionPrice / 100 : 150}" />
      </div>
      <div class="form-group">
        <label class="label">Extra Copy Price (₱)</label>
        <input class="input" id="modalCopyPrice" type="number" step="0.01" min="0" value="${event ? event.copyPrice / 100 : 30}" />
      </div>
    </div>
    <div class="form-group">
      <label class="label">Retake Limit</label>
      <input class="input" id="modalRetakeLimit" type="number" min="0" max="10" value="${event?.retakeLimit || 2}" />
    </div>
    <div class="form-group">
      <label class="label">Welcome Text</label>
      <input class="input" id="modalWelcomeText" type="text" placeholder="Welcome to Ctrl + Snap!" value="${escapeHtml(event?.welcomeText || '')}" />
    </div>
    <div class="form-group">
      <label class="label">Enabled Layouts</label>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        ${layouts.map(l => `
          <label class="checkbox-label" style="font-size:12px;padding:4px 8px;background:var(--ink-05);border-radius:var(--radius-md);border:2px solid var(--ink-20);">
            <input type="checkbox" name="layout" value="${l.id}" ${(event?.layouts || []).some(el => el.layout_id === l.id) ? 'checked' : ''} /> ${l.name}
          </label>
        `).join('')}
      </div>
    </div>
    <div class="form-group">
      <label class="label">Default Layout</label>
      <select class="input" id="modalDefaultLayout">
        ${layouts.map(l => `<option value="${l.id}" ${event?.layouts?.find(el => el.layout_id === l.id && el.is_default) ? 'selected' : ''}>${l.name}</option>`).join('')}
      </select>
    </div>
  `;

  elements.modalFooter.innerHTML = `
    <button class="btn btn-secondary" onclick="closeModal()">Cancel</button>
    ${isEdit ? `<button class="btn btn-ghost" style="color:var(--pop-pink)" onclick="deleteEvent('${event.id}')">Delete</button>` : ''}
    <button class="btn btn-primary" onclick="confirmEvent('${event?.id || ''}')">${isEdit ? 'Save Changes' : 'Create Event'}</button>
  `;

  openModal();
}

function confirmEvent(eventId) {
  const name = document.getElementById('modalEventName').value.trim();
  if (!name) {
    showToast('Event name is required', 'error');
    return;
  }

  const date = document.getElementById('modalEventDate').value;
  const venue = document.getElementById('modalEventVenue').value.trim();
  const mode = document.getElementById('modalEventMode').value;
  const sessionPrice = Math.round(parseFloat(document.getElementById('modalSessionPrice').value) * 100);
  const copyPrice = Math.round(parseFloat(document.getElementById('modalCopyPrice').value) * 100);
  const retakeLimit = parseInt(document.getElementById('modalRetakeLimit').value) || 2;
  const welcomeText = document.getElementById('modalWelcomeText').value.trim();

  const layoutCheckboxes = document.querySelectorAll('input[name="layout"]:checked');
  const layouts = Array.from(layoutCheckboxes).map(cb => ({
    layout_id: cb.value,
    is_default: cb.value === document.getElementById('modalDefaultLayout').value
  }));

  const eventData = {
    id: eventId || crypto.randomUUID(),
    name,
    date,
    venue,
    mode,
    sessionPrice,
    copyPrice,
    retakeLimit,
    welcomeText,
    layouts
  };

  if (eventId) {
    // Update
    fetch(`/api/events/${eventId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(eventData)
    }).then(r => {
      if (r.ok) {
        showToast('Event updated', 'success');
        closeModal();
        loadEvents();
      } else {
        showToast('Failed to update event', 'error');
      }
    });
  } else {
    // Create
    fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(eventData)
    }).then(r => {
      if (r.ok) {
        showToast('Event created', 'success');
        closeModal();
        loadEvents();
      } else {
        showToast('Failed to create event', 'error');
      }
    });
  }
}

function editEvent(id) {
  const event = events.find(e => e.id === id);
  if (event) openEventModal(event);
}

async function duplicateEvent(id) {
  const event = events.find(e => e.id === id);
  if (!event) return;

  const newEvent = {
    ...event,
    id: crypto.randomUUID(),
    name: `${event.name} (Copy)`,
    date: new Date().toISOString().split('T')[0],
    created_at: new Date().toISOString()
  };

  try {
    const res = await fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newEvent)
    });
    if (res.ok) {
      showToast('Event duplicated', 'success');
      loadEvents();
    } else {
      showToast('Failed to duplicate event', 'error');
    }
  } catch (e) {
    showToast('Failed to duplicate event', 'error');
  }
}

async function deleteEvent(id) {
  if (!confirm('Delete this event? This cannot be undone.')) return;

  try {
    const res = await fetch(`/api/events/${id}`, { method: 'DELETE' });
    if (res.ok) {
      showToast('Event deleted', 'success');
      loadEvents();
      closeModal();
    } else {
      showToast('Failed to delete event', 'error');
    }
  } catch (e) {
    showToast('Failed to delete event', 'error');
  }
}

// Payment editing (placeholder)
function editPayment(id) {
  showToast('Payment editing not yet implemented', 'info');
}

async function voidPayment(id) {
  if (!confirm('Void this payment?')) return;
  try {
    const res = await fetch(`/api/payments/${id}/void`, { method: 'POST' });
    if (res.ok) {
      showToast('Payment voided', 'success');
      loadSales(elements.salesEventSelect.value);
    } else {
      showToast('Failed to void payment', 'error');
    }
  } catch (e) {
    showToast('Failed to void payment', 'error');
  }
}

function voidCurrentSession() {
  const reason = prompt('Reason for voiding:');
  if (reason) {
    sendWS('operator:voidSession', { reason });
  }
}

function finishInterruptedSession() {
  sendWS('operator:finishAbandoned');
}

function discardInterruptedSession() {
  sendWS('operator:discardAbandoned');
}

function finishInterrupted(id) {
  // Resume session first, then finish
  fetch(`/api/sessions/${id}/resume`, { method: 'POST' })
    .then(r => r.json())
    .then(data => {
      if (data.session) {
        // Switch to booth tab and finish
        sendWS('operator:finishAbandoned');
      }
    })
    .catch(() => showToast('Failed to resume session', 'error'));
}

function discardInterrupted(id) {
  if (!confirm('Discard this interrupted session?')) return;
  fetch(`/api/sessions/${id}/discard`, { method: 'POST' })
    .then(r => {
      if (r.ok) {
        showToast('Session discarded', 'success');
        loadInterruptedSessions();
      } else {
        showToast('Failed to discard session', 'error');
      }
    });
}

async function retryUpload(id) {
  try {
    const res = await fetch(`/api/uploads/${id}/retry`, { method: 'POST' });
    if (res.ok) {
      showToast('Upload retried', 'success');
      loadUploads();
    } else {
      showToast('Failed to retry upload', 'error');
    }
  } catch (e) {
    showToast('Failed to retry upload', 'error');
  }
}

async function exportSalesCSV() {
  const eventId = elements.salesEventSelect.value;
  if (!eventId) {
    showToast('Select an event first', 'warning');
    return;
  }

  // For now, just download from the export endpoint
  window.location.href = `/api/sales/${eventId}/export`;
}

// ---- Modal Helpers ----

function openModal() {
  elements.modalOverlay.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  // Focus first input
  setTimeout(() => {
    const input = elements.modal.querySelector('input, select');
    input?.focus();
  }, 50);
}

function closeModal() {
  elements.modalOverlay.classList.add('hidden');
  document.body.style.overflow = '';
}

// Make globally accessible for inline onclick handlers
window.closeModal = closeModal;
window.openModal = openModal;

// ---- Toast Notifications ----

function showToast(message, type = 'info') {
  // Create toast container if needed
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  // Auto-remove
  setTimeout(() => {
    toast.style.animation = 'toastIn 300ms var(--ease-out-back) reverse';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// ---- Utilities ----

function getStateBadgeClass(state) {
  switch (state) {
    case 'ready': return 'badge-primary';
    case 'wait_snap': return 'badge-primary';
    case 'countdown': return 'badge-warning';
    case 'capture': return 'badge-warning';
    case 'review_shot': return 'badge-primary';
    case 'review_strip': return 'badge-success';
    case 'printing': return 'badge-warning';
    case 'done': return 'badge-success';
    case 'abandoned': return 'badge-error';
    case 'voided': return 'badge';
    default: return 'badge';
  }
}

function formatCurrency(centavos) {
  return `₱${(centavos / 100).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`;
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatDateTime(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  return d.toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Make functions globally accessible for inline onclick
window.editEvent = editEvent;
window.duplicateEvent = duplicateEvent;
window.deleteEvent = deleteEvent;
window.editPayment = editPayment;
window.voidPayment = voidPayment;
window.finishInterrupted = finishInterrupted;
window.discardInterrupted = discardInterrupted;
window.retryUpload = retryUpload;

// ---- Init ----

connectWS();
console.log('[Operator] Initialized');
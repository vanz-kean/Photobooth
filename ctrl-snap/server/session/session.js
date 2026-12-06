import { join } from 'path';

/**
 * Session Engine — state machine for photobooth sessions.
 * Server owns all state; guest view only displays and sends taps.
 */

export const SessionState = {
  IDLE: 'idle',
  READY: 'ready',
  WAIT_SNAP: 'wait_snap',
  COUNTDOWN: 'countdown',
  CAPTURE: 'capture',
  REVIEW_SHOT: 'review_shot',
  REVIEW_STRIP: 'review_strip',
  PRINTING: 'printing',
  DONE: 'done',
  ABANDONED: 'abandoned',
  VOIDED: 'voided'
};

export const SessionAction = {
  START: 'start',
  PICK_LAYOUT: 'pick_layout',
  SNAP: 'snap',
  CANCEL: 'cancel',
  KEEP: 'keep',
  RETAKE: 'retake',
  PRINT: 'print',
  ADD_COPIES: 'add_copies',
  TIMEOUT: 'timeout',
  VOID: 'void',
  FINISH_INTERRUPTED: 'finish_interrupted',
  DISCARD_INTERRUPTED: 'discard_interrupted'
};

/**
 * Valid state transitions.
 * Key: current state → allowed actions → next state
 */
const TRANSITIONS = {
  [SessionState.IDLE]: {
    [SessionAction.START]: SessionState.READY
  },
  [SessionState.READY]: {
    [SessionAction.PICK_LAYOUT]: SessionState.WAIT_SNAP
  },
  [SessionState.WAIT_SNAP]: {
    [SessionAction.SNAP]: SessionState.COUNTDOWN,
    [SessionAction.TIMEOUT]: SessionState.ABANDONED
  },
  [SessionState.COUNTDOWN]: {
    [SessionAction.CANCEL]: SessionState.WAIT_SNAP,
    // Countdown reaches zero → automatic transition to CAPTURE
  },
  [SessionState.CAPTURE]: {
    // Automatic transition to REVIEW_SHOT after capture
  },
  [SessionState.REVIEW_SHOT]: {
    [SessionAction.KEEP]: SessionState.WAIT_SNAP,     // more shots needed
    [SessionAction.KEEP]: SessionState.REVIEW_STRIP,  // last shot (determined by shot count)
    [SessionAction.RETAKE]: SessionState.WAIT_SNAP    // same shot number
  },
  [SessionState.REVIEW_STRIP]: {
    [SessionAction.PRINT]: SessionState.PRINTING,
    [SessionAction.ADD_COPIES]: SessionState.REVIEW_STRIP,
    [SessionAction.TIMEOUT]: SessionState.ABANDONED
  },
  [SessionState.PRINTING]: {
    // Automatic transition to DONE after print completes
  },
  [SessionState.DONE]: {
    // Automatic transition to IDLE after thank-you timeout
  },
  [SessionState.ABANDONED]: {
    [SessionAction.FINISH_INTERRUPTED]: SessionState.REVIEW_STRIP,
    [SessionAction.DISCARD_INTERRUPTED]: SessionState.IDLE
  },
  [SessionState.VOIDED]: {
    // Terminal state
  }
};

/**
 * Session data structure.
 */
export class Session {
  constructor(data = {}) {
    this.id = data.id || crypto.randomUUID();
    this.eventId = data.eventId || null;
    this.galleryCode = data.galleryCode || this._generateGalleryCode();
    this.layoutId = data.layoutId || null;
    this.state = data.state || SessionState.IDLE;
    this.shots = data.shots || [];        // { shotNo, filePath, kept, takenAt }
    this.currentShot = data.currentShot || 1;
    this.retakesUsed = data.retakesUsed || 0;
    this.extraCopies = data.extraCopies || 0;
    this.payment = data.payment || null;  // { type, method, amount, note }
    this.createdAt = data.createdAt || new Date().toISOString();
    this.updatedAt = data.updatedAt || new Date().toISOString();
    this.endedAt = data.endedAt || null;
    this.voidedReason = data.voidedReason || null;
    this.stripPath = data.stripPath || null;
    this.printCopies = data.printCopies || 1;
  }

  _generateGalleryCode() {
    // Short, unguessable code for QR/link (FR-SES-05, FR-DIG-08)
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // No confusing chars
    let code = '';
    for (let i = 0; i < 8; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    return code;
  }

  get shotsNeeded() {
    // Determined by layout — set when layout is picked
    return this._shotsNeeded || 4;
  }

  set shotsNeeded(n) {
    this._shotsNeeded = n;
  }

  get isComplete() {
    return this.shots.filter(s => s.kept).length >= this.shotsNeeded;
  }

  get canRetake() {
    const eventRetakeLimit = this._retakeLimit || 2;
    return this.retakesUsed < eventRetakeLimit;
  }

  set retakeLimit(n) {
    this._retakeLimit = n;
  }

  toJSON() {
    return {
      id: this.id,
      eventId: this.eventId,
      galleryCode: this.galleryCode,
      layoutId: this.layoutId,
      state: this.state,
      shots: this.shots,
      currentShot: this.currentShot,
      retakesUsed: this.retakesUsed,
      extraCopies: this.extraCopies,
      payment: this.payment,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      endedAt: this.endedAt,
      voidedReason: this.voidedReason,
      stripPath: this.stripPath,
      printCopies: this.printCopies
    };
  }
}

/**
 * Session Manager — handles state transitions and persistence.
 */
export class SessionManager {
  constructor(db, { composeSession = null, layoutShotCounts = {} } = {}) {
    this.db = db;
    this.composeSession = composeSession;
    this.layoutShotCounts = layoutShotCounts;
    this.currentSession = null;
    this._idleTimeout = null;
    this._countdownTimer = null;
    this._listeners = new Map();
  }

  on(event, fn) {
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(fn);
    return () => this.off(event, fn);
  }

  off(event, fn) {
    this._listeners.get(event)?.delete(fn);
  }

  _emit(event, ...args) {
    this._listeners.get(event)?.forEach(fn => fn(...args));
  }

  // ---- Public API ----

  /**
   * Start a new session (operator action after payment).
   */
  async startSession(eventId, layoutId, payment) {
    if (this.currentSession && this.currentSession.state !== SessionState.IDLE) {
      throw new Error('Session already in progress');
    }

    const event = await this.db.getEvent(eventId);
    if (!event) throw new Error('Event not found');

    const session = new Session({
      eventId,
      layoutId,
      payment
    });

    // Apply event settings
    session.shotsNeeded = this._getShotsForLayout(layoutId);
    session.retakeLimit = event.retake_limit ?? 2;
    session.printCopies = 1;

    this.currentSession = session;
    await this._persistSession(session);
    this._transitionTo(SessionState.READY);
    this._startIdleTimer();

    return session;
  }

  /**
   * Guest picks a layout.
   */
  async pickLayout(layoutId) {
    this._assertState(SessionState.READY);
    this.currentSession.layoutId = layoutId;
    this.currentSession.shotsNeeded = this._getShotsForLayout(layoutId);
    await this._persistSession(this.currentSession);
    this._transitionTo(SessionState.WAIT_SNAP);
    this._resetIdleTimer();
  }

  /**
   * Guest taps Snap — start countdown.
   */
  async snap() {
    this._assertState(SessionState.WAIT_SNAP);
    this._transitionTo(SessionState.COUNTDOWN);
    this._startCountdown(3); // Default 3 seconds, configurable
  }

  /**
   * Guest cancels countdown.
   */
  async cancel() {
    this._assertState(SessionState.COUNTDOWN);
    this._stopCountdown();
    this._transitionTo(SessionState.WAIT_SNAP);
    this._resetIdleTimer();
  }

  /**
   * Countdown reached zero — capture photo.
   */
  async capture(camera, shotsDir) {
    this._assertState(SessionState.COUNTDOWN);
    this._stopCountdown();
    this._transitionTo(SessionState.CAPTURE);

    const shotNo = this.currentSession.currentShot;
    const filePath = join(shotsDir, `shot-${shotNo}.jpg`);

    // Capture (saves original to disk first — NFR-REL-01)
    await camera.capture(filePath);

    // Add to session
    const shot = {
      id: crypto.randomUUID(),
      sessionId: this.currentSession.id,
      shotNo,
      filePath,
      kept: false, // Will be set on keep/retake
      takenAt: new Date().toISOString()
    };
    this.currentSession.shots.push(shot);

    await this.db.saveShot(shot);
    await this._persistSession(this.currentSession);
    this._transitionTo(SessionState.REVIEW_SHOT);
    this._resetIdleTimer();
  }

  /**
   * Guest keeps the photo.
   */
  async keep() {
    this._assertState(SessionState.REVIEW_SHOT);

    const shot = this.currentSession.shots[this.currentSession.shots.length - 1];
    if (!shot) throw new Error('No captured photo is available to keep');
    shot.kept = true;
    this.currentSession.currentShot++;

    const isComplete = this.currentSession.isComplete;
    if (isComplete) {
      try {
        if (!this.composeSession) throw new Error('Photo composition is not configured');
        this.currentSession.stripPath = await this.composeSession(this.currentSession);
      } catch (error) {
        shot.kept = false;
        this.currentSession.currentShot--;
        throw error;
      }
    }

    await this.db.saveShot(shot);
    await this._persistSession(this.currentSession);

    if (isComplete) {
      this._transitionTo(SessionState.REVIEW_STRIP);
    } else {
      // More shots needed
      this._transitionTo(SessionState.WAIT_SNAP);
    }
    this._resetIdleTimer();
  }

  /**
   * Guest retakes the photo.
   */
  async retake() {
    this._assertState(SessionState.REVIEW_SHOT);

    if (!this.currentSession.canRetake) {
      throw new Error('Retake limit reached');
    }

    const shot = this.currentSession.shots[this.currentSession.shots.length - 1];
    if (!shot) throw new Error('No captured photo is available to retake');
    shot.kept = false; // Mark as discarded
    this.currentSession.retakesUsed++;

    await this.db.saveShot(shot);
    await this._persistSession(this.currentSession);
    this._transitionTo(SessionState.WAIT_SNAP); // Same shot number
    this._resetIdleTimer();
  }

  /**
   * Guest confirms print (with optional extra copies).
   */
  async print(extraCopies = 0) {
    this._assertState(SessionState.REVIEW_STRIP);
    this.currentSession.extraCopies = extraCopies;
    this.currentSession.printCopies = 1 + extraCopies;
    await this._persistSession(this.currentSession);
    this._transitionTo(SessionState.PRINTING);
  }

  /**
   * Print completed (called by print queue worker).
   */
  async printDone(stripPath) {
    this._assertState(SessionState.PRINTING);
    this.currentSession.stripPath = stripPath;
    this.currentSession.endedAt = new Date().toISOString();
    await this._persistSession(this.currentSession);
    this._transitionTo(SessionState.DONE);

    // Auto-return to IDLE after thank-you screen
    setTimeout(() => this._transitionTo(SessionState.IDLE), 5000);
  }

  /**
   * Operator voids session before printing.
   * Keeps session in VOIDED state for visibility in operator panel.
   */
  async void(reason) {
    if (this.currentSession.state === SessionState.PRINTING || this.currentSession.state === SessionState.DONE) {
      throw new Error('Cannot void: already printed');
    }
    this.currentSession.state = SessionState.VOIDED;
    this.currentSession.voidedReason = reason;
    this.currentSession.endedAt = new Date().toISOString();
    await this._persistSession(this.currentSession);
    this._emit('stateChange', {
      session: this.currentSession,
      oldState: this.currentSession.state,
      newState: SessionState.VOIDED
    });
    // Clear current session reference but keep in DB as VOIDED
    this.currentSession = null;
    this._clearIdleTimer();
    this._emit('stateChange', {
      session: null,
      oldState: SessionState.VOIDED,
      newState: SessionState.IDLE
    });
  }

  /**
   * Handle idle timeout.
   */
  async handleIdleTimeout() {
    if (this.currentSession.state === SessionState.IDLE) return;

    const hasShots = this.currentSession.shots.some(s => s.kept);
    this.currentSession.state = SessionState.ABANDONED;
    this.currentSession.endedAt = new Date().toISOString();
    await this._persistSession(this.currentSession);

    if (hasShots) {
      // Operator can finish from operator view
      this._transitionTo(SessionState.ABANDONED);
    } else {
      this._transitionTo(SessionState.IDLE);
    }
  }

  /**
   * Resume interrupted session on startup (NFR-REL-02).
   */
  async resumeInterrupted(sessionId) {
    const session = await this.db.getSession(sessionId);
    if (!session) throw new Error('Session not found');

    const event = await this.db.getEvent(session.eventId);
    this.currentSession = new Session({
      ...session,
      shots: this.db.getShots(sessionId).map(shot => ({
        id: shot.id,
        sessionId: shot.session_id,
        shotNo: shot.shot_no,
        filePath: shot.file_path,
        kept: Boolean(shot.kept),
        takenAt: shot.taken_at
      }))
    });
    this.currentSession.shotsNeeded = this._getShotsForLayout(session.layoutId);
    this.currentSession.retakeLimit = event?.retake_limit ?? 2;

    if (this.currentSession.state === SessionState.ABANDONED) {
      // Offer finish or discard
      return { session: this.currentSession, interrupted: true };
    }

    return { session: this.currentSession, interrupted: false };
  }

  /**
   * Finish an abandoned session (operator action).
   */
  async finishAbandoned() {
    this._assertState(SessionState.ABANDONED);
    if (!this.currentSession.shots.some(shot => shot.kept)) {
      throw new Error('The interrupted session has no kept photos to finish');
    }
    if (!this.currentSession.stripPath) {
      if (!this.composeSession) throw new Error('Photo composition is not configured');
      this.currentSession.stripPath = await this.composeSession(this.currentSession);
      await this._persistSession(this.currentSession);
    }
    this._transitionTo(SessionState.REVIEW_STRIP);
  }

  /**
   * Discard an abandoned session.
   */
  async discardAbandoned() {
    this._assertState(SessionState.ABANDONED);
    this._transitionTo(SessionState.IDLE);
  }

  getCurrentSession() {
    return this.currentSession;
  }

  // ---- Private ----

  _assertState(expected) {
    if (this.currentSession.state !== expected) {
      throw new Error(`Invalid state: expected ${expected}, got ${this.currentSession.state}`);
    }
  }

  _transitionTo(newState) {
    const oldState = this.currentSession.state;
    this.currentSession.state = newState;
    this.currentSession.updatedAt = new Date().toISOString();
    this._persistSession(this.currentSession);
    this._emit('stateChange', { session: this.currentSession, oldState, newState });
  }

  async _persistSession(session) {
    await this.db.saveSession(session);
  }

  _getShotsForLayout(layoutId) {
    const shotCount = this.layoutShotCounts[layoutId];
    if (!Number.isInteger(shotCount) || shotCount < 1) {
      throw new Error(`Layout "${layoutId}" has no valid photo slots`);
    }
    return shotCount;
  }

  _startIdleTimer() {
    this._clearIdleTimer();
    // 60s idle timeout with 10s warning (emitted as event)
    this._idleTimeout = setTimeout(() => {
      this._emit('idleWarning', 10);
      setTimeout(() => this.handleIdleTimeout(), 10000);
    }, 60000);
  }

  _resetIdleTimer() {
    this._startIdleTimer();
  }

  _clearIdleTimer() {
    if (this._idleTimeout) {
      clearTimeout(this._idleTimeout);
      this._idleTimeout = null;
    }
  }

  _startCountdown(seconds) {
    this._stopCountdown();
    let remaining = seconds;
    this._emit('countdownTick', remaining);

    this._countdownTimer = setInterval(() => {
      remaining--;
      if (remaining > 0) {
        this._emit('countdownTick', remaining);
      } else {
        this._stopCountdown();
        this._emit('countdownComplete');
      }
    }, 1000);
  }

  _stopCountdown() {
    if (this._countdownTimer) {
      clearInterval(this._countdownTimer);
      this._countdownTimer = null;
    }
  }
}
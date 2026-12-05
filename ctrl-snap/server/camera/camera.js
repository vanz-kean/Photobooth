/**
 * Camera Interface — single abstraction for all camera drivers.
 * All camera access goes through this interface (NFR-MNT-01).
 */

export const CameraStatus = {
  CONNECTED: 'connected',
  DISCONNECTED: 'disconnected',
  ERROR: 'error',
  CONNECTING: 'connecting'
};

export class CameraError extends Error {
  constructor(message, code = 'CAMERA_ERROR') {
    super(message);
    this.name = 'CameraError';
    this.code = code;
  }
}

/**
 * Base camera driver interface.
 * Implementations: mock.js (dev), digicam.js (digiCamControl), edsdk.js (Canon EDSDK)
 */
export class CameraDriver {
  constructor() {
    this._status = CameraStatus.DISCONNECTED;
    this._listeners = new Map();
  }

  // ---- Status & Events ----

  get status() {
    return this._status;
  }

  _setStatus(status) {
    if (this._status !== status) {
      this._status = status;
      this._emit('status', status);
    }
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

  // ---- Interface (must be implemented by drivers) ----

  /**
   * Connect to the camera. Returns status after connection attempt.
   */
  async connect() {
    throw new CameraError('connect() not implemented', 'NOT_IMPLEMENTED');
  }

  /**
   * Get current connection status.
   */
  async status() {
    return this._status;
  }

  /**
   * Start live view. Returns an async iterator yielding JPEG frames (Uint8Array).
   * Call stopLiveView() to end the stream.
   */
  async *startLiveView() {
    throw new CameraError('startLiveView() not implemented', 'NOT_IMPLEMENTED');
  }

  /**
   * Stop live view.
   */
  async stopLiveView() {
    throw new CameraError('stopLiveView() not implemented', 'NOT_IMPLEMENTED');
  }

  /**
   * Capture a full-resolution photo. Saves to `path` and returns the saved path.
   */
  async capture(path) {
    throw new CameraError('capture() not implemented', 'NOT_IMPLEMENTED');
  }

  /**
   * Disconnect and cleanup.
   */
  async disconnect() {
    throw new CameraError('disconnect() not implemented', 'NOT_IMPLEMENTED');
  }

  // ---- Optional / Advanced ----

  /**
   * Adjust exposure compensation (e.g., -2 to +2 EV steps).
   * Not all drivers support this.
   */
  async setExposureCompensation(value) {
    // no-op by default
  }

  /**
   * Get camera info (model, battery, storage, etc.).
   */
  async getInfo() {
    return {};
  }
}

/**
 * Factory to create the configured camera driver.
 * Driver choice comes from settings (or env for dev).
 */
export async function createCameraDriver(type = 'mock') {
  const { MockCameraDriver } = await import('./mock.js');
  const { DigicamDriver } = await import('./digicam.js');

  switch (type) {
    case 'digicam':
      return new DigicamDriver();
    case 'mock':
    default:
      return new MockCameraDriver();
  }
}
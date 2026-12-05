/**
 * Mock Camera Driver — for development and demos without hardware (FR-CAM-06).
 * Serves sample images as live view frames and fake captures.
 */

import { CameraDriver, CameraStatus, CameraError } from './camera.js';
import { readFile } from 'fs/promises';
import { join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const SAMPLES_DIR = join(__dirname, '..', '..', '..', 'samples');

/**
 * Mock driver configuration.
 */
const MOCK_CONFIG = {
  // Simulated frame rate for live view
  fps: 15,
  // Delay before capture "completes"
  captureDelayMs: 800,
  // Sample images to cycle through for live view
  sampleImages: [
    'sample-1.jpg',
    'sample-2.jpg',
    'sample-3.jpg',
    'sample-4.jpg'
  ]
};

export class MockCameraDriver extends CameraDriver {
  constructor(config = {}) {
    super();
    this.config = { ...MOCK_CONFIG, ...config };
    this._liveViewInterval = null;
    this._frameIndex = 0;
    this._liveViewSubscribers = new Set();
    this._connected = false;
  }

  async connect() {
    this._setStatus(CameraStatus.CONNECTING);
    // Simulate connection delay
    await new Promise(r => setTimeout(r, 500));
    this._connected = true;
    this._setStatus(CameraStatus.CONNECTED);
    return this._status;
  }

  async status() {
    return this._connected ? CameraStatus.CONNECTED : CameraStatus.DISCONNECTED;
  }

  async *startLiveView() {
    if (!this._connected) {
      throw new CameraError('Camera not connected', 'NOT_CONNECTED');
    }

    // Load sample images once
    const frames = await this._loadSampleFrames();
    if (frames.length === 0) {
      throw new CameraError('No sample images found in samples/ directory', 'NO_SAMPLES');
    }

    this._frameIndex = 0;
    const frameInterval = 1000 / this.config.fps;

    try {
      while (this._connected) {
        const frame = frames[this._frameIndex % frames.length];
        this._frameIndex++;
        yield frame;
        await new Promise(r => setTimeout(r, frameInterval));
      }
    } finally {
      // Cleanup handled by stopLiveView
    }
  }

  async stopLiveView() {
    // Nothing to stop for mock (generator just ends)
  }

  async capture(outputPath) {
    if (!this._connected) {
      throw new CameraError('Camera not connected', 'NOT_CONNECTED');
    }

    // Simulate capture delay
    await new Promise(r => setTimeout(r, this.config.captureDelayMs));

    // For mock, copy the current live view frame as the "capture"
    const frames = await this._loadSampleFrames();
    const frame = frames[this._frameIndex % frames.length];

    // In a real implementation, this would be a full-res RAW/JPEG from the camera.
    // For mock, we just ensure the output directory exists and write the frame.
    const { mkdir } = await import('fs/promises');
    await mkdir(join(outputPath, '..'), { recursive: true });
    await import('fs/promises').then(fs => fs.writeFile(outputPath, frame));

    return outputPath;
  }

  async disconnect() {
    this._connected = false;
    this._setStatus(CameraStatus.DISCONNECTED);
  }

  async getInfo() {
    return {
      model: 'Mock Camera (Canon EOS 1300D)',
      battery: 100,
      storage: { free: '∞', total: '∞' },
      firmware: 'MOCK-1.0'
    };
  }

  // ---- Private ----

  async _loadSampleFrames() {
    const { readdir } = await import('fs/promises');
    const frames = [];

    try {
      const files = await readdir(SAMPLES_DIR);
      const imageFiles = files.filter(f => /\.(jpg|jpeg|png)$/i.test(f)).sort();

      for (const file of imageFiles) {
        const buffer = await readFile(join(SAMPLES_DIR, file));
        frames.push(buffer);
      }
    } catch {
      // Directory might not exist yet
    }

    // Fallback: generate simple colored frames if no samples
    if (frames.length === 0) {
      const { createCanvas } = await import('canvas').catch(() => null);
      if (createCanvas) {
        const colors = ['#ff3d8b', '#ffd23f', '#2b6bff', '#3ddbb0'];
        for (const color of colors) {
          const canvas = createCanvas(640, 480);
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 640, 480);
          ctx.fillStyle = '#fff';
          ctx.font = '48px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('MOCK LIVE VIEW', 320, 240);
          frames.push(canvas.toBuffer('image/jpeg', { quality: 0.8 }));
        }
      } else {
        // Minimal fallback: tiny JPEG header + solid color
        for (const color of ['#ff3d8b', '#ffd23f', '#2b6bff', '#3ddbb0']) {
          frames.push(this._makeTinyJpeg(color));
        }
      }
    }

    return frames;
  }

  _makeTinyJpeg(hexColor) {
    // Minimal valid JPEG (1x1 pixel) — not a real image but valid structure
    // In practice, canvas fallback above will work. This is last resort.
    const r = parseInt(hexColor.slice(1, 3), 16);
    const g = parseInt(hexColor.slice(3, 5), 16);
    const b = parseInt(hexColor.slice(5, 7), 16);
    // JPEG SOI + minimal frame + EOI (hand-crafted tiny JPEG)
    return Buffer.from([
      0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01,
      0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xFF, 0xDB, 0x00, 0x43,
      0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08, 0x07, 0x07, 0x07, 0x09,
      0x09, 0x08, 0x0A, 0x0C, 0x14, 0x0D, 0x0C, 0x0B, 0x0B, 0x0C, 0x19, 0x12,
      0x13, 0x0F, 0x14, 0x1D, 0x1A, 0x1F, 0x1E, 0x1D, 0x1A, 0x1C, 0x1C, 0x20,
      0x24, 0x2E, 0x27, 0x20, 0x22, 0x2C, 0x23, 0x1C, 0x1C, 0x28, 0x37, 0x29,
      0x2C, 0x30, 0x31, 0x34, 0x34, 0x34, 0x1F, 0x27, 0x39, 0x3D, 0x38, 0x32,
      0x3C, 0x2E, 0x33, 0x34, 0x32, 0xFF, 0xC0, 0x00, 0x0B, 0x08, 0x00, 0x01,
      0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xFF, 0xC4, 0x00, 0x1F, 0x00, 0x00,
      0x01, 0x05, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08,
      0x09, 0x0A, 0x0B, 0xFF, 0xC4, 0x00, 0xB5, 0x10, 0x00, 0x02, 0x01, 0x03,
      0x03, 0x02, 0x04, 0x03, 0x05, 0x05, 0x04, 0x04, 0x00, 0x00, 0x01, 0x7D,
      0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06,
      0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xA1, 0x08,
      0x23, 0x42, 0xB1, 0xC1, 0x15, 0x52, 0xD1, 0xF0, 0x24, 0x33, 0x62, 0x72,
      0x82, 0x09, 0x0A, 0x16, 0x17, 0x18, 0x19, 0x1A, 0x25, 0x26, 0x27, 0x28,
      0x29, 0x2A, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3A, 0x43, 0x44, 0x45,
      0x46, 0x47, 0x48, 0x49, 0x4A, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
      0x5A, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6A, 0x73, 0x74, 0x75,
      0x76, 0x77, 0x78, 0x79, 0x7A, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
      0x8A, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9A, 0xA2, 0xA3,
      0xA4, 0xA5, 0xA6, 0xA7, 0xA8, 0xA9, 0xAA, 0xB2, 0xB3, 0xB4, 0xB5, 0xB6,
      0xB7, 0xB8, 0xB9, 0xBA, 0xC2, 0xC3, 0xC4, 0xC5, 0xC6, 0xC7, 0xC8, 0xC9,
      0xCA, 0xD2, 0xD3, 0xD4, 0xD5, 0xD6, 0xD7, 0xD8, 0xD9, 0xDA, 0xE1, 0xE2,
      0xE3, 0xE4, 0xE5, 0xE6, 0xE7, 0xE8, 0xE9, 0xEA, 0xF1, 0xF2, 0xF3, 0xF4,
      0xF5, 0xF6, 0xF7, 0xF8, 0xF9, 0xFA, 0xFF, 0xDA, 0x00, 0x08, 0x01, 0x01,
      0x00, 0x00, 0x3F, 0x00, 0x3F, 0x00, 0xFF, 0xD9
    ]);
  }
}
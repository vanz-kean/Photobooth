/**
 * digiCamControl Driver — controls Canon DSLR via digiCamControl CLI/web API.
 *
 * digiCamControl is a free Windows app that supports Canon EOS cameras.
 * It provides:
 * - Command line: `CameraControlCmd.exe` for capture, live view, settings
 * - Local web API (default port 5513) for live view streaming and control
 *
 * This driver uses the CLI for capture and the web API for live view.
 * See: https://digicamcontrol.com/
 */

import { CameraDriver, CameraStatus, CameraError } from './camera.js';
import { spawn, execFile } from 'child_process';
import { promisify } from 'util';
import fetch from 'node-fetch';
import { join } from 'path';

const execFileAsync = promisify(execFile);

const DIGICAM_DEFAULTS = {
  // Path to digiCamControl installation (user configures this)
  installPath: 'C:\\Program Files (x86)\\digiCamControl',
  // CLI executable
  cliExe: 'CameraControlCmd.exe',
  // Web API base URL
  webApiBase: 'http://localhost:5513',
  // Live view endpoint
  liveViewEndpoint: '/api/liveview',
  // Capture endpoint
  captureEndpoint: '/api/capture',
  // Status endpoint
  statusEndpoint: '/api/status'
};

export class DigicamDriver extends CameraDriver {
  constructor(config = {}) {
    super();
    this.config = { ...DIGICAM_DEFAULTS, ...config };
    this._cliPath = join(this.config.installPath, this.config.cliExe);
    this._liveViewController = null;
    this._reconnectTimer = null;
    this._expectedDisconnect = false;
  }

  async connect() {
    this._setStatus(CameraStatus.CONNECTING);

    try {
      // Verify digiCamControl is installed and CLI works
      await this._runCli('--help');

      // Check web API is reachable
      await this._checkWebApi();

      this._setStatus(CameraStatus.CONNECTED);
      this._startAutoReconnect();
      return this._status;
    } catch (err) {
      this._setStatus(CameraStatus.ERROR);
      throw new CameraError(`digiCamControl connection failed: ${err.message}`, 'CONNECT_FAILED');
    }
  }

  async status() {
    if (this._status === CameraStatus.CONNECTED) {
      try {
        await this._checkWebApi();
        return CameraStatus.CONNECTED;
      } catch {
        this._setStatus(CameraStatus.DISCONNECTED);
        return CameraStatus.DISCONNECTED;
      }
    }
    return this._status;
  }

  async *startLiveView() {
    if (this._status !== CameraStatus.CONNECTED) {
      throw new CameraError('Camera not connected', 'NOT_CONNECTED');
    }

    const url = `${this.config.webApiBase}${this.config.liveViewEndpoint}`;

    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new CameraError(`Live view HTTP ${response.status}`, 'LIVEVIEW_FAILED');
      }

      // digiCamControl serves MJPEG stream — parse multipart frames
      for await (const frame of this._parseMjpegStream(response.body)) {
        if (this._status !== CameraStatus.CONNECTED) break;
        yield frame;
      }
    } catch (err) {
      this._handleDisconnect(err);
      throw err;
    }
  }

  async stopLiveView() {
    // Closing the fetch stream stops live view
    if (this._liveViewController) {
      this._liveViewController.abort();
      this._liveViewController = null;
    }
  }

  async capture(outputPath) {
    if (this._status !== CameraStatus.CONNECTED) {
      throw new CameraError('Camera not connected', 'NOT_CONNECTED');
    }

    // Pause live view if needed (digiCamControl may require this)
    await this.stopLiveView();

    try {
      // Use CLI for reliable capture with file output
      const { stdout } = await this._runCli(
        '/capture',
        `/filename "${outputPath}"`
      );

      // Verify file was created
      const { stat } = await import('fs/promises');
      await stat(outputPath);

      // Resume live view
      // (next startLiveView call will reconnect)

      return outputPath;
    } catch (err) {
      throw new CameraError(`Capture failed: ${err.message}`, 'CAPTURE_FAILED');
    }
  }

  async disconnect() {
    this._expectedDisconnect = true;
    this._stopAutoReconnect();
    await this.stopLiveView();
    this._setStatus(CameraStatus.DISCONNECTED);
  }

  async setExposureCompensation(value) {
    // digiCamControl CLI: /setexposurecompensation <value>
    await this._runCli(`/setexposurecompensation ${value}`);
  }

  async getInfo() {
    try {
      const response = await fetch(`${this.config.webApiBase}${this.config.statusEndpoint}`);
      if (response.ok) {
        return await response.json();
      }
    } catch {
      // Ignore
    }
    return {
      model: 'Canon EOS (via digiCamControl)',
      driver: 'digicam'
    };
  }

  // ---- Private ----

  _runCli(...args) {
    return execFileAsync(this._cliPath, args, { timeout: 30000, windowsHide: true });
  }

  async _checkWebApi() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(`${this.config.webApiBase}${this.config.statusEndpoint}`, {
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } finally {
      clearTimeout(timeout);
    }
  }

  async *_parseMjpegStream(stream) {
    // Parse multipart/x-mixed-replace MJPEG stream
    // Each frame boundary: --boundary\r\nContent-Type: image/jpeg\r\nContent-Length: N\r\n\r\n<JPEG DATA>\r\n

    let buffer = Buffer.alloc(0);
    const boundaryRegex = /--([^\r\n]+)/;

    for await (const chunk of stream) {
      buffer = Buffer.concat([buffer, chunk]);

      while (true) {
        // Find boundary
        const boundaryMatch = buffer.findIndex((byte, i) =>
          byte === 0x2D && buffer[i + 1] === 0x2D // '--'
        );
        if (boundaryMatch === -1) break;

        // Look for end of headers (\r\n\r\n)
        const headerEnd = buffer.indexOf('\r\n\r\n', boundaryMatch);
        if (headerEnd === -1) break;

        // Parse Content-Length
        const headers = buffer.subarray(boundaryMatch, headerEnd).toString();
        const contentLengthMatch = headers.match(/Content-Length:\s*(\d+)/i);
        if (!contentLengthMatch) {
          // Malformed, skip this boundary
          buffer = buffer.subarray(boundaryMatch + 2);
          continue;
        }

        const contentLength = parseInt(contentLengthMatch[1], 10);
        const frameStart = headerEnd + 4;
        const frameEnd = frameStart + contentLength;

        if (buffer.length < frameEnd) break; // Wait for more data

        // Extract JPEG frame
        const frame = buffer.subarray(frameStart, frameEnd);
        yield frame;

        // Advance buffer past this frame
        buffer = buffer.subarray(frameEnd);
      }
    }
  }

  _handleDisconnect(err) {
    if (this._expectedDisconnect) return;

    console.warn('[DigicamDriver] Camera disconnected:', err.message);
    this._setStatus(CameraStatus.DISCONNECTED);

    // Auto-reconnect is handled by _startAutoReconnect
  }

  _startAutoReconnect() {
    this._stopAutoReconnect();
    this._reconnectTimer = setInterval(async () => {
      if (this._status === CameraStatus.DISCONNECTED && !this._expectedDisconnect) {
        try {
          console.log('[DigicamDriver] Attempting reconnect...');
          await this.connect();
        } catch {
          // Will retry on next interval
        }
      }
    }, 5000); // Every 5 seconds
  }

  _stopAutoReconnect() {
    if (this._reconnectTimer) {
      clearInterval(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  }
}
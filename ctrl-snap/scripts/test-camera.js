/**
 * Camera Test Script — Run with: npm run camera:test
 * Tests camera connection, live view, and capture.
 */

import { createCameraDriver, CameraStatus } from '../server/camera/camera.js';
import { join } from 'path';
import { mkdir, writeFile } from 'fs/promises';

const TEST_DIR = join(process.cwd(), 'test-shots');
const DRIVER_TYPE = process.argv[2] || 'mock'; // 'mock' or 'digicam'

async function main() {
  console.log(`[Test] Testing camera driver: ${DRIVER_TYPE}`);

  // Create test directory
  await mkdir(TEST_DIR, { recursive: true });

  // Create camera driver
  const camera = await createCameraDriver(DRIVER_TYPE);

  camera.on('status', (status) => {
    console.log(`[Camera] Status changed: ${status}`);
  });

  try {
    // Test 1: Connect
    console.log('\n[Test 1] Connecting...');
    const status = await camera.connect();
    console.log(`[Test 1] Connected: ${status}`);

    if (status !== CameraStatus.CONNECTED) {
      throw new Error(`Failed to connect: ${status}`);
    }

    // Test 2: Get info
    console.log('\n[Test 2] Getting camera info...');
    const info = await camera.getInfo();
    console.log('[Test 2] Info:', JSON.stringify(info, null, 2));

    // Test 3: Live view (capture 5 frames)
    console.log('\n[Test 3] Testing live view (5 frames)...');
    let frameCount = 0;
    const startTime = Date.now();

    for await (const frame of camera.startLiveView()) {
      frameCount++;
      const elapsed = Date.now() - startTime;
      const fps = (frameCount / elapsed * 1000).toFixed(1);
      console.log(`  Frame ${frameCount}: ${frame.length} bytes, ~${fps} fps`);

      // Save first frame for inspection
      if (frameCount === 1) {
        await writeFile(join(TEST_DIR, 'liveview-frame1.jpg'), frame);
        console.log('  Saved first frame to test-shots/liveview-frame1.jpg');
      }

      if (frameCount >= 5) break;
    }

    await camera.stopLiveView();
    console.log('[Test 3] Live view stopped');

    // Test 4: Capture
    console.log('\n[Test 4] Testing capture...');
    const capturePath = join(TEST_DIR, `capture-${Date.now()}.jpg`);
    const savedPath = await camera.capture(capturePath);
    console.log(`[Test 4] Captured: ${savedPath}`);

    // Verify file exists and has content
    const { stat } = await import('fs/promises');
    const stats = await stat(savedPath);
    console.log(`[Test 4] File size: ${stats.size} bytes`);

    // Test 5: Reconnect (simulate unplug/replug for mock)
    if (DRIVER_TYPE === 'mock') {
      console.log('\n[Test 5] Testing reconnect...');
      await camera.disconnect();
      console.log('  Disconnected');
      await new Promise(r => setTimeout(r, 500));
      const reconnectStatus = await camera.connect();
      console.log(`  Reconnected: ${reconnectStatus}`);
    }

    console.log('\n✅ All tests passed!');
    console.log(`Test files saved to: ${TEST_DIR}`);

  } catch (err) {
    console.error('\n❌ Test failed:', err.message);
    process.exitCode = 1;
  } finally {
    try {
      await camera.disconnect();
    } catch {
      // Ignore
    }
  }
}

main();
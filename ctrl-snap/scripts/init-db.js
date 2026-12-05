/**
 * Database Initialization Script — Run with: npm run db:init
 * Creates the SQLite database and runs migrations.
 */

import { createDB } from '../server/db/schema.js';
import { join } from 'path';

async function main() {
  const dataDir = join(process.cwd(), 'data');

  console.log('[Init] Initializing database...');
  console.log(`[Init] Data directory: ${dataDir}`);

  try {
    const db = await createDB(dataDir);

    // Verify tables exist
    const tables = db.db.prepare(`
      SELECT name FROM sqlite_master WHERE type='table' ORDER BY name
    `).all();

    console.log('\n[Init] Tables created:');
    tables.forEach(t => console.log(`  - ${t.name}`));

    // Insert default settings if not exist
    const defaultSettings = [
      { key: 'camera_driver', value: 'mock' },
      { key: 'camera_digicam_path', value: 'C:\\Program Files (x86)\\digiCamControl' },
      { key: 'printer_name', value: '' },
      { key: 'mute_sound', value: 'false' },
      { key: 'retake_limit', value: '2' },
      { key: 'countdown_seconds', value: '3' },
      { key: 'idle_timeout_seconds', value: '60' },
      { key: 'welcome_text', value: 'Welcome to Ctrl + Snap!' },
      { key: 'gallery_domain', value: '' },
      { key: 'consent_notice', value: '' },
      { key: 'duplicate_on_sheet', value: 'false' }
    ];

    for (const setting of defaultSettings) {
      const existing = db.getSetting(setting.key);
      if (!existing) {
        db.setSetting(setting.key, setting.value);
        console.log(`[Init] Set default: ${setting.key} = ${setting.value}`);
      }
    }

    // Create a sample event for testing
    const existingEvents = db.getEvents();
    if (existingEvents.length === 0) {
      const sampleEvent = {
        id: 'sample-event-001',
        name: 'Ctrl + Snap Demo Event',
        date: new Date().toISOString().split('T')[0],
        venue: 'Demo Venue',
        mode: 'per_session',
        sessionPrice: 15000, // centavos
        copyPrice: 3000,
        retakeLimit: 2,
        welcomeText: 'Welcome to Ctrl + Snap!'
      };
      db.createEvent(sampleEvent);
      console.log('\n[Init] Created sample event: Ctrl + Snap Demo Event');

      // Enable all layouts for sample event
      db.setEventLayouts('sample-event-001', [
        { layoutId: 'strip-4', isDefault: true, overlayPath: null },
        { layoutId: 'strip-3', isDefault: false, overlayPath: null },
        { layoutId: 'single', isDefault: false, overlayPath: null },
        { layoutId: 'grid-4', isDefault: false, overlayPath: null },
        { layoutId: 'card-3-1', isDefault: false, overlayPath: null }
      ]);
      console.log('[Init] Enabled all layouts for sample event');
    }

    db.close();
    console.log('\n✅ Database initialized successfully!');

  } catch (err) {
    console.error('\n❌ Initialization failed:', err);
    process.exitCode = 1;
  }
}

main();
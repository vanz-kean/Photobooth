/**
 * SQLite Database Schema & Queries
 * Single file, no server, easy backup (NFR-MNT-03)
 */

import Database from 'better-sqlite3';
import { join } from 'path';
import { mkdir } from 'fs/promises';

export const SCHEMA = `
-- Events
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  date TEXT NOT NULL,
  venue TEXT,
  mode TEXT NOT NULL CHECK (mode IN ('per_session', 'package')),
  session_price INTEGER NOT NULL DEFAULT 150,
  copy_price INTEGER NOT NULL DEFAULT 30,
  retake_limit INTEGER NOT NULL DEFAULT 2,
  colors TEXT, -- JSON: { primary, secondary, accent }
  welcome_text TEXT,
  logo_path TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Layouts enabled for each event
CREATE TABLE IF NOT EXISTS event_layouts (
  event_id TEXT NOT NULL,
  layout_id TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  overlay_path TEXT,
  PRIMARY KEY (event_id, layout_id),
  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
);

-- Sessions (guest photo sessions)
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  gallery_code TEXT NOT NULL UNIQUE,
  layout_id TEXT NOT NULL,
  state TEXT NOT NULL,
  started_at TEXT,
  ended_at TEXT,
  voided_reason TEXT,
  strip_path TEXT,
  print_copies INTEGER NOT NULL DEFAULT 1,
  extra_copies INTEGER NOT NULL DEFAULT 0,
  retakes_used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (event_id) REFERENCES events(id)
);

-- Shots (individual photos in a session)
CREATE TABLE IF NOT EXISTS shots (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  shot_no INTEGER NOT NULL,
  file_path TEXT NOT NULL,
  kept INTEGER NOT NULL DEFAULT 0,
  taken_at TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

-- Payments (every payment entry)
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('session', 'extra_copies', 'package')),
  method TEXT NOT NULL CHECK (method IN ('cash', 'gcash')),
  amount INTEGER NOT NULL, -- in centavos (₱150 = 15000)
  copies INTEGER NOT NULL DEFAULT 1,
  note TEXT,
  gcash_ref TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  voided INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

-- Payment history (corrections)
CREATE TABLE IF NOT EXISTS payment_history (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL,
  field TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  changed_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE
);

-- Print jobs
CREATE TABLE IF NOT EXISTS prints (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  copies INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL CHECK (state IN ('queued', 'printing', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  queued_at TEXT NOT NULL DEFAULT (datetime('now')),
  printed_at TEXT,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

-- Upload tracking
CREATE TABLE IF NOT EXISTS uploads (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('waiting', 'uploading', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  done_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

-- App settings
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Printers (for tracking paper/ink)
CREATE TABLE IF NOT EXISTS printer_usage (
  id TEXT PRIMARY KEY,
  printer_name TEXT NOT NULL,
  prints_count INTEGER NOT NULL DEFAULT 0,
  paper_refill_at TEXT,
  ink_refill_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_sessions_event ON sessions(event_id);
CREATE INDEX IF NOT EXISTS idx_sessions_state ON sessions(state);
CREATE INDEX IF NOT EXISTS idx_shots_session ON shots(session_id);
CREATE INDEX IF NOT EXISTS idx_payments_session ON payments(session_id);
CREATE INDEX IF NOT EXISTS idx_prints_session ON prints(session_id);
CREATE INDEX IF NOT EXISTS idx_uploads_session ON uploads(session_id);
`;

/**
 * Database wrapper with helper methods.
 */
export class BoothDB {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.db = null;
  }

  async init() {
    // Ensure data directory exists
    const { dirname } = await import('path');
    await mkdir(dirname(this.dbPath), { recursive: true });

    this.db = new Database(this.dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');

    // Run schema
    this.db.exec(SCHEMA);

    // Run migrations
    await this._runMigrations();

    return this;
  }

  async _runMigrations() {
    // Migration tracking
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS migrations (
        id TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);

    const migrations = [
      // Add gcash_ref column to payments (if not exists)
      {
        id: 'add_gcash_ref',
        sql: `ALTER TABLE payments ADD COLUMN gcash_ref TEXT`
      }
    ];

    for (const m of migrations) {
      const exists = this.db.prepare('SELECT 1 FROM migrations WHERE id = ?').get(m.id);
      if (!exists) {
        try {
          this.db.exec(m.sql);
          this.db.prepare('INSERT INTO migrations (id) VALUES (?)').run(m.id);
          console.log(`[DB] Applied migration: ${m.id}`);
        } catch (e) {
          // Column might already exist
          if (!e.message.includes('duplicate column')) {
            console.warn(`[DB] Migration ${m.id} failed:`, e.message);
          }
        }
      }
    }
  }

  // ---- Events ----

  createEvent(event) {
    const stmt = this.db.prepare(`
      INSERT INTO events (id, name, date, venue, mode, session_price, copy_price, retake_limit, colors, welcome_text, logo_path)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      event.id,
      event.name,
      event.date,
      event.venue || null,
      event.mode,
      event.sessionPrice ?? 15000, // centavos
      event.copyPrice ?? 3000,
      event.retakeLimit ?? 2,
      event.colors ? JSON.stringify(event.colors) : null,
      event.welcomeText || null,
      event.logoPath || null
    );
    return this.getEvent(event.id);
  }

  getEvent(id) {
    const row = this.db.prepare('SELECT * FROM events WHERE id = ?').get(id);
    if (!row) return null;
    return this._mapEvent(row);
  }

  getEvents() {
    const rows = this.db.prepare('SELECT * FROM events ORDER BY date DESC').all();
    return rows.map(r => this._mapEvent(r));
  }

  updateEvent(id, updates) {
    const fields = [];
    const values = [];
    const allowed = ['name', 'date', 'venue', 'mode', 'session_price', 'copy_price', 'retake_limit', 'colors', 'welcome_text', 'logo_path'];

    for (const key of allowed) {
      if (updates[key] !== undefined) {
        fields.push(`${key} = ?`);
        values.push(key === 'colors' ? JSON.stringify(updates[key]) : updates[key]);
      }
    }

    if (fields.length === 0) return this.getEvent(id);

    values.push(id);
    this.db.prepare(`UPDATE events SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    return this.getEvent(id);
  }

  deleteEvent(id) {
    // Cascade deletes sessions, shots, payments, prints, uploads
    this.db.prepare('DELETE FROM events WHERE id = ?').run(id);
  }

  setEventLayouts(eventId, layouts) {
    // layouts: [{ layoutId, isDefault, overlayPath }]
    const del = this.db.prepare('DELETE FROM event_layouts WHERE event_id = ?');
    const ins = this.db.prepare('INSERT INTO event_layouts (event_id, layout_id, is_default, overlay_path) VALUES (?, ?, ?, ?)');

    const tx = this.db.transaction((layouts) => {
      del.run(eventId);
      for (const l of layouts) {
        ins.run(eventId, l.layoutId, l.isDefault ? 1 : 0, l.overlayPath || null);
      }
    });
    tx(layouts);
  }

  getEventLayouts(eventId) {
    return this.db.prepare('SELECT * FROM event_layouts WHERE event_id = ?').all(eventId);
  }

  _mapEvent(row) {
    return {
      id: row.id,
      name: row.name,
      date: row.date,
      venue: row.venue,
      mode: row.mode,
      sessionPrice: row.session_price,
      copyPrice: row.copy_price,
      retakeLimit: row.retake_limit,
      colors: row.colors ? JSON.parse(row.colors) : null,
      welcomeText: row.welcome_text,
      logoPath: row.logo_path,
      createdAt: row.created_at
    };
  }

  // ---- Sessions ----

  saveSession(session) {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO sessions
      (id, event_id, gallery_code, layout_id, state, started_at, ended_at, voided_reason,
       strip_path, print_copies, extra_copies, retakes_used, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      session.id,
      session.eventId,
      session.galleryCode,
      session.layoutId,
      session.state,
      session.createdAt,
      session.endedAt,
      session.voidedReason,
      session.stripPath,
      session.printCopies,
      session.extraCopies,
      session.retakesUsed,
      session.createdAt,
      session.updatedAt
    );
  }

  getSession(id) {
    const row = this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
    if (!row) return null;
    return this._mapSession(row);
  }

  getSessionsByEvent(eventId) {
    const rows = this.db.prepare('SELECT * FROM sessions WHERE event_id = ? ORDER BY created_at DESC').all(eventId);
    return rows.map(r => this._mapSession(r));
  }

  getInterruptedSessions() {
    const rows = this.db.prepare(`
      SELECT * FROM sessions
      WHERE state NOT IN ('done', 'idle')
      ORDER BY created_at DESC
    `).all();
    return rows.map(r => this._mapSession(r));
  }

  _mapSession(row) {
    return {
      id: row.id,
      eventId: row.event_id,
      galleryCode: row.gallery_code,
      layoutId: row.layout_id,
      state: row.state,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      voidedReason: row.voided_reason,
      stripPath: row.strip_path,
      printCopies: row.print_copies,
      extraCopies: row.extra_copies,
      retakesUsed: row.retakes_used,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  // ---- Shots ----

  saveShot(shot) {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO shots (id, session_id, shot_no, file_path, kept, taken_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    stmt.run(shot.id, shot.sessionId, shot.shotNo, shot.filePath, shot.kept ? 1 : 0, shot.takenAt);
  }

  getShots(sessionId) {
    return this.db.prepare('SELECT * FROM shots WHERE session_id = ? ORDER BY shot_no, taken_at, rowid').all(sessionId);
  }

  // ---- Payments ----

  savePayment(payment) {
    const stmt = this.db.prepare(`
      INSERT INTO payments (id, session_id, type, method, amount, copies, note, gcash_ref)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      payment.id,
      payment.sessionId,
      payment.type,
      payment.method,
      payment.amount,
      payment.copies || 1,
      payment.note || null,
      payment.gcashRef || null
    );
    return this.getPayment(payment.id);
  }

  getPayment(id) {
    return this.db.prepare('SELECT * FROM payments WHERE id = ?').get(id);
  }

  getPaymentsBySession(sessionId) {
    return this.db.prepare('SELECT * FROM payments WHERE session_id = ? ORDER BY created_at').all(sessionId);
  }

  getPaymentsByEvent(eventId) {
    return this.db.prepare(`
      SELECT p.* FROM payments p
      JOIN sessions s ON p.session_id = s.id
      WHERE s.event_id = ? AND p.voided = 0
      ORDER BY p.created_at
    `).all(eventId);
  }

  updatePayment(paymentId, updates) {
    const fields = [];
    const values = [];
    const allowed = ['amount', 'method', 'type', 'note', 'gcash_ref'];

    for (const key of allowed) {
      if (updates[key] !== undefined) {
        fields.push(`${key} = ?`);
        values.push(updates[key]);
      }
    }

    if (fields.length === 0) return this.getPayment(paymentId);

    // Record history
    const old = this.getPayment(paymentId);
    for (const key of allowed) {
      if (updates[key] !== undefined && old[key] !== updates[key]) {
        this.db.prepare(`
          INSERT INTO payment_history (id, payment_id, field, old_value, new_value)
          VALUES (?, ?, ?, ?, ?)
        `).run(crypto.randomUUID(), paymentId, key, String(old[key]), String(updates[key]));
      }
    }

    values.push(paymentId);
    this.db.prepare(`UPDATE payments SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    return this.getPayment(paymentId);
  }

  voidPayment(paymentId) {
    this.db.prepare('UPDATE payments SET voided = 1 WHERE id = ?').run(paymentId);
  }

  // ---- Prints ----

  queuePrint(sessionId, copies) {
    const id = crypto.randomUUID();
    this.db.prepare(`
      INSERT INTO prints (id, session_id, copies, state)
      VALUES (?, ?, ?, 'queued')
    `).run(id, sessionId, copies);
    return id;
  }

  getPrint(id) {
    return this.db.prepare('SELECT * FROM prints WHERE id = ?').get(id);
  }

  getQueuedPrints() {
    return this.db.prepare("SELECT * FROM prints WHERE state = 'queued' ORDER BY queued_at").all();
  }

  updatePrintState(id, state, attempts = null) {
    const updates = ['state = ?'];
    const values = [state];
    if (attempts !== null) {
      updates.push('attempts = ?');
      values.push(attempts);
    }
    if (state === 'done') {
      updates.push('printed_at = datetime("now")');
    }
    values.push(id);
    this.db.prepare(`UPDATE prints SET ${updates.join(', ')} WHERE id = ?`).run(...values);
    return this.getPrint(id);
  }

  // ---- Uploads ----

  queueUpload(sessionId) {
    const id = crypto.randomUUID();
    this.db.prepare(`
      INSERT INTO uploads (id, session_id, state)
      VALUES (?, ?, 'waiting')
    `).run(id, sessionId);
    return id;
  }

  getPendingUploads() {
    return this.db.prepare("SELECT * FROM uploads WHERE state IN ('waiting', 'failed') ORDER BY created_at").all();
  }

  updateUploadState(id, state, error = null) {
    const updates = ['state = ?'];
    const values = [state];
    if (error) {
      updates.push('last_error = ?');
      values.push(error);
      updates.push('attempts = attempts + 1');
    }
    if (state === 'done') {
      updates.push('done_at = datetime("now")');
    }
    values.push(id);
    this.db.prepare(`UPDATE uploads SET ${updates.join(', ')} WHERE id = ?`).run(...values);
  }

  // ---- Settings ----

  getSetting(key) {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row?.value;
  }

  setSetting(key, value) {
    this.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value);
  }

  // ---- Sales/Analytics ----

  getEventSales(eventId) {
    const payments = this.getPaymentsByEvent(eventId);
    const sessions = this.getSessionsByEvent(eventId).filter(s => s.state === 'done');

    const byMethod = { cash: 0, gcash: 0 };
    let totalRevenue = 0;
    let extraCopies = 0;

    for (const p of payments) {
      byMethod[p.method] = (byMethod[p.method] || 0) + p.amount;
      totalRevenue += p.amount;
      if (p.type === 'extra_copies') extraCopies += p.copies;
    }

    return {
      eventId,
      sessions: sessions.length,
      extraCopies,
      revenue: totalRevenue,
      byMethod,
      avgCopiesPerSession: sessions.length ? (sessions.reduce((a, s) => a + s.printCopies, 0) / sessions.length) : 0
    };
  }

  // ---- Printer Usage ----

  incrementPrintCount(printerName) {
    const row = this.db.prepare('SELECT * FROM printer_usage WHERE printer_name = ? ORDER BY created_at DESC LIMIT 1').get(printerName);
    if (row) {
      this.db.prepare('UPDATE printer_usage SET prints_count = prints_count + 1 WHERE id = ?').run(row.id);
    } else {
      this.db.prepare('INSERT INTO printer_usage (id, printer_name, prints_count) VALUES (?, ?, 1)').run(crypto.randomUUID(), printerName);
    }
  }

  getPrinterUsage(printerName) {
    return this.db.prepare('SELECT * FROM printer_usage WHERE printer_name = ? ORDER BY created_at DESC LIMIT 1').get(printerName);
  }

  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}

/**
 * Factory to create and initialize the database.
 */
export async function createDB(dataDir = 'data') {
  const { join } = await import('path');
  const dbPath = join(dataDir, 'booth.db');
  const db = new BoothDB(dbPath);
  await db.init();
  return db;
}
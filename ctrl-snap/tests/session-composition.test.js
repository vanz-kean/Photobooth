import assert from 'node:assert/strict';
import test from 'node:test';
import { Session, SessionManager, SessionState } from '../server/session/session.js';

function createManager(composeSession) {
  const savedShots = [];
  const db = {
    saveShot: shot => savedShots.push({ ...shot }),
    saveSession: () => {}
  };
  const manager = new SessionManager(db, {
    composeSession,
    layoutShotCounts: { single: 1 }
  });
  const session = new Session({
    id: 'session-1',
    eventId: 'event-1',
    layoutId: 'single',
    state: SessionState.REVIEW_SHOT,
    shots: [{
      id: 'shot-1',
      sessionId: 'session-1',
      shotNo: 1,
      filePath: 'original.jpg',
      kept: false,
      takenAt: new Date().toISOString()
    }]
  });
  session.shotsNeeded = 1;
  manager.currentSession = session;
  return { manager, session, savedShots };
}

test('composes the strip before entering the strip review state', async () => {
  const { manager, session, savedShots } = createManager(async currentSession => {
    assert.equal(currentSession.shots[0].kept, true);
    return 'strip.jpg';
  });

  await manager.keep();
  manager._clearIdleTimer();

  assert.equal(session.stripPath, 'strip.jpg');
  assert.equal(session.state, SessionState.REVIEW_STRIP);
  assert.equal(savedShots[0].kept, true);
});

test('keeps the captured shot reviewable when composition fails', async () => {
  const { manager, session } = createManager(async () => {
    throw new Error('Bad overlay');
  });

  await assert.rejects(manager.keep(), /Bad overlay/);
  assert.equal(session.state, SessionState.REVIEW_SHOT);
  assert.equal(session.shots[0].kept, false);
  assert.equal(session.currentShot, 1);
});

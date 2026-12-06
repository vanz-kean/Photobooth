import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createComposer, createGalleryUrl, getLayoutBounds } from '../server/compose/composer.js';

test('composes kept shots into layout slots and writes print and gallery images', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ctrl-snap-compose-'));
  try {
    const layoutsDir = join(root, 'layouts');
    const dataDir = join(root, 'data');
    const sessionDir = join(dataDir, 'events', 'event-1', 'sessions', 'session-1');
    await mkdir(layoutsDir, { recursive: true });
    await mkdir(sessionDir, { recursive: true });

    const layout = {
      id: 'test-layout',
      name: 'Test Layout',
      sheet: { widthIn: 0.4, heightIn: 0.4, dpi: 300 },
      slots: [
        { x: 5, y: 5, w: 30, h: 30 },
        { x: 40, y: 5, w: 30, h: 30 }
      ],
      footer: { x: 5, y: 85, w: 110, h: 30 },
      qr: { x: 65, y: 65, size: 48 }
    };
    await writeFile(join(layoutsDir, 'test-layout.json'), JSON.stringify(layout));
    const overlayPath = join(root, 'overlay.png');
    await sharp(Buffer.from(`
      <svg xmlns="http://www.w3.org/2000/svg" width="120" height="120">
        <rect x="8" y="8" width="5" height="5" fill="#00ff00"/>
      </svg>
    `)).png().toFile(overlayPath);

    const colors = [
      { r: 255, g: 0, b: 0 },
      { r: 0, g: 0, b: 255 },
      { r: 0, g: 255, b: 0 }
    ];
    const shots = [];
    for (let index = 0; index < colors.length; index++) {
      const filePath = join(sessionDir, `shot-${index + 1}.jpg`);
      await sharp({ create: { width: 10, height: 10, channels: 3, background: colors[index] } })
        .jpeg()
        .toFile(filePath);
      shots.push({ shotNo: index + 1, filePath, kept: index !== 2 });
    }

    let selectedOverlayPath = overlayPath;
    const db = {
      getEvent: () => ({ name: 'Demo Night', colors: { accent: '#e85d8f' } }),
      getEventLayouts: () => [{ layout_id: 'test-layout', overlay_path: selectedOverlayPath }]
    };
    const compose = createComposer({
      db,
      layoutsDir,
      dataDir,
      galleryBaseUrl: 'https://gallery.example.test'
    });
    const session = {
      id: 'session-1',
      eventId: 'event-1',
      layoutId: 'test-layout',
      galleryCode: 'ABCD1234',
      shots
    };
    const stripPath = await compose(session);

    const metadata = await sharp(stripPath).metadata();
    assert.equal(metadata.width, 120);
    assert.equal(metadata.height, 120);
    assert.equal(metadata.density, 300);

    const redPixel = await sharp(stripPath).extract({ left: 6, top: 6, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
    const overlayPixel = await sharp(stripPath).extract({ left: 10, top: 10, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
    const bluePixel = await sharp(stripPath).extract({ left: 45, top: 10, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
    assert.ok(redPixel[0] > redPixel[2]);
    assert.ok(overlayPixel[1] > overlayPixel[0]);
    assert.ok(bluePixel[2] > bluePixel[0]);
    assert.ok((await sharp(join(sessionDir, 'strip-web.jpg')).metadata()).width <= 1200);

    selectedOverlayPath = join(root, 'wrong-size.png');
    await sharp({ create: { width: 119, height: 120, channels: 4, background: '#00ff0080' } })
      .png()
      .toFile(selectedOverlayPath);
    await assert.rejects(compose(session), /must be a 120 × 120px PNG/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects sessions without the layout required number of kept photos', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ctrl-snap-compose-'));
  try {
    const layoutsDir = join(root, 'layouts');
    await mkdir(layoutsDir, { recursive: true });
    await writeFile(join(layoutsDir, 'one-shot.json'), JSON.stringify({
      id: 'one-shot',
      name: 'One Shot',
      sheet: { widthIn: 1, heightIn: 1, dpi: 10 },
      slots: [{ x: 0, y: 0, w: 10, h: 10 }]
    }));

    const compose = createComposer({
      db: { getEvent: () => ({ name: 'Event' }), getEventLayouts: () => [] },
      layoutsDir,
      dataDir: join(root, 'data'),
      galleryBaseUrl: 'http://localhost:3000'
    });
    await assert.rejects(
      compose({ id: 'session', eventId: 'event', layoutId: 'one-shot', galleryCode: 'CODE', shots: [] }),
      /needs 1 kept photos; found 0/
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('composes every shipped layout at its declared canvas dimensions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ctrl-snap-layouts-'));
  try {
    const layoutsDir = fileURLToPath(new URL('../layouts/', import.meta.url));
    const files = (await readdir(layoutsDir)).filter(file => file.endsWith('.json'));
    const photoPath = join(root, 'sample.jpg');
    await sharp({ create: { width: 640, height: 480, channels: 3, background: '#3977c4' } })
      .jpeg()
      .toFile(photoPath);

    const compose = createComposer({
      db: {
        getEvent: () => ({ name: 'Template Test', colors: { accent: '#e85d8f' } }),
        getEventLayouts: () => []
      },
      layoutsDir,
      dataDir: join(root, 'data'),
      galleryBaseUrl: 'https://gallery.example.test'
    });

    for (const [index, file] of files.entries()) {
      const layout = JSON.parse(await readFile(new URL(`../layouts/${file}`, import.meta.url), 'utf8'));
      const photoCount = layout.slots.filter(slot => slot.type !== 'card').length;
      const stripPath = await compose({
        id: `session-${index}`,
        eventId: 'event-1',
        layoutId: layout.id,
        galleryCode: `CODE${index}`,
        shots: Array.from({ length: photoCount }, (_, shotIndex) => ({
          shotNo: shotIndex + 1,
          filePath: photoPath,
          kept: true
        }))
      });

      const metadata = await sharp(stripPath).metadata();
      assert.equal(metadata.width, getLayoutBounds(layout).width, layout.id);
      assert.equal(metadata.height, getLayoutBounds(layout).height, layout.id);
      assert.equal(metadata.density, layout.sheet.dpi, layout.id);
    }

    assert.ok(files.length >= 4);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('builds a gallery URL from the configured base URL', () => {
  assert.equal(createGalleryUrl('https://gallery.example.test/', 'ABCD 1234'), 'https://gallery.example.test/g/ABCD%201234');
  assert.throws(() => createGalleryUrl('file:///gallery', 'ABCD1234'), /HTTP or HTTPS/);
});

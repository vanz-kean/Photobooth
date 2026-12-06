import { mkdir, readFile } from 'fs/promises';
import { basename, join, relative, resolve, sep } from 'path';
import sharp from 'sharp';
import QRCode from 'qrcode';

const DEFAULT_ACCENT = '#e85d8f';

export function createComposer({ db, layoutsDir, dataDir, galleryBaseUrl }) {
  return async function composeSession(session) {
    if (!session?.id || !session.eventId || !session.layoutId || !session.galleryCode) {
      throw new Error('Session is missing data required to compose its photo strip');
    }

    const layout = await loadLayout(layoutsDir, session.layoutId);
    const { width, height } = getLayoutBounds(layout);
    const photoSlots = layout.slots.filter(slot => slot.type !== 'card');
    const keptShots = (session.shots || [])
      .filter(shot => shot.kept)
      .sort((a, b) => a.shotNo - b.shotNo);

    if (
      keptShots.length > photoSlots.length ||
      (session.state !== 'abandoned' && keptShots.length !== photoSlots.length)
    ) {
      throw new Error(`Layout "${layout.name}" needs ${photoSlots.length} kept photos; found ${keptShots.length}`);
    }

    const event = db.getEvent(session.eventId);
    if (!event) throw new Error('Event not found while composing photo strip');

    const outputDir = resolve(dataDir, 'events', session.eventId, 'sessions', session.id);
    assertWithinDirectory(resolve(dataDir, 'events'), outputDir);
    await mkdir(outputDir, { recursive: true });

    const composites = [];
    let photoIndex = 0;
    for (const slot of layout.slots) {
      if (slot.type === 'card') {
        composites.push({
          input: createCardSvg(slot, event, getAccent(event)),
          left: slot.x,
          top: slot.y
        });
        continue;
      }

      const shot = keptShots[photoIndex++];
      if (!shot) {
        composites.push({
          input: createEmptySlotSvg(slot, getAccent(event)),
          left: slot.x,
          top: slot.y
        });
        continue;
      }

      composites.push({
        input: await sharp(shot.filePath)
          .rotate()
          .resize(slot.w, slot.h, { fit: 'cover', position: 'centre' })
          .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
          .toBuffer(),
        left: slot.x,
        top: slot.y
      });
    }

    const overlayPath = db.getEventLayouts(session.eventId)
      .find(item => item.layout_id === session.layoutId)?.overlay_path;
    if (overlayPath) {
      const resolvedOverlay = resolve(overlayPath);
      const metadata = await sharp(resolvedOverlay).metadata();
      if (metadata.format !== 'png' || metadata.width !== width || metadata.height !== height) {
        throw new Error(`Overlay for "${layout.name}" must be a ${width} × ${height}px PNG`);
      }
      composites.push({ input: resolvedOverlay, left: 0, top: 0 });
    }

    if (layout.footer) {
      composites.push({
        input: createFooterSvg(layout.footer, event, getAccent(event)),
        left: layout.footer.x,
        top: layout.footer.y
      });

      if (event.logoPath) {
        const logoPath = resolve(event.logoPath);
        const logoSize = Math.floor(layout.footer.h * 0.7);
        composites.push({
          input: await sharp(logoPath)
            .resize(logoSize, logoSize, { fit: 'inside' })
            .png()
            .toBuffer(),
          left: layout.footer.x + Math.floor(layout.footer.h * 0.15),
          top: layout.footer.y + Math.floor((layout.footer.h - logoSize) / 2)
        });
      }
    }

    const qr = layout.qr || createDefaultQr(layout.footer);
    if (qr) {
      const galleryUrl = createGalleryUrl(galleryBaseUrl, session.galleryCode);
      composites.push({
        input: await QRCode.toBuffer(galleryUrl, {
          type: 'png',
          width: qr.size,
          margin: 0,
          errorCorrectionLevel: 'H'
        }),
        left: qr.x,
        top: qr.y
      });
    }

    const stripPath = join(outputDir, 'strip.jpg');
    const image = sharp({
      create: {
        width,
        height,
        channels: 3,
        background: '#ffffff'
      }
    }).composite(composites);

    await image.clone()
      .jpeg({ quality: 94, chromaSubsampling: '4:4:4' })
      .withMetadata({ density: layout.sheet.dpi })
      .toFile(stripPath);

    await sharp(stripPath)
      .resize({ width: 1200, withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toFile(join(outputDir, 'strip-web.jpg'));

    return stripPath;
  };
}

export function createGalleryUrl(baseUrl, galleryCode) {
  let base;
  try {
    base = new URL(baseUrl);
  } catch {
    throw new Error('Gallery base URL must be a valid absolute URL');
  }
  if (!['http:', 'https:'].includes(base.protocol)) {
    throw new Error('Gallery base URL must use HTTP or HTTPS');
  }
  base.pathname = `${base.pathname.replace(/\/+$/, '')}/g/${encodeURIComponent(galleryCode)}`;
  base.search = '';
  base.hash = '';
  return base.href;
}

export function getLayoutBounds(layout) {
  if (!layout.sheet?.widthIn || !layout.sheet?.heightIn || !layout.sheet?.dpi) {
    throw new Error(`Layout "${layout.name}" is missing sheet dimensions or DPI`);
  }
  if (!Array.isArray(layout.slots) || layout.slots.length === 0) {
    throw new Error(`Layout "${layout.name}" has no photo slots`);
  }

  const positionedElements = [...layout.slots, layout.footer].filter(Boolean);
  const insetX = Math.max(0, Math.min(...positionedElements.map(item => item.x)));
  const insetY = Math.max(0, Math.min(...positionedElements.map(item => item.y)));
  const contentWidth = Math.max(...positionedElements.map(item => item.x + item.w));
  const contentHeight = Math.max(...positionedElements.map(item => item.y + item.h));
  const width = Math.ceil(Math.max(layout.sheet.widthIn * layout.sheet.dpi, contentWidth + insetX));
  const height = Math.ceil(Math.max(layout.sheet.heightIn * layout.sheet.dpi, contentHeight + insetY));

  for (const item of [...positionedElements, layout.qr].filter(Boolean)) {
    const itemWidth = item.size ?? item.w;
    const itemHeight = item.size ?? item.h;
    if (
      !Number.isFinite(item.x) || !Number.isFinite(item.y) ||
      !Number.isFinite(itemWidth) || !Number.isFinite(itemHeight) ||
      item.x < 0 || item.y < 0 || itemWidth <= 0 || itemHeight <= 0 ||
      item.x + itemWidth > width || item.y + itemHeight > height
    ) {
      throw new Error(`Layout "${layout.name}" contains an element outside its image bounds`);
    }
  }

  return { width, height };
}

async function loadLayout(layoutsDir, layoutId) {
  if (basename(layoutId) !== layoutId || !/^[\w-]+$/.test(layoutId)) {
    throw new Error('Invalid layout ID');
  }
  const layoutPath = resolve(layoutsDir, `${layoutId}.json`);
  assertWithinDirectory(layoutsDir, layoutPath);

  let layout;
  try {
    layout = JSON.parse(await readFile(layoutPath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`Layout "${layoutId}" was not found`);
    throw new Error(`Could not read layout "${layoutId}": ${error.message}`);
  }
  if (layout.id !== layoutId) throw new Error(`Layout file ID does not match "${layoutId}"`);
  return layout;
}

function assertWithinDirectory(parent, target) {
  const path = relative(resolve(parent), target);
  if (!path || path === '..' || path.startsWith(`..${sep}`)) {
    if (path === '') return;
    throw new Error('Resolved path is outside the configured data directory');
  }
}

function getAccent(event) {
  const color = event.colors?.accent || event.colors?.primary || DEFAULT_ACCENT;
  return /^#[\da-f]{6}$/i.test(color) ? color : DEFAULT_ACCENT;
}

function escapeXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function createFooterSvg(footer, event, accent) {
  const brandSize = Math.max(18, Math.floor(footer.h * 0.3));
  const eventSize = Math.max(14, Math.floor(footer.h * 0.2));
  const eventName = escapeXml(event.name);
  return Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="${footer.w}" height="${footer.h}">
      <rect width="100%" height="100%" fill="${accent}"/>
      <text x="50%" y="43%" text-anchor="middle" dominant-baseline="middle"
            fill="#ffffff" font-family="Arial,sans-serif" font-size="${brandSize}" font-weight="700">
        CTRL + SNAP
      </text>
      <text x="50%" y="77%" text-anchor="middle" dominant-baseline="middle"
            fill="#ffffff" font-family="Arial,sans-serif" font-size="${eventSize}">
        ${eventName}
      </text>
    </svg>
  `);
}

function createCardSvg(slot, event, accent) {
  const title = escapeXml(event.name);
  return Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="${slot.w}" height="${slot.h}">
      <rect width="100%" height="100%" fill="#fff4f7"/>
      <rect x="3%" y="3%" width="94%" height="94%" rx="${Math.round(slot.w * 0.04)}"
            fill="none" stroke="${accent}" stroke-width="${Math.max(8, Math.round(slot.w * 0.015))}"/>
      <text x="50%" y="44%" text-anchor="middle" dominant-baseline="middle"
            fill="${accent}" font-family="Arial,sans-serif" font-size="${Math.max(28, Math.round(slot.h * 0.1))}"
            font-weight="700">A LITTLE MOMENT</text>
      <text x="50%" y="60%" text-anchor="middle" dominant-baseline="middle"
            fill="#202033" font-family="Arial,sans-serif" font-size="${Math.max(18, Math.round(slot.h * 0.05))}">
        ${title}
      </text>
    </svg>
  `);
}

function createEmptySlotSvg(slot, accent) {
  return Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="${slot.w}" height="${slot.h}">
      <rect width="100%" height="100%" fill="#f3f1f3"/>
      <rect x="3%" y="3%" width="94%" height="94%" rx="${Math.round(slot.w * 0.04)}"
            fill="none" stroke="${accent}" stroke-width="${Math.max(4, Math.round(slot.w * 0.01))}"/>
      <text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle"
            fill="#55515a" font-family="Arial,sans-serif" font-size="${Math.max(20, Math.round(slot.h * 0.08))}">
        PHOTO NOT TAKEN
      </text>
    </svg>
  `);
}

function createDefaultQr(footer) {
  if (!footer) return null;
  const size = Math.floor(Math.min(footer.h * 0.8, footer.w * 0.12));
  return {
    x: footer.x + footer.w - size - Math.floor(footer.h * 0.1),
    y: footer.y + Math.floor((footer.h - size) / 2),
    size
  };
}

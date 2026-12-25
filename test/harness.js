// Playwright fixtures that load the real extension into Chromium and drive captures.
import { createReadStream } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test as base } from '@playwright/test';

const EXTENSION_DIR = fileURLToPath(new URL('../extension', import.meta.url));
const FIXTURES_DIR = fileURLToPath(new URL('./fixtures', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript' };
export const WINDOW = { width: 1200, height: 900 };

// A toolbar click grants activeTab, which tests cannot do. The test copy of the
// extension gets a host permission instead, so the capture flow is otherwise identical.
async function testCopyOfExtension() {
  const dir = await mkdtemp(join(tmpdir(), 'fullstitch-'));
  await cp(EXTENSION_DIR, dir, { recursive: true });
  const manifestPath = join(dir, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.host_permissions = ['<all_urls>'];
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  return dir;
}

// Starts Chromium with a test copy of the extension loaded. `close` also removes the copy.
export async function launchWithExtension({ scaleFactor = 1, headless = !process.env.HEADED } = {}) {
  const extensionDir = await testCopyOfExtension();
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless,
    viewport: null,
    acceptDownloads: true,
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      `--window-size=${WINDOW.width},${WINDOW.height}`,
      `--force-device-scale-factor=${scaleFactor}`,
    ],
  });
  const close = async () => {
    await context.close();
    await rm(extensionDir, { recursive: true, force: true });
  };
  return { context, close };
}

export const test = base.extend({
  scaleFactor: [1, { option: true }],

  fixtureServer: [
    async ({}, use) => {
      const server = createServer((req, res) => {
        const path = normalize(join(FIXTURES_DIR, new URL(req.url, 'http://x').pathname));
        if (!path.startsWith(FIXTURES_DIR)) {
          res.writeHead(403).end();
          return;
        }
        const stream = createReadStream(path);
        stream.on('error', () => res.writeHead(404).end());
        stream.on('open', () => {
          res.writeHead(200, { 'content-type': MIME[extname(path)] || 'application/octet-stream' });
          stream.pipe(res);
        });
      });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      await use(`http://127.0.0.1:${server.address().port}`);
      await new Promise((resolve) => server.close(resolve));
    },
    { scope: 'worker' },
  ],

  context: async ({ scaleFactor }, use) => {
    const { context, close } = await launchWithExtension({ scaleFactor });
    await use(context);
    await close();
  },

  serviceWorker: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(worker);
  },

  page: async ({ context }, use) => {
    await use(context.pages()[0] ?? (await context.newPage()));
  },

  // Captures the active tab and returns the viewer page that opens afterwards.
  capture: async ({ context, serviceWorker }, use) => {
    await use(async (page) => {
      await page.bringToFront();
      const before = new Set(context.pages());
      await serviceWorker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        await globalThis.fullstitch.captureTab(tab);
      });
      let viewer;
      await expect
        .poll(() => {
          viewer = context.pages().find((p) => !before.has(p) && p.url().includes('/pages/viewer.html'));
          return Boolean(viewer);
        })
        .toBe(true);
      await viewer.waitForLoadState();
      return viewer;
    });
  },
});

// Reads the stored capture behind a viewer page and samples pixels at CSS-pixel points.
export async function inspectCapture(viewer, points = []) {
  return viewer.evaluate(async (cssPoints) => {
    const { getCapture } = await import(chrome.runtime.getURL('lib/db.js'));
    const capture = await getCapture(new URLSearchParams(location.search).get('id'));
    const bitmaps = await Promise.all(capture.segments.map((blob) => createImageBitmap(blob)));
    const samples = [];
    for (const point of cssPoints) {
      const x = Math.round(point.x * capture.scale);
      let y = Math.round(point.y * capture.scale);
      let index = 0;
      while (index < bitmaps.length - 1 && y >= bitmaps[index].height) y -= bitmaps[index++].height;
      const canvas = new OffscreenCanvas(1, 1);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmaps[index], x, y, 1, 1, 0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      samples.push([r, g, b]);
    }
    return {
      width: capture.width,
      height: capture.height,
      scale: capture.scale,
      truncated: capture.truncated,
      segmentHeights: bitmaps.map((bitmap) => bitmap.height),
      samples,
    };
  }, points);
}

// Background colours of every .band element, with document-relative positions in CSS px.
export function readBands(page, scrollerSelector) {
  return page.evaluate((selector) => {
    const scroller = selector ? document.querySelector(selector) : null;
    const origin = scroller ? scroller.getBoundingClientRect() : { top: -scrollY, left: -scrollX };
    const offset = scroller ? scroller.scrollTop : 0;
    return [...document.querySelectorAll('.band')].map((band) => {
      const rect = band.getBoundingClientRect();
      const color = getComputedStyle(band).backgroundColor.match(/\d+/g).map(Number);
      return { top: rect.top - origin.top + offset, height: rect.height, color };
    });
  }, scrollerSelector);
}

export function expectColor(actual, expected, label) {
  const close = actual.every((value, i) => Math.abs(value - expected[i]) <= 3);
  expect(close, `${label}: expected rgb(${expected}) but found rgb(${actual})`).toBe(true);
}

export { expect };

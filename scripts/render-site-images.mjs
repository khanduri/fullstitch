// Captures scripts/site-demo/article.html with the real extension and writes the
// images used by the project website in docs/images.
// Usage: npm run site-images
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { launchWithExtension } from '../test/harness.js';

const DEMO_URL = 'http://demo.fullstitch.test/article.html';
const DEMO_FILE = fileURLToPath(new URL('./site-demo/article.html', import.meta.url));
const IMAGES_DIR = fileURLToPath(new URL('../docs/images/', import.meta.url));
const CAPTURE_WIDTH = 900;
const VIEWER_SIZE = { width: 1280, height: 800 };

// Resizes an image inside the browser and returns it as WebP bytes.
async function encodeWebp(page, base64, width) {
  const webp = await page.evaluate(
    async ({ data, targetWidth }) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes]));
      const height = Math.round((bitmap.height / bitmap.width) * targetWidth);
      const canvas = new OffscreenCanvas(targetWidth, height);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, targetWidth, height);
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 });
      const buffer = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (const byte of buffer) binary += String.fromCharCode(byte);
      return { data: btoa(binary), width: targetWidth, height };
    },
    { data: base64, targetWidth: width },
  );
  return { ...webp, bytes: Buffer.from(webp.data, 'base64') };
}

const { context, close } = await launchWithExtension({ scaleFactor: 2 });
try {
  const html = await readFile(DEMO_FILE, 'utf8');
  await context.route(DEMO_URL, (route) => route.fulfill({ contentType: 'text/html', body: html }));
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(DEMO_URL);
  const layout = await page.evaluate(() => ({
    viewport: document.documentElement.clientHeight,
    height: document.documentElement.scrollHeight,
  }));

  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const viewerOpened = context.waitForEvent('page');
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await globalThis.fullstitch.captureTab(tab);
  });
  const viewer = await viewerOpened;
  await viewer.waitForLoadState();

  const segments = await viewer.evaluate(async () => {
    const { getCapture } = await import(chrome.runtime.getURL('lib/db.js'));
    const capture = await getCapture(new URLSearchParams(location.search).get('id'));
    return Promise.all(
      capture.segments.map(
        (blob) =>
          new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.readAsDataURL(blob);
          }),
      ),
    );
  });
  if (segments.length !== 1) throw new Error(`Expected one segment, got ${segments.length}`);

  const capture = await encodeWebp(viewer, segments[0], CAPTURE_WIDTH);
  await writeFile(`${IMAGES_DIR}capture.webp`, capture.bytes);

  await viewer.setViewportSize(VIEWER_SIZE);
  const screenshot = (await viewer.screenshot()).toString('base64');
  const viewerImage = await encodeWebp(viewer, screenshot, VIEWER_SIZE.width * 2);
  await writeFile(`${IMAGES_DIR}viewer.webp`, viewerImage.bytes);

  const seams = [];
  for (let top = layout.viewport; top < layout.height; top += layout.viewport) {
    seams.push(Number(((top / layout.height) * 100).toFixed(2)));
  }
  console.log(`capture.webp ${capture.width}x${capture.height}, viewer.webp ${viewerImage.width}x${viewerImage.height}`);
  console.log(`Screen seams (% of page height): ${seams.join(', ')}`);
} finally {
  await close();
}

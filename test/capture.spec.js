import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { expect, expectColor, inspectCapture, readBands, test } from './harness.js';

const MAGENTA = [255, 0, 255];
const CYAN = [0, 255, 255];

const EDGE_INSET = 4;

// Three sample points per band: just inside its top edge, its centre and just inside
// its bottom edge, so a stitch that is off by a few pixels is caught. Points above
// `clearOf` (for example under a fixed header) are left out.
function bandPoints(bands, x, clearOf = 0) {
  return bands.flatMap((band) =>
    [band.top + EDGE_INSET, band.top + band.height / 2, band.top + band.height - EDGE_INSET]
      .filter((y) => y >= clearOf)
      .map((y) => ({ x, y, color: band.color })),
  );
}

function expectBands(result, points, label) {
  points.forEach((point, i) => expectColor(result.samples[i], point.color, `${label} at y=${point.y}`));
}

test('stitches a long page with every band in place', async ({ page, capture, fixtureServer, scaleFactor }) => {
  await page.goto(`${fixtureServer}/long.html`);
  const bands = await readBands(page);
  const layout = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    height: document.documentElement.scrollHeight,
    viewport: document.documentElement.clientHeight,
    sticky: document.querySelector('.sticky').offsetTop,
  }));

  const viewer = await capture(page);
  const tileTops = [];
  for (let top = layout.viewport; top < layout.height; top += layout.viewport) tileTops.push(top);
  const bandSamples = bandPoints(bands, layout.width / 2, 50);
  const points = [
    ...bandSamples,
    { x: 10, y: 25 },
    { x: 10, y: layout.sticky + 20 },
    ...tileTops.map((top) => ({ x: 10, y: top + 25 })),
  ];
  const result = await inspectCapture(viewer, points);

  expect(result.scale).toBe(scaleFactor);
  expect(result.width).toBe(layout.width * scaleFactor);
  expect(result.height).toBe(layout.height * scaleFactor);
  expectBands(result, bandSamples, 'long page');

  const [header, sticky, ...afterFirstTile] = result.samples.slice(bandSamples.length);
  expectColor(header, MAGENTA, 'fixed header on the first screen');
  expectColor(sticky, CYAN, 'sticky bar at its natural position');
  afterFirstTile.forEach((sample, i) => {
    expect(sample, `fixed header repeated on screen ${i + 2}`).not.toEqual(MAGENTA);
    expect(sample, `sticky bar repeated on screen ${i + 2}`).not.toEqual(CYAN);
  });

  const scroll = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
  expect(scroll, 'page scroll position is restored').toEqual({ x: 0, y: 0 });
  const headerVisible = await page.evaluate(() => getComputedStyle(document.querySelector('header')).visibility);
  expect(headerVisible, 'fixed header is visible again after capture').toBe('visible');
});

test('hides a fixed header that only appears after scrolling', async ({ page, capture, fixtureServer }) => {
  await page.goto(`${fixtureServer}/reveal-header.html`);
  const bands = await readBands(page);
  const layout = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    viewport: document.documentElement.clientHeight,
    height: document.documentElement.scrollHeight,
  }));
  const tileTops = [];
  for (let top = layout.viewport; top < layout.height; top += layout.viewport) tileTops.push(top);

  const viewer = await capture(page);
  const result = await inspectCapture(viewer, tileTops.map((top) => ({ x: 10, y: top + 20 })));

  result.samples.forEach((sample, i) => {
    expect(sample, `revealed header repeated on screen ${i + 2}`).not.toEqual(MAGENTA);
  });
  const points = bandPoints(bands, layout.width / 2);
  expectBands(await inspectCapture(viewer, points), points, 'reveal-header page');
});

test('captures the content of an inner scrolling container', async ({ page, capture, fixtureServer, scaleFactor }) => {
  await page.goto(`${fixtureServer}/inner-scroll.html`);
  const bands = await readBands(page, '#bands');
  const size = await page.evaluate(() => {
    const el = document.getElementById('bands');
    return { width: el.clientWidth, height: el.scrollHeight };
  });

  const points = bandPoints(bands, size.width / 2);

  const viewer = await capture(page);
  const result = await inspectCapture(viewer, points);

  expect(result.width).toBe(size.width * scaleFactor);
  expect(result.height).toBe(size.height * scaleFactor);
  expectBands(result, points, 'inner scroller');
});

test('captures pages that scroll horizontally', async ({ page, capture, fixtureServer, scaleFactor }) => {
  await page.goto(`${fixtureServer}/wide.html`);
  const viewer = await capture(page);
  const cells = [];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 10; col++) {
      const color = [col * 25, row * 50, 200 - col * 10];
      for (const [dx, dy] of [[150, 150], [EDGE_INSET, EDGE_INSET], [300 - EDGE_INSET, 300 - EDGE_INSET]]) {
        cells.push({ x: col * 300 + dx, y: row * 300 + dy, color });
      }
    }
  }
  const result = await inspectCapture(viewer, cells);

  expect(result.width).toBe(3000 * scaleFactor);
  expect(result.height).toBe(1500 * scaleFactor);
  cells.forEach((cell, i) => expectColor(result.samples[i], cell.color, `grid at ${cell.x},${cell.y}`));
});

test('splits very tall captures into parts that line up', async ({ page, capture, fixtureServer, scaleFactor }) => {
  await page.goto(`${fixtureServer}/very-long.html`);
  const bands = await readBands(page);
  const width = await page.evaluate(() => document.documentElement.clientWidth);

  const points = bandPoints(bands, width / 2);

  const viewer = await capture(page);
  const result = await inspectCapture(viewer, points);

  expect(result.height).toBe(20_000 * scaleFactor);
  expect(result.segmentHeights.length).toBeGreaterThan(1);
  expect(result.segmentHeights.reduce((sum, h) => sum + h, 0)).toBe(result.height);
  expectBands(result, points, 'very long page');
  await expect(viewer.locator('.capture img')).toHaveCount(result.segmentHeights.length);
});

test('keeps capturing when the page grows while scrolling', async ({ page, capture, fixtureServer }) => {
  await page.goto(`${fixtureServer}/growing.html`);
  const viewer = await capture(page);
  const bands = await readBands(page);
  expect(bands.length).toBe(24);
  const width = await page.evaluate(() => document.documentElement.clientWidth);
  const points = bandPoints(bands, width / 2);
  const result = await inspectCapture(viewer, points);
  expectBands(result, points, 'growing page');
});

test('exports a valid multi-format download set', async ({ page, capture, fixtureServer }, testInfo) => {
  await page.goto(`${fixtureServer}/long.html`);
  const viewer = await capture(page);

  const formats = { png: 'PNG', jpeg: 'JPEG', pdf: 'PDF' };
  const saved = {};
  for (const [action, label] of Object.entries(formats)) {
    const [download] = await Promise.all([
      viewer.waitForEvent('download'),
      viewer.getByRole('button', { name: new RegExp(label) }).first().click(),
    ]);
    const path = testInfo.outputPath(download.suggestedFilename());
    await download.saveAs(path);
    saved[action] = { path, name: download.suggestedFilename(), bytes: await readFile(path) };
  }

  expect(saved.png.name).toMatch(/^fullstitch-127\.0\.0\.1-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.png$/);
  expect(saved.png.bytes.subarray(1, 4).toString()).toBe('PNG');
  expect(saved.jpeg.name).toMatch(/\.jpg$/);
  expect([...saved.jpeg.bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  expect(saved.pdf.bytes.subarray(0, 5).toString()).toBe('%PDF-');

  let pdfinfo = null;
  try {
    pdfinfo = execFileSync('pdfinfo', [saved.pdf.path], { encoding: 'utf8' });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (pdfinfo) {
    expect(pdfinfo).toMatch(/Pages:\s+1\b/);
    expect(pdfinfo).toMatch(/Title:\s+Long page fixture/);
  }
});

test('captures pages back to back without hitting the screenshot rate limit', async ({ page, capture, fixtureServer }) => {
  for (const fixture of ['wide.html', 'inner-scroll.html', 'wide.html']) {
    await page.goto(`${fixtureServer}/${fixture}`);
    const viewer = await capture(page);
    expect(new URL(viewer.url()).searchParams.get('error'), `capture of ${fixture}`).toBeNull();
    await viewer.close();
  }
});

test('shows a clear message on pages Chrome does not allow', async ({ page, capture }) => {
  await page.goto('chrome://version');
  const viewer = await capture(page);
  await expect(viewer.getByRole('heading')).toHaveText('This page can’t be captured');
});

test('history lists captures and deletes them', async ({ page, capture, context, fixtureServer }) => {
  await page.goto(`${fixtureServer}/long.html`);
  const viewer = await capture(page);
  const history = await context.newPage();
  await history.goto(viewer.url().replace(/viewer\.html.*/, 'history.html'));
  await expect(history.locator('.card')).toHaveCount(1);
  await expect(history.locator('.card-title')).toHaveText('Long page fixture');

  history.once('dialog', (dialog) => dialog.accept());
  await history.locator('.card').hover();
  await history.locator('.card-delete').click();
  await expect(history.locator('.card')).toHaveCount(0);
  await expect(history.getByRole('heading', { name: 'No captures yet' })).toBeVisible();
});

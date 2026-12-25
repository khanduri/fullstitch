// Renders extension/icons/icon.svg into the PNG sizes Chrome uses.
// Usage: npm run icons
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ICONS_DIR = fileURLToPath(new URL('../extension/icons/', import.meta.url));
const SIZES = [16, 32, 48, 128];

const svg = await readFile(`${ICONS_DIR}icon.svg`, 'utf8');
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const size of SIZES) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
    );
    await page.screenshot({ path: `${ICONS_DIR}icon-${size}.png`, omitBackground: true });
    console.log(`icon-${size}.png`);
  }
} finally {
  await browser.close();
}

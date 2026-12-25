import { addCapture } from './lib/db.js';
import { createStitcher } from './lib/stitcher.js';

// Chrome allows two captureVisibleTab calls per second per extension, across all captures.
const CAPTURE_INTERVAL_MS = 550;
const CAPTURE_QUOTA_RETRIES = 3;
const MAX_PAGE_HEIGHT = 80_000;
const MAX_IMAGE_WIDTH = 16_384;
const THUMBNAIL_WIDTH = 480;

const busyTabs = new Set();
let lastCaptureAt = 0;

class CaptureError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: 'open-history', title: 'Capture history', contexts: ['action'] });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === 'open-history') chrome.tabs.create({ url: 'pages/history.html' });
});

chrome.action.onClicked.addListener((tab) => {
  captureTab(tab);
});

async function captureTab(tab) {
  if (busyTabs.has(tab.id)) return;
  busyTabs.add(tab.id);
  try {
    const url = tab.url || '';
    if (!/^(https?|file):/.test(url)) throw new CaptureError('restricted', 'This page cannot be captured.');
    if (url.startsWith('file:') && !(await chrome.extension.isAllowedFileSchemeAccess())) {
      throw new CaptureError('file-access', 'File access is turned off.');
    }
    await setBadge(tab.id, '...');
    const capture = await capturePage(tab);
    await addCapture(capture);
    await openViewer(tab, { id: capture.id });
  } catch (error) {
    console.error('Capture failed', error);
    await openViewer(tab, { error: error.code || 'failed', detail: error.message });
  } finally {
    busyTabs.delete(tab.id);
    await setBadge(tab.id, '');
  }
}

async function capturePage(tab) {
  const tabId = tab.id;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['capture/agent.js'] });
  } catch (error) {
    throw new CaptureError('restricted', error.message);
  }

  const layout = await callAgent(tabId, 'prepare', {
    maxHeight: MAX_PAGE_HEIGHT,
    maxDeviceWidth: MAX_IMAGE_WIDTH,
  });
  let result;
  try {
    result = await captureTiles(tab, layout);
  } finally {
    await callAgent(tabId, 'restore').catch((error) => console.warn('Could not restore page', error));
  }

  const { width, height, segments } = result;
  return {
    id: `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`,
    createdAt: Date.now(),
    url: tab.url,
    title: tab.title || tab.url,
    width,
    height,
    scale: result.scale,
    truncated: result.truncated,
    segments,
    thumbnail: await makeThumbnail(segments[0]),
  };
}

async function captureTiles(tab, layout) {
  const { clip } = layout;
  const columns = tileOffsets(layout.fullWidth, clip.width);
  let stitcher = null;
  let scale = 1;
  let fullHeight = layout.fullHeight;
  let truncated = layout.truncated;
  let y = 0;
  let previousY = -1;

  for (;;) {
    let rowY = y;
    for (const x of columns) {
      const position = await callAgent(tab.id, 'scrollTo', x, y);
      rowY = position.y;
      fullHeight = position.fullHeight;
      truncated ||= position.truncated;
      await waitForCaptureSlot();
      await callAgent(tab.id, 'settle');
      const bitmap = await captureViewport(tab);
      if (!stitcher) {
        scale = bitmap.width / layout.viewportWidth;
        stitcher = createStitcher({ scale, fullWidth: layout.fullWidth });
      }
      await stitcher.draw(bitmap, clip, position.x, position.y);
      bitmap.close();
    }
    await setBadge(tab.id, `${Math.min(99, Math.round(((rowY + clip.height) / fullHeight) * 100))}%`);
    const reachedEnd = rowY + clip.height >= fullHeight;
    if (reachedEnd || rowY <= previousY) break;
    previousY = rowY;
    y = Math.min(rowY + clip.height, fullHeight - clip.height);
  }

  return { scale, truncated, ...(await stitcher.finish(fullHeight)) };
}

function waitForCaptureSlot() {
  return sleep(lastCaptureAt + CAPTURE_INTERVAL_MS - Date.now());
}

function tileOffsets(total, step) {
  const offsets = [];
  for (let offset = 0; offset + step < total; offset += step) offsets.push(offset);
  offsets.push(Math.max(0, total - step));
  return offsets;
}

async function captureViewport(tab) {
  const current = await chrome.tabs.get(tab.id).catch(() => null);
  if (!current || !current.active || current.windowId !== tab.windowId) {
    throw new CaptureError('interrupted', 'The tab was switched or closed during capture.');
  }
  for (let attempt = 0; ; attempt++) {
    let dataUrl;
    try {
      dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    } catch (error) {
      lastCaptureAt = Date.now();
      const overQuota = String(error.message).includes('MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND');
      if (!overQuota || attempt >= CAPTURE_QUOTA_RETRIES) throw error;
      await waitForCaptureSlot();
      continue;
    }
    lastCaptureAt = Date.now();
    return createImageBitmap(dataUrlToBlob(dataUrl));
  }
}

async function callAgent(tabId, method, ...args) {
  let injection;
  try {
    [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      args: [method, args],
      func: async (name, params) => {
        const agent = globalThis.__fullstitch;
        if (!agent) return { error: 'The page navigated away during capture.' };
        try {
          return { value: await agent[name](...params) };
        } catch (error) {
          return { error: String(error && error.message ? error.message : error) };
        }
      },
    });
  } catch (error) {
    throw new CaptureError('interrupted', error.message);
  }
  const outcome = injection && injection.result;
  if (!outcome || outcome.error) {
    throw new CaptureError('interrupted', (outcome && outcome.error) || 'The page stopped responding during capture.');
  }
  return outcome.value;
}

async function makeThumbnail(segment) {
  const source = await createImageBitmap(segment);
  const cropHeight = Math.min(source.height, Math.round(source.width * 0.75));
  const height = Math.round((cropHeight / source.width) * THUMBNAIL_WIDTH);
  const canvas = new OffscreenCanvas(THUMBNAIL_WIDTH, height);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, source.width, cropHeight, 0, 0, THUMBNAIL_WIDTH, height);
  source.close();
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
}

function dataUrlToBlob(dataUrl) {
  const comma = dataUrl.indexOf(',');
  const mime = dataUrl.slice(5, dataUrl.indexOf(';'));
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

async function openViewer(tab, params) {
  const url = `pages/viewer.html?${new URLSearchParams(params)}`;
  try {
    await chrome.tabs.create({ url, index: tab.index + 1, openerTabId: tab.id });
  } catch {
    // The source tab is gone, so open the viewer without anchoring it.
    await chrome.tabs.create({ url });
  }
}

function setBadge(tabId, text) {
  return Promise.all([
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#2f5bd3' }),
    chrome.action.setBadgeText({ tabId, text }),
  ]).catch(() => {});
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

// Lets automated tests start a capture without clicking the toolbar button.
globalThis.fullstitch = { captureTab };

import { deleteCapture, getCapture } from '../lib/db.js';
import { downloadBlob, filenameFor, formatDate } from '../lib/files.js';
import { buildPdf } from '../lib/pdf.js';

const JPEG_QUALITY = 0.92;
// CSS pixels to PDF points, and the largest page side most PDF readers accept.
const POINTS_PER_CSS_PIXEL = 0.75;
const MAX_PDF_PAGE_POINTS = 14_400;

const ERROR_MESSAGES = {
  restricted: {
    title: 'This page can’t be captured',
    body: 'Chrome does not let extensions capture its own pages, the Chrome Web Store, or other extensions. Open a regular web page and try again.',
  },
  'file-access': {
    title: 'Local files need permission',
    body: 'To capture files opened from your computer, open chrome://extensions, click Details on Fullstitch and turn on “Allow access to file URLs”.',
  },
  interrupted: {
    title: 'Capture was interrupted',
    body: 'The tab was switched, closed or navigated while it was being captured. Keep the tab in front until the capture finishes.',
  },
  failed: {
    title: 'Capture failed',
    body: 'Something went wrong while capturing this page.',
  },
};

const $ = (selector) => document.querySelector(selector);
const params = new URLSearchParams(location.search);
let capture = null;

function toast(text, duration = 2500) {
  const el = $('.toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    el.hidden = true;
  }, duration);
}

function showMessage({ title, body }, detail) {
  $('.message-title').textContent = title;
  $('.message-body').textContent = detail ? `${body} (${detail})` : body;
  $('.message').hidden = false;
}

async function toJpeg(blob) {
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { blob: await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY }), canvas };
}

function downloadSegments(blobs, extension) {
  blobs.forEach((blob, i) => {
    downloadBlob(blob, filenameFor(capture, extension, blobs.length > 1 ? i + 1 : 0));
  });
}

async function exportPdf() {
  const pages = [];
  for (const segment of capture.segments) {
    const { blob, canvas } = await toJpeg(segment);
    let width = (canvas.width / capture.scale) * POINTS_PER_CSS_PIXEL;
    let height = (canvas.height / capture.scale) * POINTS_PER_CSS_PIXEL;
    const shrink = Math.min(1, MAX_PDF_PAGE_POINTS / Math.max(width, height));
    width *= shrink;
    height *= shrink;
    pages.push({
      jpeg: new Uint8Array(await blob.arrayBuffer()),
      pixelWidth: canvas.width,
      pixelHeight: canvas.height,
      width,
      height,
    });
  }
  downloadBlob(buildPdf({ pages, title: capture.title }), filenameFor(capture, 'pdf'));
}

async function copyImage() {
  if (capture.segments.length > 1) {
    toast('This capture is too tall to copy as one image. Download it instead.', 4000);
    return;
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': capture.segments[0] })]);
  toast('Copied to clipboard');
}

async function removeCapture() {
  if (!confirm('Delete this capture? This cannot be undone.')) return;
  await deleteCapture(capture.id);
  location.href = 'history.html';
}

function toggleZoom(button) {
  const container = $('.capture');
  const fit = container.classList.toggle('fit');
  button.setAttribute('aria-pressed', String(!fit));
  button.textContent = fit ? 'Actual size' : 'Fit to window';
}

const ACTIONS = {
  png: () => downloadSegments(capture.segments, 'png'),
  jpeg: async () => {
    const jpegs = [];
    for (const segment of capture.segments) jpegs.push((await toJpeg(segment)).blob);
    downloadSegments(jpegs, 'jpg');
  },
  pdf: exportPdf,
  copy: copyImage,
  zoom: toggleZoom,
  delete: removeCapture,
};

async function runAction(button) {
  const action = ACTIONS[button.dataset.action];
  button.disabled = true;
  try {
    await action(button);
  } catch (error) {
    console.error(error);
    toast(`Something went wrong: ${error.message}`, 5000);
  } finally {
    button.disabled = false;
  }
}

function render() {
  document.title = `${capture.title} - Fullstitch`;
  const title = $('.capture-title');
  title.textContent = capture.title;
  title.href = capture.url;
  title.title = capture.url;
  const parts = [formatDate(capture.createdAt), `${capture.width} × ${capture.height} px`];
  if (capture.segments.length > 1) parts.push(`${capture.segments.length} parts`);
  $('.capture-details').textContent = parts.join(' · ');
  $('.capture-meta').hidden = false;
  $('.toolbar-actions').hidden = false;
  $('[data-action="png"]').textContent = capture.segments.length > 1 ? 'Download PNGs' : 'Download PNG';

  if (capture.truncated) {
    const notice = $('.notice');
    notice.textContent = 'This page is very long, so only the first part of it was captured.';
    notice.hidden = false;
  }

  const container = $('.capture');
  container.style.setProperty('--css-width', `${capture.width / capture.scale}px`);
  for (const segment of capture.segments) {
    const img = document.createElement('img');
    img.src = URL.createObjectURL(segment);
    img.alt = '';
    container.append(img);
  }
  container.firstChild.alt = `Full page screenshot of ${capture.title}`;
  container.hidden = false;

  document.querySelector('.toolbar-actions').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (button) runAction(button);
  });
}

async function init() {
  const error = params.get('error');
  if (error) {
    showMessage(ERROR_MESSAGES[error] || ERROR_MESSAGES.failed, params.get('detail'));
    return;
  }
  capture = await getCapture(params.get('id'));
  if (!capture) {
    showMessage({ title: 'Capture not found', body: 'It may have been deleted.' });
    return;
  }
  render();
}

init();

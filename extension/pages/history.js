import { deleteCapture, listCaptures } from '../lib/db.js';
import { formatDate, hostOf } from '../lib/files.js';

const grid = document.querySelector('.history-grid');
const template = document.querySelector('#history-card');

function updateSummary(count) {
  document.querySelector('.history-summary').textContent =
    count === 1 ? '1 capture, stored in this browser' : `${count} captures, stored in this browser`;
  document.querySelector('.empty').hidden = count > 0;
}

function renderCard(capture) {
  const card = template.content.firstElementChild.cloneNode(true);
  const link = card.querySelector('.card-link');
  link.href = `viewer.html?id=${encodeURIComponent(capture.id)}`;

  const thumb = document.createElement('img');
  thumb.src = URL.createObjectURL(capture.thumbnail);
  thumb.alt = '';
  thumb.loading = 'lazy';
  card.querySelector('.card-thumb').append(thumb);

  card.querySelector('.card-title').textContent = capture.title;
  card.querySelector('.card-meta').textContent = `${hostOf(capture.url)} · ${formatDate(capture.createdAt)}`;
  card.querySelector('.card-delete').addEventListener('click', async () => {
    if (!confirm(`Delete the capture of “${capture.title}”?`)) return;
    await deleteCapture(capture.id);
    card.remove();
    updateSummary(grid.children.length);
  });
  return card;
}

async function init() {
  const captures = await listCaptures();
  grid.append(...captures.map(renderCard));
  updateSummary(captures.length);
}

init();

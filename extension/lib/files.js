// File naming, downloads and display helpers shared by the extension pages.

const pad = (n) => String(n).padStart(2, '0');

export function hostOf(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'file:' ? 'local-file' : hostname.replace(/^www\./, '');
  } catch {
    return 'page';
  }
}

export function filenameFor(capture, extension, part) {
  const d = new Date(capture.createdAt);
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  const host = hostOf(capture.url).replace(/[^a-z0-9.-]+/gi, '_');
  const suffix = part ? `-part${part}` : '';
  return `fullstitch-${host}-${stamp}${suffix}.${extension}`;
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function formatDate(timestamp) {
  return new Date(timestamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

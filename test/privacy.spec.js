// Guards the "nothing leaves your device" promise at the source level.
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const EXTENSION_DIR = fileURLToPath(new URL('../extension', import.meta.url));

const NETWORK_APIS = [
  /\bfetch\s*\(/,
  /\bXMLHttpRequest\b/,
  /\bsendBeacon\b/,
  /\bWebSocket\b/,
  /\bEventSource\b/,
  /\bimportScripts\b/,
  /\bRTCPeerConnection\b/,
];
// Remote URLs anywhere in code or markup. The SVG namespace is an identifier, not a request.
const REMOTE_URL = /\b(?:https?|wss?):\/\/(?!www\.w3\.org\/2000\/svg)/;

async function sourceFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile() && ['.js', '.html', '.css', '.json', '.svg'].includes(extname(entry.name)))
    .map((entry) => join(entry.parentPath, entry.name));
}

test('extension code contains no network APIs or remote URLs', async () => {
  const offenders = [];
  for (const file of await sourceFiles(EXTENSION_DIR)) {
    const text = await readFile(file, 'utf8');
    for (const pattern of [...NETWORK_APIS, REMOTE_URL]) {
      if (pattern.test(text)) offenders.push(`${relative(EXTENSION_DIR, file)} matches ${pattern}`);
    }
  }
  expect(offenders).toEqual([]);
});

test('manifest blocks network access and asks for no host permissions', async () => {
  const manifest = JSON.parse(await readFile(join(EXTENSION_DIR, 'manifest.json'), 'utf8'));
  expect(manifest.host_permissions).toBeUndefined();
  expect(manifest.optional_host_permissions).toBeUndefined();
  expect(manifest.permissions.sort()).toEqual(['activeTab', 'contextMenus', 'scripting', 'unlimitedStorage']);
  expect(manifest.content_security_policy.extension_pages).toContain("connect-src 'none'");
});

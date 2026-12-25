# Fullstitch

A Chrome extension that captures an entire web page, top to bottom, as one image or PDF.

**Website:** https://khanduri.github.io/fullstitch

It is private by design: Fullstitch has no accounts, no analytics and no servers. It makes no network requests at all, and the extension's security policy blocks them outright, so screenshots never leave your computer.

## Features

- **One click, whole page.** Click the toolbar button or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>. Fullstitch scrolls the page, captures each screen and stitches the results together.
- **Handles real-world pages.**
  - Fixed headers and cookie banners appear once instead of on every screen.
  - Sticky elements stay where they belong.
  - Apps that scroll inside a panel instead of the page get their scrolling content captured.
  - Wide pages that scroll sideways are captured in full.
- **Sharp on any display.** Captures use your screen's full resolution, including Retina and other HiDPI screens.
- **Export** as PNG, JPEG or PDF, or copy the image to the clipboard.
- **Capture history** kept in the browser on this device. Right-click the toolbar button and choose **Capture history**.
- **Very long pages** are split into parts, because browsers cannot hold an image taller than about 16,000 pixels. The parts line up exactly, and the PDF export puts each part on its own page.

## Install

### With an AI coding agent

If you use Claude Code, Codex, Cursor or a similar agent, paste this prompt:

```text
Install the Fullstitch Chrome extension for me by following https://github.com/khanduri/fullstitch/blob/main/AGENT_INSTALL.md
```

[AGENT_INSTALL.md](AGENT_INSTALL.md) tells the agent where to put the code, how to check that it makes no network requests, and how to walk you through the clicks Chrome requires you to do yourself.

### By hand

Fullstitch is not on the Chrome Web Store. You install it straight from this repository:

1. Download the code: `git clone https://github.com/khanduri/fullstitch.git`, or use **Code > Download ZIP** on GitHub and unzip it.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the `extension` folder inside the repository.
5. Pin Fullstitch from the puzzle-piece menu so its button is always visible.

To update, pull the latest code and click the reload icon on the Fullstitch card in `chrome://extensions`.

It also works in other Chromium browsers that support Manifest V3 extensions, such as Edge, Brave and Arc.

## Privacy

Fullstitch collects nothing and sends nothing.

- **No network access.** The extension pages run under a Content Security Policy with `connect-src 'none'`, so `fetch`, `XMLHttpRequest`, beacons and WebSockets are blocked even if code tried to use them. An automated test also fails the build if any network API or remote URL appears in the extension source.
- **Minimal permissions.**
  - `activeTab`: access to a tab only when you click the button or press the shortcut.
  - `scripting`: to scroll that tab while capturing it.
  - `contextMenus`: for the **Capture history** menu item.
  - `unlimitedStorage`: so long captures fit in the local history.

  There are no host permissions, so Fullstitch cannot read pages in the background.
- **Local storage only.** Captures live in the extension's IndexedDB in your browser profile. Deleting a capture, or removing the extension, deletes the data.

You can check this yourself. Open `chrome://extensions`, click **service worker** on the Fullstitch card to open DevTools, then take a capture and watch the **Network** tab.

## How it works

1. `capture/agent.js` is injected into the page. It finds what scrolls (the page itself or the largest scrolling panel). It also makes sticky elements behave normally and hides fixed overlays on every screen after the first.
2. The background service worker (`background.js`) scrolls one screen at a time and captures the visible area with `chrome.tabs.captureVisibleTab`. Chrome allows two captures per second, which sets the capture speed.
3. `lib/stitcher.js` draws each capture into tall canvas segments. Once capture moves past a segment, it is encoded to PNG, which keeps memory use flat on very long pages.
4. The result is saved to IndexedDB (`lib/db.js`), and the viewer page opens for viewing and exporting. PDFs are written by a small built-in writer (`lib/pdf.js`), with no third-party libraries.

The page is put back exactly as it was afterwards: scroll position, sticky elements and hidden overlays are all restored.

## Limitations

- Chrome does not let extensions capture its own pages (`chrome://...`), the Chrome Web Store, or other extensions' pages.
- Keep the tab in front while it is being captured. Chrome only captures the visible tab, so switching tabs stops the capture.
- Captures stop at 80,000 CSS pixels of page height, which keeps infinite-scroll pages from running forever.
- Pages that animate content in as you scroll may show it mid-animation.
- To open local files (`file://`), turn on **Allow access to file URLs** on the Fullstitch card in `chrome://extensions`.

## Development

Requirements: Node.js 22 or newer.

```sh
npm install
npx playwright install chromium
npm test          # end-to-end tests in a real Chromium with the extension loaded
npm run lint
```

The tests load the actual extension into Chromium, capture fixture pages made of known colour bands, and check pixels at band edges in the stitched output. This catches seams and offsets of even a few pixels. They run at 1x and 2x device scale. Set `HEADED=1` to watch them run.

`npm run icons` regenerates the PNG icons from `extension/icons/icon.svg`.

The project website lives in `docs/` and is published with GitHub Pages. `npm run site-images` recaptures its screenshots with the real extension, using the demo page in `scripts/site-demo/`.

### Project layout

```
extension/          The extension itself (load this folder in Chrome)
  manifest.json
  background.js     Capture loop (service worker)
  capture/agent.js  Injected into the page: measuring, scrolling, restoring
  lib/              Stitching, storage, PDF writer, file helpers
  pages/            Viewer and history pages
test/               Playwright tests and fixture pages
docs/               Project website (GitHub Pages)
scripts/            Icon and website image rendering
```

## License

[MIT](LICENSE)

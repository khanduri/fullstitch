# Installing Fullstitch: instructions for AI agents

These steps are for an AI coding agent (Claude Code, Codex, Cursor and similar) helping a person install Fullstitch on their own computer. If you are a person, the shorter [Install section of the README](README.md#install) is all you need.

## What you can and cannot do

Fullstitch is installed as an "unpacked" Chrome extension from a folder on disk. Chrome deliberately requires the person to take the last steps themselves. **Do not** try to get around that:

- Do not edit Chrome's profile files (`Preferences`, `Secure Preferences`) or registry and policy settings to force-install the extension.
- Do not rely on the `--load-extension` command-line flag. Google Chrome 137 and later ignore it, and it only lasts for that one browser session.
- Do not download Fullstitch from anywhere other than `https://github.com/khanduri/fullstitch`.

Your job is to put the code in a permanent place, check it, open the right Chrome page, and walk the person through three clicks.

## 1. Check the prerequisites

- `git` is installed (`git --version`). If it is not, download the ZIP from `https://github.com/khanduri/fullstitch/archive/refs/heads/main.zip` instead and unzip it in step 2.
- Google Chrome or another Chromium browser (Edge, Brave, Arc) is installed. Fullstitch needs Chrome 116 or newer.

## 2. Put the code in a permanent folder

Chrome loads an unpacked extension from its folder every time it starts. If the folder is moved or deleted, the extension disappears. Never use a temporary directory.

Use `~/fullstitch` unless the person asks for somewhere else. It is easy to find in the folder picker later.

```sh
# First install
git clone --depth 1 https://github.com/khanduri/fullstitch.git ~/fullstitch

# If ~/fullstitch already exists and is a clone of this repository, update it instead
git -C ~/fullstitch pull --ff-only
```

On Windows, use `%USERPROFILE%\fullstitch`.

The folder to load in Chrome is the `extension` folder inside it, for example `~/fullstitch/extension`. Work out its absolute path, because you will give it to the person in step 4.

## 3. Check that the extension makes no network requests (optional, recommended)

Fullstitch promises it never sends data anywhere. You can confirm this from the source in seconds. This search should print nothing:

```sh
grep -rnE 'fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|importScripts|https?://' ~/fullstitch/extension \
  | grep -v 'www.w3.org/2000/svg'
```

The manifest's security policy should also contain `connect-src 'none'`:

```sh
grep -o "connect-src 'none'" ~/fullstitch/extension/manifest.json
```

If Node.js 22+ is available and the person wants the full test suite, run `npm ci && npx playwright install chromium && npm test` in `~/fullstitch`. This is optional and downloads a test browser.

## 4. Open Chrome's extensions page and guide the person

Copy the extension folder path to the clipboard so the person can paste it into the folder picker:

- macOS: `printf '%s' "$HOME/fullstitch/extension" | pbcopy`
- Windows (PowerShell): `Set-Clipboard "$env:USERPROFILE\fullstitch\extension"`
- Linux: `printf '%s' "$HOME/fullstitch/extension" | xclip -selection clipboard` (or `wl-copy` on Wayland)

Then open the extensions page. Some systems block opening `chrome://` addresses from the command line. If so, ask the person to type `chrome://extensions` into the address bar.

- macOS: `open -a "Google Chrome" "chrome://extensions"`
- Windows: `start chrome "chrome://extensions"`
- Linux: `google-chrome "chrome://extensions"`

Now give the person these steps, filling in the real path:

> Fullstitch is downloaded to `<absolute path to the extension folder>`, and that path is on your clipboard. In the Chrome tab that just opened:
>
> 1. Turn on **Developer mode** with the switch in the top right corner.
> 2. Click **Load unpacked**, then choose the folder above. On a Mac you can press <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd> in the folder picker and paste the path.
> 3. Click the puzzle-piece icon in Chrome's toolbar and pin **Fullstitch**.
>
> To try it, open any web page and click the Fullstitch button, or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> (<kbd>Option</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> on a Mac). A new tab opens with the full-page screenshot.

## 5. Confirm it works

Ask the person whether the screenshot tab opened. If something went wrong:

| What the person sees | What to do |
| --- | --- |
| "Manifest file is missing or unreadable" | They chose the repository folder. Choose the `extension` folder inside it. |
| No Fullstitch button | It is hidden in the puzzle-piece menu. Pin it (step 3). |
| "This page can't be captured" | Expected on `chrome://` pages and the Chrome Web Store. Try a normal website. |
| "Local files need permission" | On the Fullstitch card in `chrome://extensions`, click **Details** and turn on **Allow access to file URLs**. |
| The shortcut does nothing | Another extension may use it. The person can change it at `chrome://extensions/shortcuts`. |

## Updating later

```sh
git -C ~/fullstitch pull --ff-only
```

Then ask the person to click the reload icon on the Fullstitch card in `chrome://extensions`. Their capture history is kept.

## Uninstalling

Ask the person to click **Remove** on the Fullstitch card in `chrome://extensions`. This also deletes the capture history. Then delete the folder (`rm -rf ~/fullstitch`) once they confirm.

# X Friends Exporter

A Manifest V3 Chrome extension that exports your X/Twitter followers and following lists using your existing browser login.

## Features

- Uses your current `x.com` / `twitter.com` session with no separate login
- Popup UI with buttons for followers, following, or both
- Scrapes X list pages while also capturing X API responses for richer user data
- Downloads each fetch as both JSON and CSV
- Stores the latest and previous snapshots in `chrome.storage.local`
- Compares each new fetch with the previous snapshot to show new followers / unfollows

## Files

- `manifest.json` — MV3 manifest
- `popup.html`, `popup.css`, `popup.js` — popup UI and controls
- `content.js` — X page automation, scraping, and API interception
- `background.js` — state management, comparisons, and downloads

## Installation

1. Open Chrome and go to `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select the extension folder you extracted or cloned.
5. If you already had X open in a tab, reload that tab once so the content script attaches.

## Distribution

### Share as a zip

1. Zip the full extension folder.
2. Share the zip file.
3. Recipients extract it locally.
4. Recipients load the extracted folder through `chrome://extensions` using **Load unpacked**.

### Publish on the Chrome Web Store

Before submission you should also prepare:

- A short privacy disclosure explaining that the extension reads followers/following data from the user's current X session and stores snapshots locally in `chrome.storage.local`
- Store listing images and screenshots
- A support/contact page
- A clear note that X layout/API changes can break the scraper and may require updates

## How to use

1. Log in to X in Chrome.
2. Open any page on `https://x.com` or `https://twitter.com`.
3. Open the extension popup.
4. Confirm the popup says you are logged in.
5. Click **Fetch Followers**, **Fetch Following**, or **Fetch Both**.
6. Keep the X tab open while the extension navigates and scrolls.
7. When the fetch finishes, Chrome automatically downloads JSON and CSV files.

## Output format

Each exported user includes:

- `handle`
- `displayName`
- `bio`
- `followerCount`
- `followingCount`
- `profileUrl`
- `avatarUrl`

## Notes and limitations

- X changes its DOM and internal APIs frequently, so selectors or captured response shapes may need occasional updates.
- Large accounts can take several minutes because the extension scrolls gradually to avoid throttling.
- The popup keeps showing progress, but the active X tab must remain open until the job completes.
- The extension stores the latest and previous snapshot for each list type so you can redownload prior results.
- This extension does not include any personal accounts, tokens, machine-specific paths, or OpenClaw dependencies.

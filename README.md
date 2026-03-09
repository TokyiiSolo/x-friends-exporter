# X Friends Exporter

Chrome extension for exporting your X/Twitter followers and following lists to JSON and CSV using your existing browser session.

## What it does

- Exports `followers`, `following`, or both
- Uses your current `x.com` or `twitter.com` login
- Downloads JSON and CSV automatically
- Stores the latest and previous snapshots locally
- Compares snapshots to show new followers, unfollows, and following changes

## Install

### Load unpacked

1. Download or clone this repository.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select this repository folder.
6. Reload any open `x.com` or `twitter.com` tab once.

### From the release zip

1. Download the latest zip from GitHub Releases.
2. Extract it locally.
3. Open `chrome://extensions`.
4. Enable **Developer mode**.
5. Click **Load unpacked**.
6. Select the extracted folder.

## Use

1. Log in to X in Chrome.
2. Open any page on `https://x.com` or `https://twitter.com`.
3. Open the extension popup.
4. Confirm it detects your logged-in account.
5. Click **Fetch Followers**, **Fetch Following**, or **Fetch Both**.
6. Keep the active X tab open while the export runs.

## Output

Each exported user includes:

- `handle`
- `displayName`
- `bio`
- `followerCount`
- `followingCount`
- `profileUrl`
- `avatarUrl`

## Privacy

- The extension uses your existing logged-in browser session on X.
- Exported snapshots are stored locally in `chrome.storage.local`.
- The extension does not require your password, API tokens, or an external backend.
- This repository does not include personal accounts, machine-specific paths, or OpenClaw dependencies.

More detail: [PRIVACY.md](/home/anoop/x-friends-exporter/PRIVACY.md)

## Limitations

- X changes its DOM and internal APIs frequently, so the scraper may require updates over time.
- Large accounts can take several minutes to export.
- The active X tab must remain open while the export runs.
- The extension is intentionally specific to X/Twitter.

## Project Files

- [manifest.json](/home/anoop/x-friends-exporter/manifest.json)
- [background.js](/home/anoop/x-friends-exporter/background.js)
- [content.js](/home/anoop/x-friends-exporter/content.js)
- [page-hook.js](/home/anoop/x-friends-exporter/page-hook.js)
- [popup.html](/home/anoop/x-friends-exporter/popup.html)
- [popup.js](/home/anoop/x-friends-exporter/popup.js)
- [popup.css](/home/anoop/x-friends-exporter/popup.css)

## Release

- Source repo: `main`
- Current version: `1.0.1`
- Release zip: GitHub Releases

## Support

Support and contact guidance: [SUPPORT.md](/home/anoop/x-friends-exporter/SUPPORT.md)

If you want to publish this on the Chrome Web Store, a starter listing draft is included in [STORE_LISTING.md](/home/anoop/x-friends-exporter/STORE_LISTING.md).

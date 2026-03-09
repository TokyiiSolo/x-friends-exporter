# Privacy

X Friends Exporter processes data from the X/Twitter pages you open while logged into your own account in Chrome.

## What the extension accesses

- Your currently open `x.com` or `twitter.com` tab
- Followers and following data visible through the page and related X responses
- Local extension storage through `chrome.storage.local`

## What the extension stores

- The latest followers snapshot
- The previous followers snapshot
- The latest following snapshot
- The previous following snapshot
- Progress state for an active export job

## What the extension does not do

- It does not send your data to an external server
- It does not require an X password
- It does not require API keys
- It does not depend on an OpenClaw service or any local daemon

## Downloads

When an export completes, the extension triggers local file downloads in JSON and CSV format through the Chrome downloads API.

## Operational note

Because X changes its frontend and internal response formats over time, future extension updates may be needed to keep exports working.

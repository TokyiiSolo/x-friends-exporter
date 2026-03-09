const elements = {
  hostBadge: document.getElementById('hostBadge'),
  statusBox: document.getElementById('statusBox'),
  fetchFollowersBtn: document.getElementById('fetchFollowersBtn'),
  fetchFollowingBtn: document.getElementById('fetchFollowingBtn'),
  fetchBothBtn: document.getElementById('fetchBothBtn'),
  progressLabel: document.getElementById('progressLabel'),
  progressMeta: document.getElementById('progressMeta'),
  progressBar: document.getElementById('progressBar'),
  lastFetchEmpty: document.getElementById('lastFetchEmpty'),
  lastFetchList: document.getElementById('lastFetchList'),
  previousDownloads: document.getElementById('previousDownloads')
};

let activeTabId = null;
let activeTabSupported = false;

initialize().catch((error) => {
  console.error(error);
  setStatus('error', error.message || 'Failed to initialize popup.');
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'STATE_UPDATED') {
    renderState(message.state);
  }
});

elements.fetchFollowersBtn.addEventListener('click', () => startFetch('followers'));

elements.fetchFollowingBtn.addEventListener('click', () => startFetch('following'));

elements.fetchBothBtn.addEventListener('click', () => startFetch('both'));

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-download-type]');
  if (!button) {
    return;
  }

  const type = button.getAttribute('data-download-type');
  const slot = Number(button.getAttribute('data-download-slot') || '0');
  const format = button.getAttribute('data-download-format') || 'json';
  const response = await chrome.runtime.sendMessage({
    type: 'DOWNLOAD_SNAPSHOT',
    request: { type, slot, format }
  });

  if (!response?.ok) {
    setStatus('error', response?.error || 'Unable to download snapshot.');
    return;
  }

  setStatus('success', `Started ${format.toUpperCase()} download for previous ${type}.`);
});

async function initialize() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTabId = tab?.id || null;

  if (!tab?.url) {
    setBadge('No tab');
    disableButtons(true);
    return;
  }

  const url = new URL(tab.url);
  activeTabSupported = ['x.com', 'twitter.com', 'www.twitter.com'].includes(url.hostname);
  setBadge(activeTabSupported ? url.hostname : 'Wrong tab');
  disableButtons(!activeTabSupported);

  const stateResponse = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
  if (stateResponse?.ok) {
    renderState(stateResponse.state);
  }

  if (!activeTabSupported) {
    setStatus('warning', 'Switch to a logged-in x.com or twitter.com tab to use the exporter.');
    return;
  }

  try {
    const pageResponse = await chrome.tabs.sendMessage(activeTabId, { type: 'PING' });
    if (!pageResponse?.ok) {
      disableButtons(true);
      setStatus('warning', pageResponse?.error || 'Open a logged-in X page, then reload it if the extension was just installed.');
      return;
    }

    if (!pageResponse.loggedIn) {
      disableButtons(true);
      setStatus('error', 'X login not detected. Sign in to X in this tab and try again.');
      return;
    }

    disableButtons(false);
    setStatus('success', `Logged in as @${pageResponse.username}. Ready to export.`);
  } catch (error) {
    disableButtons(true);
    setStatus('warning', 'Reload the X tab once after installing the extension, then reopen the popup.');
  }
}

async function startFetch(mode) {
  if (!activeTabSupported || !activeTabId) {
    setStatus('warning', 'Open an X tab first.');
    return;
  }

  disableButtons(true);
  setStatus('info', `Starting ${mode} export… keep the X tab open while it scrolls.`);
  setProgress({ percent: null, message: 'Starting fetch…' });

  const response = await chrome.runtime.sendMessage({
    type: 'START_FETCH',
    tabId: activeTabId,
    mode
  });

  if (!response?.ok) {
    disableButtons(false);
    setStatus('error', response?.error || 'Could not start fetch.');
    return;
  }
}

function renderState(state) {
  const job = state?.currentJob;
  if (job?.status === 'running') {
    disableButtons(true);
    setStatus('info', job.message || 'Fetch in progress…');
    setProgress({ percent: job.percent, message: job.message });
  } else if (job?.status === 'completed') {
    disableButtons(!activeTabSupported);
    setStatus('success', job.message || 'Fetch complete.');
    setProgress({ percent: 100, message: job.message || 'Completed' });
  } else if (job?.status === 'error') {
    disableButtons(!activeTabSupported);
    setStatus('error', job.message || 'Fetch failed.');
    setProgress({ percent: 0, message: 'Error' });
  }

  renderSnapshots(state?.snapshots || {});
}

function renderSnapshots(snapshots) {
  const currentSnapshots = [];
  const previousSnapshots = [];

  for (const type of ['followers', 'following']) {
    const [latest, previous] = snapshots[type] || [];
    if (latest) {
      currentSnapshots.push(latest);
    }
    if (previous) {
      previousSnapshots.push(previous);
    }
  }

  elements.lastFetchList.innerHTML = '';
  elements.previousDownloads.innerHTML = '';

  if (!currentSnapshots.length) {
    elements.lastFetchEmpty.style.display = 'block';
  } else {
    elements.lastFetchEmpty.style.display = 'none';
    currentSnapshots.forEach((snapshot) => {
      elements.lastFetchList.appendChild(buildSnapshotCard(snapshot, 0));
    });
  }

  if (!previousSnapshots.length) {
    elements.previousDownloads.className = 'downloadList muted';
    elements.previousDownloads.textContent = 'No previous snapshots available.';
  } else {
    elements.previousDownloads.className = 'downloadList';
    previousSnapshots.forEach((snapshot) => {
      elements.previousDownloads.appendChild(buildDownloadCard(snapshot, 1));
    });
  }
}

function buildSnapshotCard(snapshot, slot) {
  const card = document.createElement('article');
  card.className = 'snapshotCard';
  card.innerHTML = `
    <div class="snapshotTitle">
      <span>${capitalize(snapshot.type)} • @${snapshot.username}</span>
      <span>${snapshot.total.toLocaleString()} users</span>
    </div>
    <div class="snapshotMeta">Fetched ${formatDate(snapshot.fetchedAt)}</div>
    <div class="snapshotDiff">
      ${snapshot.comparison.addedCount} ${snapshot.comparison.addedLabel},
      ${snapshot.comparison.removedCount} ${snapshot.comparison.removedLabel}
    </div>
    <div class="downloadActions">
      <button class="linkish" data-download-type="${snapshot.type}" data-download-slot="${slot}" data-download-format="json">Download JSON</button>
      <button class="linkish" data-download-type="${snapshot.type}" data-download-slot="${slot}" data-download-format="csv">Download CSV</button>
    </div>
  `;
  return card;
}

function buildDownloadCard(snapshot, slot) {
  const card = document.createElement('article');
  card.className = 'downloadCard';
  card.innerHTML = `
    <div class="snapshotTitle">
      <span>${capitalize(snapshot.type)} • @${snapshot.username}</span>
      <span>${snapshot.total.toLocaleString()} users</span>
    </div>
    <div class="snapshotMeta">Previous fetch from ${formatDate(snapshot.fetchedAt)}</div>
    <div class="downloadActions">
      <button class="linkish" data-download-type="${snapshot.type}" data-download-slot="${slot}" data-download-format="json">JSON</button>
      <button class="linkish" data-download-type="${snapshot.type}" data-download-slot="${slot}" data-download-format="csv">CSV</button>
    </div>
  `;
  return card;
}

function setStatus(kind, message) {
  elements.statusBox.className = `status ${kind}`;
  elements.statusBox.textContent = message;
}

function setBadge(text) {
  elements.hostBadge.textContent = text;
}

function setProgress({ percent, message }) {
  elements.progressLabel.textContent = message || 'Idle';
  if (Number.isFinite(percent)) {
    elements.progressMeta.textContent = `${Math.max(0, Math.min(100, Math.round(percent)))}%`;
    elements.progressBar.classList.remove('indeterminate');
    elements.progressBar.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  } else {
    elements.progressMeta.textContent = 'Working…';
    elements.progressBar.classList.add('indeterminate');
    elements.progressBar.style.width = '';
  }
}

function disableButtons(disabled) {
  elements.fetchFollowersBtn.disabled = disabled;
  elements.fetchFollowingBtn.disabled = disabled;
  elements.fetchBothBtn.disabled = disabled;
}

function formatDate(value) {
  try {
    return new Date(value).toLocaleString();
  } catch (error) {
    return value;
  }
}

function capitalize(value) {
  return value.slice(0, 1).toUpperCase() + value.slice(1);
}

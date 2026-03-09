const STORAGE_KEY = 'xfriends_state_v1';
const STALE_JOB_MS = 2 * 60 * 1000;
const DEFAULT_STATE = {
  currentJob: null,
  snapshots: {
    followers: [],
    following: []
  },
  lastUpdatedAt: null
};

chrome.runtime.onInstalled.addListener(() => {
  void ensureState();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  void handleMessage(message, sender)
    .then((result) => sendResponse(result))
    .catch((error) => {
      console.error('Background message error', error);
      sendResponse({ ok: false, error: error.message || 'Unexpected background error.' });
    });

  return true;
});

async function handleMessage(message, sender) {
  switch (message?.type) {
    case 'GET_STATE':
      return { ok: true, state: await ensureState() };
    case 'START_FETCH':
      return startFetch(message);
    case 'FETCH_PROGRESS':
      return updateProgress(message.progress);
    case 'FETCH_ERROR':
      return failJob(message.error || 'Unknown fetch error.');
    case 'FETCH_COMPLETE':
      return finalizeFetch(message.payload);
    case 'DOWNLOAD_SNAPSHOT':
      return redownloadSnapshot(message.request);
    default:
      return { ok: false, error: 'Unknown message type.' };
  }
}

async function ensureState() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const state = normalizeState({
    ...DEFAULT_STATE,
    ...(stored?.[STORAGE_KEY] || {})
  });
  if (!stored?.[STORAGE_KEY]) {
    await chrome.storage.local.set({ [STORAGE_KEY]: state });
  }
  return state;
}

async function saveState(state) {
  await chrome.storage.local.set({
    [STORAGE_KEY]: {
      ...state,
      lastUpdatedAt: new Date().toISOString()
    }
  });
}

async function startFetch(message) {
  const { tabId, mode } = message;
  if (!tabId || !mode) {
    return { ok: false, error: 'Missing tab or mode.' };
  }

  const state = await ensureState();
  if (state.currentJob?.status === 'running') {
    return {
      ok: false,
      error: `A ${state.currentJob.mode} fetch is already running.`
    };
  }

  state.currentJob = {
    tabId,
    mode,
    status: 'running',
    message: 'Preparing X page…',
    percent: null,
    username: null,
    startedAt: new Date().toISOString(),
    lastHeartbeatAt: new Date().toISOString(),
    itemsFound: {
      followers: 0,
      following: 0
    }
  };
  await saveState(state);
  await broadcastState(state);

  try {
    const response = await chrome.tabs.sendMessage(tabId, {
      type: 'START_FETCH',
      mode
    });
    if (!response?.ok) {
      return failJob(response?.error || 'Unable to start scraping on the active tab. Reload the X tab and try again.');
    }
    return { ok: true };
  } catch (error) {
    return failJob('Unable to reach the X page. Reload the X tab and try again.');
  }
}

async function updateProgress(progress) {
  const state = await ensureState();
  if (!state.currentJob) {
    return { ok: false, error: 'No active job.' };
  }

  state.currentJob = {
    ...state.currentJob,
    ...progress,
    status: 'running',
    lastHeartbeatAt: new Date().toISOString()
  };
  await saveState(state);
  await broadcastState(state);
  return { ok: true };
}

async function failJob(errorMessage) {
  const state = await ensureState();
  state.currentJob = {
    ...(state.currentJob || {}),
    status: 'error',
    message: errorMessage,
    finishedAt: new Date().toISOString()
  };
  await saveState(state);
  await broadcastState(state);
  return { ok: false, error: errorMessage };
}

async function finalizeFetch(payload) {
  const state = await ensureState();
  const completedAt = new Date().toISOString();
  const finalized = {};

  for (const type of ['followers', 'following']) {
    const users = Array.isArray(payload?.results?.[type]) ? payload.results[type] : null;
    if (!users) {
      continue;
    }

    const previousCurrent = state.snapshots[type]?.[0] || null;
    const comparison = computeComparison(type, previousCurrent?.data || [], users);
    const snapshot = {
      id: `${type}-${Date.now()}`,
      type,
      username: payload.username,
      fetchedAt: completedAt,
      total: users.length,
      comparison,
      data: users
    };

    state.snapshots[type] = [snapshot, previousCurrent].filter(Boolean).slice(0, 2);
    finalized[type] = snapshot;

    await downloadSnapshot(snapshot, 'json');
    await downloadSnapshot(snapshot, 'csv');
  }

  state.currentJob = {
    ...(state.currentJob || {}),
    status: 'completed',
    message: 'Downloads started successfully.',
    percent: 100,
    finishedAt: completedAt,
    username: payload.username,
    itemsFound: {
      followers: payload.results?.followers?.length || 0,
      following: payload.results?.following?.length || 0
    }
  };
  await saveState(state);
  await broadcastState(state);
  return { ok: true, snapshots: finalized };
}

function computeComparison(type, previousUsers, currentUsers) {
  const previousHandles = new Set(previousUsers.map((user) => user.handle));
  const currentHandles = new Set(currentUsers.map((user) => user.handle));

  const added = currentUsers.filter((user) => !previousHandles.has(user.handle)).map((user) => user.handle);
  const removed = previousUsers.filter((user) => !currentHandles.has(user.handle)).map((user) => user.handle);

  return {
    previousTotal: previousUsers.length,
    currentTotal: currentUsers.length,
    addedCount: added.length,
    removedCount: removed.length,
    addedLabel: type === 'followers' ? 'new followers' : 'new following',
    removedLabel: type === 'followers' ? 'unfollows' : 'removed following',
    added,
    removed
  };
}

async function redownloadSnapshot(request) {
  const state = await ensureState();
  const { type, slot, format } = request || {};
  const snapshot = state.snapshots?.[type]?.[slot || 0];
  if (!snapshot) {
    return { ok: false, error: 'Snapshot not found.' };
  }

  await downloadSnapshot(snapshot, format || 'json');
  return { ok: true };
}

async function downloadSnapshot(snapshot, format) {
  const safeUser = (snapshot.username || 'x-user').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const timestamp = snapshot.fetchedAt.replace(/[:.]/g, '-');
  const filename = `x-friends-${safeUser}-${snapshot.type}-${timestamp}.${format}`;
  const mimeType = format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
  const text = format === 'csv' ? toCsv(snapshot.data) : JSON.stringify({
    type: snapshot.type,
    username: snapshot.username,
    fetchedAt: snapshot.fetchedAt,
    total: snapshot.total,
    comparison: snapshot.comparison,
    users: snapshot.data
  }, null, 2);
  const url = await textToDataUrl(text, mimeType);

  await chrome.downloads.download({
    url,
    filename,
    saveAs: false
  });
}

function toCsv(users) {
  const header = [
    'handle',
    'display_name',
    'bio',
    'follower_count',
    'following_count',
    'profile_url',
    'avatar_url'
  ];

  const rows = users.map((user) => [
    user.handle,
    user.displayName,
    user.bio,
    user.followerCount,
    user.followingCount,
    user.profileUrl,
    user.avatarUrl
  ]);

  return [header, ...rows]
    .map((row) => row.map(csvEscape).join(','))
    .join('\n');
}

function csvEscape(value) {
  const stringValue = value == null ? '' : String(value);
  if (/[,"\n]/.test(stringValue)) {
    return `"${stringValue.replace(/"/g, '""')}"`;
  }
  return stringValue;
}

async function textToDataUrl(text, mimeType) {
  const bytes = new TextEncoder().encode(text);
  const base64 = bytesToBase64(bytes);
  return `data:${mimeType};base64,${base64}`;
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;

  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(index, index + chunkSize);
    binary += String.fromCharCode(...chunk);
  }

  return btoa(binary);
}

async function broadcastState(state) {
  try {
    await chrome.runtime.sendMessage({
      type: 'STATE_UPDATED',
      state
    });
  } catch (error) {
    void error;
  }
}

function normalizeState(state) {
  const heartbeatAt = getJobHeartbeatMs(state.currentJob);
  if (
    state.currentJob?.status === 'running' &&
    heartbeatAt &&
    Date.now() - heartbeatAt > STALE_JOB_MS
  ) {
    state.currentJob = {
      ...state.currentJob,
      status: 'error',
      percent: 0,
      message: 'The previous fetch stopped responding. Reload the X tab and try again.',
      finishedAt: new Date().toISOString()
    };
  }
  return state;
}

function getJobHeartbeatMs(job) {
  const raw = job?.lastHeartbeatAt || job?.startedAt || null;
  if (!raw) {
    return 0;
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

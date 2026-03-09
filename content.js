const JOB_KEY = '__xfriends_job_v1';
const PAGE_EVENT = '__xfriends_api_capture';
const PAGE_FLAG = '__xfriends_api_hook_installed';
const RESUME_FLAG = '__xfriends_resume_started';
const SCRAPE_DELAY_MS = 1350;
const MAX_IDLE_CYCLES = 8;
const MAX_RUNTIME_MS = 10 * 60 * 1000;

let liveApiUsers = new Map();
let activeRunToken = null;

installPageHook();
window.addEventListener(PAGE_EVENT, handleApiCapture);
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  void handleMessage(message)
    .then((result) => sendResponse(result))
    .catch((error) => {
      console.error('Content message error', error);
      sendResponse({ ok: false, error: error.message || 'Unexpected content script error.' });
    });

  return true;
});

if (!window[RESUME_FLAG]) {
  window[RESUME_FLAG] = true;
  setTimeout(() => {
    void maybeResumeJob();
  }, 800);
}

async function handleMessage(message) {
  switch (message?.type) {
    case 'PING':
      return ping();
    case 'START_FETCH':
      return startFetch(message.mode);
    default:
      return { ok: false, error: 'Unknown content message.' };
  }
}

async function ping() {
  const login = detectLogin();
  if (!isSupportedPage()) {
    return { ok: false, error: 'This extension only runs on x.com or twitter.com.' };
  }

  return {
    ok: true,
    loggedIn: login.loggedIn,
    username: login.username,
    path: location.pathname
  };
}

async function startFetch(mode) {
  if (!isSupportedPage()) {
    return { ok: false, error: 'Open x.com or twitter.com first.' };
  }

  const login = detectLogin();
  if (!login.loggedIn || !login.username) {
    return { ok: false, error: 'X login not detected on this tab.' };
  }

  const queue = mode === 'both' ? ['followers', 'following'] : [mode];
  const job = {
    username: login.username,
    queue,
    mode,
    results: {},
    startedAt: new Date().toISOString(),
    currentType: queue[0]
  };

  sessionStorage.setItem(JOB_KEY, JSON.stringify(job));
  await sendProgress({
    username: login.username,
    message: `Preparing ${queue.join(' + ')} export…`,
    percent: null,
    itemsFound: { followers: 0, following: 0 }
  });

  await maybeResumeJob(true);
  return { ok: true };
}

async function maybeResumeJob(force = false) {
  const job = readJob();
  if (!job || !job.queue?.length) {
    return;
  }
  if (activeRunToken && !force) {
    return;
  }

  const runToken = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  activeRunToken = runToken;

  try {
    await continueJob(job, runToken);
  } catch (error) {
    console.error('Scrape failed', error);
    sessionStorage.removeItem(JOB_KEY);
    await chrome.runtime.sendMessage({
      type: 'FETCH_ERROR',
      error: error.message || 'Failed to scrape X data.'
    });
  } finally {
    if (activeRunToken === runToken) {
      activeRunToken = null;
    }
  }
}

async function continueJob(job, runToken) {
  const type = job.queue[0];
  if (!type) {
    return;
  }

  const targetPath = `/${job.username}/${type}`;
  if (location.pathname !== targetPath) {
    await sendProgress({
      username: job.username,
      message: `Navigating to ${type} list…`,
      percent: null,
      itemsFound: summarizeResults(job.results)
    });
    location.assign(`${location.origin}${targetPath}`);
    return;
  }

  liveApiUsers = new Map();
  await sendProgress({
    username: job.username,
    message: `Collecting ${type} from X…`,
    percent: null,
    itemsFound: summarizeResults(job.results)
  });

  const users = await scrapeCurrentList(type, job, runToken);
  job.results[type] = users;
  job.queue.shift();
  job.currentType = job.queue[0] || null;
  sessionStorage.setItem(JOB_KEY, JSON.stringify(job));

  if (job.queue.length) {
    await sendProgress({
      username: job.username,
      message: `${capitalize(type)} complete. Moving to ${job.queue[0]}…`,
      percent: 55,
      itemsFound: summarizeResults(job.results)
    });
    location.assign(`${location.origin}/${job.username}/${job.queue[0]}`);
    return;
  }

  sessionStorage.removeItem(JOB_KEY);
  await chrome.runtime.sendMessage({
    type: 'FETCH_COMPLETE',
    payload: {
      username: job.username,
      startedAt: job.startedAt,
      completedAt: new Date().toISOString(),
      results: job.results
    }
  });
}

async function scrapeCurrentList(type, job, runToken) {
  await waitForListRoot(type);

  const users = new Map();
  let idleCycles = 0;
  let previousCount = 0;
  const started = Date.now();

  while (idleCycles < MAX_IDLE_CYCLES) {
    if (activeRunToken !== runToken) {
      throw new Error('Fetch interrupted by a new run.');
    }
    if (Date.now() - started > MAX_RUNTIME_MS) {
      break;
    }

    mergeUsers(users, getDomUsers());
    mergeUsers(users, Array.from(liveApiUsers.values()));

    const currentCount = users.size;
    const scrollHeight = document.scrollingElement?.scrollHeight || document.body.scrollHeight || 0;

    await sendProgress({
      username: job.username,
      message: `Collected ${currentCount.toLocaleString()} ${type}… scrolling for more.`,
      percent: null,
      itemsFound: {
        ...summarizeResults(job.results),
        [type]: currentCount
      }
    });

    window.scrollTo({ top: scrollHeight, behavior: 'smooth' });
    await wait(SCRAPE_DELAY_MS + Math.floor(Math.random() * 450));

    mergeUsers(users, getDomUsers());
    mergeUsers(users, Array.from(liveApiUsers.values()));

    const nextCount = users.size;
    const stalled = nextCount === previousCount;
    idleCycles = stalled ? idleCycles + 1 : 0;
    previousCount = nextCount;
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
  return Array.from(users.values()).sort((left, right) => left.handle.localeCompare(right.handle));
}

async function waitForListRoot(type) {
  const started = Date.now();
  while (Date.now() - started < 30000) {
    if (hasListRoot(type)) {
      return;
    }
    await wait(400);
  }
  throw new Error(`Timed out waiting for the X ${type} list to load.`);
}

function hasListRoot(type) {
  if (document.querySelectorAll('[data-testid="UserCell"]').length > 0) {
    return true;
  }

  const wanted = type === 'followers' ? 'followers' : 'following';
  const ariaMatch = Array.from(document.querySelectorAll('main [aria-label]')).some((element) => {
    const label = (element.getAttribute('aria-label') || '').toLowerCase();
    return label.includes(wanted);
  });
  if (ariaMatch) {
    return true;
  }

  return Array.from(document.querySelectorAll('main h1, main h2, main [role="heading"]')).some((element) => {
    const text = (element.textContent || '').trim().toLowerCase();
    return text === wanted;
  });
}

function getDomUsers() {
  const cells = Array.from(document.querySelectorAll('[data-testid="UserCell"]'));
  return cells
    .map(extractUserFromCell)
    .filter(Boolean);
}

function extractUserFromCell(cell) {
  const profileAnchor = Array.from(cell.querySelectorAll('a[href]')).find((anchor) => {
    const path = new URL(anchor.href, location.origin).pathname;
    return /^\/[A-Za-z0-9_]{1,15}$/.test(path);
  });

  if (!profileAnchor) {
    return null;
  }

  const handle = profileAnchor.pathname.replace('/', '').trim();
  if (!handle) {
    return null;
  }

  const nameCandidate = cell.querySelector('div[dir="ltr"] span')?.textContent?.trim()
    || profileAnchor.textContent?.trim()
    || handle;
  const bioCandidate = cell.querySelector('[data-testid="UserDescription"]')?.textContent?.trim()
    || '';
  const avatarUrl = cell.querySelector('img')?.src || '';

  return normalizeUser({
    handle,
    displayName: nameCandidate,
    bio: bioCandidate,
    followerCount: null,
    followingCount: null,
    profileUrl: `${location.origin}/${handle}`,
    avatarUrl
  });
}

function handleApiCapture(event) {
  const users = Array.isArray(event.detail?.users) ? event.detail.users : [];
  users.forEach((user) => {
    const normalized = normalizeUser(user);
    if (normalized?.handle) {
      liveApiUsers.set(normalized.handle, mergeUser(liveApiUsers.get(normalized.handle), normalized));
    }
  });
}

function normalizeUser(user) {
  if (!user?.handle) {
    return null;
  }

  const rawHandle = String(user.handle).replace(/^@/, '').trim();
  if (!rawHandle) {
    return null;
  }

  return {
    handle: rawHandle.toLowerCase(),
    displayName: user.displayName || '',
    bio: user.bio || '',
    followerCount: toNullableNumber(user.followerCount),
    followingCount: toNullableNumber(user.followingCount),
    profileUrl: user.profileUrl || `${location.origin}/${rawHandle}`,
    avatarUrl: user.avatarUrl || ''
  };
}

function toNullableNumber(value) {
  return Number.isFinite(value) ? value : (typeof value === 'number' ? value : null);
}

function mergeUsers(targetMap, users) {
  users.forEach((user) => {
    const normalized = normalizeUser(user);
    if (!normalized) {
      return;
    }
    const existing = targetMap.get(normalized.handle);
    targetMap.set(normalized.handle, mergeUser(existing, normalized));
  });
}

function mergeUser(existing, next) {
  if (!existing) {
    return next;
  }

  return {
    handle: next.handle || existing.handle,
    displayName: preferredText(existing.displayName, next.displayName),
    bio: preferredText(existing.bio, next.bio),
    followerCount: next.followerCount ?? existing.followerCount,
    followingCount: next.followingCount ?? existing.followingCount,
    profileUrl: next.profileUrl || existing.profileUrl,
    avatarUrl: next.avatarUrl || existing.avatarUrl
  };
}

function preferredText(first, second) {
  return second && second.length > (first || '').length ? second : (first || second || '');
}

function detectLogin() {
  const profileLink = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
  const pathMatch = profileLink ? new URL(profileLink.href, location.origin).pathname.match(/^\/([^/]+)$/) : null;
  const username = pathMatch?.[1] || inferUsernameFromPage();
  const accountSwitcher = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]');
  return {
    loggedIn: Boolean(username && accountSwitcher),
    username: username || null
  };
}

function inferUsernameFromPage() {
  const ownProfileAnchor = Array.from(document.querySelectorAll('a[href]')).find((anchor) => {
    if (anchor.getAttribute('data-testid') === 'AppTabBar_Profile_Link') {
      return true;
    }
    return /^\/[^/]+\/(followers|following)$/.test(new URL(anchor.href, location.origin).pathname);
  });

  if (!ownProfileAnchor) {
    return null;
  }

  const match = new URL(ownProfileAnchor.href, location.origin).pathname.match(/^\/([^/]+)/);
  return match?.[1] || null;
}

function isSupportedPage() {
  return ['x.com', 'twitter.com', 'www.twitter.com'].includes(location.hostname);
}

function readJob() {
  try {
    const raw = sessionStorage.getItem(JOB_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

async function sendProgress(progress) {
  try {
    await chrome.runtime.sendMessage({
      type: 'FETCH_PROGRESS',
      progress
    });
  } catch (error) {
    void error;
  }
}

function summarizeResults(results) {
  return {
    followers: Array.isArray(results?.followers) ? results.followers.length : 0,
    following: Array.isArray(results?.following) ? results.following.length : 0
  };
}

function installPageHook() {
  if (window[PAGE_FLAG]) {
    return;
  }
  window[PAGE_FLAG] = true;

  const script = document.createElement('script');
  script.src = chrome.runtime.getURL('page-hook.js');
  script.async = false;
  script.onload = () => script.remove();
  script.onerror = () => {
    script.remove();
    console.error('X Friends Exporter failed to load page hook.');
  };

  document.documentElement.appendChild(script);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function capitalize(value) {
  return value.slice(0, 1).toUpperCase() + value.slice(1);
}

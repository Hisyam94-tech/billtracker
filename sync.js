'use strict';
/* Automatic sync with Supabase. Sign in once per device; after that the app works from the
   device's copy (also offline) and keeps it in step with the database.
   Uses the globals from app.js: state, clean, save, render. */

const SUPABASE_URL = 'https://oatqhyfkhuoptwgquofj.supabase.co';
// The publishable key is meant to be public. Row Level Security is what protects the data.
const SUPABASE_KEY = 'sb_publishable_9_epflRyJoNBLXZAcPhEvw_iFWIRbgj';
const SYNC_KEY = 'paid-sync-v1';
const EVERY = 20000; // how often to look for changes from other devices while the app is on screen

// session: the sign-in. base: the data as last seen on the server, to work out what changed here.
let account = null;
try { account = JSON.parse(localStorage.getItem(SYNC_KEY)); } catch { /* signed out */ }

const keepAccount = () => {
  try {
    if (account) localStorage.setItem(SYNC_KEY, JSON.stringify(account));
    else localStorage.removeItem(SYNC_KEY);
  } catch { /* storage blocked: stay signed in until the page closes */ }
};

async function request(path, { method = 'GET', body, token, prefer } = {}) {
  const res = await fetch(SUPABASE_URL + path, {
    method,
    headers: {
      apikey: SUPABASE_KEY,
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(prefer && { Prefer: prefer }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw Object.assign(new Error(data?.msg || data?.error_description || data?.message || `Error ${res.status}`), { status: res.status });
  return data;
}

async function getToken(grant, body) {
  const data = await request(`/auth/v1/token?grant_type=${grant}`, { method: 'POST', body });
  return { access: data.access_token, refresh: data.refresh_token, expires: Date.now() + data.expires_in * 1000, email: data.user.email };
}

// One refresh at a time: the refresh token can only be used once.
let refreshing = null;
function refresh() {
  const mine = account;
  refreshing ||= getToken('refresh_token', { refresh_token: mine.session.refresh })
    .then((session) => { mine.session = session; if (account === mine) keepAccount(); })
    .catch((error) => {
      // Rejected (not just offline): ask for the password again, keeping unsent changes.
      if ([400, 401, 403].includes(error.status) && account === mine) { mine.expired = true; keepAccount(); }
      throw error;
    })
    .finally(() => { refreshing = null; });
  return refreshing;
}

async function db(path, options = {}) {
  if (Date.now() > account.session.expires - 60000) await refresh();
  return request(`/rest/v1/${path}`, { ...options, token: account.session.access });
}

/* Mapping between app data and database rows, keyed so two copies can be compared. */
function toRows(data) {
  const bills = new Map(data.items.map((i) => [i.id, {
    id: i.id, name: i.name, amount: i.amount, due_day: i.dueDay, category: i.category,
    repeat: i.repeat, start_month: i.start, end_month: i.end, note: i.note,
  }]));
  const payments = new Map();
  for (const [month, bucket] of Object.entries(data.payments)) {
    for (const [id, p] of Object.entries(bucket)) {
      if (bills.has(id)) payments.set(`${id}|${month}`, { bill_id: id, month, amount: p.amount, paid_at: p.date });
    }
  }
  const settings = new Map([['me', { currency: data.currency }]]);
  const contacts = new Map((data.contacts || []).map((c) => [c.number, { number: c.number, name: c.name }]));
  return { bills, payments, settings, contacts };
}

function fromRows(bills, payments, settings, contacts) {
  const paid = {};
  for (const p of payments) (paid[p.month] ||= {})[p.bill_id] = { amount: p.amount, date: p.paid_at };
  return clean({
    currency: settings[0]?.currency, payments: paid, contacts,
    items: bills.map((b) => ({
      id: b.id, name: b.name, amount: b.amount, dueDay: b.due_day, category: b.category,
      repeat: b.repeat, start: b.start_month, end: b.end_month, note: b.note,
    })),
  });
}

// Same data gives the same text, whatever order the rows are in.
const fingerprint = (data) => JSON.stringify(Object.values(toRows(data)).map((rows) => [...rows].sort()));

const pull = async () => fromRows(...await Promise.all(['bills', 'payments', 'settings', 'contacts'].map((t) => db(`${t}?select=*`))));

// Sends only what differs between `base` and `next`, so other devices' changes are left alone.
async function push(base, next) {
  const before = toRows(base);
  const after = toRows(next);
  const changed = (table) => [...after[table]].filter(([k, row]) => JSON.stringify(row) !== JSON.stringify(before[table].get(k))).map(([, row]) => row);
  const removed = (table) => [...before[table]].filter(([k]) => !after[table].has(k)).map(([, row]) => row);
  const upsert = (table, rows) => rows.length && db(table, { method: 'POST', body: rows, prefer: 'resolution=merge-duplicates,return=minimal' });
  const eq = (v) => `eq.${encodeURIComponent(v)}`;

  for (const p of removed('payments')) await db(`payments?bill_id=${eq(p.bill_id)}&month=${eq(p.month)}`, { method: 'DELETE' });
  for (const b of removed('bills')) await db(`bills?id=${eq(b.id)}`, { method: 'DELETE' });
  await upsert('bills', changed('bills'));
  await upsert('settings', changed('settings'));
  for (const c of removed('contacts')) await db(`contacts?number=${eq(c.number)}`, { method: 'DELETE' });
  await upsert('contacts', changed('contacts'));
  for (const p of changed('payments')) {
    try { await upsert('payments', [p]); }
    catch (error) { if (error.status !== 409) throw error; } // the bill was deleted on another device
  }
}

// Keeps everything from both: where the same bill or payment is in each, the account's wins.
function merge(remote, local) {
  const known = new Set(remote.items.map((i) => i.id));
  const payments = {};
  for (const month of new Set([...Object.keys(local.payments), ...Object.keys(remote.payments)])) {
    payments[month] = { ...local.payments[month], ...remote.payments[month] };
  }
  return clean({
    currency: remote.items.length ? remote.currency : local.currency,
    items: [...remote.items, ...local.items.filter((i) => !known.has(i.id))],
    payments,
    contacts: [...local.contacts, ...remote.contacts], // the later entry wins for a number in both
  });
}

const signedIn = () => account && !account.expired;
let running = null;
let syncAgain = false;
let syncTimer;

// Resolves to true when this device and the database match.
function sync() {
  if (!signedIn()) return Promise.resolve(false);
  if (running) { syncAgain = true; return running; }
  running = syncOnce().finally(() => {
    running = null;
    if (syncAgain) { syncAgain = false; scheduleSync(); }
    showAccount();
  });
  return running;
}

async function syncOnce() {
  const mine = account;
  try {
    const sent = structuredClone(state);
    await push(mine.base, sent);
    if (account !== mine) return false;
    mine.base = sent;
    keepAccount();
    const remote = await pull();
    if (account !== mine) return false;
    // If something was edited while we were waiting, keep it and go round again.
    if (JSON.stringify(state) !== JSON.stringify(sent)) syncAgain = true;
    else if (fingerprint(remote) !== fingerprint(sent)) {
      mine.base = remote;
      state = structuredClone(remote);
      keepAccount();
      save();
      render();
    }
    showProblem('');
    return true;
  } catch (error) {
    if (account === mine) showProblem(navigator.onLine ? `Not synced yet: ${error.message}` : 'Offline. Changes will sync when you reconnect.');
    return false;
  }
}

// Called by save() after every change.
function scheduleSync() {
  if (!signedIn()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, 600);
}

/* Sign-in screen and the small amount of account UI */
const signInDialog = document.querySelector('#signIn');

// Sync is silent when it works; only problems are shown.
function showProblem(message) {
  const line = document.querySelector('#syncStatus');
  line.textContent = message;
  line.hidden = !message;
}

function showAccount() {
  document.querySelector('#account').textContent = account ? `Signed in as ${account.session.email}` : '';
  if (signedIn()) {
    if (signInDialog.open) signInDialog.close();
  } else if (!signInDialog.open) {
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    signInDialog.showModal();
  }
}

// The app cannot be used signed out, so Escape must not dismiss the sign-in screen.
signInDialog.oncancel = (event) => event.preventDefault();
signInDialog.onclose = () => { if (!signedIn()) signInDialog.showModal(); };

document.querySelector('#signInForm').onsubmit = async (event) => {
  event.preventDefault();
  const form = event.target;
  const button = form.querySelector('button');
  const message = document.querySelector('#signInStatus');
  const { email, password } = Object.fromEntries(new FormData(form));
  const previous = account;
  button.disabled = true;
  message.textContent = 'Signing in…';
  try {
    const session = await getToken('password', { email, password });
    if (previous && previous.session.email === session.email) {
      account = { session, base: previous.base }; // same person again: carry on where it stopped
    } else {
      if (previous) state = clean({ items: [] }); // never carry one account's bills into another
      account = { session, base: clean({ items: [] }) };
      const remote = await pull();
      account.base = remote;
      state = merge(remote, state); // anything only on this device is uploaded by sync()
    }
    keepAccount();
    save();
    form.reset();
    message.textContent = '';
    render();
    showAccount();
    if (await sync()) offerSetup(); // setup.js
  } catch (error) {
    account = previous;
    message.textContent = error.status ? error.message : 'Could not connect. Check your internet and try again.';
  } finally {
    button.disabled = false;
  }
};

document.querySelector('#signOut').onclick = async () => {
  await sync();
  const unsent = fingerprint(state) !== fingerprint(account.base);
  if (!confirm(unsent ? 'Some changes are not synced and will be lost. Sign out anyway?' : 'Sign out and remove the bills from this device? They stay in your account.')) return;
  request('/auth/v1/logout?scope=local', { method: 'POST', token: account.session.access }).catch(() => {});
  account = null;
  keepAccount();
  state = clean({ items: [] });
  save();
  showProblem('');
  render();
  showAccount();
};

window.addEventListener('online', sync);
window.addEventListener('focus', sync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
setInterval(() => { if (!document.hidden) sync(); }, EVERY);
showAccount();
sync();

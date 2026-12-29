'use strict';
/* Optional sync with Supabase. The app keeps working from this device's copy when offline.
   Uses the globals from app.js: state, clean, save, render, toast. */

const SUPABASE_URL = 'https://oatqhyfkhuoptwgquofj.supabase.co';
// The publishable key is meant to be public. Row Level Security is what protects the data.
const SUPABASE_KEY = 'sb_publishable_9_epflRyJoNBLXZAcPhEvw_iFWIRbgj';
const SYNC_KEY = 'paid-sync-v1';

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

async function db(path, options = {}) {
  if (Date.now() > account.session.expires - 60000) {
    account.session = await getToken('refresh_token', { refresh_token: account.session.refresh });
    keepAccount();
  }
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
  const settings = new Map([['me', { currency: data.currency, income: data.income }]]);
  return { bills, payments, settings };
}

function fromRows(bills, payments, settings) {
  const paid = {};
  for (const p of payments) (paid[p.month] ||= {})[p.bill_id] = { amount: p.amount, date: p.paid_at };
  return clean({
    currency: settings[0]?.currency, income: settings[0]?.income, payments: paid,
    items: bills.map((b) => ({
      id: b.id, name: b.name, amount: b.amount, dueDay: b.due_day, category: b.category,
      repeat: b.repeat, start: b.start_month, end: b.end_month, note: b.note,
    })),
  });
}

// Same data gives the same text, whatever order the rows are in.
const fingerprint = (data) => JSON.stringify(Object.values(toRows(data)).map((rows) => [...rows].sort()));

const pull = async () => fromRows(...await Promise.all(['bills', 'payments', 'settings'].map((t) => db(`${t}?select=*`))));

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
  for (const p of changed('payments')) {
    try { await upsert('payments', [p]); }
    catch (error) { if (error.status !== 409) throw error; } // the bill was deleted on another device
  }
}

let syncing = false;
let syncAgain = false;
let syncTimer;

async function sync() {
  if (!account) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  showSync('Syncing…');
  try {
    const sent = structuredClone(state);
    await push(account.base, sent);
    account.base = sent;
    keepAccount();
    const remote = await pull();
    if (!account) return;
    // If something was edited while we were waiting, keep it and go round again.
    if (JSON.stringify(state) !== JSON.stringify(sent)) syncAgain = true;
    else if (fingerprint(remote) !== fingerprint(sent)) {
      account.base = remote;
      state = structuredClone(remote);
      keepAccount();
      save();
      render();
    }
    showSync('Up to date');
  } catch (error) {
    if (error.status === 400 || error.status === 401) showSync('Please sign out and sign in again');
    else showSync(navigator.onLine ? `Not synced: ${error.message}` : 'Offline. Changes will sync later.');
  } finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; scheduleSync(); }
  }
}

// Called by save() after every change.
function scheduleSync() {
  if (!account || syncing) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, 600);
}

function showSync(message) {
  document.querySelector('#signedIn').hidden = !account;
  document.querySelector('#signInForm').hidden = !!account;
  document.querySelector('#account').textContent = account ? `Signed in as ${account.session.email}` : '';
  if (message !== undefined) document.querySelector('#syncStatus').textContent = message;
}

document.querySelector('#signInForm').onsubmit = async (event) => {
  event.preventDefault();
  const form = event.target;
  const { email, password } = Object.fromEntries(new FormData(form));
  showSync('Signing in…');
  try {
    account = { session: await getToken('password', { email, password }), base: clean({ items: [] }) };
    const remote = await pull();
    if (remote.items.length) {
      if (state.items.length && !confirm(`Your account already has ${remote.items.length} bills. Replace the ${state.items.length} on this device with them?`)) {
        account = null;
        return showSync('Sign-in cancelled. Nothing was changed.');
      }
      account.base = remote;
      state = structuredClone(remote);
      save();
    } else if (state.items.length && !confirm(`Upload the ${state.items.length} bills on this device to your account?`)) {
      account = null;
      return showSync('Sign-in cancelled. Nothing was changed.');
    }
    keepAccount();
    form.reset();
    showSync();
    render();
    await sync();
    if (document.querySelector('#syncStatus').textContent === 'Up to date') offerSetup(); // setup.js
  } catch (error) {
    account = null;
    showSync(error.message);
  }
};

document.querySelector('#syncNow').onclick = sync;
document.querySelector('#signOut').onclick = async () => {
  await sync();
  const unsent = fingerprint(state) !== fingerprint(account.base);
  if (!confirm(unsent ? 'Some changes are not synced and will be lost. Sign out anyway?' : 'Sign out and remove the bills from this device? They stay in your account.')) return;
  request('/auth/v1/logout?scope=local', { method: 'POST', token: account.session.access }).catch(() => {});
  account = null;
  keepAccount();
  state = clean({ items: [] });
  save();
  render();
  showSync('Signed out');
};

window.addEventListener('online', sync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
showSync();
sync();

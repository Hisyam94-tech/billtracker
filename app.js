'use strict';

const KEY = 'paid-tracker-v1';
const CATEGORIES = ['Housing', 'Loan', 'Utilities', 'Insurance', 'Subscription', 'Credit card', 'Family', 'Savings', 'Other'];
// Line icons, one per category.
const ICONS = {
  Housing: 'M4 11 12 4l8 7M6 10v10h12V10M10 20v-5h4v5',
  Loan: 'M4 16v-4l2-5h12l2 5v4zM4 12h16M7 16v3M17 16v3',
  Utilities: 'M13 3 5 14h6l-1 7 8-11h-6z',
  Insurance: 'M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6zM9 12l2 2 4-4',
  Subscription: 'M3 5h18v14H3zM10 9l5 3-5 3z',
  'Credit card': 'M3 6h18v12H3zM3 10h18M7 15h4',
  Family: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-4 3-6 6-6s6 2 6 6M16 6a3 3 0 0 1 0 5M17 14c2.5.5 4 2.5 4 6',
  Savings: 'M12 4c4.4 0 7 1.3 7 3s-2.6 3-7 3-7-1.3-7-3 2.6-3 7-3zM5 7v10c0 1.7 2.6 3 7 3s7-1.3 7-3V7M5 12c0 1.7 2.6 3 7 3s7-1.3 7-3',
  Other: 'M4 4h7l9 9-7 7-9-9zM8.5 8.5h.01',
};
const TITLES = { overview: 'Overview', bills: 'Bills', calendar: 'Calendar', insights: 'Insights' };
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const dayKey = (d) => `${monthKey(d)}-${String(d.getDate()).padStart(2, '0')}`;
const monthDate = (key) => { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1); };
const addMonths = (key, n) => { const d = monthDate(key); return monthKey(new Date(d.getFullYear(), d.getMonth() + n, 1)); };
const daysIn = (key) => { const d = monthDate(key); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
const dueDate = (key, day) => { const d = monthDate(key); d.setDate(Math.min(day, daysIn(key))); return d; }; // 31 → last day of short months
const shortDate = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const monthName = (key, style = 'long') => monthDate(key).toLocaleDateString('en-GB', { month: style, year: 'numeric' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// items: the commitments. payments: { 'YYYY-MM': { itemId: { amount, date } } }. contacts: [{ name, number }]
let state = { currency: 'RM', items: [], payments: {}, contacts: [] };
try {
  const saved = JSON.parse(localStorage.getItem(KEY));
  if (saved) state = clean(saved);
} catch { /* unreadable or blocked storage: start empty */ }

// Earlier versions offered sample bills. Remove any still saved, but keep ones that were renamed or repriced.
const SAMPLES = ['House rent|1200', 'Car loan|650', 'Electricity|140', 'Internet|129', 'Insurance|220', 'Streaming|55'];
const isSample = (i) => SAMPLES[+i.id.slice(6)] === `${i.name}|${i.amount}` && i.id.startsWith('sample');
const samples = state.items.filter(isSample);
if (samples.length) {
  state.items = state.items.filter((i) => !isSample(i));
  for (const bucket of Object.values(state.payments)) for (const s of samples) delete bucket[s.id];
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage blocked */ }
}

let month = monthKey(new Date());
let view = 'overview';
let filter = 'all';
let selectedDay = null;
let editing = null;
let viewing = null; // { item, key } shown in the detail sheet

// Keeps only well-formed data, so a bad backup file cannot break the app.
function clean(data) {
  if (!data || !Array.isArray(data.items)) throw new Error('Not a backup file');
  const isMonth = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
  const items = data.items
    .filter((i) => i && i.id && i.name && isMonth(i.start) && Number.isFinite(+i.amount))
    .map((i) => ({
      id: String(i.id), name: String(i.name), amount: +i.amount,
      dueDay: Math.min(31, Math.max(1, Math.trunc(+i.dueDay) || 1)),
      category: CATEGORIES.includes(i.category) ? i.category : 'Other',
      repeat: i.repeat === 'once' ? 'once' : 'monthly',
      start: i.start, end: isMonth(i.end) ? i.end : '', note: String(i.note || ''),
    }));
  const payments = {};
  for (const [key, bucket] of Object.entries(data.payments || {})) {
    if (!isMonth(key) || !bucket) continue;
    for (const [id, p] of Object.entries(bucket)) {
      if (p && Number.isFinite(+p.amount) && !Number.isNaN(Date.parse(p.date))) {
        (payments[key] ||= {})[id] = { amount: +p.amount, date: p.date };
      }
    }
  }
  // One contact per number.
  const contacts = [...new Map((Array.isArray(data.contacts) ? data.contacts : [])
    .filter((c) => c && c.name && /^\d{8,15}$/.test(c.number))
    .map((c) => [c.number, { name: String(c.name), number: String(c.number) }])).values()]
    .sort((a, b) => a.name.localeCompare(b.name) || a.number.localeCompare(b.number));
  return { currency: String(data.currency ?? 'RM').slice(0, 5), items, payments, contacts };
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { toast('Could not save — browser storage is blocked or full'); }
  if (typeof scheduleSync === 'function') scheduleSync(); // sync.js
}

const money = (n) => `${state.currency} ${n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const sum = (rows) => rows.reduce((s, r) => s + r.amount, 0);
const activeIn = (item, key) => item.repeat === 'once'
  ? item.start === key
  : item.start <= key && (!item.end || key <= item.end);
const paymentOf = (id, key) => state.payments[key]?.[id];

function rowFor(item, key) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const payment = paymentOf(item.id, key);
  const due = dueDate(key, item.dueDay);
  const days = Math.round((due - today) / 86400000);
  let status = 'Upcoming', tone = '';
  if (payment) { status = `Paid ${shortDate(new Date(payment.date))}`; tone = 'done'; }
  else if (days < 0) { status = `Overdue ${plural(-days, 'day')}`; tone = 'over'; }
  else if (days === 0) { status = 'Due today'; tone = 'soon'; }
  else if (days <= 7) { status = `Due in ${plural(days, 'day')}`; tone = 'soon'; }
  return { item, key, payment, due, days, status, tone, amount: payment ? payment.amount : item.amount };
}

const rowsFor = (key) => state.items
  .filter((item) => activeIn(item, key) || paymentOf(item.id, key))
  .map((item) => rowFor(item, key))
  .sort((a, b) => !!a.payment - !!b.payment || a.due - b.due || a.item.name.localeCompare(b.item.name));

// Unpaid bills whose due date passed in months before the one on screen.
function earlierUnpaid() {
  const first = state.items.map((i) => i.start).sort()[0];
  const found = [];
  for (let key = first; key && key < month && key <= monthKey(new Date()); key = addMonths(key, 1)) {
    found.push(...rowsFor(key).filter((r) => r.tone === 'over'));
  }
  return found;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function categoryIcon(category) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[category] || ICONS.Other);
  svg.append(path);
  return svg;
}

function avatar(category) {
  const node = el('span', 'avatar');
  node.append(categoryIcon(category));
  return node;
}

function billItem(row, showMonth) {
  const { item, payment, due, status, tone, amount } = row;
  const li = el('li', payment ? 'item paid' : 'item');

  const open = el('button', 'open');
  const info = el('span', 'info');
  const when = showMonth ? `${shortDate(due)} ${due.getFullYear()}` : shortDate(due);
  info.append(el('span', 'name', item.name), el('span', 'meta', `${item.category} · ${when}`));
  const right = el('span', 'right');
  right.append(el('span', 'amount', money(amount)), el('span', `status ${tone}`, status));
  open.append(avatar(item.category), info, right);
  open.onclick = () => openDetail(item, row.key);

  const check = el('button', 'check');
  check.append(el('span', '', '✓'));
  check.setAttribute('aria-label', `Mark ${item.name} as ${payment ? 'unpaid' : 'paid'}`);
  check.setAttribute('aria-pressed', !!payment);
  check.onclick = () => togglePaid(item, row.key);

  const face = el('div', 'face');
  face.append(open, check);
  swipeable(li, face, {
    paid: !!payment,
    onToggle: () => togglePaid(item, row.key),
    onEdit: () => openEditor(item),
    onDelete: () => deleteItem(item),
  }); // swipe.js
  return li;
}

const fillList = (node, rows, emptyText, showMonth) => node.replaceChildren(
  ...(rows.length ? rows.map((r) => billItem(r, showMonth)) : [el('li', 'none', emptyText)]),
);

function stat(label, value, hint, tone = '') {
  const card = el('div', 'card stat');
  card.append(el('p', 'label', label), el('p', `num ${tone}`, value), el('p', 'muted', hint));
  return card;
}

function categoryList(node, rows) {
  const totals = new Map();
  for (const r of rows) totals.set(r.item.category, (totals.get(r.item.category) || 0) + r.amount);
  const all = sum(rows);
  const sorted = [...totals].sort((a, b) => b[1] - a[1]);
  node.replaceChildren(...(sorted.length ? sorted.map(([name, value]) => {
    const li = el('li');
    const head = el('p');
    const label = el('span', 'cat-name');
    label.append(categoryIcon(name), name);
    head.append(label, el('strong', '', money(value)));
    const track = el('div', 'track');
    const fill = el('i');
    fill.style.width = `${(value / sorted[0][1]) * 100}%`;
    track.append(fill);
    li.append(head, track, el('small', 'muted', `${all ? Math.round((value / all) * 100) : 0}% of the month`));
    return li;
  }) : [el('li', 'none', 'Nothing scheduled this month.')]));
}

function renderOverview(rows) {
  $('#welcome').hidden = state.items.length > 0;
  $('#dash').hidden = !state.items.length;

  const total = sum(rows);
  const done = rows.filter((r) => r.payment);
  const paid = sum(done);
  const pct = total ? Math.round((paid / total) * 100) : rows.length && done.length === rows.length ? 100 : 0;
  $('#remaining').textContent = money(total - paid);
  $('#progress i').style.width = `${pct}%`;
  $('#progress').setAttribute('aria-valuenow', pct);
  $('#progressText').textContent = !rows.length ? 'Nothing scheduled'
    : done.length === rows.length ? 'All paid for this month'
    : `${done.length} of ${rows.length} paid · ${pct}%`;
  const next = rows.find((r) => !r.payment && r.days >= 0);
  $('#nextDue').hidden = !next;
  if (next) $('#nextDue').textContent = `Next: ${next.item.name}, ${money(next.amount)} on ${shortDate(next.due)}`;

  const earlier = earlierUnpaid();
  const overdue = [...earlier, ...rows.filter((r) => r.tone === 'over')];
  const stats = [
    stat('Paid', money(paid), plural(done.length, 'bill'), 'accent'),
    stat('Overdue', money(sum(overdue)), overdue.length ? plural(overdue.length, 'bill') : 'Nothing late', overdue.length ? 'bad' : ''),
  ];
  $('#stats').replaceChildren(...stats);

  const soon = rows.filter((r) => r.tone === 'soon');
  fillList($('#attention'), [...overdue, ...soon], 'Nothing overdue or due within 7 days.', earlier.length > 0);
}

function renderBills(rows) {
  $$('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.filter === filter));
  const query = $('#search').value.trim().toLowerCase();
  const shown = rows.filter((r) => (filter === 'all' || (filter === 'paid') === !!r.payment)
    && `${r.item.name} ${r.item.category} ${r.item.note}`.toLowerCase().includes(query));
  const groups = [
    ['Overdue', shown.filter((r) => r.tone === 'over')],
    ['Due within 7 days', shown.filter((r) => r.tone === 'soon')],
    ['Later', shown.filter((r) => !r.payment && !r.tone)],
    ['Paid', shown.filter((r) => r.payment)],
  ].filter(([, list]) => list.length);

  $('#groups').replaceChildren(...(groups.length ? groups.map(([title, list]) => {
    const card = el('section', 'card');
    const head = el('header');
    head.append(el('h2', '', `${title} (${list.length})`), el('strong', '', money(sum(list))));
    const ul = el('ul', 'list');
    fillList(ul, list);
    card.append(head, ul);
    return card;
  }) : [el('p', 'none', rows.length ? 'No bills match.' : 'Nothing scheduled for this month.')]));
}

function renderCalendar(rows) {
  const count = daysIn(month);
  const today = new Date();
  if (!selectedDay || selectedDay > count) selectedDay = month === monthKey(today) ? today.getDate() : rows[0]?.due.getDate() || 1;
  const blanks = (monthDate(month).getDay() + 6) % 7; // week starts Monday
  const cells = Array.from({ length: blanks }, () => el('span'));
  for (let day = 1; day <= count; day++) {
    const due = rows.filter((r) => r.due.getDate() === day);
    const cell = el('button', 'day');
    if (month === monthKey(today) && day === today.getDate()) cell.classList.add('today');
    cell.setAttribute('aria-pressed', day === selectedDay);
    cell.setAttribute('aria-label', `${day} ${monthName(month)}, ${plural(due.length, 'bill')}`);
    const dots = el('span', 'dots');
    dots.append(...due.slice(0, 3).map((r) => el('i', r.tone)));
    cell.append(el('span', '', day), dots);
    if (due.length) cell.append(el('small', '', Math.round(sum(due)).toLocaleString('en-MY')));
    cell.onclick = () => { selectedDay = day; render(); };
    cells.push(cell);
  }
  $('#days').replaceChildren(...cells);
  $('#dayTitle').textContent = `Due ${shortDate(dueDate(month, selectedDay))}`;
  fillList($('#dayList'), rows.filter((r) => r.due.getDate() === selectedDay), 'No bills due on this day.');
}

function renderInsights(rows) {
  const months = Array.from({ length: 6 }, (_, i) => addMonths(month, i - 5)).map((key) => {
    const list = rowsFor(key);
    const paid = sum(list.filter((r) => r.payment));
    return { key, paid, total: sum(list) };
  });
  const top = Math.max(...months.map((m) => m.total), 1);
  $('#chart').replaceChildren(...months.map(({ key, paid, total }) => {
    const col = el('button', key === month ? 'col current' : 'col');
    col.title = `${monthName(key)}: ${money(paid)} paid, ${money(total - paid)} unpaid`;
    col.setAttribute('aria-label', col.title);
    const stack = el('span', 'stack');
    for (const [name, value] of [['due-seg', total - paid], ['paid-seg', paid]]) {
      if (!value) continue;
      const seg = el('i', name);
      seg.style.height = `${(value / top) * 100}%`;
      stack.append(seg);
    }
    col.append(el('small', '', total ? Math.round(total).toLocaleString('en-MY') : '–'), stack, el('span', '', monthDate(key).toLocaleDateString('en-GB', { month: 'short' })));
    col.onclick = () => { month = key; render(); };
    return col;
  }));
  const used = months.filter((m) => m.total);
  $('#chartNote').textContent = used.length
    ? `Average ${money(used.reduce((s, m) => s + m.total, 0) / used.length)} a month. Tap a bar to open that month.`
    : 'No history yet.';

  const year = month.slice(0, 4);
  const paidThisYear = Object.entries(state.payments)
    .filter(([key]) => key.startsWith(year))
    .flatMap(([, bucket]) => Object.values(bucket));
  const monthly = rows.filter((r) => r.item.repeat === 'monthly');
  const biggest = [...rows].sort((a, b) => b.amount - a.amount)[0];
  $('#yearStats').replaceChildren(
    stat(`Paid in ${year}`, money(sum(paidThisYear)), plural(paidThisYear.length, 'payment'), 'accent'),
    stat('Recurring per year', money(sum(monthly) * 12), `${money(sum(monthly))} a month`),
    stat('Biggest bill', biggest ? money(biggest.amount) : '—', biggest ? biggest.item.name : ''),
  );
  categoryList($('#insightCats'), rows);
}

function render() {
  const rows = rowsFor(month);
  $('#monthLabel').textContent = monthName(month, 'short');
  $('#viewTitle').textContent = TITLES[view];
  $$('.nav [data-view]').forEach((b) => b.setAttribute('aria-current', b.dataset.view === view ? 'page' : 'false'));
  $$('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== view));
  ({ overview: renderOverview, bills: renderBills, calendar: renderCalendar, insights: renderInsights })[view](rows);
  if ($('#detail').open) renderDetail();
  if ($('#settings').open) renderContacts();
}

function setPayment(item, key, payment) {
  const bucket = (state.payments[key] ||= {});
  if (payment) bucket[item.id] = payment;
  else delete bucket[item.id];
  save();
  render();
  if (payment) toast(`${item.name} marked paid`, $('#detail').open ? undefined : whatsappLink(item, key, payment)); // the sheet has its own button
  else toast(`${item.name} marked unpaid`);
}

const keepContacts = (list) => {
  state.contacts = clean({ items: [], contacts: list }).contacts;
  save();
  renderContacts();
};

// Contacts used to be kept on each device only; move them into the synced data.
try {
  const old = JSON.parse(localStorage.getItem('paid-whatsapp-v1'));
  if (Array.isArray(old)) {
    state.contacts = clean({ items: [], contacts: [...state.contacts, ...old] }).contacts;
    localStorage.setItem(KEY, JSON.stringify(state));
    localStorage.removeItem('paid-whatsapp-v1');
  }
} catch { /* unreadable or blocked storage: nothing to move */ }

// Opens WhatsApp with the message written; the user taps send.
function whatsappLink(item, key, payment) {
  const paidOn = new Date(payment.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const text = `Paid: ${item.name} (${monthName(key, 'short')}), ${money(payment.amount)} on ${paidOn}`;
  const contacts = state.contacts;
  return `https://wa.me/${contacts.length === 1 ? contacts[0].number : ''}?text=${encodeURIComponent(text)}`;
}

// With two or more contacts a send button asks who first. One link reaches one chat.
function chooseContact(event) {
  const contacts = state.contacts;
  if (contacts.length < 2) return;
  event.preventDefault();
  const query = new URL(event.currentTarget.href).search;
  $('#waChoices').replaceChildren(...[...contacts, { name: 'Another chat or group', number: '' }].map((c) => {
    const link = el('a', 'btn', c.name);
    link.href = `https://wa.me/${c.number}${query}`;
    link.target = '_blank';
    link.rel = 'noopener';
    link.onclick = () => link.classList.add('sent');
    return link;
  }));
  $('#waPick').showModal();
}

const togglePaid = (item, key) => setPayment(item, key, paymentOf(item.id, key) ? null : { amount: item.amount, date: new Date().toISOString() });

let toastTimer;
function toast(message, shareUrl) {
  // An open dialog sits above the page, so the message has to live inside it to be seen.
  ($('dialog[open]') || $('.app')).append($('#toast'));
  $('#toast').replaceChildren(el('span', 'toast-text', message));
  if (shareUrl) {
    const link = el('a', '', 'Send on WhatsApp');
    link.href = shareUrl;
    link.target = '_blank';
    link.rel = 'noopener';
    link.onclick = chooseContact;
    $('#toast').append(link);
  }
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), shareUrl ? 6000 : 2200);
}

/* Detail sheet */
function openDetail(item, key) {
  viewing = { item, key };
  renderDetail();
  $('#detail').showModal();
}

function renderDetail() {
  const { item, key } = viewing;
  const row = rowFor(item, key);
  $('#dAvatar').replaceChildren(categoryIcon(item.category));
  $('#dName').textContent = item.name;
  $('#dMeta').textContent = `${item.category} · ${item.repeat === 'once' ? 'One time' : 'Every month'} · due ${shortDate(row.due)}`;
  $('#dAmount').textContent = money(row.amount);
  $('#dStatus').textContent = row.status;
  $('#dStatus').className = `status ${row.tone}`;
  $('#dNote').textContent = item.note;
  const pay = $('#payForm');
  pay.elements.amount.value = row.amount;
  pay.elements.date.value = dayKey(row.payment ? new Date(row.payment.date) : new Date());
  $('#paySave').textContent = row.payment ? 'Update payment' : 'Mark as paid';
  $('#unpay').hidden = !row.payment;
  $('#dShare').hidden = !row.payment;
  if (row.payment) $('#dShare').href = whatsappLink(item, key, row.payment);
  else $('#dShare').removeAttribute('href');
  $('#dRemind').hidden = item.repeat === 'once' && !!row.payment;

  const history = [];
  for (let i = 0; i < 6; i++) {
    const past = addMonths(key, -i);
    if (!activeIn(item, past) && !paymentOf(item.id, past)) continue;
    const r = rowFor(item, past);
    const li = el('li');
    li.append(el('span', '', monthName(past, 'short')), el('span', `status ${r.tone}`, r.status), el('strong', '', money(r.amount)));
    history.push(li);
  }
  $('#dHistory').replaceChildren(...history);
}

$('#payForm').onsubmit = (event) => {
  event.preventDefault();
  const { amount, date } = Object.fromEntries(new FormData(event.target));
  setPayment(viewing.item, viewing.key, { amount: +amount, date: new Date(`${date}T12:00`).toISOString() });
};
$('#unpay').onclick = () => setPayment(viewing.item, viewing.key, null);
$('#dEdit').onclick = () => { $('#detail').close(); openEditor(viewing.item); };

/* Calendar reminders (.ics) */
function downloadFile(name, type, content) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function reminders(items, fromKey) {
  const text = (v) => v.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
  const events = items.flatMap((item) => {
    const first = item.start > fromKey ? item.start : fromKey;
    if (item.repeat === 'monthly' && item.end && first > item.end) return [];
    const key = item.repeat === 'once' ? item.start : first;
    // Days 29–31 fall back to the last day of shorter months.
    const days = item.dueDay > 28 ? Array.from({ length: item.dueDay - 27 }, (_, i) => 28 + i).join(',') + ';BYSETPOS=-1' : item.dueDay;
    const until = item.end ? `;UNTIL=${item.end.replace('-', '')}${daysIn(item.end)}` : '';
    return ['BEGIN:VEVENT', `UID:${item.id}@paid`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${dayKey(dueDate(key, item.dueDay)).replace(/-/g, '')}`,
      ...(item.repeat === 'monthly' ? [`RRULE:FREQ=MONTHLY;BYMONTHDAY=${days}${until}`] : []),
      `SUMMARY:${text(`Pay ${item.name} (${money(item.amount)})`)}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Bill due tomorrow', 'TRIGGER:-PT15H', 'END:VALARM', 'END:VEVENT'];
  });
  if (!events.length) return toast('No upcoming bills to remind you about');
  downloadFile('paid-reminders.ics', 'text/calendar', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Paid//Tracker//EN', ...events, 'END:VCALENDAR'].join('\r\n'));
}

$('#dRemind').onclick = () => reminders([viewing.item], viewing.key);
$('#remindAll').onclick = () => reminders(state.items.filter((i) => i.repeat === 'monthly' || i.start >= monthKey(new Date())), monthKey(new Date()));

/* Add / edit */
const form = $('#form');
form.category.append(...CATEGORIES.map((c) => new Option(c)));
const syncRepeat = () => { $('#endField').hidden = form.repeat.value === 'once'; };

// Month dropdowns, grouped by year. iPhone's own month picker does not fit the form.
function fillMonths(select, chosen, emptyLabel) {
  const now = new Date().getFullYear();
  const years = [now - 3, now + 35, ...(chosen ? [+chosen.slice(0, 4)] : [])];
  const groups = [];
  for (let year = Math.min(...years); year <= Math.max(...years); year++) {
    const group = document.createElement('optgroup');
    group.label = year;
    for (let m = 1; m <= 12; m++) {
      const key = `${year}-${String(m).padStart(2, '0')}`;
      group.append(new Option(monthName(key, 'short'), key));
    }
    groups.push(group);
  }
  select.replaceChildren(...(emptyLabel ? [new Option(emptyLabel, '')] : []), ...groups);
}

function openEditor(item) {
  editing = item || null;
  form.reset();
  $('#formTitle').textContent = item ? 'Edit bill' : 'New bill';
  $('#delete').hidden = !item;
  const values = item || { category: 'Other', repeat: 'monthly', start: month, dueDay: 1 };
  fillMonths(form.elements.start, values.start);
  fillMonths(form.elements.end, values.end, 'No end');
  for (const name of ['name', 'amount', 'dueDay', 'category', 'repeat', 'start', 'end', 'note']) {
    form.elements[name].value = values[name] ?? '';
  }
  syncRepeat();
  $('#editor').showModal();
}

form.repeat.onchange = syncRepeat;
form.onsubmit = (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  data.name = data.name.trim();
  if (!data.name) return form.elements.name.focus();
  if (data.repeat === 'once') data.end = '';
  if (data.end && data.end < data.start) return toast('End month is before start month');
  const item = { ...data, amount: +data.amount, dueDay: +data.dueDay, id: editing?.id || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}` };
  if (editing) state.items = state.items.map((i) => (i.id === item.id ? item : i));
  else state.items.push(item);
  save();
  $('#editor').close();
  render();
};

function deleteItem(item) {
  if (!confirm(`Delete "${item.name}" and its payment history?\n\nTo stop it but keep history, set an end month instead.`)) return;
  state.items = state.items.filter((i) => i.id !== item.id);
  for (const bucket of Object.values(state.payments)) delete bucket[item.id];
  save();
  $('#editor').close();
  render();
}
$('#delete').onclick = () => deleteItem(editing);

/* Navigation and settings */
function openSettings() {
  renderContacts();
  $('#settings').showModal();
}

$$('[data-view]').forEach((b) => (b.onclick = () => { view = b.dataset.view; render(); window.scrollTo(0, 0); }));
$$('[data-add]').forEach((b) => (b.onclick = () => openEditor()));
$$('[data-close]').forEach((b) => (b.onclick = () => b.closest('dialog').close()));
$$('[data-filter]').forEach((b) => (b.onclick = () => { filter = b.dataset.filter; render(); }));
$('#search').oninput = render;
$('#prev').onclick = () => { month = addMonths(month, -1); selectedDay = null; render(); };
$('#next').onclick = () => { month = addMonths(month, 1); selectedDay = null; render(); };
$('#monthLabel').onclick = () => { month = monthKey(new Date()); selectedDay = null; render(); };
$('#openSettings').onclick = openSettings;

function renderContacts() {
  $('#waList').replaceChildren(...state.contacts.map((c, index) => {
    const li = el('li');
    const remove = el('button', 'icon-btn', '×');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove ${c.name}`);
    remove.onclick = () => keepContacts(state.contacts.filter((_, i) => i !== index));
    li.append(el('span', '', c.name), el('small', 'muted', `+${c.number}`), remove);
    return li;
  }));
}

$('#dShare').onclick = chooseContact;
$('#waForm').onsubmit = (event) => {
  event.preventDefault();
  const { name, number } = event.target.elements;
  const digits = number.value.replace(/\D/g, '');
  // wa.me needs the country code, so a local number starting with 0 would reach nobody.
  if (digits.startsWith('0') || digits.length < 8 || digits.length > 15) return toast('Start with the country code, e.g. 60123456789');
  if (!name.value.trim()) return toast('Give this number a name');
  keepContacts([...state.contacts, { name: name.value.trim(), number: digits }]);
  event.target.reset();
};

$('#export').onclick = () => downloadFile(`paid-backup-${dayKey(new Date())}.json`, 'application/json', JSON.stringify(state, null, 2));
$('#import').onclick = () => $('#file').click();
$('#file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const next = clean({ ...data, contacts: data.contacts ?? state.contacts }); // older backups have none
    if (state.items.length && !confirm('Replace all current data with this backup?')) return;
    state = next;
    save();
    $('#settings').close();
    render();
    toast('Backup imported');
  } catch {
    alert('That file is not a valid backup.');
  }
};

render();
// Refresh due/overdue labels when the app is reopened on a later day.
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {}); // offline support is optional

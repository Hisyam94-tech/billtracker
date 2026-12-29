'use strict';
/* First-time guide: salary, then regular bills, then a summary.
   Uses the globals from app.js: state, save, render, money, el, month, CATEGORIES. */

const setupForm = document.querySelector('#setupForm');
const SETUP_TITLES = ['Your salary', 'Your monthly bills', 'You’re set'];
let step = 1;

function field(label, input) {
  const node = el('label', '', label);
  node.append(input);
  return node;
}

function input(className, attributes) {
  const node = el('input', className);
  Object.assign(node, attributes);
  return node;
}

function addSetupRow() {
  const category = el('select', 's-category');
  category.append(...CATEGORIES.map((c) => new Option(c)));
  const row = el('div', 'setup-row');
  row.append(
    field('Bill name', input('s-name', { maxLength: 60, placeholder: 'e.g. House rent', autocomplete: 'off' })),
    field('Amount', input('s-amount', { type: 'number', min: '0', step: '0.01', inputMode: 'decimal' })),
    field('Due day (1–31)', input('s-day', { type: 'number', min: '1', max: '31', inputMode: 'numeric' })),
    field('Category', category),
  );
  document.querySelector('#setupRows').append(row);
  return row;
}

// Rows with a name, as bills. A half-filled row is required to be completed.
const setupBills = () => [...document.querySelectorAll('.setup-row')]
  .map((row) => ({
    name: row.querySelector('.s-name').value.trim(),
    amount: +row.querySelector('.s-amount').value,
    dueDay: +row.querySelector('.s-day').value || 1,
    category: row.querySelector('.s-category').value,
  }))
  .filter((bill) => bill.name);

function showStep(next) {
  step = next;
  document.querySelector('#setupStep').textContent = `Step ${step} of 3`;
  document.querySelector('#setupTitle').textContent = SETUP_TITLES[step - 1];
  // A disabled fieldset is skipped by form validation, so only the visible step is checked.
  setupForm.querySelectorAll('[data-step]').forEach((f) => { f.hidden = f.disabled = +f.dataset.step !== step; });
  document.querySelector('#setupBack').hidden = step === 1;
  document.querySelector('#setupSkip').hidden = step === 3;
  document.querySelector('#setupNext').textContent = step === 3 ? 'Finish' : 'Next';
}

function summarise() {
  const bills = setupBills();
  const total = bills.reduce((sum, b) => sum + b.amount, 0);
  const salary = +setupForm.elements.salary.value || 0;
  const currency = setupForm.elements.currency.value.trim();
  const format = (n) => money(n).replace(state.currency, currency);
  const lines = [[`Monthly bills (${bills.length})`, format(total)]];
  if (salary) lines.unshift(['Salary', format(salary)]);
  if (salary) lines.push(['Left after bills', format(salary - total)]);
  document.querySelector('#setupSummary').replaceChildren(...lines.map(([label, value]) => {
    const li = el('li');
    li.append(el('span', '', label), el('strong', '', value));
    return li;
  }));
}

function openSetup() {
  setupForm.reset();
  setupForm.elements.currency.value = state.currency;
  setupForm.elements.salary.value = state.income || '';
  document.querySelector('#setupRows').replaceChildren();
  addSetupRow();
  showStep(1);
  document.querySelector('#setup').showModal();
}

// For a new account only: nothing has been set up yet.
function offerSetup() {
  if (state.items.length || state.income) return;
  document.querySelector('#settings').close();
  openSetup();
}

setupForm.onsubmit = (event) => {
  event.preventDefault();
  if (step === 2) {
    // A row with details but no name would be silently lost, so ask for the name.
    for (const row of document.querySelectorAll('.setup-row')) {
      const name = row.querySelector('.s-name');
      const amount = row.querySelector('.s-amount');
      name.required = !!amount.value;
      amount.required = !!name.value.trim();
    }
    if (!setupForm.reportValidity()) return;
    summarise();
  }
  if (step < 3) return showStep(step + 1);

  state.currency = setupForm.elements.currency.value.trim();
  state.income = Math.max(0, +setupForm.elements.salary.value || 0);
  state.items.push(...setupBills().map((bill, n) => ({
    ...bill, id: `${Date.now().toString(36)}-${n}`, repeat: 'monthly', start: month, end: '', note: '',
  })));
  save();
  document.querySelector('#setup').close();
  render();
};

document.querySelector('#addRow').onclick = () => addSetupRow().querySelector('.s-name').focus();
document.querySelector('#setupBack').onclick = () => showStep(step - 1);
document.querySelector('#setupSkip').onclick = () => document.querySelector('#setup').close();
document.querySelector('#startSetup').onclick = openSetup;

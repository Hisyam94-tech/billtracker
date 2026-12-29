'use strict';
/* Row actions. Phones: swipe right to mark paid or unpaid, swipe left for Edit and Delete.
   Tablets and laptops: a 3-dot menu with the same actions. Uses el from app.js. */

const SWIPE_OPEN = 144; // width of the Edit and Delete buttons
const SWIPE_DONE = 80; // how far right counts as "mark it"
let openRow = null; // closes the row that is currently showing its buttons
const wide = window.matchMedia('(min-width: 600px)'); // same breakpoint as styles.css

// One menu shared by all rows. A popover sits above the list, so rows cannot clip it.
const rowMenu = document.createElement('div');
rowMenu.className = 'row-menu';
rowMenu.popover = 'auto';
document.body.append(rowMenu);
window.addEventListener('scroll', () => rowMenu.hidePopover(), { passive: true });
window.addEventListener('resize', () => rowMenu.hidePopover());

function showRowMenu(anchor, actions) {
  rowMenu.replaceChildren(...actions.map(([label, className, run]) => {
    const button = el('button', className, label);
    button.onclick = () => { rowMenu.hidePopover(); run(); };
    return button;
  }));
  rowMenu.showPopover();
  const at = anchor.getBoundingClientRect();
  const below = at.bottom + 4;
  rowMenu.style.top = `${below + rowMenu.offsetHeight > innerHeight ? at.top - rowMenu.offsetHeight - 4 : below}px`;
  rowMenu.style.left = `${Math.max(8, at.right - rowMenu.offsetWidth)}px`;
  rowMenu.querySelector('button').focus();
}

function swipeable(li, face, { paid, onToggle, onEdit, onDelete }) {
  const done = el('div', 'swipe-done', paid ? '↺ Unpaid' : '✓ Paid');
  done.setAttribute('aria-hidden', 'true');
  const actions = el('div', 'swipe-actions');
  for (const [label, className, run] of [['Edit', 'edit', onEdit], ['Delete', 'remove', onDelete]]) {
    const button = el('button', className, label);
    button.onclick = () => { close(); run(); };
    actions.append(button);
  }
  const more = el('button', 'more', '⋮');
  more.setAttribute('aria-label', 'More actions');
  more.setAttribute('aria-haspopup', 'menu');
  more.onclick = () => showRowMenu(more, [
    [paid ? 'Mark as unpaid' : 'Mark as paid', '', onToggle],
    ['Edit', '', onEdit],
    ['Delete', 'remove', onDelete],
  ]);
  face.append(more);
  li.append(done, actions, face);

  let start = null;
  let offset = 0; // where the row rests: 0 closed, -SWIPE_OPEN showing buttons
  let x = 0;
  let dragged = false;

  const place = (value) => {
    x = value;
    face.style.transform = value ? `translateX(${value}px)` : '';
    li.classList.toggle('to-right', value > 0);
    li.classList.toggle('to-left', value < 0);
    li.classList.toggle('armed', value >= SWIPE_DONE);
  };
  const settle = (value) => {
    offset = value;
    li.classList.remove('dragging');
    place(value);
  };
  function close() {
    settle(0);
    if (openRow === close) openRow = null;
  }

  face.addEventListener('pointerdown', (e) => {
    dragged = false;
    if (e.pointerType === 'mouse' || wide.matches) return;
    if (openRow && openRow !== close) openRow();
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
  });

  face.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!dragged) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) start = null; // scrolling the page
      if (!start || Math.abs(dx) < 10) return;
      dragged = true;
      li.classList.add('dragging');
      try { face.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    }
    place(Math.max(-SWIPE_OPEN, Math.min(SWIPE_DONE + 40, offset + dx)));
  });

  const end = (e) => {
    if (!start || e.pointerId !== start.id) return;
    start = null;
    if (!dragged) return;
    if (e.type === 'pointercancel') return settle(offset);
    if (x >= SWIPE_DONE && offset === 0) {
      close();
      onToggle();
    } else if (x < -SWIPE_OPEN / 3) {
      settle(-SWIPE_OPEN);
      openRow = close;
    } else {
      close();
    }
  };
  face.addEventListener('pointerup', end);
  face.addEventListener('pointercancel', end);

  // A swipe must not also count as a tap, and a tap on an open row only closes it.
  face.addEventListener('click', (e) => {
    if (!dragged && !offset) return;
    e.stopPropagation();
    e.preventDefault();
    if (!dragged) close();
    dragged = false;
  }, true);
}

// Draws the open list of every dropdown in the theme's colours. The system
// draws its own list, which ignores the theme. The <select> stays in charge:
// it holds the value and raises "change" exactly as before.
(() => {
  /** The option the arrow keys move to, skipping disabled ones. */
  function step(options, from, direction) {
    for (let i = from + direction; i >= 0 && i < options.length; i += direction) {
      if (!options[i].disabled) return i;
    }
    return from;
  }

  if (typeof module !== 'undefined') module.exports = { step };
  if (typeof document === 'undefined') return;

  let open = null; // { select, list, active }

  function close() {
    if (!open) return;
    open.list.remove();
    open.select.removeAttribute('aria-expanded');
    open = null;
  }

  function highlight(index) {
    open.active = index;
    [...open.list.children].forEach((item, i) => item.classList.toggle('active', i === index));
    open.list.children[index]?.scrollIntoView({ block: 'nearest' });
  }

  function choose(index) {
    const { select } = open;
    const option = select.options[index];
    close();
    if (!option || option.disabled || select.selectedIndex === index) return;
    select.selectedIndex = index;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function show(select) {
    close();
    const list = document.createElement('div');
    list.className = 'themed-list';
    list.setAttribute('role', 'listbox');
    [...select.options].forEach((option, i) => {
      const item = document.createElement('div');
      const label = document.createElement('span');
      label.textContent = option.textContent;
      item.appendChild(label);
      // A greyed choice says why.
      if (option.disabled && option.title) {
        const why = document.createElement('small');
        why.className = 'why';
        why.textContent = option.title;
        item.appendChild(why);
      }
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(i === select.selectedIndex));
      if (option.disabled) item.setAttribute('aria-disabled', 'true');
      item.addEventListener('mousemove', () => { if (!option.disabled) highlight(i); });
      item.addEventListener('click', () => choose(i));
      list.appendChild(item);
    });
    // Keep the keyboard on the dropdown while the list is clicked or scrolled.
    list.addEventListener('mousedown', (e) => e.preventDefault());
    document.body.appendChild(list);

    const box = select.getBoundingClientRect();
    const below = window.innerHeight - box.bottom - 8;
    const above = box.top - 8;
    const upwards = list.scrollHeight > below && above > below;
    list.style.maxHeight = `${Math.max(80, upwards ? above : below)}px`;
    list.style.minWidth = `${box.width}px`;
    list.style.left = `${Math.max(4, Math.min(box.left, window.innerWidth - list.offsetWidth - 4))}px`;
    list.style.top = `${upwards ? box.top - list.offsetHeight - 2 : box.bottom + 2}px`;

    open = { select, list, active: select.selectedIndex };
    select.setAttribute('aria-expanded', 'true');
    highlight(select.selectedIndex);
  }

  document.addEventListener('mousedown', (e) => {
    const select = e.target.closest?.('select');
    if (!select) {
      if (open && !open.list.contains(e.target)) close();
      return;
    }
    if (e.button !== 0 || select.disabled) return;
    e.preventDefault(); // stops the system list from opening
    select.focus();
    if (open?.select === select) close(); else show(select);
  });

  // On window, so an open list gets Escape before the Settings window does.
  window.addEventListener('keydown', (e) => {
    if (!open) {
      const opens = ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key);
      if (opens && e.target.tagName === 'SELECT' && !e.target.disabled) {
        e.preventDefault();
        show(e.target);
      }
      return;
    }
    if (e.key === 'Tab') { close(); return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    const options = [...open.select.options];
    if (e.key === 'Escape') close();
    else if (e.key === 'Enter' || e.key === ' ') choose(open.active);
    else if (e.key === 'ArrowDown') highlight(step(options, open.active, 1));
    else if (e.key === 'ArrowUp') highlight(step(options, open.active, -1));
    else if (e.key === 'Home') highlight(step(options, -1, 1));
    else if (e.key === 'End') highlight(step(options, options.length, -1));
  }, true);

  document.addEventListener('focusout', (e) => { if (e.target === open?.select) close(); });
  window.addEventListener('resize', close);
  window.addEventListener('scroll', (e) => { if (open && e.target !== open.list) close(); }, true);
})();

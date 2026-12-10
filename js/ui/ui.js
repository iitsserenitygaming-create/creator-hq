// Small UI toolkit: DOM builder, badges, toasts, modals, menus and prompts. No business rules here.
CC.ui = (() => {
  const D = CC.dates;

  // h('div', {class, onClick, ...attrs}, ...children)
  const h = (tag, attrs, ...children) => {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') el.className = Array.isArray(v) ? v.filter(Boolean).join(' ') : v;
        else if (k === 'style' && typeof v === 'object') {
          // CSS custom properties (--x) are ignored by Object.assign; they need setProperty.
          Object.entries(v).forEach(([prop, val]) => (prop.startsWith('--') ? el.style.setProperty(prop, val) : (el.style[prop] = val)));
        }
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'html') el.innerHTML = v;
        else if (k === 'value') el.value = v;
        else if (k === 'checked') el.checked = !!v;
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    append(el, children);
    return el;
  };
  const append = (el, children) => {
    children.flat(Infinity).forEach((c) => {
      if (c === null || c === undefined || c === false) return;
      el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    });
    return el;
  };
  const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

  // ---- Badges ---------------------------------------------------------------------------------------------
  const badge = (text, tone = 'muted', extra = {}) => h('span', { class: `badge tone-${tone}`, ...extra }, text);
  const typeBadge = (type) => {
    const t = CC.typeInfo(type);
    return h('span', { class: 'type-badge', style: { '--type-color': t.color } }, t.icon, ' ', t.short || t.label);
  };
  const kindBadge = (info) => h('span', { class: 'type-badge', style: { '--type-color': info.color } }, info.icon, ' ', info.label);
  const platformIcons = (platforms = []) => (platforms.length ? h('span', { class: 'platforms', title: platforms.map((p) => CC.platformInfo(p).label).join(', ') }, platforms.map((p) => CC.platformInfo(p).icon).join('')) : null);
  const urgencyBadge = (due, done, { compact } = {}) => {
    const level = CC.logic.urgencyLevel(due, done);
    if (level === 'none' || level === 'done') return null;
    return badge(compact && level === 'green' ? D.fmt(due) : `${CC.logic.urgencyLabel(due, level)}`, CC.URGENCY[level].tone, { title: `${CC.URGENCY[level].label} · ${D.fmt(due, { weekday: true })}` });
  };
  const stageBadge = (p) => badge(CC.stageBadge(p.status, p.type), p.status === 'published' || p.status === 'complete' ? 'done' : 'stage');
  const shortStatusBadge = (key) => {
    const s = CC.byKey(CC.SHORT_STATUS, key);
    return badge(s.label, s.tone);
  };
  const thumbBadge = (p) => {
    if (p.thumbnailStatus === 'not_needed') return null;
    const tone = p.thumbnailStatus === 'done' ? 'done' : p.thumbnailStatus === 'in_progress' ? 'purple' : 'muted';
    return badge(`🖼️ ${p.thumbnailStatus === 'done' ? '✓' : p.thumbnailStatus === 'in_progress' ? '…' : '✗'}`, tone, { title: `Thumbnail: ${(CC.byKey(CC.THUMBNAIL_STATUS, p.thumbnailStatus) || {}).label}` });
  };

  // ---- Toasts ---------------------------------------------------------------------------------------------
  const toast = (msg, { tone = 'info', action, timeout = 4000 } = {}) => {
    let host = document.getElementById('toasts');
    if (!host) { host = h('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.appendChild(host); }
    const el = h('div', { class: `toast toast-${tone}` }, h('span', null, msg),
      action ? h('button', { class: 'btn btn-ghost btn-sm', onClick: () => { action.run(); el.remove(); } }, action.label) : null);
    host.appendChild(el);
    setTimeout(() => el.classList.add('toast-out'), timeout);
    setTimeout(() => el.remove(), timeout + 400);
  };

  // ---- Modal ----------------------------------------------------------------------------------------------
  const modal = ({ title, body, actions = [], wide, onClose }) => {
    const prevFocus = document.activeElement;
    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      onClose && onClose();
      prevFocus && prevFocus.focus && prevFocus.focus();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { const primary = actions.find((a) => a.primary); primary && primary.run(close); }
    };
    const overlay = h('div', { class: 'modal-overlay', onMousedown: (e) => { if (e.target === overlay) close(); } },
      h('div', { class: ['modal', wide && 'modal-wide'], role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('div', { class: 'modal-head' }, h('h2', null, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', onClick: close }, '✕')),
        h('div', { class: 'modal-body' }, body),
        actions.length ? h('div', { class: 'modal-actions' }, actions.map((a) => h('button', { class: ['btn', a.primary ? 'btn-primary' : a.danger ? 'btn-danger' : 'btn-ghost'], onClick: () => a.run(close) }, a.label))) : null));
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey, true);
    const first = overlay.querySelector('input:not([type=checkbox]), select, textarea');
    setTimeout(() => (first || overlay.querySelector('.modal button')).focus(), 0);
    return close;
  };

  const confirm = (message, { title = 'Are you sure?', okLabel = 'Confirm', danger = true } = {}) => new Promise((resolve) => {
    let answered = false;
    modal({
      title, body: h('p', { class: 'muted-text' }, message),
      onClose: () => !answered && resolve(false),
      actions: [
        { label: 'Cancel', run: (close) => { answered = true; resolve(false); close(); } },
        { label: okLabel, danger, primary: !danger, run: (close) => { answered = true; resolve(true); close(); } },
      ],
    });
  });

  // Ask for a date (and optionally time). Resolves { date, time } or null.
  const datePrompt = ({ title = 'Pick a date', date = D.today(), time = null, withTime = false, allowClear = false } = {}) => new Promise((resolve) => {
    let done = false;
    const dIn = h('input', { type: 'date', class: 'input', value: date || D.today() });
    const tIn = withTime ? h('input', { type: 'time', class: 'input', value: time || '' }) : null;
    const quick = h('div', { class: 'chip-row' }, [['Today', 0], ['Tomorrow', 1], ['+3 days', 3], ['+1 week', 7], ['+2 weeks', 14]].map(([l, n]) =>
      h('button', { class: 'chip', type: 'button', onClick: () => (dIn.value = D.addDays(D.today(), n)) }, l)));
    const actions = [{ label: 'Cancel', run: (c) => { done = true; resolve(null); c(); } }];
    if (allowClear) actions.push({ label: 'Clear date', run: (c) => { done = true; resolve({ date: null, time: null }); c(); } });
    actions.push({ label: 'Save', primary: true, run: (c) => { if (!dIn.value) return; done = true; resolve({ date: dIn.value, time: tIn ? tIn.value || null : null }); c(); } });
    modal({ title, body: h('div', { class: 'stack' }, quick, h('div', { class: 'row' }, dIn, tIn)), actions, onClose: () => !done && resolve(null) });
  });

  // ---- Context menu ---------------------------------------------------------------------------------------
  let openMenu = null;
  const closeMenu = () => { if (openMenu) { openMenu.remove(); openMenu = null; } };
  const menu = (event, items) => {
    event.preventDefault();
    event.stopPropagation();
    closeMenu();
    const el = h('div', { class: 'menu', role: 'menu' }, items.filter(Boolean).map((it) => it === '-' ? h('div', { class: 'menu-sep' }) :
      h('button', { class: ['menu-item', it.danger && 'danger'], role: 'menuitem', onClick: (e) => { e.stopPropagation(); closeMenu(); it.run(); } }, it.icon ? h('span', { class: 'menu-icon' }, it.icon) : null, it.label)));
    document.body.appendChild(el);
    const r = event.currentTarget && event.currentTarget.getBoundingClientRect ? event.currentTarget.getBoundingClientRect() : null;
    let x = event.type === 'contextmenu' || !r ? event.clientX : r.left;
    let y = event.type === 'contextmenu' || !r ? event.clientY : r.bottom + 4;
    const mw = el.offsetWidth, mh = el.offsetHeight;
    if (x + mw > window.innerWidth - 8) x = window.innerWidth - mw - 8;
    if (y + mh > window.innerHeight - 8) y = Math.max(8, y - mh - (r ? r.height + 8 : 0));
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    openMenu = el;
    const first = el.querySelector('button');
    first && first.focus();
  };
  document.addEventListener('click', closeMenu);
  document.addEventListener('keydown', (e) => e.key === 'Escape' && closeMenu());
  window.addEventListener('resize', closeMenu);

  // ---- Snooze menu (§24) ----------------------------------------------------------------------------------
  const snoozeMenu = (event, key, label = 'Snoozed') => menu(event, [
    { label: 'Snooze 1 day', icon: '💤', run: () => { CC.actions.snooze(key, D.addDays(D.today(), 1)); toast(`${label} until tomorrow`); } },
    { label: 'Snooze 3 days', icon: '💤', run: () => { CC.actions.snooze(key, D.addDays(D.today(), 3)); toast(`${label} for 3 days`); } },
    { label: 'Snooze 1 week', icon: '💤', run: () => { CC.actions.snooze(key, D.addDays(D.today(), 7)); toast(`${label} for a week`); } },
    { label: 'Custom date…', icon: '📅', run: async () => { const r = await datePrompt({ title: 'Snooze until', date: D.addDays(D.today(), 1) }); if (r) { CC.actions.snooze(key, r.date); toast(`${label} until ${D.fmt(r.date)}`); } } },
    '-',
    { label: 'Dismiss permanently', icon: '🚫', run: () => CC.actions.dismiss(key) },
  ]);

  // ---- Form fields ----------------------------------------------------------------------------------------
  const field = (label, control, hint) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'field-hint' }, hint) : null);
  const select = (options, value, attrs = {}) => h('select', { class: 'input', ...attrs }, options.map((o) => {
    const opt = h('option', { value: o.key }, o.label);
    if (o.key === value) opt.selected = true;
    return opt;
  }));
  const gameOptions = (withNone = true) => [...(withNone ? [{ key: '', label: '— No game —' }] : []), ...CC.store.all('games').filter((g) => !g.archived).sort((a, b) => a.title.localeCompare(b.title)).map((g) => ({ key: g.id, label: g.title }))];
  // Multi-toggle chips (platforms, genres…)
  const chipToggle = (options, selected, onChange) => {
    const set = new Set(selected || []);
    const wrap = h('div', { class: 'chip-row' });
    const render = () => {
      clear(wrap);
      options.forEach((o) => wrap.appendChild(h('button', {
        type: 'button', class: ['chip', set.has(o.key) && 'chip-on'], 'aria-pressed': set.has(o.key) ? 'true' : 'false',
        onClick: () => { set.has(o.key) ? set.delete(o.key) : set.add(o.key); render(); onChange([...set]); },
      }, o.icon ? o.icon + ' ' : '', o.label)));
    };
    render();
    wrap.getValue = () => [...set];
    return wrap;
  };

  const emptyState = (icon, title, text, action) => h('div', { class: 'empty' },
    h('div', { class: 'empty-icon' }, icon), h('h3', null, title), h('p', null, text),
    action ? h('button', { class: 'btn btn-primary', onClick: action.run }, action.label) : null);

  const sectionHead = (title, extra) => h('div', { class: 'section-head' }, h('h2', null, title), extra || null);

  return {
    h, append, clear, badge, typeBadge, kindBadge, platformIcons, urgencyBadge, stageBadge, shortStatusBadge, thumbBadge,
    toast, modal, confirm, datePrompt, menu, closeMenu, snoozeMenu, field, select, gameOptions, chipToggle, emptyState, sectionHead,
  };
})();

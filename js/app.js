// App shell: navigation, routing, top bar (search / save status / notifications) and the render loop.
CC.views = CC.views || {};

CC.app = (() => {
  const { h, clear, menu, toast } = CC.ui;
  const D = CC.dates;
  const st = CC.store;

  const NAV = [
    { key: 'home', label: 'Command Center', icon: '🏠' },
    { key: 'calendar', label: 'Content Calendar', icon: '📅' },
    { key: 'releases', label: 'Game Releases', icon: '🚀' },
    { key: 'library', label: 'Game Library', icon: '🎮' },
    { key: 'gamelist', label: 'Game Lists', icon: '📝' },
    { key: 'pipeline', label: 'Content Pipeline', icon: '🧭' },
    { key: 'shorts', label: 'Short-Form Tracker', icon: '⚡' },
    { key: 'ideas', label: 'Idea Vault', icon: '💡' },
    { key: 'progress', label: 'Progression', icon: '📈' },
    { key: 'deadlines', label: 'Deadline Center', icon: '⏰' },
    { key: 'forgotten', label: 'Forgotten Projects', icon: '🕸️' },
    { key: 'archive', label: 'Archive', icon: '🗄️' },
    { key: 'settings', label: 'Settings', icon: '⚙️' },
  ];

  let els = {};
  let route = { name: 'home', params: {} };
  let navOpen = false;
  let radarOpenMobile = false;
  // Per-device (not synced): tapping the 🎮 logo hides the sidebar; ☰ brings it back.
  let sidebarHidden = false;
  try { sidebarHidden = localStorage.getItem('cc.sidebarHidden') === '1'; } catch { /* storage blocked */ }
  const isOverlayNav = () => window.innerWidth <= 760;
  const setSidebarHidden = (v) => { sidebarHidden = v; try { localStorage.setItem('cc.sidebarHidden', v ? '1' : '0'); } catch { /* storage blocked */ } };
  const toggleNav = () => { if (isOverlayNav()) navOpen = !navOpen; else setSidebarHidden(!sidebarHidden); render(); };
  const hideSidebar = () => { if (isOverlayNav()) navOpen = false; else setSidebarHidden(true); render(); };

  // ---- Routing (hash based so it works from file://) ------------------------------------------------------
  const parseHash = () => {
    const [path, query] = (location.hash.replace(/^#\/?/, '') || 'home').split('?');
    const params = Object.fromEntries(new URLSearchParams(query || ''));
    return { name: NAV.some((n) => n.key === path) ? path : 'home', params };
  };
  const go = (name, params = {}) => {
    const q = new URLSearchParams(params).toString();
    location.hash = `#/${name}${q ? '?' + q : ''}`;
  };

  // ---- Shell ------------------------------------------------------------------------------------------------
  const buildShell = () => {
    const app = document.getElementById('app');
    clear(app);
    els.nav = h('nav', { class: 'nav-list', 'aria-label': 'Main' });
    els.sidebar = h('aside', { class: 'sidebar' },
      h('div', { class: 'brand' }, h('button', { class: 'brand-logo', type: 'button', 'aria-label': 'Hide sidebar', title: 'Hide sidebar (☰ brings it back)', onClick: hideSidebar }, '🎮'), h('div', null, h('div', { class: 'brand-name' }, 'Creator HQ'), h('div', { class: 'brand-sub' }, 'Command Center'))),
      h('button', { class: 'btn btn-primary quick-add', onClick: (e) => menu(e, CC.components.QUICK_ADD) }, '＋ Quick Add'),
      els.nav,
      h('div', { class: 'sidebar-foot' }, h('button', { class: 'btn btn-ghost btn-sm', onClick: toggleTheme, title: 'Switch theme: dark → light → pink' }, '🌗 Theme')));

    els.search = h('input', { class: 'search-input', type: 'search', placeholder: 'Search games, projects, ideas, notes, tags…  (Ctrl+K)', 'aria-label': 'Global search', onInput: () => renderSearch(), onFocus: () => renderSearch(), onKeydown: searchKeys });
    els.searchResults = h('div', { class: 'search-results', role: 'listbox' });
    els.saveState = h('span', { class: 'save-state', 'aria-live': 'polite' }, 'Saved');
    els.syncState = h('button', { class: 'sync-state', hidden: true, onClick: () => go('settings'), title: 'Cloud sync — open Settings' });
    els.bell = h('button', { class: 'icon-btn bell', 'aria-label': 'Notifications', onClick: (e) => { e.stopPropagation(); CC.radar.openNotifications(els.bell); } }, '🔔', h('span', { class: 'bell-count' }));
    els.radarBtn = h('button', { class: 'icon-btn radar-btn', 'aria-label': 'Toggle Content Radar', title: 'Content Radar', onClick: () => toggleRadar() }, '📡', h('span', { class: 'bell-count' }));
    els.topbar = h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn hamburger', 'aria-label': 'Show or hide navigation', title: 'Show / hide sidebar', onClick: toggleNav }, '☰'),
      h('div', { class: 'search-wrap' }, els.search, els.searchResults),
      els.saveState, els.syncState, els.bell, els.radarBtn);
    els.view = h('main', { class: 'view', id: 'view', tabindex: '-1' });
    els.radar = h('aside', { class: 'radar', 'aria-label': 'Content Radar' });
    els.workspace = h('div', { class: 'workspace' }, els.topbar, els.view);
    els.scrim = h('div', { class: 'nav-scrim', onClick: () => { navOpen = false; radarOpenMobile = false; render(); } });
    app.append(els.sidebar, els.workspace, els.radar, els.scrim);

    st.onSave(({ saving, error }) => {
      els.saveState.textContent = error ? '⚠️ Save failed' : saving ? 'Saving…' : '✓ Saved';
      els.saveState.classList.toggle('saving', saving);
      els.saveState.classList.toggle('error', !!error);
    });
    const SYNC_LABELS = { idle: ['☁️', 'Synced'], pending: ['☁️', 'Syncing…'], syncing: ['☁️', 'Syncing…'], offline: ['📴', 'Offline'], error: ['⚠️', 'Sync error'] };
    const showSync = (s) => {
      const label = SYNC_LABELS[s.state];
      els.syncState.hidden = !label;
      if (!label) return;
      clear(els.syncState).append(h('span', { class: 'sync-icon' }, label[0]), h('span', { class: 'sync-label' }, label[1]));
      els.syncState.className = `sync-state sync-${s.state}`;
      els.syncState.title = s.state === 'error' || s.state === 'offline' ? `${label[1]}: ${s.error || ''} (changes are kept on this device and sent later)` : s.lastSync ? `Last synced ${new Date(s.lastSync).toLocaleTimeString()}` : 'Cloud sync';
    };
    CC.sync.onStatus(showSync);
    showSync(CC.sync.status);
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); els.search.focus(); els.search.select(); }
    });
    document.addEventListener('mousedown', (e) => { if (!e.target.closest('.search-wrap')) els.searchResults.classList.remove('open'); });
  };

  const renderNav = () => {
    clear(els.nav);
    const alerts = CC.logic.computeAlerts();
    const counts = {
      forgotten: alerts.filter((a) => a.section === 'forgotten').length,
      deadlines: alerts.filter((a) => a.section === 'overdue').length,
      shorts: alerts.filter((a) => a.kind === 'short').length,
    };
    NAV.forEach((n) => els.nav.appendChild(h('a', {
      href: `#/${n.key}`, class: ['nav-item', route.name === n.key && 'active'], 'aria-current': route.name === n.key ? 'page' : null,
      onClick: () => { navOpen = false; },
    }, h('span', { class: 'nav-icon' }, n.icon), h('span', { class: 'nav-label' }, n.label),
      counts[n.key] ? h('span', { class: ['nav-count', n.key === 'deadlines' && 'hot'] }, counts[n.key]) : null)));
  };

  // ---- Theme / radar ------------------------------------------------------------------------------------------
  const applyTheme = () => { document.documentElement.dataset.theme = CC.settings().theme; };
  const toggleTheme = () => { CC.updateSettings({ theme: { dark: 'light', light: 'pink' }[CC.settings().theme] || 'dark' }); applyTheme(); };
  const isNarrow = () => window.innerWidth < 1280;
  const toggleRadar = (force) => {
    if (isNarrow()) radarOpenMobile = force !== undefined ? force : !radarOpenMobile;
    else CC.updateSettings({ radarCollapsed: force !== undefined ? !force : !CC.settings().radarCollapsed });
    render();
  };

  // ---- Global search (§21) ----------------------------------------------------------------------------------
  let searchIndex = 0;
  const searchResults = (q) => {
    q = q.trim().toLowerCase();
    if (!q) return [];
    const hay = (...parts) => parts.flat().filter(Boolean).join(' ').toLowerCase();
    const out = [];
    const push = (coll, rec, icon, sub, text) => { if (text.includes(q)) out.push({ coll, rec, icon, sub }); };
    st.all('projects').forEach((p) => push('projects', p, CC.typeInfo(p.type).icon, `${CC.typeInfo(p.type).label} · ${CC.stageLabel(p.status, p.type)}${p.archived ? ' · Archived' : ''}`, hay(p.title, p.description, p.notes, p.tags, CC.typeInfo(p.type).label, (st.get('games', p.gameId) || {}).title)));
    st.all('games').forEach((g) => push('games', g, '🎮', `Game · ${CC.byKey(CC.GAMEPLAY_STATUS, g.gameplayStatus).label}${g.archived ? ' · Archived' : ''}`, hay(g.title, g.notes, g.genres)));
    st.all('ideas').forEach((i) => push('ideas', i, '💡', `Idea${i.archived ? ' · Archived' : ''}`, hay(i.title, i.description, i.notes, i.tags)));
    st.all('releases').forEach((r) => push('releases', r, '🚀', `Release · ${D.fmt(r.releaseDate)}`, hay(r.title, r.notes, r.genres, r.developer, r.publisher)));
    st.all('tasks').forEach((t) => push('tasks', t, '✅', `Task${t.done ? ' · Done' : ''}${t.dueDate ? ' · ' + D.fmt(t.dueDate) : ''}`, hay(t.title, t.notes)));
    st.all('events').forEach((e) => push('events', e, '📌', `Event · ${D.fmt(e.date)}`, hay(e.title, e.notes)));
    // Creators and wins aren't drawer records: they carry their own way to open.
    const openIn = (tab, fn) => () => { go('progress', { tab }); setTimeout(fn, 0); };
    st.all('creators').forEach((c) => { if (hay(c.name, c.niche, c.tagline, c.keywords, c.notes, c.strengths, (c.accounts || []).map((a) => a.handle), (c.deals || []).map((d) => d.brand)).includes(q)) out.push({ rec: { title: c.name, archived: c.archived }, icon: '🌟', sub: `Creator${c.niche ? ' · ' + c.niche : ''}`, open: openIn('creators', () => CC.progressCreators.profile(c.id)) }); });
    st.all('wins').filter((w) => w.kind === 'win').forEach((w) => { if (hay(w.title, w.note).includes(q)) out.push({ rec: { title: w.title }, icon: w.emoji || '🎉', sub: `Win · ${D.fmt(w.date)}`, open: openIn('wins', () => CC.progressWins.winForm(w)) }); });
    // Title matches first, then active before archived.
    return out.sort((a, b) => (b.rec.title.toLowerCase().includes(q) - a.rec.title.toLowerCase().includes(q)) || (!!a.rec.archived - !!b.rec.archived)).slice(0, 25);
  };
  const renderSearch = () => {
    const results = searchResults(els.search.value);
    clear(els.searchResults);
    if (!els.search.value.trim()) return els.searchResults.classList.remove('open');
    els.searchResults.classList.add('open');
    if (!results.length) return els.searchResults.appendChild(h('div', { class: 'search-empty' }, 'No matches. Try a game name, tag or note.'));
    searchIndex = Math.min(searchIndex, results.length - 1);
    results.forEach((r, i) => els.searchResults.appendChild(h('button', {
      class: ['search-item', i === searchIndex && 'active'], role: 'option',
      onClick: () => { r.open ? r.open() : CC.drawer.open(r.coll, r.rec.id); els.searchResults.classList.remove('open'); },
    }, h('span', { class: 'search-icon' }, r.icon), h('span', null, h('div', { class: 'search-title' }, r.rec.title), h('div', { class: 'search-sub' }, r.sub)))));
  };
  const searchKeys = (e) => {
    const items = els.searchResults.querySelectorAll('.search-item');
    if (e.key === 'ArrowDown') { e.preventDefault(); searchIndex = Math.min(searchIndex + 1, items.length - 1); renderSearch(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); searchIndex = Math.max(searchIndex - 1, 0); renderSearch(); }
    else if (e.key === 'Enter' && items[searchIndex]) items[searchIndex].click();
    else if (e.key === 'Escape') { els.search.value = ''; renderSearch(); els.search.blur(); }
    else searchIndex = 0;
  };

  // ---- Render loop --------------------------------------------------------------------------------------------
  // Re-renders everything from the single source of truth. Focus/scroll are restored so autosave never
  // interrupts typing.
  const render = () => {
    const active = document.activeElement;
    const focusKey = active && active.dataset ? active.dataset.fkey : null;
    const sel = focusKey && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
    const scrolls = [...document.querySelectorAll('[data-keep-scroll]')].map((el) => [el.dataset.keepScroll, el.scrollLeft, el.scrollTop]);
    const viewScroll = els.view.scrollTop;

    const s = CC.settings();
    document.body.classList.toggle('radar-collapsed', s.radarCollapsed);
    document.body.classList.toggle('radar-open-mobile', radarOpenMobile);
    document.body.classList.toggle('nav-open', navOpen);
    document.body.classList.toggle('sidebar-hidden', sidebarHidden);
    renderNav();
    CC.radar.render(els.radar);
    const unseen = CC.radar.unseenCount();
    els.bell.querySelector('.bell-count').textContent = unseen || '';
    const alertCount = CC.logic.computeAlerts().length;
    els.radarBtn.querySelector('.bell-count').textContent = s.radarCollapsed || isNarrow() ? alertCount || '' : '';

    const view = CC.views[route.name];
    clear(els.view);
    try {
      view.render(els.view, route.params);
    } catch (err) {
      console.error(err);
      els.view.appendChild(CC.ui.emptyState('😵', 'Something went wrong on this page', String(err.message || err), { label: 'Go to Command Center', run: () => go('home') }));
    }
    CC.drawer.render();

    els.view.scrollTop = viewScroll;
    scrolls.forEach(([k, l, t]) => { const el = document.querySelector(`[data-keep-scroll="${k}"]`); if (el) { el.scrollLeft = l; el.scrollTop = t; } });
    if (focusKey) {
      const el = document.querySelector(`[data-fkey="${CSS.escape(focusKey)}"]`);
      if (el && el !== document.activeElement) {
        el.focus({ preventScroll: true });
        if (sel && 'setSelectionRange' in el) try { el.setSelectionRange(sel[0], sel[1]); } catch { /* not a text input */ }
      }
    }
  };

  let lastDay = null;
  const start = async () => {
    try {
      await st.init();
    } catch (err) {
      document.getElementById('app').textContent = 'Could not open local storage: ' + err.message;
      return;
    }
    // A device linked to cloud sync gets its data from the cloud, never from the demo seed.
    if (st.isEmpty() && !st.get('meta', 'demoSeeded') && !st.get('meta', 'demoCleared') && !CC.sync.isLinked()) CC.seed.run();
    applyTheme();
    buildShell();
    CC.drawer.mount();
    route = parseHash();
    window.addEventListener('hashchange', () => { route = parseHash(); navOpen = false; render(); els.view.scrollTop = 0; });
    let resizeTimer;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 150); });
    st.subscribe(render);
    // Settings (e.g. the theme) can change from another device.
    st.subscribe(applyTheme);
    render();
    CC.sync.start();
    CC.achievements.watch(); // celebrates milestones the moment they unlock
    // Offline support for the hosted version (service workers don't run from file://).
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Offline mode unavailable', err));
      // Auto-update: deploy-ipad.ps1 writes version.txt on every publish. When the app comes back to the
      // foreground (e.g. reopened from the iPad Home Screen) and a newer upload exists, reload to pick it up.
      // Data is autosaved to IndexedDB, so a reload loses nothing.
      const readVersion = () => fetch('version.txt', { cache: 'no-store' })
        .then((r) => (r.ok ? r.text() : null)).then((t) => (t || '').trim() || null).catch(() => null);
      readVersion().then((loaded) => {
        if (!loaded) return;
        const check = () => readVersion().then((v) => { if (v && v !== loaded) location.reload(); });
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
        setInterval(() => { if (document.visibilityState === 'visible' && !document.querySelector('input:focus, textarea:focus')) check(); }, 5 * 60000);
      });
    }
    // Date-based logic must roll over at midnight even if the app stays open.
    lastDay = D.today();
    setInterval(() => { if (D.today() !== lastDay) { lastDay = D.today(); render(); } }, 60000);
    if (st.backendName !== 'IndexedDB') toast('IndexedDB unavailable — using browser localStorage instead.', { tone: 'error', timeout: 8000 });
  };

  // Deep-link params (e.g. #/calendar?view=week) are applied once by the view, then dropped from the URL so
  // later re-renders do not keep resetting the view.
  const consumeParams = () => {
    const p = route.params;
    if (!Object.keys(p).length) return null;
    route = { name: route.name, params: {} };
    history.replaceState(null, '', '#/' + route.name);
    return p;
  };

  return { start, render, go, toggleRadar, applyTheme, consumeParams, NAV, get route() { return route; } };
})();

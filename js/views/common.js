// Helpers shared by views: per-view UI state, the project filter bar (§22) and drag-and-drop wiring (§30).
CC.viewkit = (() => {
  const { h, select } = CC.ui;
  const L = CC.logic;
  const st = CC.store;

  // Per-viewer UI conveniences (current tab, filters). Never business data – that lives in the store.
  const stateCache = {};
  const viewState = (name, defaults) => {
    if (!stateCache[name]) {
      let saved = {};
      try { saved = JSON.parse(localStorage.getItem('cc:view:' + name) || '{}'); } catch { /* ignore */ }
      stateCache[name] = { ...defaults, ...saved };
    }
    return stateCache[name];
  };
  const setViewState = (name, patch) => {
    Object.assign(stateCache[name], patch);
    try { localStorage.setItem('cc:view:' + name, JSON.stringify(stateCache[name])); } catch { /* ignore */ }
    CC.app.render();
  };

  // ---- Project filters ------------------------------------------------------------------------------------
  const EMPTY_FILTERS = { platform: '', type: '', gameId: '', status: '', importance: '', urgency: '', flag: '' };
  const FLAG_OPTIONS = [
    { key: '', label: 'Any flag' },
    { key: 'missingShort', label: '⚡ Missing Short' },
    { key: 'missingThumb', label: '🖼️ Missing Thumbnail' },
    { key: 'forgotten', label: '🕸️ Forgotten' },
    { key: 'overdue', label: '🚨 Overdue' },
  ];
  const matchesProject = (p, f) => {
    if (f.platform && !(p.platforms || []).includes(f.platform)) return false;
    if (f.type) {
      if (f.type.startsWith('family:')) { if (L.family(p) !== f.type.slice(7)) return false; }
      else if (p.type !== f.type) return false;
    }
    if (f.gameId && p.gameId !== f.gameId) return false;
    if (f.status && p.status !== f.status) return false;
    if (f.importance && p.importance !== f.importance) return false;
    const level = L.urgencyLevel(L.projectDue(p), L.isProjectDone(p));
    if (f.urgency && level !== f.urgency) return false;
    if (f.flag === 'missingShort' && !((p.type === 'stream' || L.family(p) === 'long') && L.shortStatusFor(p).overall === 'opportunity')) return false;
    if (f.flag === 'missingThumb' && (p.thumbnailStatus === 'done' || p.thumbnailStatus === 'not_needed')) return false;
    if (f.flag === 'forgotten' && !L.forgottenProjects().some((x) => x.rec.id === p.id)) return false;
    if (f.flag === 'overdue' && level !== 'overdue') return false;
    return true;
  };
  const activeFilterCount = (f) => Object.values(f).filter(Boolean).length;

  const filterBar = (filters, onChange, { show = ['platform', 'type', 'gameId', 'status', 'importance', 'urgency', 'flag'] } = {}) => {
    const set = (k) => (e) => onChange({ ...filters, [k]: e.target.value });
    const parts = {
      platform: () => select([{ key: '', label: 'All platforms' }, ...CC.PLATFORMS.map((p) => ({ key: p.key, label: `${p.icon} ${p.label}` }))], filters.platform, { onChange: set('platform'), 'aria-label': 'Platform filter' }),
      type: () => select([{ key: '', label: 'All types' }, { key: 'family:shortform', label: '⚡ All short-form' }, { key: 'family:long', label: '🎬 All long-form' }, ...CC.PROJECT_TYPES.map((t) => ({ key: t.key, label: `${t.icon} ${t.label}` }))], filters.type, { onChange: set('type'), 'aria-label': 'Type filter' }),
      gameId: () => select([{ key: '', label: 'All games' }, ...CC.ui.gameOptions(false)], filters.gameId, { onChange: set('gameId'), 'aria-label': 'Game filter' }),
      status: () => select([{ key: '', label: 'Any status' }, ...CC.STAGES.map((s) => ({ key: s.key, label: s.label }))], filters.status, { onChange: set('status'), 'aria-label': 'Status filter' }),
      importance: () => select([{ key: '', label: 'Any priority' }, ...CC.IMPORTANCE], filters.importance, { onChange: set('importance'), 'aria-label': 'Priority filter' }),
      urgency: () => select([{ key: '', label: 'Any urgency' }, ...['overdue', 'red', 'orange', 'yellow', 'green', 'none'].map((k) => ({ key: k, label: CC.URGENCY[k].label }))], filters.urgency, { onChange: set('urgency'), 'aria-label': 'Urgency filter' }),
      flag: () => select(FLAG_OPTIONS, filters.flag, { onChange: set('flag'), 'aria-label': 'Flag filter' }),
    };
    return h('div', { class: 'filter-bar' }, show.map((k) => parts[k]()),
      activeFilterCount(filters) ? h('button', { class: 'btn btn-ghost btn-sm', onClick: () => onChange({ ...EMPTY_FILTERS }) }, '✕ Clear filters') : null);
  };

  // ---- Drag and drop (SortableJS) ---------------------------------------------------------------------------
  // Each list gets data-drop="<value>"; items carry data-id/data-coll. onDrop(item, value) updates the store,
  // which re-renders every view from the single source of truth.
  const sortable = (listEl, group, onDrop, opts = {}) => {
    if (!window.Sortable) return;
    window.Sortable.create(listEl, {
      group, animation: 150, ghostClass: 'drag-ghost', chosenClass: 'drag-chosen', dragClass: 'drag-active',
      filter: '.no-drag, input, button.card-menu', preventOnFilter: false, delay: 120, delayOnTouchOnly: true,
      emptyInsertThreshold: 24, sort: false, ...opts,
      onEnd: (evt) => {
        if (evt.from === evt.to) return;
        const item = evt.item;
        const target = evt.to.dataset.drop;
        onDrop({ id: item.dataset.id, coll: item.dataset.coll, kind: item.dataset.kind }, target);
      },
    });
  };

  const pageHead = (title, subtitle, actions) => h('div', { class: 'page-head' },
    h('div', null, h('h1', null, title), subtitle ? h('p', { class: 'page-sub' }, subtitle) : null),
    actions ? h('div', { class: 'page-actions' }, actions) : null);

  const tabs = (options, value, onChange, label = 'View') => h('div', { class: 'tabs', role: 'tablist', 'aria-label': label }, options.map((o) =>
    h('button', { class: ['tab', o.key === value && 'active'], role: 'tab', 'aria-selected': o.key === value ? 'true' : 'false', onClick: () => onChange(o.key) }, o.label, o.count !== undefined ? h('span', { class: 'tab-count' }, o.count) : null)));

  return { viewState, setViewState, EMPTY_FILTERS, matchesProject, filterBar, activeFilterCount, sortable, pageHead, tabs };
})();

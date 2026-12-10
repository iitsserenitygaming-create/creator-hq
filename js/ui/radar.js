// Content Radar (§4) + notification center (§23). Both read the same alert list from CC.logic.computeAlerts().
CC.radar = (() => {
  const { h, clear, badge, toast, snoozeMenu } = CC.ui;
  const A = CC.actions;
  const st = CC.store;
  const C = () => CC.components;

  // Alert action id → label + handler. Keeps alert generation (logic) free of UI code.
  const ACTIONS = {
    completeTask: { label: 'Done', run: (a) => { A.updateTask(a.ref.id, { done: true }); toast('Task completed ✓', { tone: 'success' }); } },
    changeDeadline: { label: 'Change date', run: (a) => C().changeDeadline(a.ref.coll, st.get(a.ref.coll, a.ref.id)) },
    resume: { label: 'Resume', run: (a) => { A.updateProject(a.ref.id, {}); A.log('projects', a.ref.id, 'Resumed'); CC.drawer.open('projects', a.ref.id); toast('Welcome back! Project resumed.'); } },
    ideaToProject: { label: 'Make project', run: (a) => { const p = A.ideaToProject(a.ref.id); CC.drawer.open('projects', p.id); } },
    createShort: { label: 'Create Short', run: (a) => C().createShortFlow(st.get('projects', a.ref.id)) },
    skipShort: { label: 'Skip', run: (a) => { A.updateProject(a.ref.id, { shortSkipped: true }); toast('Marked as skipped', { action: { label: 'Undo', run: () => A.updateProject(a.ref.id, { shortSkipped: false }) } }); } },
    createShortForGame: { label: 'Create Short', run: (a) => { const p = A.createShortForGame(a.ref.id); toast('Short created', { tone: 'success', action: { label: 'Open', run: () => CC.drawer.open('projects', p.id) } }); } },
    skipShortGame: { label: 'Skip', run: (a) => A.updateGame(a.ref.id, { shortSkipped: true }) },
    createVideoForGame: { label: 'Create Video', run: (a) => { const p = A.createVideoForGame(a.ref.id); CC.drawer.open('projects', p.id); toast('Video project created and linked'); } },
    startEditing: { label: 'Start Editing', run: (a) => { A.setStage(a.ref.id, 'editing'); toast('Moved to Editing'); } },
    schedule: { label: 'Schedule', run: (a) => C().scheduleProject(st.get('projects', a.ref.id)) },
    thumbDone: { label: 'Thumbnail done', run: (a) => A.updateProject(a.ref.id, { thumbnailStatus: 'done' }) },
    titleDone: { label: 'Title final', run: (a) => A.updateProject(a.ref.id, { titleFinal: true }) },
    createPost: { label: 'Create post', run: (a) => C().createShortFlow(st.get('projects', a.ref.id), 'post') },
    skipPromo: { label: 'Skip', run: (a) => A.updateProject(a.ref.id, { promoSkipped: true }) },
    scheduleStreamFromRelease: { label: 'Schedule stream', run: (a) => C().scheduleFromRelease(st.get('releases', a.ref.id), 'stream') },
  };

  const SECTIONS = [
    { key: 'overdue', label: 'Overdue', icon: '🚨' },
    { key: 'urgent', label: 'Urgent', icon: '🔥' },
    { key: 'forgotten', label: 'Forgotten', icon: '🕸️' },
    { key: 'missing', label: 'Missing Content', icon: '🧩' },
    { key: 'opportunity', label: 'Upcoming Opportunities', icon: '✨' },
  ];

  const alertItem = (a, { compact } = {}) => h('div', { class: `alert atone-${a.tone}` },
    h('button', { class: 'alert-main', onClick: () => CC.drawer.open(a.ref.coll, a.ref.id) },
      a.label ? h('div', { class: 'alert-label' }, a.label) : null,
      h('div', { class: 'alert-title' }, a.icon, ' ', a.title),
      h('div', { class: 'alert-detail' }, a.detail)),
    compact ? null : h('div', { class: 'alert-actions' },
      a.actions.map((id) => ACTIONS[id] && h('button', { class: 'btn btn-xs', onClick: () => ACTIONS[id].run(a) }, ACTIONS[id].label)),
      h('button', { class: 'btn btn-xs btn-ghost', title: 'Snooze or dismiss', onClick: (e) => snoozeMenu(e, a.key) }, '💤')));

  const collapsedSections = new Set(JSON.parse((() => { try { return localStorage.getItem('cc:radarCollapsed') || '[]'; } catch { return '[]'; } })()));
  const toggleSection = (k) => {
    collapsedSections.has(k) ? collapsedSections.delete(k) : collapsedSections.add(k);
    try { localStorage.setItem('cc:radarCollapsed', JSON.stringify([...collapsedSections])); } catch { /* per-viewer convenience only */ }
    CC.app.render();
  };

  const render = (el) => {
    clear(el);
    const alerts = CC.logic.computeAlerts();
    el.appendChild(h('div', { class: 'radar-head' },
      h('h2', null, '📡 Content Radar'),
      h('span', { class: 'radar-count' }, alerts.length),
      h('button', { class: 'icon-btn', 'aria-label': 'Collapse Content Radar', title: 'Collapse', onClick: () => CC.app.toggleRadar(false) }, '⇥')));
    if (!alerts.length) {
      el.appendChild(h('div', { class: 'radar-empty' }, h('div', { class: 'empty-icon' }, '🎉'), h('p', null, 'All clear! Nothing needs your attention right now.')));
      return;
    }
    SECTIONS.forEach((s) => {
      const items = alerts.filter((a) => a.section === s.key);
      if (!items.length) return;
      const collapsed = collapsedSections.has(s.key);
      el.appendChild(h('section', { class: ['radar-section', `sec-${s.key}`] },
        h('button', { class: 'radar-sec-head', 'aria-expanded': collapsed ? 'false' : 'true', onClick: () => toggleSection(s.key) },
          h('span', null, s.icon, ' ', s.label), badge(String(items.length), s.key === 'overdue' ? 'overdue' : s.key === 'urgent' ? 'red' : 'plain'), h('span', { class: 'chev' }, collapsed ? '▸' : '▾')),
        collapsed ? null : h('div', { class: 'radar-items' }, items.slice(0, 8).map((a) => alertItem(a)),
          items.length > 8 ? h('button', { class: 'link-btn', onClick: () => CC.app.go(s.key === 'forgotten' ? 'forgotten' : s.key === 'missing' ? 'shorts' : 'deadlines') }, `+${items.length - 8} more`) : null)));
    });
  };

  // ---- Notifications ----------------------------------------------------------------------------------------
  const seenKeys = () => new Set((st.get('meta', 'notifSeen') || { keys: [] }).keys);
  const unseenCount = () => { const seen = seenKeys(); return CC.logic.computeAlerts().filter((a) => !seen.has(a.key)).length; };
  const KIND_LABEL = { overdue: '🚨 Overdue', urgent: '🔥 Due soon', forgotten: '🕸️ Forgotten projects', short: '⚡ Short-form opportunities', unused: '🎞️ Unused footage', contentOpp: '🎮 Content opportunities', promo: '📣 Promotion opportunities', thumb: '🖼️ Missing thumbnails', title: '🏷️ Missing final titles', release: '🚀 Game releases' };

  const openNotifications = (anchor) => {
    const existing = document.querySelector('.notif-pop');
    if (existing) { existing.remove(); return; }
    const alerts = CC.logic.computeAlerts();
    const seen = seenKeys();
    // Group similar alerts so a busy week doesn't become a wall of noise.
    const groups = {};
    alerts.forEach((a) => (groups[a.kind] = groups[a.kind] || []).push(a));
    const pop = h('div', { class: 'notif-pop', role: 'dialog', 'aria-label': 'Notifications', onClick: (e) => e.stopPropagation() },
      h('div', { class: 'notif-head' }, h('strong', null, 'Notifications'),
        h('button', { class: 'link-btn', onClick: () => { st.put('meta', { id: 'notifSeen', keys: alerts.map((a) => a.key) }); pop.remove(); } }, 'Mark all read')),
      alerts.length ? Object.entries(groups).map(([kind, list]) => {
        const unseen = list.filter((a) => !seen.has(a.key)).length;
        return h('details', { class: 'notif-group', open: unseen > 0 && list.length <= 3 },
          h('summary', null, KIND_LABEL[kind] || kind, ' ', badge(String(list.length), unseen ? 'red' : 'plain')),
          list.map((a) => h('div', { class: ['notif-item', !seen.has(a.key) && 'unseen'] }, alertItem(a, { compact: true }))));
      }) : h('p', { class: 'muted-text pad' }, 'You are all caught up 🎉'));
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.top = r.bottom + 6 + 'px';
    pop.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
    const off = (e) => { if (!pop.contains(e.target)) { pop.remove(); document.removeEventListener('mousedown', off); } };
    setTimeout(() => document.addEventListener('mousedown', off), 0);
  };

  return { render, alertItem, ACTIONS, unseenCount, openNotifications };
})();

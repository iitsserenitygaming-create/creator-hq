// Deadline Center: urgency-sorted deadlines (§5) and the Eisenhower matrix (§6).
CC.views.deadlines = (() => {
  const { h, badge, toast, emptyState, urgencyBadge } = CC.ui;
  const D = CC.dates;
  const L = CC.logic;
  const A = CC.actions;
  const st = CC.store;
  const K = () => CC.viewkit;

  const QUADRANTS = [
    { key: 'do', label: 'Urgent + Important', hint: 'Do it now', tone: 'red' },
    { key: 'plan', label: 'Important + Not Urgent', hint: 'Schedule it', tone: 'green' },
    { key: 'delegate', label: 'Urgent + Less Important', hint: 'Batch it / keep it quick', tone: 'orange' },
    { key: 'later', label: 'Not Urgent + Less Important', hint: 'Later / maybe', tone: 'muted' },
  ];

  const itemRow = (it, { draggable } = {}) => {
    const sub = it.coll === 'projects' ? [CC.typeInfo(it.rec.type).short || CC.typeInfo(it.rec.type).label, CC.stageLabel(it.rec.status, it.rec.type), (st.get('games', it.rec.gameId) || {}).title].filter(Boolean).join(' · ')
      : it.coll === 'tasks' ? (CC.byKey(CC.TASK_KINDS, it.rec.kind) || {}).label : 'Idea';
    return h('div', { class: ['deadline-row', `urg-${it.level}`, draggable && 'draggable'], dataset: { id: it.id, coll: it.coll }, tabindex: '0', role: 'button',
      onClick: () => CC.drawer.open(it.coll, it.id), onKeydown: (e) => e.key === 'Enter' && CC.drawer.open(it.coll, it.id),
      onContextmenu: (e) => it.coll === 'projects' && CC.components.projectMenu(e, it.rec) },
      h('span', { class: 'urg-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'row-icon' }, it.icon),
      h('div', { class: 'deadline-main' }, h('div', { class: 'row-title' }, it.title), h('div', { class: 'muted-text sm' }, sub)),
      it.rec.urgencyOverride ? badge('📌 pinned', 'plain', { title: 'Manually placed in the matrix; changes to the deadline restore automatic placement' }) : null,
      CC.isImportant(it.importance) ? badge(CC.byKey(CC.IMPORTANCE, it.importance).label, 'plain') : null,
      it.due ? h('span', { class: 'muted-text sm nowrap' }, D.fmt(it.due, { weekday: true })) : null,
      urgencyBadge(it.due, it.done),
      it.coll === 'tasks' ? h('input', { type: 'checkbox', class: 'check', 'aria-label': 'Complete', onClick: (e) => e.stopPropagation(), onChange: () => { A.updateTask(it.id, { done: true }); toast('Done ✓', { tone: 'success', action: { label: 'Undo', run: () => A.updateTask(it.id, { done: false }) } }); } }) : null);
  };

  // Dragging between quadrants sets importance and pins urgency. Automatic placement resumes when
  // the deadline changes or the user clicks "Reset to automatic".
  const onMatrixDrop = ({ id, coll }, quadrant) => {
    const rec = st.get(coll, id);
    if (!rec) return;
    const wantImportant = quadrant === 'do' || quadrant === 'plan';
    const wantUrgent = quadrant === 'do' || quadrant === 'delegate';
    const item = L.deadlineItems().find((i) => i.id === id);
    const patch = {};
    if (wantImportant !== CC.isImportant(rec.importance)) patch.importance = wantImportant ? 'high' : 'medium';
    patch.urgencyOverride = wantUrgent === L.autoUrgent(item.level) ? null : wantUrgent ? 'urgent' : 'not_urgent';
    A.update(coll, id, patch);
    toast(`Moved to “${QUADRANTS.find((q) => q.key === quadrant).label}”`);
  };

  const matrix = (items) => h('div', { class: 'matrix' },
    h('div', { class: 'matrix-axis-top' }, h('span', null, '⚡ Urgent'), h('span', null, '🕰️ Not urgent')),
    h('div', { class: 'matrix-grid' }, ['do', 'plan', 'delegate', 'later'].map((qk) => {
      const q = QUADRANTS.find((x) => x.key === qk);
      const list = items.filter((i) => L.quadrantOf(i) === qk);
      const listEl = h('div', { class: 'matrix-list', dataset: { drop: qk } }, list.map((i) => itemRow(i, { draggable: true })));
      K().sortable(listEl, 'matrix', onMatrixDrop);
      return h('section', { class: ['quadrant', `q-${qk}`] },
        h('div', { class: 'quadrant-head' }, h('strong', null, q.label), badge(String(list.length), q.tone), h('span', { class: 'muted-text sm' }, q.hint)),
        list.length ? null : h('p', { class: 'muted-text sm' }, 'Nothing here.'), listEl);
    })));

  const render = (el) => {
    const s = K().viewState('deadlines', { filter: 'all', tab: 'list' });
    const params = CC.app.consumeParams();
    if (params && params.filter) Object.assign(s, { filter: params.filter, tab: 'list' });
    const today = D.today();
    const [, we] = L.weekRange();
    const items = L.deadlineItems().filter((i) => !i.done);
    const dated = items.filter((i) => i.due);
    const FILTERS = [
      { key: 'all', label: 'All', test: () => true },
      { key: 'overdue', label: 'Overdue', test: (i) => i.level === 'overdue' },
      { key: 'today', label: 'Today', test: (i) => i.due === today },
      { key: 'week', label: 'This week', test: (i) => i.due >= today && i.due <= we },
      { key: 'later', label: 'Later', test: (i) => i.due > we },
    ];
    const f = FILTERS.find((x) => x.key === s.filter) || FILTERS[0];
    const list = dated.filter(f.test).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));

    el.appendChild(K().pageHead('⏰ Deadline Center', 'Colors update automatically as dates approach. Completing an item removes its warning.',
      h('button', { class: 'btn btn-primary', onClick: () => CC.components.newTask({ kind: 'deadline' }) }, '＋ New deadline')));
    const t = CC.settings().urgency;
    el.appendChild(h('div', { class: 'legend' },
      h('span', { class: 'legend-item urg green' }, `🟢 On track (> ${t.yellow} days)`),
      h('span', { class: 'legend-item urg yellow' }, `🟡 Coming up (${t.orange + 1}–${t.yellow} days)`),
      h('span', { class: 'legend-item urg orange' }, `🟠 High priority (${t.red + 1}–${t.orange} days)`),
      h('span', { class: 'legend-item urg red' }, `🔴 Urgent (today${t.red >= 1 ? ' / tomorrow' : ''})`),
      h('span', { class: 'legend-item urg overdue' }, '🟥 Overdue')));
    el.appendChild(h('div', { class: 'toolbar' }, K().tabs([{ key: 'list', label: '📋 Deadlines' }, { key: 'matrix', label: '🧮 Priority Matrix' }], s.tab, (tab) => K().setViewState('deadlines', { tab })),
      s.tab === 'list' ? K().tabs(FILTERS.map((x) => ({ key: x.key, label: x.label, count: dated.filter(x.test).length })), s.filter, (filter) => K().setViewState('deadlines', { filter }), 'Deadline filter') : null));

    if (s.tab === 'matrix') {
      el.appendChild(h('p', { class: 'muted-text sm' }, 'Urgency comes from deadlines automatically (orange, red or overdue = urgent). Importance is Critical/High vs Medium/Low. Drag items to override; the override is cleared when the deadline changes.'));
      el.appendChild(matrix(items));
      const pinned = items.filter((i) => i.rec.urgencyOverride);
      if (pinned.length) el.appendChild(h('button', { class: 'btn btn-ghost btn-sm', onClick: () => pinned.forEach((i) => A.update(i.coll, i.id, { urgencyOverride: null })) }, `↺ Reset ${pinned.length} pinned item(s) to automatic`));
      return;
    }
    if (!list.length) {
      el.appendChild(s.filter === 'overdue' ? emptyState('🎉', 'Nothing overdue', 'You are on top of every deadline.') : emptyState('🗓️', 'No deadlines here', 'Add deadlines or target dates to projects, tasks and ideas to see them here.'));
      return;
    }
    el.appendChild(h('div', { class: 'deadline-list' }, list.map((i) => itemRow(i))));
  };

  return { render };
})();

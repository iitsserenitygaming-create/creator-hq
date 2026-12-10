// Command Center (§3): what to do today, what's due, what was forgotten, what's in progress.
CC.views.home = (() => {
  const { h, badge, urgencyBadge, typeBadge, toast, emptyState } = CC.ui;
  const D = CC.dates;
  const L = CC.logic;
  const A = CC.actions;
  const st = CC.store;
  const K = () => CC.viewkit;

  const summary = () => {
    const today = D.today();
    const [ws, we] = L.weekRange();
    const items = L.deadlineItems().filter((i) => !i.done);
    const active = L.activeProjects();
    const inWeek = (p) => D.inRange(p.scheduledDate, ws, we);
    const alerts = L.computeAlerts();
    return [
      { label: 'Due Today', icon: '📌', value: items.filter((i) => i.due === today).length, tone: 'red', go: ['deadlines', { filter: 'today' }] },
      { label: 'Upcoming This Week', icon: '🗓️', value: items.filter((i) => i.due && i.due > today && i.due <= we).length, tone: 'yellow', go: ['deadlines', { filter: 'week' }] },
      { label: 'Overdue', icon: '🚨', value: items.filter((i) => i.level === 'overdue').length, tone: 'overdue', go: ['deadlines', { filter: 'overdue' }] },
      { label: 'Streams This Week', icon: '🔴', value: active.filter((p) => p.type === 'stream' && inWeek(p)).length, tone: 'plain', go: ['calendar', { view: 'week', type: 'stream' }] },
      { label: 'Videos This Week', icon: '🎬', value: active.filter((p) => L.family(p) === 'long' && inWeek(p)).length, tone: 'plain', go: ['calendar', { view: 'week', type: 'family:long' }] },
      { label: 'Shorts Planned', icon: '⚡', value: active.filter((p) => L.isShortForm(p) && !CC.atLeast(p, 'published')).length, tone: 'plain', go: ['pipeline', { type: 'family:shortform' }] },
      { label: 'In Progress', icon: '🛠️', value: active.filter((p) => p.status !== 'idea' && !CC.atLeast(p, 'published')).length, tone: 'plain', go: ['pipeline', {}] },
      { label: 'Forgotten', icon: '🕸️', value: alerts.filter((a) => a.section === 'forgotten').length, tone: 'orange', go: ['forgotten', {}] },
      { label: 'Releasing Soon', icon: '🚀', value: st.all('releases').filter((r) => !r.ignored && D.daysUntil(r.releaseDate) >= 0 && D.daysUntil(r.releaseDate) <= 14).length, tone: 'blue', go: ['releases', { view: 'upcoming' }] },
      { label: 'Missing Short-Form', icon: '🧩', value: L.shortParents().filter((p) => !p.archived && L.shortStatusFor(p).overall === 'opportunity').length, tone: 'yellow', go: ['shorts', { filter: 'missing' }] },
    ];
  };

  // Opens the Focus Widget in its own window. It keeps running after this window closes, and the Creator HQ
  // helper (if running) remembers its position and can pin it above other programs.
  const popOutFocus = () => {
    const w = window.open('widget.html', 'cc-focus-widget', 'popup=yes,width=300,height=420');
    if (!w) toast('The pop-out window was blocked. Use the "Focus Widget" shortcut instead.', { tone: 'error' });
  };

  const focusRow = (it) => {
    if (it.kind === 'task') return CC.components.taskRow(it.rec);
    const p = it.rec;
    const next = (p.type === 'stream' ? CC.NEXT_STAGE_STREAM : CC.NEXT_STAGE)[p.status];
    return h('div', { class: 'row-item' },
      h('input', {
        type: 'checkbox', class: 'check', title: `Mark as ${CC.stageLabel(next, p.type)}`, 'aria-label': `Advance ${p.title} to ${CC.stageLabel(next, p.type)}`,
        onChange: () => { const n = A.advance(p.id); toast(`${p.title} → ${CC.stageLabel(n, p.type)}`, { tone: 'success', action: { label: 'Undo', run: () => A.setStage(p.id, p.status) } }); },
      }),
      h('button', { class: 'row-main', onClick: () => CC.drawer.open('projects', p.id), onContextmenu: (e) => CC.components.projectMenu(e, p) },
        h('span', { class: 'row-icon' }, CC.typeInfo(p.type).icon),
        h('span', { class: 'row-verb' }, L.focusVerb(p)),
        h('span', { class: 'row-title' }, p.title)),
      urgencyBadge(L.projectDue(p), false));
  };

  const weekStrip = () => {
    const [ws] = L.weekRange();
    const days = [...Array(7)].map((_, i) => D.addDays(ws, i));
    return h('div', { class: 'week-strip', 'data-keep-scroll': 'home-week' }, days.map((day) => {
      const items = [];
      st.all('projects').filter((p) => !p.cancelled && p.scheduledDate === day).forEach((p) => items.push({ coll: 'projects', id: p.id, icon: CC.typeInfo(p.type).icon, title: p.title, color: CC.typeInfo(p.type).color, time: p.scheduledTime, done: L.isProjectDone(p) }));
      L.activeProjects().filter((p) => p.deadline === day && !L.isProjectDone(p)).forEach((p) => items.push({ coll: 'projects', id: p.id, icon: '⏰', title: `Due: ${p.title}`, color: '#ef4444' }));
      st.all('tasks').filter((t) => !t.archived && t.dueDate === day).forEach((t) => { const k = CC.byKey(CC.TASK_KINDS, t.kind) || CC.TASK_KINDS[5]; items.push({ coll: 'tasks', id: t.id, icon: k.icon, title: t.title, color: k.color, time: t.dueTime, done: t.done }); });
      st.all('releases').filter((r) => !r.ignored && r.releaseDate === day).forEach((r) => items.push({ coll: 'releases', id: r.id, icon: '🚀', title: r.title, color: '#0ea5e9', time: r.releaseTime }));
      st.all('events').filter((e) => e.date === day).forEach((e) => items.push({ coll: 'events', id: e.id, icon: (CC.byKey(CC.EVENT_KINDS, e.kind) || {}).icon, title: e.title, color: '#94a3b8', time: e.time }));
      items.sort((a, b) => ((a.time || '99') < (b.time || '99') ? -1 : 1));
      return h('div', { class: ['week-day', day === D.today() && 'is-today'] },
        h('button', { class: 'week-day-head', onClick: () => CC.app.go('calendar', { view: 'day', date: day }) }, h('span', null, D.WEEKDAYS[D.parse(day).getDay()]), h('strong', null, D.parse(day).getDate())),
        items.length ? items.map((it) => h('button', { class: ['mini-item', it.done && 'is-done'], style: { '--type-color': it.color }, onClick: () => CC.drawer.open(it.coll, it.id), title: it.title },
          h('span', null, it.icon), h('span', { class: 'mini-title' }, it.time ? D.fmtTime(it.time) + ' ' : '', it.title))) : h('div', { class: 'week-empty' }, '—'));
    }));
  };

  const render = (el) => {
    const now = D.now();
    const hour = now.getHours();
    const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    el.appendChild(K().pageHead(`${greet} 👋`, `${D.fmt(D.today(), { weekday: true, year: true })} · here's your creator command center`,
      h('button', { class: 'btn btn-primary', onClick: (e) => CC.ui.menu(e, CC.components.QUICK_ADD) }, '＋ Quick Add')));

    el.appendChild(h('div', { class: 'stat-grid' }, summary().map((s) => h('button', { class: ['stat', `stat-${s.tone}`, s.value === 0 && 'is-zero'], onClick: () => CC.app.go(...s.go) },
      h('span', { class: 'stat-icon' }, s.icon), h('span', { class: 'stat-value' }, s.value), h('span', { class: 'stat-label' }, s.label)))));

    const focus = L.todayFocus();
    const working = L.activeProjects().filter((p) => ['recorded', 'editing', 'edited', 'thumbnail', 'ready'].includes(p.status)).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    el.appendChild(h('div', { class: 'home-grid' },
      h('section', { class: 'panel' }, CC.ui.sectionHead("🎯 Today's Focus", h('span', { class: 'head-actions' },
          h('span', { class: 'muted-text sm' }, `${focus.filter((f) => !(f.rec.done)).length} to do`),
          h('button', { class: 'btn btn-ghost btn-sm', title: "Open Today's Focus in its own small window that stays open when Creator HQ is closed", onClick: popOutFocus }, '⧉ Pop out'))),
        focus.length ? h('div', { class: 'row-list' }, focus.map(focusRow)) : emptyState('☕', 'Nothing due today', 'Enjoy the breather — or pull something forward from the pipeline.', { label: 'Open pipeline', run: () => CC.app.go('pipeline') })),
      h('section', { class: 'panel' }, CC.ui.sectionHead('🛠️ Currently Working On', h('button', { class: 'link-btn', onClick: () => CC.app.go('pipeline') }, 'Pipeline →')),
        working.length ? h('div', { class: 'card-list' }, working.slice(0, 6).map((p) => CC.components.projectCard(p))) : emptyState('🧘', 'Nothing in production', 'Projects you are recording, editing or finishing show up here.'))));

    el.appendChild(h('section', { class: 'panel' }, CC.ui.sectionHead('🗓️ This Week', h('button', { class: 'link-btn', onClick: () => CC.app.go('calendar', { view: 'week' }) }, 'Open calendar →')), weekStrip()));
  };

  return { render };
})();

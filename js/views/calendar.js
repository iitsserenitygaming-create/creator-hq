// Content Calendar (§7): month / week / day, drag-to-reschedule, filters and an unscheduled tray.
CC.views.calendar = (() => {
  const { h, badge, toast, emptyState } = CC.ui;
  const D = CC.dates;
  const L = CC.logic;
  const A = CC.actions;
  const st = CC.store;
  const K = () => CC.viewkit;
  const C = () => CC.components;

  const defaults = () => ({ view: CC.settings().defaultCalendarView, date: D.today(), filters: { ...CC.viewkit.EMPTY_FILTERS }, showReleases: true, showDone: true });

  // Collect every dated item as a normalized calendar entry.
  const entries = (from, to, s) => {
    const f = s.filters;
    const out = [];
    const projectFilterOn = K().activeFilterCount(f) > 0;
    st.all('projects').filter((p) => !p.cancelled && p.scheduledDate && D.inRange(p.scheduledDate, from, to) && K().matchesProject(p, f)).forEach((p) => {
      if (!s.showDone && L.isProjectDone(p)) return;
      const t = CC.typeInfo(p.type);
      out.push({ coll: 'projects', id: p.id, kind: 'scheduled', date: p.scheduledDate, time: p.scheduledTime, title: p.title, icon: t.icon, color: t.color, typeLabel: t.short || t.label, rec: p, done: L.isProjectDone(p), level: L.urgencyLevel(L.projectDue(p), L.isProjectDone(p)) });
    });
    // Hard deadlines appear as their own draggable marker (dragging moves the deadline).
    st.all('projects').filter((p) => !p.archived && p.deadline && D.inRange(p.deadline, from, to) && p.deadline !== p.scheduledDate && K().matchesProject(p, f)).forEach((p) => {
      if (L.isProjectDone(p) && !s.showDone) return;
      out.push({ coll: 'projects', id: p.id, kind: 'deadline', date: p.deadline, title: `Deadline: ${p.title}`, icon: '⏰', color: '#ef4444', typeLabel: 'Deadline', rec: p, done: L.isProjectDone(p), level: L.urgencyLevel(p.deadline, L.isProjectDone(p)) });
    });
    // Tasks and events have no platform/stage, so they hide when project-specific filters are active.
    const typeF = f.type;
    const taskOk = !projectFilterOn || (K().activeFilterCount({ ...f, gameId: '', type: '' }) === 0 && (!typeF || typeF.startsWith('task:')));
    st.all('tasks').filter((t) => !t.archived && t.dueDate && D.inRange(t.dueDate, from, to)).forEach((t) => {
      if (!taskOk || (f.gameId && t.gameId !== f.gameId) || (typeF && typeF !== 'task:' + t.kind) || (!s.showDone && t.done)) return;
      const k = CC.byKey(CC.TASK_KINDS, t.kind) || CC.TASK_KINDS[5];
      out.push({ coll: 'tasks', id: t.id, kind: 'task', date: t.dueDate, time: t.dueTime, title: t.title, icon: k.icon, color: k.color, typeLabel: k.label, rec: t, done: t.done, level: L.urgencyLevel(t.dueDate, t.done) });
    });
    if (!projectFilterOn || (typeF && typeF.startsWith('event:'))) {
      st.all('events').filter((e) => D.inRange(e.date, from, to) && (!typeF || typeF === 'event:' + e.kind)).forEach((e) => {
        const k = CC.byKey(CC.EVENT_KINDS, e.kind) || CC.byKey(CC.EVENT_KINDS, 'custom');
        if (e.kind === 'work') {
          if (s.showWork === false && typeF !== 'event:work') return;
          const hrs = L.shiftHours(e);
          const span = e.time && e.endTime ? `–${D.fmtTime(e.endTime)}` : '';
          out.push({ coll: 'events', id: e.id, kind: 'work', date: e.date, time: e.time, timeSuffix: span, title: `${hrs != null ? L.fmtHours(hrs) : 'hours?'} · ${e.title}`, icon: k.icon, color: k.color, typeLabel: k.label, rec: e, done: false, level: 'none' });
          return;
        }
        out.push({ coll: 'events', id: e.id, kind: 'event', date: e.date, time: e.time, title: e.title, icon: k.icon, color: k.color, typeLabel: k.label, rec: e, done: false, level: 'none' });
      });
    }
    // Things you logged as published in the Daily Log (Progression). They're facts, not plans: done, and not
    // draggable. The calendar never writes back into the log.
    if (s.showDone && !projectFilterOn) {
      CC.progress.calendarEntries(from, to).forEach((e) => {
        const k = CC.byKey(CC.LOG_KINDS, e.kind) || {};
        const label = `${k.short}${e.count > 1 ? ` ×${e.count}` : ''}`;
        out.push({ coll: 'habitlog', id: e.id, kind: 'logged', date: e.date, time: e.start, title: e.title ? `${label}: ${e.title}` : `${k.label}${e.count > 1 ? ` ×${e.count}` : ''}`, icon: k.icon, color: '#22c55e', typeLabel: 'Published (from your log)', rec: e, done: true, level: 'none', locked: true });
      });
    }
    if (s.showReleases && !projectFilterOn) {
      st.all('releases').filter((r) => !r.ignored && D.inRange(r.releaseDate, from, to)).forEach((r) => out.push({ coll: 'releases', id: r.id, kind: 'release', date: r.releaseDate, time: r.releaseTime, title: r.title, icon: '🚀', color: '#0ea5e9', typeLabel: (CC.byKey(CC.RELEASE_KINDS, r.kind) || {}).label, rec: r, done: false, level: 'none', locked: true }));
    }
    return out.sort((a, b) => ((a.time || '99:99') < (b.time || '99:99') ? -1 : (a.time || '99:99') > (b.time || '99:99') ? 1 : a.title.localeCompare(b.title)));
  };

  const entryEl = (e, { full } = {}) => {
    const game = e.coll === 'projects' ? st.get('games', e.rec.gameId) : null;
    const openIt = () => (e.coll === 'habitlog' ? CC.progressLog.logForm({}, e.rec) : CC.drawer.open(e.coll, e.id));
    const el = h('div', {
      class: ['cal-item', `urg-${e.level}`, e.done && 'is-done', e.locked && 'no-drag', `kind-${e.kind}`], style: { '--type-color': e.color }, tabindex: '0', role: 'button',
      title: `${e.title}${e.time ? ' · ' + D.fmtTime(e.time) : ''}${e.locked ? (e.coll === 'habitlog' ? ' (logged in Progression → Daily Log; click to edit)' : ' (release dates are edited on the Game Releases page)') : ''}`,
      dataset: { id: e.id, coll: e.coll, kind: e.kind },
      onClick: openIt,
      onKeydown: (ev) => ev.key === 'Enter' && openIt(),
      onContextmenu: (ev) => e.coll === 'projects' && CC.components.projectMenu(ev, e.rec),
    },
      h('span', { class: 'cal-icon' }, e.icon),
      h('span', { class: 'cal-text' }, e.time ? h('span', { class: 'cal-time' }, D.fmtTime(e.time) + (e.timeSuffix || '')) : null, e.title));
    // Projects can carry their thumbnail picture; drop an image file on the card to add or replace it.
    if (e.coll === 'projects' && e.kind === 'scheduled') {
      if (e.rec.thumbImage) {
        el.classList.add('has-thumb');
        el.prepend(h('img', { class: 'cal-thumb', src: C().thumbUrl(e.rec), alt: '', loading: 'lazy', draggable: 'false' }));
      }
      C().thumbDropTarget(el, e.id);
    }
    if (e.kind === 'logged' && e.rec.image) {
      el.classList.add('has-thumb');
      el.prepend(h('img', { class: 'cal-thumb', src: CC.progress.imageUrl(e.rec), alt: '', loading: 'lazy', draggable: 'false' }));
    }
    if (full) {
      el.classList.add('full');
      el.appendChild(h('div', { class: 'cal-meta' },
        badge(e.typeLabel, 'plain'),
        game ? h('span', { class: 'muted-text sm' }, '🎮 ', game.title) : null,
        e.coll === 'projects' ? CC.ui.stageBadge(e.rec) : null,
        e.coll === 'projects' ? CC.ui.platformIcons(e.rec.platforms) : null,
        e.coll === 'projects' ? CC.ui.thumbBadge(e.rec) : null,
        e.kind === 'logged' ? CC.ui.platformIcons(e.rec.platforms) : null,
        e.kind === 'logged' ? badge('PUBLISHED', 'green') : null,
        e.kind === 'work' && e.rec.notes ? h('span', { class: 'muted-text sm' }, e.rec.notes.slice(0, 80)) : null,
        !['event', 'work', 'release', 'logged'].includes(e.kind) ? CC.ui.urgencyBadge(e.kind === 'task' ? e.rec.dueDate : L.projectDue(e.rec), e.done) : null));
    }
    return el;
  };

  const onDrop = ({ id, coll, kind }, dateKey) => {
    if (!dateKey) return;
    if (dateKey === 'unscheduled') {
      if (coll === 'projects' && kind === 'scheduled') { A.updateProject(id, { scheduledDate: null, scheduledTime: null }); toast('Moved back to unscheduled'); }
      else CC.app.render();
      return;
    }
    if (coll === 'projects' && kind === 'deadline') A.updateProject(id, { deadline: dateKey });
    else A.moveToDate(coll, id, dateKey);
    const rec = st.get(coll, id);
    toast(`${kind === 'deadline' ? 'Deadline for ' : ''}“${rec.title}” → ${D.fmt(dateKey, { weekday: true })}`, { action: { label: 'Open', run: () => CC.drawer.open(coll, id) } });
  };

  const dayList = (day, items, { limit, full } = {}) => {
    const shown = limit ? items.slice(0, limit) : items;
    const list = h('div', { class: 'cal-list', dataset: { drop: day } }, shown.map((e) => entryEl(e, { full })));
    K().sortable(list, 'calendar', onDrop);
    return [list, limit && items.length > limit ? h('button', { class: 'more-link', onClick: () => K().setViewState('calendar', { view: 'day', date: day }) }, `+${items.length - limit} more`) : null];
  };

  const monthView = (s) => {
    const ws = CC.settings().weekStartsOn;
    const first = D.startOfMonth(s.date);
    const gridStart = D.startOfWeek(first, ws);
    const lastOfMonth = D.addDays(D.addMonths(first, 1), -1);
    const gridEnd = D.addDays(D.startOfWeek(lastOfMonth, ws), 6);
    const all = entries(gridStart, gridEnd, s);
    const days = [];
    for (let d = gridStart; d <= gridEnd; d = D.addDays(d, 1)) days.push(d);
    return h('div', { class: 'month' },
      h('div', { class: 'month-head' }, D.weekdayNames(ws).map((n) => h('div', null, n))),
      h('div', { class: 'month-grid' }, days.map((day) => {
        const items = all.filter((e) => e.date === day);
        return h('div', { class: ['month-cell', day.slice(0, 7) !== first.slice(0, 7) && 'other-month', day === D.today() && 'is-today', day < D.today() && 'is-past'] },
          h('div', { class: 'cell-head' },
            h('button', { class: 'cell-date', onClick: () => K().setViewState('calendar', { view: 'day', date: day }), 'aria-label': `Open ${D.fmt(day, { weekday: true })}` }, D.parse(day).getDate()),
            h('button', { class: 'cell-add', 'aria-label': `Add on ${D.fmt(day)}`, title: 'Add on this day', onClick: (e) => addMenu(e, day) }, '+')),
          dayList(day, items, { limit: 4 }));
      })));
  };

  const weekView = (s) => {
    const ws = D.startOfWeek(s.date, CC.settings().weekStartsOn);
    const days = [...Array(7)].map((_, i) => D.addDays(ws, i));
    const all = entries(days[0], days[6], s);
    return h('div', { class: 'week-view', 'data-keep-scroll': 'cal-week' }, days.map((day) => h('div', { class: ['week-col', day === D.today() && 'is-today'] },
      h('div', { class: 'week-col-head' },
        h('button', { class: 'link-btn', onClick: () => K().setViewState('calendar', { view: 'day', date: day }) }, D.fmt(day, { weekday: true })),
        h('button', { class: 'cell-add', 'aria-label': `Add on ${D.fmt(day)}`, onClick: (e) => addMenu(e, day) }, '+')),
      dayList(day, all.filter((e) => e.date === day), { full: true }))));
  };

  const dayView = (s) => {
    const items = entries(s.date, s.date, s);
    return h('div', { class: 'day-view' },
      h('div', { class: 'day-head' }, h('h2', null, D.fmt(s.date, { weekday: true, year: true })), h('span', { class: 'muted-text' }, D.relative(s.date, { overdueWord: 'ago' })),
        h('button', { class: 'btn btn-ghost btn-sm', onClick: (e) => addMenu(e, s.date) }, '＋ Add')),
      items.length ? null : h('p', { class: 'muted-text' }, 'Nothing scheduled. Drag something here from the unscheduled tray or add a new item.'),
      dayList(s.date, items, { full: true }));
  };

  const addMenu = (e, day) => CC.ui.menu(e, [
    { label: 'Stream', icon: '🔴', run: () => CC.components.newProject({ type: 'stream', scheduledDate: day, scheduledTime: '19:00', status: 'scheduled' }) },
    { label: 'Video', icon: '🎬', run: () => CC.components.newProject({ type: 'video', scheduledDate: day }) },
    { label: 'Short', icon: '⚡', run: () => CC.components.newProject({ type: 'short', scheduledDate: day, platforms: ['youtube', 'tiktok', 'instagram'] }) },
    { label: 'Social Post', icon: '💬', run: () => CC.components.newProject({ type: 'post', scheduledDate: day, platforms: ['x', 'bluesky'] }) },
    { label: 'Recording session', icon: '🎙️', run: () => CC.components.newTask({ kind: 'recording', dueDate: day }) },
    { label: 'Editing task', icon: '🎞️', run: () => CC.components.newTask({ kind: 'editing', dueDate: day }) },
    { label: 'Thumbnail task', icon: '🖼️', run: () => CC.components.newTask({ kind: 'thumbnail', dueDate: day }) },
    { label: 'Work shift', icon: '💼', run: () => CC.components.newWorkShift({ date: day }) },
    { label: 'Personal / Unavailable', icon: '🌙', run: () => CC.components.newEvent({ kind: 'personal', date: day }) },
    { label: 'Custom event', icon: '📌', run: () => CC.components.newEvent({ kind: 'custom', date: day }) },
  ]);

  const unscheduledTray = (s) => {
    const items = L.activeProjects().filter((p) => !p.scheduledDate && !L.isProjectDone(p) && K().matchesProject(p, s.filters))
      .sort((a, b) => CC.stageOrder(b.status) - CC.stageOrder(a.status));
    const list = h('div', { class: 'cal-list tray-list', dataset: { drop: 'unscheduled' } }, items.map((p) => {
      const t = CC.typeInfo(p.type);
      return entryEl({ coll: 'projects', id: p.id, kind: 'scheduled', title: p.title, icon: t.icon, color: t.color, rec: p, level: L.urgencyLevel(L.projectDue(p), false) });
    }));
    K().sortable(list, 'calendar', onDrop);
    return h('aside', { class: 'tray' }, h('h3', null, '📥 Unscheduled'), h('p', { class: 'muted-text sm' }, 'Drag onto a day to schedule.'),
      items.length ? null : h('p', { class: 'muted-text sm' }, 'Everything active has a date 🎉'), list);
  };

  const render = (el) => {
    const s = K().viewState('calendar', defaults());
    // Deep links from the Command Center (e.g. ?view=week&type=stream)
    const params = CC.app.consumeParams();
    if (params) Object.assign(s, { view: params.view || s.view, date: params.date || D.today(), filters: { ...K().EMPTY_FILTERS, type: params.type || '' } });
    const step = (n) => {
      const date = s.view === 'month' ? D.addMonths(s.date, n) : D.addDays(s.date, s.view === 'week' ? 7 * n : n);
      K().setViewState('calendar', { date });
    };
    const title = s.view === 'month' ? `${D.MONTHS_LONG[D.parse(s.date).getMonth()]} ${D.parse(s.date).getFullYear()}`
      : s.view === 'week' ? (() => { const ws = D.startOfWeek(s.date, CC.settings().weekStartsOn); return `${D.fmt(ws)} – ${D.fmt(D.addDays(ws, 6))}`; })()
        : D.fmt(s.date, { weekday: true, year: true });

    el.appendChild(K().pageHead('📅 Content Calendar', 'Drag items between days to reschedule. Everything stays in sync everywhere.',
      h('button', { class: 'btn btn-primary', onClick: (e) => addMenu(e, s.view === 'day' ? s.date : D.today()) }, '＋ Add')));
    const typeOptions = [{ key: '', label: 'All types' }, { key: 'family:shortform', label: '⚡ All short-form' }, { key: 'family:long', label: '🎬 All long-form' },
      ...CC.PROJECT_TYPES.map((t) => ({ key: t.key, label: `${t.icon} ${t.label}` })), ...CC.TASK_KINDS.map((t) => ({ key: 'task:' + t.key, label: `${t.icon} ${t.label} (task)` })), ...CC.EVENT_KINDS.map((t) => ({ key: 'event:' + t.key, label: `${t.icon} ${t.label}` }))];
    const fb = K().filterBar(s.filters, (filters) => K().setViewState('calendar', { filters }), { show: ['platform', 'gameId', 'status', 'importance'] });
    fb.prepend(CC.ui.select(typeOptions, s.filters.type, { 'aria-label': 'Content type filter', onChange: (e) => K().setViewState('calendar', { filters: { ...s.filters, type: e.target.value } }) }));
    el.appendChild(h('div', { class: 'toolbar' },
      h('div', { class: 'row' },
        h('button', { class: 'icon-btn', 'aria-label': 'Previous', onClick: () => step(-1) }, '‹'),
        h('button', { class: 'btn btn-ghost btn-sm', onClick: () => K().setViewState('calendar', { date: D.today() }) }, 'Today'),
        h('button', { class: 'icon-btn', 'aria-label': 'Next', onClick: () => step(1) }, '›'),
        h('h2', { class: 'toolbar-title' }, title)),
      K().tabs([{ key: 'month', label: 'Month' }, { key: 'week', label: 'Week' }, { key: 'day', label: 'Day' }], s.view, (view) => K().setViewState('calendar', { view }))));
    el.appendChild(h('div', { class: 'toolbar' }, fb,
      h('div', { class: 'row' },
        h('label', { class: 'check-label sm' }, h('input', { type: 'checkbox', class: 'check', checked: s.showReleases, onChange: (e) => K().setViewState('calendar', { showReleases: e.target.checked }) }), 'Game releases'),
        h('label', { class: 'check-label sm' }, h('input', { type: 'checkbox', class: 'check', checked: s.showDone, onChange: (e) => K().setViewState('calendar', { showDone: e.target.checked }) }), 'Show done'))));
    // Hours worked at the day job over the period on screen (the month itself, not the spill-over days).
    const range = s.view === 'month' ? [D.startOfMonth(s.date), D.addDays(D.addMonths(s.date, 1), -1)]
      : s.view === 'week' ? (() => { const ws = D.startOfWeek(s.date, CC.settings().weekStartsOn); return [ws, D.addDays(ws, 6)]; })() : [s.date, s.date];
    const work = L.workSummary(range[0], range[1]);
    const period = s.view === 'month' ? 'this month' : s.view === 'week' ? 'this week' : 'this day';
    el.appendChild(h('div', { class: 'work-bar' },
      h('span', { class: 'work-bar-icon' }, '💼'),
      work.shifts
        ? h('span', null, 'Worked ', h('strong', null, L.fmtHours(Math.round(work.hours * 10) / 10) || '0h'), ` ${period} · ${work.days} day${work.days === 1 ? '' : 's'}`,
          work.unknown ? h('span', { class: 'muted-text' }, ` · ${work.unknown} shift${work.unknown === 1 ? '' : 's'} without hours`) : null)
        : h('span', { class: 'muted-text' }, `No work shifts logged ${period}.`),
      h('div', { class: 'spacer' }),
      h('label', { class: 'check-label sm' }, h('input', { type: 'checkbox', class: 'check', checked: s.showWork !== false, onChange: (e) => K().setViewState('calendar', { showWork: e.target.checked }) }), 'Show shifts'),
      h('button', { class: 'btn btn-ghost btn-sm', onClick: () => CC.components.newWorkShift({ date: s.view === 'day' ? s.date : D.today() }) }, '＋ Log shift')));
    el.appendChild(h('div', { class: 'legend' }, CC.PROJECT_TYPES.filter((t) => t.key !== 'other').map((t) => h('span', { class: 'legend-item', style: { '--type-color': t.color } }, t.icon, ' ', t.short || t.label))));
    el.appendChild(h('div', { class: 'cal-layout' },
      s.view === 'month' ? monthView(s) : s.view === 'week' ? weekView(s) : dayView(s),
      unscheduledTray(s)));
  };

  return { render, entries };
})();

// Game Release Calendar (§8): monthly calendar, upcoming list, this week, this month.
CC.views.releases = (() => {
  const { h, badge, toast, emptyState, menu } = CC.ui;
  const D = CC.dates;
  const A = CC.actions;
  const st = CC.store;
  const K = () => CC.viewkit;
  const C = () => CC.components;

  const interestInfo = (k) => CC.byKey(CC.INTEREST, k) || CC.INTEREST[2];
  const kindLabel = (k) => (CC.byKey(CC.RELEASE_KINDS, k) || CC.RELEASE_KINDS[0]).label;

  const releaseMenu = (e, r) => menu(e, [
    { label: 'Schedule Stream', icon: '🔴', run: () => C().scheduleFromRelease(r, 'stream') },
    { label: 'Schedule Recording', icon: '🎙️', run: () => C().scheduleFromRelease(r, 'recording') },
    { label: 'Add to Game Library', icon: '📚', run: () => { const g = A.ensureGameForRelease(r.id); toast(`${g.title} is in your library`); } },
    { label: 'Add to Want to Play', icon: '⭐', run: () => { A.ensureGameForRelease(r.id, { gameplayStatus: 'want', board: 'want' }); toast('Added to Want to Play'); } },
    { label: 'Create Video Idea', icon: '💡', run: () => { const g = A.ensureGameForRelease(r.id); A.createIdea({ title: `${r.title} video`, type: 'video', gameId: g.id }); toast('Idea added to the Idea Vault'); } },
    r.ignored ? { label: 'Un-ignore', icon: '👁️', run: () => A.updateRelease(r.id, { ignored: false }) } : { label: 'Ignore', icon: '🙈', run: () => A.updateRelease(r.id, { ignored: true }) },
    '-',
    { label: 'Open details', icon: '📂', run: () => CC.drawer.open('releases', r.id) },
  ]);

  const releaseCard = (r) => {
    const n = D.daysUntil(r.releaseDate);
    const interest = interestInfo(r.interest);
    const linked = r.gameId && st.all('projects').some((p) => p.gameId === r.gameId && !p.cancelled);
    return h('div', { class: ['card', 'release-card', r.ignored && 'is-done'], tabindex: '0', role: 'button', onClick: () => CC.drawer.open('releases', r.id), onKeydown: (e) => e.key === 'Enter' && CC.drawer.open('releases', r.id), onContextmenu: (e) => releaseMenu(e, r) },
      h('div', { class: 'release-cover', style: r.cover ? { backgroundImage: `url("${r.cover.replace(/"/g, '')}")` } : {} }, r.cover ? null : h('span', null, r.title.slice(0, 2).toUpperCase())),
      h('div', { class: 'release-body' },
        h('div', { class: 'card-top' }, badge(interest.label, interest.tone), badge(kindLabel(r.kind), r.kind === 'full' ? 'plain' : 'purple'),
          h('button', { class: 'icon-btn card-menu', 'aria-label': 'Release actions', onClick: (e) => releaseMenu(e, r) }, '⋯')),
        h('div', { class: 'card-title' }, r.title),
        h('div', { class: 'card-sub' }, `📅 ${D.fmt(r.releaseDate, { weekday: true })}${r.releaseTime ? ' · ' + D.fmtTime(r.releaseTime) : ''} · `, h('strong', null, n === 0 ? 'Today!' : n > 0 ? D.relative(r.releaseDate) : `released ${-n}d ago`)),
        h('div', { class: 'card-sub' }, [r.platform, r.store, r.developer].filter(Boolean).join(' · ')),
        (r.genres || []).length ? h('div', { class: 'chip-row sm' }, r.genres.map((g) => h('span', { class: 'tag' }, g))) : null,
        h('div', { class: 'row wrap', onClick: (e) => e.stopPropagation() },
          linked ? badge('✓ Content planned', 'green') : h('button', { class: 'btn btn-primary btn-xs', onClick: () => C().scheduleFromRelease(r, 'stream') }, '🔴 Schedule Stream'),
          r.gameId ? badge('📚 In library', 'plain') : h('button', { class: 'btn btn-ghost btn-xs', onClick: () => { A.ensureGameForRelease(r.id); toast('Added to Game Library'); } }, '📚 Add to Library'))));
  };

  const filtered = (s) => st.all('releases').filter((r) => (s.showIgnored || !r.ignored) && (!s.interest || r.interest === s.interest) && (!s.kind || r.kind === s.kind) && (!s.genre || (r.genres || []).includes(s.genre)))
    .sort((a, b) => (a.releaseDate < b.releaseDate ? -1 : 1));

  const monthCalendar = (s, list) => {
    const ws = CC.settings().weekStartsOn;
    const first = D.startOfMonth(s.month);
    const gridStart = D.startOfWeek(first, ws);
    const gridEnd = D.addDays(D.startOfWeek(D.addDays(D.addMonths(first, 1), -1), ws), 6);
    const days = [];
    for (let d = gridStart; d <= gridEnd; d = D.addDays(d, 1)) days.push(d);
    return h('div', null,
      h('div', { class: 'toolbar' }, h('div', { class: 'row' },
        h('button', { class: 'icon-btn', 'aria-label': 'Previous month', onClick: () => K().setViewState('releases', { month: D.addMonths(s.month, -1) }) }, '‹'),
        h('button', { class: 'btn btn-ghost btn-sm', onClick: () => K().setViewState('releases', { month: D.today() }) }, 'This month'),
        h('button', { class: 'icon-btn', 'aria-label': 'Next month', onClick: () => K().setViewState('releases', { month: D.addMonths(s.month, 1) }) }, '›'),
        h('h2', { class: 'toolbar-title' }, `${D.MONTHS_LONG[D.parse(first).getMonth()]} ${D.parse(first).getFullYear()}`))),
      h('div', { class: 'month' },
        h('div', { class: 'month-head' }, D.weekdayNames(ws).map((n) => h('div', null, n))),
        h('div', { class: 'month-grid' }, days.map((day) => {
          const items = list.filter((r) => r.releaseDate === day);
          const lst = h('div', { class: 'cal-list', dataset: { drop: day } }, items.map((r) => h('div', {
            class: ['cal-item', r.ignored && 'is-done'], style: { '--type-color': r.interest === 'must' ? '#ef4444' : r.interest === 'high' ? '#f97316' : '#0ea5e9' },
            dataset: { id: r.id, coll: 'releases' }, tabindex: '0', role: 'button', title: `${r.title} — ${kindLabel(r.kind)} (${interestInfo(r.interest).label})`,
            onClick: () => CC.drawer.open('releases', r.id), onContextmenu: (e) => releaseMenu(e, r),
          }, h('span', { class: 'cal-icon' }, r.kind === 'full' ? '🚀' : '🧪'), h('span', { class: 'cal-text' }, r.title))));
          K().sortable(lst, 'releases', ({ id }, date) => { A.moveToDate('releases', id, date); toast(`Release date → ${D.fmt(date)}`); });
          return h('div', { class: ['month-cell', day.slice(0, 7) !== first.slice(0, 7) && 'other-month', day === D.today() && 'is-today'] },
            h('div', { class: 'cell-head' }, h('span', { class: 'cell-date' }, D.parse(day).getDate()),
              h('button', { class: 'cell-add', 'aria-label': `Add release on ${D.fmt(day)}`, onClick: () => C().newRelease({ releaseDate: day }) }, '+')), lst);
        }))));
  };

  const grouped = (list) => {
    if (!list.length) return emptyState('🗓️', 'No upcoming game releases yet', 'Add games you’re watching so you can plan content around launch day.', { label: '＋ Add release', run: () => C().newRelease() });
    const groups = {};
    list.forEach((r) => {
      const n = D.daysUntil(r.releaseDate);
      const key = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n <= 7 ? 'This week' : n <= 31 ? 'This month' : 'Later';
      (groups[key] = groups[key] || []).push(r);
    });
    return ['Today', 'Tomorrow', 'This week', 'This month', 'Later'].filter((k) => groups[k]).map((k) => h('section', { class: 'group' },
      h('h3', { class: 'group-title' }, k, ' ', badge(String(groups[k].length), 'plain')),
      h('div', { class: 'release-grid' }, groups[k].map(releaseCard))));
  };

  const render = (el) => {
    const s = K().viewState('releases', { view: 'month', month: D.today(), interest: '', kind: '', genre: '', showIgnored: false });
    const params = CC.app.consumeParams();
    if (params && params.view) s.view = params.view;
    const today = D.today();
    const all = filtered(s);
    const upcoming = all.filter((r) => r.releaseDate >= today);

    el.appendChild(K().pageHead('🚀 Game Releases', 'Track launches, demos and playtests — then turn them into streams and videos in one click.',
      h('button', { class: 'btn btn-primary', onClick: () => C().newRelease() }, '＋ Add release')));
    el.appendChild(h('div', { class: 'toolbar' },
      K().tabs([
        { key: 'month', label: 'Monthly Calendar' },
        { key: 'upcoming', label: 'Upcoming', count: upcoming.length },
        { key: 'week', label: 'This Week', count: upcoming.filter((r) => D.daysUntil(r.releaseDate) <= 7).length },
        { key: 'thismonth', label: 'This Month', count: upcoming.filter((r) => r.releaseDate.slice(0, 7) === today.slice(0, 7)).length },
        { key: 'past', label: 'Released' },
      ], s.view, (view) => K().setViewState('releases', { view })),
      h('div', { class: 'filter-bar' },
        CC.ui.select([{ key: '', label: 'Any interest' }, ...CC.INTEREST], s.interest, { 'aria-label': 'Interest filter', onChange: (e) => K().setViewState('releases', { interest: e.target.value }) }),
        CC.ui.select([{ key: '', label: 'Any type' }, ...CC.RELEASE_KINDS], s.kind, { 'aria-label': 'Release type filter', onChange: (e) => K().setViewState('releases', { kind: e.target.value }) }),
        CC.ui.select([{ key: '', label: 'Any genre' }, ...CC.GENRES.map((g) => ({ key: g, label: g }))], s.genre, { 'aria-label': 'Genre filter', onChange: (e) => K().setViewState('releases', { genre: e.target.value }) }),
        h('label', { class: 'check-label sm' }, h('input', { type: 'checkbox', class: 'check', checked: s.showIgnored, onChange: (e) => K().setViewState('releases', { showIgnored: e.target.checked }) }), 'Show ignored'))));

    if (s.view === 'month') el.appendChild(monthCalendar(s, all));
    else if (s.view === 'upcoming') el.append(...[grouped(upcoming)].flat());
    else if (s.view === 'week') el.append(...[grouped(upcoming.filter((r) => D.daysUntil(r.releaseDate) <= 7))].flat());
    else if (s.view === 'thismonth') el.append(...[grouped(upcoming.filter((r) => r.releaseDate.slice(0, 7) === today.slice(0, 7)))].flat());
    else {
      const past = all.filter((r) => r.releaseDate < today).reverse();
      el.appendChild(past.length ? h('div', { class: 'release-grid' }, past.map(releaseCard)) : emptyState('📭', 'No past releases', 'Releases move here after launch day.'));
    }
  };

  return { render, releaseCard };
})();

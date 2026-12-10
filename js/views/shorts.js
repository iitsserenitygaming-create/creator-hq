// Short-Form Tracker (§13): for every stream/video, which Shorts/TikToks/Reels/clips exist and where they are.
CC.views.shorts = (() => {
  const { h, badge, toast, emptyState, shortStatusBadge, snoozeMenu, typeBadge } = CC.ui;
  const D = CC.dates;
  const L = CC.logic;
  const A = CC.actions;
  const st = CC.store;
  const K = () => CC.viewkit;
  const C = () => CC.components;

  const FILTERS = [
    { key: 'all', label: 'All' },
    { key: 'missing', label: 'Missing Short-Form', test: (s) => s.overall === 'opportunity' },
    { key: 'editing', label: 'Needs Editing', test: (s) => s.children.some((c) => ['planned', 'clip_selected', 'editing'].includes(CC.STAGE_TO_SHORT_STATUS[c.status])) },
    { key: 'ready', label: 'Ready to Post', test: (s) => s.children.some((c) => ['ready', 'scheduled'].includes(CC.STAGE_TO_SHORT_STATUS[c.status])) },
    { key: 'posted', label: 'Posted', test: (s) => s.overall === 'posted' },
    { key: 'skipped', label: 'Skipped', test: (s) => s.overall === 'skipped' },
  ];

  const opportunityCard = (a) => h('div', { class: 'opp-card' },
    h('div', { class: 'alert-label' }, '⚡ ', a.label || 'SHORT OPPORTUNITY'),
    h('button', { class: 'opp-title link-btn', onClick: () => CC.drawer.open(a.ref.coll, a.ref.id) }, a.title),
    h('div', { class: 'muted-text sm' }, a.detail),
    h('div', { class: 'row wrap' },
      a.actions.map((id) => h('button', { class: ['btn', 'btn-xs', id.startsWith('create') ? 'btn-primary' : 'btn-ghost'], onClick: () => CC.radar.ACTIONS[id].run(a) }, id.startsWith('create') ? '⚡ Create Short Project' : 'Mark Skipped')),
      h('button', { class: 'btn btn-ghost btn-xs', onClick: (e) => snoozeMenu(e, a.key) }, '💤 Snooze')));

  const parentRow = (p, s) => {
    const game = st.get('games', p.gameId);
    const when = p.type === 'stream' ? L.stageDate(p, 'published') : L.stageDate(p, 'published') || L.stageDate(p, 'recorded');
    const verb = p.type === 'stream' ? (CC.atLeast(p, 'published') ? 'Streamed' : 'Stream planned') : CC.atLeast(p, 'published') ? 'Published' : CC.atLeast(p, 'recorded') ? 'Recorded' : CC.stageLabel(p.status, p.type);
    return h('div', { class: ['short-row', `ov-${s.overall}`] },
      h('div', { class: 'short-parent' },
        h('div', { class: 'row' }, typeBadge(p.type), shortStatusBadge(s.overall), p.archived ? badge('ARCHIVED', 'muted') : null),
        h('button', { class: 'link-btn short-title', onClick: () => CC.drawer.open('projects', p.id) }, p.title),
        h('div', { class: 'muted-text sm' }, [game && '🎮 ' + game.title, when && CC.atLeast(p, 'recorded') ? `${verb} ${D.agoLabel(D.daysSince(when))}` : verb].filter(Boolean).join(' · '))),
      h('div', { class: 'slot-grid' }, CC.SHORT_SLOTS.map((slot) => h('div', { class: 'slot' }, h('span', { class: 'slot-label' }, slot.icon, ' ', slot.label), shortStatusBadge(s.slots[slot.key])))),
      h('div', { class: 'short-children' },
        s.children.map((c) => h('button', { class: 'child-pill', onClick: () => CC.drawer.open('projects', c.id) }, CC.typeInfo(c.type).icon, ' ', c.title.replace(p.title + ' — ', ''), ' ', CC.ui.stageBadge(c))),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn btn-primary btn-xs', onClick: () => C().createShortFlow(p, 'short') }, '⚡ Create Short'),
          h('button', { class: 'btn btn-ghost btn-xs', onClick: () => C().createShortFlow(p, 'tiktok') }, '🎵 TikTok'),
          h('button', { class: 'btn btn-ghost btn-xs', onClick: () => C().createShortFlow(p, 'reel') }, '📸 Reel'),
          h('button', { class: 'btn btn-ghost btn-xs', onClick: () => C().createShortFlow(p, 'clip') }, '✂️ Clip'),
          !s.children.length ? (p.shortSkipped
            ? h('button', { class: 'btn btn-ghost btn-xs', onClick: () => A.updateProject(p.id, { shortSkipped: false }) }, '↩️ Un-skip')
            : h('button', { class: 'btn btn-ghost btn-xs', onClick: () => { A.updateProject(p.id, { shortSkipped: true }); toast('Marked as skipped'); } }, '⏭️ Mark Skipped')) : null)));
  };

  const render = (el) => {
    const vs = K().viewState('shorts', { filter: 'all', includeArchived: false });
    const params = CC.app.consumeParams();
    if (params && params.filter) vs.filter = params.filter;

    const parents = L.shortParents().filter((p) => vs.includeArchived || !p.archived)
      .map((p) => ({ p, s: L.shortStatusFor(p) }))
      .sort((a, b) => (a.s.overall === 'opportunity') === (b.s.overall === 'opportunity') ? (a.p.updatedAt < b.p.updatedAt ? 1 : -1) : a.s.overall === 'opportunity' ? -1 : 1);
    const filt = FILTERS.find((f) => f.key === vs.filter) || FILTERS[0];
    const shown = parents.filter((x) => !filt.test || filt.test(x.s));
    const opps = L.computeAlerts().filter((a) => a.kind === 'short');
    const orphanShorts = L.activeProjects().filter((p) => L.isShortForm(p) && !p.parentId);

    el.appendChild(K().pageHead('⚡ Short-Form Tracker', 'Never forget whether a stream or video got its Shorts, TikToks and Reels.',
      h('button', { class: 'btn btn-primary', onClick: () => C().newProject({ type: 'short', platforms: ['youtube', 'tiktok', 'instagram'] }) }, '＋ New Short')));

    if (opps.length) el.appendChild(h('section', { class: 'panel' }, CC.ui.sectionHead(`🔔 Short Opportunities (${opps.length})`), h('div', { class: 'opp-grid' }, opps.map(opportunityCard))));

    el.appendChild(h('div', { class: 'toolbar' },
      K().tabs(FILTERS.map((f) => ({ key: f.key, label: f.label, count: f.test ? parents.filter((x) => f.test(x.s)).length : parents.length })), vs.filter, (filter) => K().setViewState('shorts', { filter })),
      h('label', { class: 'check-label sm' }, h('input', { type: 'checkbox', class: 'check', checked: vs.includeArchived, onChange: (e) => K().setViewState('shorts', { includeArchived: e.target.checked }) }), 'Include archived')));

    if (!shown.length) {
      el.appendChild(vs.filter === 'missing'
        ? emptyState('🎉', 'Nothing is missing short-form', 'Every stream and video either has short-form content or was intentionally skipped.')
        : emptyState('⚡', 'No streams or videos here yet', 'Once you stream or record, this page shows which Shorts, TikToks and Reels still need to be made.', { label: '＋ New stream', run: () => C().newProject({ type: 'stream' }) }));
    } else el.appendChild(h('div', { class: 'short-list' }, shown.map((x) => parentRow(x.p, x.s))));

    if (orphanShorts.length) {
      el.appendChild(h('section', { class: 'panel' }, CC.ui.sectionHead('🧷 Standalone short-form', h('span', { class: 'muted-text sm' }, 'Not linked to a stream or video')),
        h('div', { class: 'card-list' }, orphanShorts.map((p) => CC.components.projectCard(p)))));
    }
  };

  return { render };
})();

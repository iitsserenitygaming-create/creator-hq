// Forgotten Projects (§15) and Unused Footage (§16).
CC.views.forgotten = (() => {
  const { h, badge, toast, emptyState, urgencyBadge, snoozeMenu, confirm } = CC.ui;
  const D = CC.dates;
  const L = CC.logic;
  const A = CC.actions;
  const K = () => CC.viewkit;
  const C = () => CC.components;

  const yesNo = (v) => h('span', { class: v ? 'yes' : 'no' }, v ? 'Yes' : 'No');

  const forgottenCard = (f) => {
    const p = f.rec;
    const isProject = f.coll === 'projects';
    const key = `forgotten:${p.id}:${f.sev.key}`;
    const due = isProject ? L.projectDue(p) : p.deadline || p.targetDate;
    const game = CC.store.get('games', p.gameId);
    return h('div', { class: ['forgotten-card', `sev-${f.sev.key}`] },
      h('div', { class: 'alert-label' }, f.sev.key === 'stale' ? '💀 ' : '🕸️ ', f.sev.label.toUpperCase()),
      h('button', { class: 'opp-title link-btn', onClick: () => CC.drawer.open(f.coll, p.id) }, p.title),
      h('div', { class: 'muted-text sm' }, [isProject ? CC.typeInfo(p.type).label : 'Idea', game && '🎮 ' + game.title].filter(Boolean).join(' · ')),
      h('div', { class: 'forgotten-facts' },
        h('div', null, h('span', { class: 'field-label' }, 'Current stage'), h('strong', null, isProject ? CC.stageLabel(p.status, p.type) : 'Idea')),
        h('div', null, h('span', { class: 'field-label' }, 'Last touched'), h('strong', null, D.agoLabel(f.days))),
        h('div', null, h('span', { class: 'field-label' }, 'Days inactive'), h('strong', null, f.days)),
        h('div', null, h('span', { class: 'field-label' }, 'Deadline'), due ? urgencyBadge(due, false) || h('strong', null, D.fmt(due)) : h('strong', null, '—'))),
      isProject && p.type !== 'stream' && !L.isShortForm(p) ? h('div', { class: 'facts-line' },
        'Recorded: ', yesNo(CC.atLeast(p, 'recorded')), ' · Edited: ', yesNo(CC.atLeast(p, 'edited')),
        ' · Thumbnail: ', yesNo(p.thumbnailStatus === 'done' || p.thumbnailStatus === 'not_needed'),
        ' · Short: ', yesNo(['posted', 'ready', 'scheduled', 'editing', 'clip_selected', 'planned'].includes(L.shortStatusFor(p).overall))) : null,
      f.missing.length ? h('div', { class: 'missing' }, 'Missing: ', f.missing.join(', ')) : null,
      h('div', { class: 'row wrap' },
        isProject ? h('button', { class: 'btn btn-primary btn-xs', onClick: () => CC.radar.ACTIONS.resume.run({ ref: { coll: 'projects', id: p.id } }) }, '▶️ Resume Project')
          : h('button', { class: 'btn btn-primary btn-xs', onClick: () => { const np = A.ideaToProject(p.id); CC.drawer.open('projects', np.id); } }, '🚀 Turn into project'),
        isProject ? h('button', { class: 'btn btn-ghost btn-xs', onClick: () => C().newTask({ projectId: p.id, gameId: p.gameId, title: `Work on ${p.title}`, dueDate: D.addDays(D.today(), 1) }) }, '📅 Schedule Work') : null,
        h('button', { class: 'btn btn-ghost btn-xs', onClick: () => C().changeDeadline(f.coll, p) }, '⏰ Change Deadline'),
        h('button', { class: 'btn btn-ghost btn-xs', onClick: (e) => snoozeMenu(e, key) }, '💤 Snooze'),
        h('button', { class: 'btn btn-ghost btn-xs', onClick: () => { A.archive(f.coll, p.id); toast('Archived', { action: { label: 'Undo', run: () => A.restore(f.coll, p.id) } }); } }, '🗄️ Archive'),
        isProject ? h('button', { class: 'btn btn-ghost btn-xs', onClick: async () => { if (await confirm(`Cancel “${p.title}”? It moves to the Archive.`, { okLabel: 'Cancel project' })) A.cancelProject(p.id); } }, '🚫 Cancel') : null));
  };

  const render = (el) => {
    const t = CC.settings().forgotten;
    // Only show items that are not snoozed (same rules as the radar).
    const list = L.forgottenProjects().filter((f) => !L.isSuppressed(`forgotten:${f.rec.id}:${f.sev.key}`));
    const snoozed = L.forgottenProjects().length - list.length;
    const unused = L.computeAlerts().filter((a) => a.kind === 'unused');

    el.appendChild(K().pageHead('🕸️ Forgotten Projects', `Unfinished work untouched for ${t.attention}+ days. ${t.forgotten}+ days = Forgotten, ${t.stale}+ = Stale.`));
    if (!list.length) el.appendChild(emptyState('🎉', 'No forgotten projects', 'Everything you’ve started has been touched recently.'));
    else el.appendChild(h('div', { class: 'forgotten-grid' }, list.map(forgottenCard)));
    if (snoozed) el.appendChild(h('p', { class: 'muted-text sm' }, `${snoozed} snoozed item(s) hidden. `, h('button', { class: 'link-btn', onClick: () => CC.app.go('settings') }, 'Manage snoozes in Settings')));

    el.appendChild(h('section', { class: 'panel' }, CC.ui.sectionHead('🎞️ Unused Footage', h('span', { class: 'muted-text sm' }, `Flagged after ${CC.settings().unusedFootageDays} days`)),
      unused.length ? h('div', { class: 'opp-grid' }, unused.map((a) => CC.radar.alertItem(a)))
        : h('p', { class: 'muted-text' }, 'No footage is sitting unused. 🎬')));
  };

  return { render };
})();

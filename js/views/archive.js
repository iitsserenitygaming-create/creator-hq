// Archive (§20): completed, cancelled and set-aside items stay searchable and restorable.
CC.views.archive = (() => {
  const { h, badge, toast, emptyState, confirm } = CC.ui;
  const D = CC.dates;
  const A = CC.actions;
  const st = CC.store;
  const K = () => CC.viewkit;

  const collect = () => {
    const out = [];
    st.all('projects').filter((p) => p.archived).forEach((p) => out.push({ coll: 'projects', rec: p, icon: CC.typeInfo(p.type).icon, kind: p.cancelled ? 'Cancelled' : p.status === 'complete' ? 'Completed' : CC.atLeast(p, 'published') ? 'Published' : 'Archived', group: 'projects', at: p.archivedAt || p.updatedAt }));
    st.all('games').filter((g) => g.archived).forEach((g) => out.push({ coll: 'games', rec: g, icon: '🎮', kind: 'Game', group: 'games', at: g.archivedAt || g.updatedAt }));
    st.all('ideas').filter((i) => i.archived).forEach((i) => out.push({ coll: 'ideas', rec: i, icon: '💡', kind: i.convertedTo ? 'Became project' : 'Idea', group: 'ideas', at: i.archivedAt || i.updatedAt }));
    st.all('tasks').filter((t) => t.done || t.archived).forEach((t) => out.push({ coll: 'tasks', rec: t, icon: '☑️', kind: 'Completed task', group: 'tasks', at: t.doneAt || t.updatedAt }));
    st.all('releases').filter((r) => r.ignored).forEach((r) => out.push({ coll: 'releases', rec: r, icon: '🙈', kind: 'Ignored release', group: 'releases', at: r.updatedAt }));
    return out.sort((a, b) => (a.at < b.at ? 1 : -1));
  };

  const render = (el) => {
    const s = K().viewState('archive', { q: '', group: 'all' });
    const all = collect();
    const q = s.q.trim().toLowerCase();
    const list = all.filter((x) => (s.group === 'all' || x.group === s.group) && (!q || [x.rec.title, x.rec.notes, x.rec.description, ...(x.rec.tags || [])].join(' ').toLowerCase().includes(q)));
    el.appendChild(K().pageHead('🗄️ Archive', 'Finished and set-aside work lives here — out of your way, but always searchable and restorable.'));
    const count = (g) => all.filter((x) => g === 'all' || x.group === g).length;
    el.appendChild(h('div', { class: 'toolbar' },
      K().tabs([['all', 'Everything'], ['projects', 'Projects'], ['games', 'Games'], ['ideas', 'Ideas'], ['tasks', 'Tasks'], ['releases', 'Releases']].map(([key, label]) => ({ key, label, count: count(key) })), s.group, (group) => K().setViewState('archive', { group })),
      h('input', { class: 'input', type: 'search', placeholder: 'Search the archive…', value: s.q, dataset: { fkey: 'archive-search' }, 'aria-label': 'Search archive', onInput: (e) => K().setViewState('archive', { q: e.target.value }) })));
    if (!list.length) {
      el.appendChild(emptyState('🗄️', q ? 'Nothing matches' : 'The archive is empty', q ? 'Try another search.' : 'Completed projects, published videos, finished games and skipped ideas end up here.'));
      return;
    }
    el.appendChild(h('div', { class: 'archive-list' }, list.map((x) => h('div', { class: 'archive-row' },
      h('span', { class: 'row-icon' }, x.icon),
      h('button', { class: 'row-main link-btn', onClick: () => CC.drawer.open(x.coll, x.rec.id) }, h('span', { class: 'row-title' }, x.rec.title)),
      badge(x.kind, x.kind === 'Cancelled' ? 'muted' : 'done'),
      h('span', { class: 'muted-text sm nowrap' }, D.fmtIso(x.at)),
      x.coll === 'tasks' ? h('button', { class: 'btn btn-ghost btn-xs', onClick: () => A.updateTask(x.rec.id, { done: false, archived: false }) }, '↩️ Reopen')
        : h('button', { class: 'btn btn-ghost btn-xs', onClick: () => { A.restore(x.coll, x.rec.id); toast('Restored ♻️'); } }, '♻️ Restore'),
      h('button', { class: 'icon-btn sm', 'aria-label': 'Delete permanently', title: 'Delete permanently', onClick: async () => { if (await confirm(`Permanently delete “${x.rec.title}”? This cannot be undone.`, { okLabel: 'Delete forever' })) { A.deleteRecord(x.coll, x.rec.id); toast('Deleted'); } } }, '🗑️')))));
  };

  return { render };
})();

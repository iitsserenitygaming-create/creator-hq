// Idea Vault (§17): fast capture, then turn ideas into projects or calendar items.
CC.views.ideas = (() => {
  const { h, badge, toast, emptyState, urgencyBadge, menu, datePrompt } = CC.ui;
  const D = CC.dates;
  const A = CC.actions;
  const st = CC.store;
  const K = () => CC.viewkit;

  const ideaMenu = (e, i) => menu(e, [
    { label: 'Turn Into Project', icon: '🚀', run: () => { const p = A.ideaToProject(i.id); CC.drawer.open('projects', p.id); } },
    { label: 'Schedule / Add to Calendar', icon: '📅', run: () => schedule(i) },
    { label: 'Set deadline…', icon: '⏰', run: () => CC.components.changeDeadline('ideas', i) },
    { label: 'Archive', icon: '🗄️', run: () => { A.archive('ideas', i.id); toast('Idea archived', { action: { label: 'Undo', run: () => A.restore('ideas', i.id) } }); } },
    '-',
    { label: 'Open details', icon: '📂', run: () => CC.drawer.open('ideas', i.id) },
  ]);
  const schedule = async (i) => {
    const r = await datePrompt({ title: `Schedule “${i.title}”`, withTime: true, date: i.targetDate || D.addDays(D.today(), 1) });
    if (!r) return;
    const p = A.ideaToProject(i.id, { scheduledDate: r.date, scheduledTime: r.time });
    toast(`Scheduled for ${D.fmt(r.date, { weekday: true })}`, { tone: 'success', action: { label: 'Open', run: () => CC.drawer.open('projects', p.id) } });
  };

  const ideaCard = (i) => {
    const t = CC.byKey(CC.IDEA_TYPES, i.type) || CC.IDEA_TYPES[9];
    const game = st.get('games', i.gameId);
    const due = i.deadline || i.targetDate;
    return h('div', { class: 'card idea-card', tabindex: '0', role: 'button', onClick: () => CC.drawer.open('ideas', i.id), onKeydown: (e) => e.key === 'Enter' && CC.drawer.open('ideas', i.id), onContextmenu: (e) => ideaMenu(e, i) },
      h('div', { class: 'card-top' }, badge(`${t.icon} ${t.label}`, 'plain'), CC.isImportant(i.importance) ? badge(CC.byKey(CC.IMPORTANCE, i.importance).label, 'orange') : null,
        h('button', { class: 'icon-btn card-menu', 'aria-label': 'Idea actions', onClick: (e) => ideaMenu(e, i) }, '⋯')),
      h('div', { class: 'card-title' }, i.title),
      i.description ? h('p', { class: 'card-desc' }, i.description) : null,
      h('div', { class: 'card-badges' }, game ? badge('🎮 ' + game.title, 'plain') : null, urgencyBadge(due, false), (i.tags || []).map((tag) => h('span', { class: 'tag' }, '#' + tag))),
      h('div', { class: 'row wrap', onClick: (e) => e.stopPropagation() },
        h('button', { class: 'btn btn-primary btn-xs', onClick: () => { const p = A.ideaToProject(i.id); toast('Turned into a project 🚀', { tone: 'success', action: { label: 'Open', run: () => CC.drawer.open('projects', p.id) } }); } }, '🚀 Make project'),
        h('button', { class: 'btn btn-ghost btn-xs', onClick: () => schedule(i) }, '📅 Schedule'),
        h('button', { class: 'btn btn-ghost btn-xs', onClick: () => { A.archive('ideas', i.id); toast('Idea archived', { action: { label: 'Undo', run: () => A.restore('ideas', i.id) } }); } }, '🗄️')));
  };

  const render = (el) => {
    const s = K().viewState('ideas', { type: '', q: '' });
    el.appendChild(K().pageHead('💡 Idea Vault', 'Dump ideas fast. Ideas with dates join the deadline & forgotten system automatically.',
      h('button', { class: 'btn btn-primary', onClick: () => CC.components.newIdea() }, '＋ Detailed idea')));

    const typeSel = CC.ui.select(CC.IDEA_TYPES.map((t) => ({ key: t.key, label: `${t.icon} ${t.label}` })), 'video', { 'aria-label': 'Idea type' });
    const capture = h('input', { class: 'input capture-input', placeholder: '⚡ Quick capture — type an idea and press Enter', dataset: { fkey: 'idea-capture' }, 'aria-label': 'Quick capture idea',
      onKeydown: (e) => { if (e.key === 'Enter' && e.target.value.trim()) { A.createIdea({ title: e.target.value.trim(), type: typeSel.value }); e.target.value = ''; toast('Idea saved 💡'); } } });
    el.appendChild(h('div', { class: 'capture' }, capture, typeSel));

    const q = s.q.trim().toLowerCase();
    const ideas = st.all('ideas').filter((i) => !i.archived && !i.convertedTo)
      .filter((i) => !s.type || i.type === s.type)
      .filter((i) => !q || [i.title, i.description, i.notes, ...(i.tags || [])].join(' ').toLowerCase().includes(q))
      .sort((a, b) => {
        const da = a.deadline || a.targetDate || '9999', db = b.deadline || b.targetDate || '9999';
        return da !== db ? (da < db ? -1 : 1) : (a.createdAt < b.createdAt ? 1 : -1);
      });
    const counts = {};
    st.all('ideas').filter((i) => !i.archived && !i.convertedTo).forEach((i) => (counts[i.type] = (counts[i.type] || 0) + 1));
    el.appendChild(h('div', { class: 'toolbar' },
      h('div', { class: 'chip-row' }, h('button', { class: ['chip', !s.type && 'chip-on'], onClick: () => K().setViewState('ideas', { type: '' }) }, 'All'),
        CC.IDEA_TYPES.filter((t) => counts[t.key]).map((t) => h('button', { class: ['chip', s.type === t.key && 'chip-on'], onClick: () => K().setViewState('ideas', { type: t.key }) }, `${t.icon} ${t.label} (${counts[t.key]})`))),
      h('input', { class: 'input', type: 'search', placeholder: 'Search ideas…', value: s.q, dataset: { fkey: 'idea-search' }, 'aria-label': 'Search ideas', onInput: (e) => K().setViewState('ideas', { q: e.target.value }) })));

    el.appendChild(ideas.length ? h('div', { class: 'idea-grid' }, ideas.map(ideaCard))
      : emptyState('💡', s.q || s.type ? 'No ideas match' : 'Your Idea Vault is empty', s.q || s.type ? 'Try a different filter.' : 'Capture video concepts, stream themes, titles and thumbnail ideas before they slip away.'));
  };

  return { render };
})();

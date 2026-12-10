// Content Pipeline (§12): drag-and-drop Kanban over project stages, with filters and saved views (§22).
CC.views.pipeline = (() => {
  const { h, badge, toast, emptyState, menu, modal, confirm } = CC.ui;
  const L = CC.logic;
  const A = CC.actions;
  const st = CC.store;
  const K = () => CC.viewkit;

  const PRESET_VIEWS = [
    { id: 'preset-edit', name: 'Stuff I Need to Edit', filters: {}, alt: (p) => ['recorded', 'editing'].includes(p.status) },
    { id: 'preset-streams-shorts', name: 'Streams Missing Shorts', filters: { type: 'stream', flag: 'missingShort' } },
    { id: 'preset-ready', name: 'Ready to Upload', filters: {}, alt: (p) => ['edited', 'thumbnail', 'ready'].includes(p.status) && L.family(p) !== 'stream' },
    { id: 'preset-overdue', name: 'Overdue', filters: { flag: 'overdue' } },
  ];

  const onDrop = ({ id }, colKey) => {
    const col = CC.PIPELINE_COLUMNS.find((c) => c.key === colKey);
    const p = st.get('projects', id);
    if (!col || !p || col.stages.includes(p.status)) return CC.app.render();
    A.setStage(id, col.stages[0]);
    toast(`“${p.title}” → ${CC.stageLabel(col.stages[0], p.type)}`, { action: { label: 'Undo', run: () => A.setStage(id, p.status) } });
  };

  const saveViewDialog = (filters) => {
    const input = h('input', { class: 'input', placeholder: 'e.g. October Horror' });
    modal({
      title: 'Save current filters as a view', body: CC.ui.field('View name', input),
      actions: [{ label: 'Cancel', run: (c) => c() }, {
        label: 'Save view', primary: true, run: (c) => {
          if (!input.value.trim()) return input.focus();
          const views = CC.settings().savedViews || [];
          CC.updateSettings({ savedViews: [...views, { id: st.uid('view'), name: input.value.trim(), filters }] });
          toast('View saved'); c();
        },
      }],
    });
  };

  const render = (el) => {
    const s = K().viewState('pipeline', { filters: { ...K().EMPTY_FILTERS }, viewId: '', showIdeas: true });
    const params = CC.app.consumeParams();
    if (params) Object.assign(s, { viewId: '', filters: { ...K().EMPTY_FILTERS, ...params } });

    const preset = PRESET_VIEWS.find((v) => v.id === s.viewId);
    const projects = L.activeProjects().filter((p) => (preset && preset.alt ? preset.alt(p) : true) && K().matchesProject(p, s.filters));
    const saved = CC.settings().savedViews || [];

    el.appendChild(K().pageHead('🧭 Content Pipeline', 'Drag cards between stages. Skip any stage that doesn’t apply.',
      h('button', { class: 'btn btn-primary', onClick: (e) => menu(e, CC.components.QUICK_ADD.filter((q) => q !== '-' && /Stream|Video|Short|Post|Project/.test(q.label))) }, '＋ New')));

    // Saved views
    const chooseView = (v) => K().setViewState('pipeline', { viewId: v ? v.id : '', filters: { ...K().EMPTY_FILTERS, ...(v ? v.filters : {}) } });
    el.appendChild(h('div', { class: 'chip-row views-row' },
      h('span', { class: 'muted-text sm' }, 'Views:'),
      h('button', { class: ['chip', !s.viewId && !K().activeFilterCount(s.filters) && 'chip-on'], onClick: () => chooseView(null) }, 'All'),
      PRESET_VIEWS.map((v) => h('button', { class: ['chip', s.viewId === v.id && 'chip-on'], onClick: () => chooseView(v) }, v.name)),
      saved.map((v) => h('span', { class: ['chip', s.viewId === v.id && 'chip-on', 'chip-removable'] },
        h('button', { class: 'chip-btn', onClick: () => chooseView(v) }, '⭐ ', v.name),
        h('button', { class: 'chip-x', 'aria-label': `Delete view ${v.name}`, onClick: async () => { if (await confirm(`Delete saved view “${v.name}”?`, { okLabel: 'Delete' })) CC.updateSettings({ savedViews: saved.filter((x) => x.id !== v.id) }); } }, '✕'))),
      K().activeFilterCount(s.filters) && !preset ? h('button', { class: 'btn btn-ghost btn-xs', onClick: () => saveViewDialog(s.filters) }, '💾 Save view') : null));

    el.appendChild(h('div', { class: 'toolbar' }, K().filterBar(s.filters, (filters) => K().setViewState('pipeline', { filters, viewId: '' })),
      h('label', { class: 'check-label sm' }, h('input', { type: 'checkbox', class: 'check', checked: s.showIdeas, onChange: (e) => K().setViewState('pipeline', { showIdeas: e.target.checked }) }), 'Show Ideas column')));

    if (!L.activeProjects().length) {
      el.appendChild(emptyState('🧭', 'Your pipeline is empty', 'Create a stream, video or Short and move it through the stages from idea to published.', { label: '＋ New video', run: () => CC.components.newProject({ type: 'video' }) }));
      return;
    }
    const columns = CC.PIPELINE_COLUMNS.filter((c) => s.showIdeas || c.key !== 'ideas');
    el.appendChild(h('div', { class: 'board pipeline', 'data-keep-scroll': 'pipeline-board' }, columns.map((col) => {
      const items = projects.filter((p) => col.stages.includes(p.status)).sort((a, b) => {
        const order = ['overdue', 'red', 'orange', 'yellow', 'green', 'none', 'done'];
        return order.indexOf(L.urgencyLevel(L.projectDue(a), L.isProjectDone(a))) - order.indexOf(L.urgencyLevel(L.projectDue(b), L.isProjectDone(b)));
      });
      const list = h('div', { class: 'board-list', dataset: { drop: col.key } }, items.map((p) => CC.components.projectCard(p, { showStage: col.stages.length > 1 })));
      K().sortable(list, 'pipeline', onDrop);
      return h('section', { class: 'board-col' },
        h('div', { class: 'board-col-head' }, h('span', null, col.label), badge(String(items.length), 'plain')),
        list,
        col.key === 'published' && items.length ? h('button', { class: 'btn btn-ghost btn-xs', onClick: async () => { if (await confirm(`Mark ${items.length} published project(s) complete and move them to the Archive?`, { okLabel: 'Complete all', danger: false })) items.forEach((p) => A.setStage(p.id, 'complete')); } }, '🏁 Complete & archive all') : null);
    })));
  };

  return { render };
})();

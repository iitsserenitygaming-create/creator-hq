// Reusable app components: cards, quick-action menus, the schema-driven form, and Quick Add flows.
(() => {
  const { h, badge, typeBadge, platformIcons, urgencyBadge, stageBadge, thumbBadge, menu, toast, confirm, datePrompt, modal, field, select, chipToggle, gameOptions } = CC.ui;
  const D = CC.dates;
  const A = CC.actions;
  const L = CC.logic;
  const st = CC.store;

  // ---- Project quick actions (§33) ------------------------------------------------------------------------
  const scheduleProject = async (p) => {
    const r = await datePrompt({ title: `Schedule “${p.title}”`, date: p.scheduledDate || D.addDays(D.today(), 1), time: p.scheduledTime, withTime: true, allowClear: true });
    if (!r) return;
    const patch = { scheduledDate: r.date, scheduledTime: r.time };
    if (r.date && ['edited', 'thumbnail', 'ready'].includes(p.status)) patch.status = 'scheduled';
    if (r.date && p.type === 'stream' && CC.stageOrder(p.status) < CC.stageOrder('scheduled')) patch.status = 'scheduled';
    A.updateProject(p.id, patch);
    toast(r.date ? `Scheduled for ${D.fmt(r.date, { weekday: true })}` : 'Unscheduled');
  };
  const changeDeadline = async (coll, rec) => {
    const key = coll === 'tasks' ? 'dueDate' : 'deadline';
    const r = await datePrompt({ title: 'Change deadline', date: rec[key] || D.addDays(D.today(), 7), allowClear: true });
    if (!r) return;
    A.update(coll, rec.id, { [key]: r.date });
    toast(r.date ? `Deadline set to ${D.fmt(r.date)}` : 'Deadline removed');
  };
  const createShortFlow = (p, type = 'short') => {
    const child = A.createChild(p.id, type);
    toast(`${CC.typeInfo(type).label} project created`, { tone: 'success', action: { label: 'Open', run: () => CC.drawer.open('projects', child.id) } });
    return child;
  };
  const archiveProject = (p) => {
    A.archive('projects', p.id);
    toast('Archived', { action: { label: 'Undo', run: () => A.restore('projects', p.id) } });
  };
  const deleteProject = async (p) => {
    if (await confirm(`Permanently delete “${p.title}”? This cannot be undone. (Archive keeps it searchable instead.)`, { okLabel: 'Delete forever' })) {
      A.deleteRecord('projects', p.id);
      CC.drawer.closeIf('projects', p.id);
      toast('Deleted');
    }
  };

  const projectMenuItems = (p) => {
    const isStream = p.type === 'stream';
    const shortform = L.isShortForm(p) || p.type === 'post';
    const items = [];
    const stage = (label, icon, status) => items.push({ label, icon, run: () => { A.setStage(p.id, status); toast(`${p.title}: ${CC.stageLabel(status, p.type)}`); } });
    if (!p.archived) {
      if (isStream && !L.isProjectDone(p)) stage('Mark Streamed', '🔴', 'published');
      if (!isStream && !CC.atLeast(p, 'recorded')) stage(L.isShortForm(p) ? 'Clip Selected' : 'Mark Recorded', '🎙️', 'recorded');
      if (!isStream && CC.atLeast(p, 'recorded') && !CC.atLeast(p, 'editing')) stage('Start Editing', '🎞️', 'editing');
      if (!isStream && p.status === 'editing') stage('Mark Edited', '✅', 'edited');
      if (p.thumbnailStatus !== 'done' && p.thumbnailStatus !== 'not_needed') items.push({ label: 'Thumbnail Done', icon: '🖼️', run: () => A.updateProject(p.id, { thumbnailStatus: 'done' }) });
    }
    items.push({ label: p.thumbImage ? 'Change thumbnail picture…' : 'Add thumbnail picture…', icon: '📷', run: () => chooseThumb(p.id) });
    if (p.thumbImage) items.push({ label: 'Remove thumbnail picture', icon: '✂️', run: () => removeThumb(p) });
    if (!p.archived) {
      if (!L.isProjectDone(p)) items.push({ label: p.scheduledDate ? 'Reschedule…' : 'Schedule…', icon: '📅', run: () => scheduleProject(p) });
      if (!isStream && !CC.atLeast(p, 'published')) stage(L.isShortForm(p) || p.type === 'post' ? 'Mark Posted' : 'Publish', '🚀', 'published');
      if (p.status === 'published') stage('Mark Complete', '🏁', 'complete');
      if (!shortform) items.push({ label: 'Create Short', icon: '⚡', run: () => createShortFlow(p) });
      items.push({ label: 'Change Deadline…', icon: '⏰', run: () => changeDeadline('projects', p) });
      items.push('-');
    }
    items.push({ label: 'Open details', icon: '📂', run: () => CC.drawer.open('projects', p.id) });
    items.push({ label: 'Duplicate', icon: '📄', run: () => { const c = A.duplicateProject(p.id); toast('Duplicated', { action: { label: 'Open', run: () => CC.drawer.open('projects', c.id) } }); } });
    if (p.archived) items.push({ label: 'Restore', icon: '♻️', run: () => A.restore('projects', p.id) });
    else {
      items.push({ label: 'Archive', icon: '🗄️', run: () => archiveProject(p) });
      items.push({ label: 'Cancel project', icon: '🚫', run: async () => { if (await confirm(`Cancel “${p.title}”? It moves to the Archive and can be restored.`, { okLabel: 'Cancel project' })) A.cancelProject(p.id); } });
    }
    items.push({ label: 'Delete…', icon: '🗑️', danger: true, run: () => deleteProject(p) });
    return items;
  };
  const projectMenu = (e, p) => menu(e, projectMenuItems(p));

  // ---- Project card (pipeline / lists / calendar) ---------------------------------------------------------
  const projectCard = (p, { compact, showStage = true, draggable } = {}) => {
    const game = st.get('games', p.gameId);
    const due = L.projectDue(p);
    const level = L.urgencyLevel(due, L.isProjectDone(p));
    const short = (p.type === 'stream' || L.family(p) === 'long') ? L.shortStatusFor(p).overall : null;
    const forgotten = L.forgottenProjects().find((f) => f.rec.id === p.id);
    const card = h('div', {
      class: ['card', 'project-card', `urg-${level}`, compact && 'compact'], tabindex: '0', role: 'button',
      'aria-label': `${p.title}, ${CC.stageLabel(p.status, p.type)}`,
      dataset: { id: p.id, coll: 'projects' },
      onClick: () => CC.drawer.open('projects', p.id),
      onKeydown: (e) => { if (e.key === 'Enter') CC.drawer.open('projects', p.id); },
      onContextmenu: (e) => projectMenu(e, p),
    },
      h('div', { class: 'card-top' }, typeBadge(p.type), platformIcons(p.platforms),
        h('button', { class: 'icon-btn card-menu', 'aria-label': 'Quick actions', onClick: (e) => projectMenu(e, p) }, '⋯')),
      h('div', { class: 'card-title' }, p.title),
      game ? h('div', { class: 'card-sub' }, '🎮 ', game.title) : null,
      compact ? null : h('div', { class: 'card-badges' },
        showStage ? stageBadge(p) : null,
        urgencyBadge(due, L.isProjectDone(p)),
        forgotten ? badge('FORGOTTEN', 'forgotten', { title: `Untouched for ${forgotten.days} days` }) : null,
        p.scheduledDate ? badge(`📅 ${D.fmt(p.scheduledDate)}${p.scheduledTime ? ' ' + D.fmtTime(p.scheduledTime) : ''}`, 'plain') : null,
        thumbBadge(p),
        short && short !== 'not_planned' ? badge(`⚡ ${CC.byKey(CC.SHORT_STATUS, short).label}`, CC.byKey(CC.SHORT_STATUS, short).tone, { title: 'Short-form status' }) : null));
    if (draggable) card.classList.add('draggable');
    return card;
  };

  // ---- Task row with check-off ----------------------------------------------------------------------------
  const taskRow = (t) => {
    const kind = CC.byKey(CC.TASK_KINDS, t.kind) || CC.TASK_KINDS[5];
    return h('div', { class: ['row-item', t.done && 'is-done'], dataset: { id: t.id, coll: 'tasks' } },
      h('input', { type: 'checkbox', class: 'check', checked: t.done, 'aria-label': `Complete ${t.title}`, onClick: (e) => e.stopPropagation(), onChange: (e) => { A.updateTask(t.id, { done: e.target.checked }); if (e.target.checked) toast('Nice! Task done ✓', { tone: 'success', action: { label: 'Undo', run: () => A.updateTask(t.id, { done: false }) } }); } }),
      h('button', { class: 'row-main', onClick: () => CC.drawer.open('tasks', t.id) },
        h('span', { class: 'row-icon' }, kind.icon), h('span', { class: 'row-title' }, t.title),
        t.dueTime ? h('span', { class: 'row-meta' }, D.fmtTime(t.dueTime)) : null),
      urgencyBadge(t.dueDate, t.done));
  };

  // ---- Schema-driven form ---------------------------------------------------------------------------------
  // schema: [{key, label, type, options, required, half, hint}]
  const form = (schema, values = {}) => {
    const controls = {};
    const el = h('div', { class: 'form-grid' });
    schema.forEach((f) => {
      let c;
      const v = values[f.key];
      if (f.type === 'textarea') c = h('textarea', { class: 'input', rows: 3, value: v || '' });
      else if (f.type === 'select') c = select(f.options, v ?? f.options[0].key);
      else if (f.type === 'chips') { c = chipToggle(f.options, v || [], () => {}); }
      else if (f.type === 'tags') c = h('input', { class: 'input', value: (v || []).join(', '), placeholder: 'comma, separated' });
      else c = h('input', { class: 'input', type: f.type || 'text', value: v || '', placeholder: f.placeholder || '' });
      controls[f.key] = { f, c };
      el.appendChild(h('div', { class: ['form-cell', f.half && 'half'] }, field(f.label + (f.required ? ' *' : ''), c, f.hint)));
    });
    const values_ = () => {
      const out = {};
      Object.entries(controls).forEach(([k, { f, c }]) => {
        if (f.type === 'chips') out[k] = c.getValue();
        else if (f.type === 'tags') out[k] = c.value.split(',').map((s) => s.trim()).filter(Boolean);
        else out[k] = c.value === '' ? null : c.value;
      });
      return out;
    };
    const validate = () => {
      const missing = schema.filter((f) => f.required && !controls[f.key].c.value.trim());
      missing.forEach((f) => controls[f.key].c.classList.add('invalid'));
      if (missing.length) controls[missing[0].key].c.focus();
      return !missing.length;
    };
    return { el, values: values_, validate };
  };

  const formModal = ({ title, schema, values, submitLabel = 'Create', onSubmit, wide = true }) => {
    const f = form(schema, values);
    modal({
      title, wide, body: f.el,
      actions: [
        { label: 'Cancel', run: (c) => c() },
        { label: submitLabel, primary: true, run: (c) => { if (!f.validate()) return; onSubmit(f.values()); c(); } },
      ],
    });
  };

  const opts = {
    importance: CC.IMPORTANCE.map((i) => ({ key: i.key, label: i.label })),
    platforms: CC.PLATFORMS.map((p) => ({ key: p.key, label: p.label, icon: p.icon })),
    types: () => CC.PROJECT_TYPES.filter((t) => CC.settings().enabledTypes.includes(t.key)).map((t) => ({ key: t.key, label: `${t.icon} ${t.label}` })),
    stages: CC.STAGES.filter((s) => s.key !== 'complete').map((s) => ({ key: s.key, label: s.label })),
    genres: CC.GENRES.map((g) => ({ key: g, label: g })),
    gamePlatforms: CC.GAME_PLATFORMS.map((g) => ({ key: g, label: g })),
  };

  // ---- Quick Add flows (§2) -------------------------------------------------------------------------------
  const openCreated = (coll, rec, label) => toast(`${label} created`, { tone: 'success', action: { label: 'Open', run: () => CC.drawer.open(coll, rec.id) } });

  const newProject = (preset = {}) => {
    const type = preset.type || 'video';
    formModal({
      title: `New ${CC.typeInfo(type).label}`,
      values: { type, status: type === 'stream' ? 'planning' : 'idea', importance: 'medium', platforms: type === 'stream' ? ['twitch'] : CC.settings().defaultPlatforms, ...preset },
      schema: [
        { key: 'title', label: 'Title', required: true, placeholder: type === 'stream' ? 'e.g. Spooky Saturday Stream' : 'e.g. I played the scariest indie game' },
        { key: 'type', label: 'Type', type: 'select', options: opts.types(), half: true },
        { key: 'gameId', label: 'Game', type: 'select', options: gameOptions(), half: true },
        { key: 'status', label: 'Stage', type: 'select', options: opts.stages, half: true },
        { key: 'importance', label: 'Importance', type: 'select', options: opts.importance, half: true },
        { key: 'scheduledDate', label: type === 'stream' ? 'Stream date' : 'Scheduled date', type: 'date', half: true },
        { key: 'scheduledTime', label: 'Time', type: 'time', half: true },
        { key: 'deadline', label: 'Hard deadline', type: 'date', half: true },
        { key: 'targetDate', label: 'Target date', type: 'date', half: true },
        { key: 'platforms', label: 'Platforms', type: 'chips', options: opts.platforms },
        { key: 'description', label: 'Description', type: 'textarea' },
      ],
      onSubmit: (v) => {
        if (v.scheduledDate && v.type === 'stream' && CC.stageOrder(v.status) < CC.stageOrder('scheduled')) v.status = 'scheduled';
        const p = A.createProject(v);
        openCreated('projects', p, CC.typeInfo(p.type).label);
      },
    });
  };

  const newIdea = (preset = {}) => formModal({
    title: '💡 New Idea', values: { type: 'video', importance: 'medium', ...preset },
    schema: [
      { key: 'title', label: 'Idea', required: true, placeholder: 'Dump it here — refine later' },
      { key: 'type', label: 'Type', type: 'select', options: CC.IDEA_TYPES.map((t) => ({ key: t.key, label: `${t.icon} ${t.label}` })), half: true },
      { key: 'gameId', label: 'Game', type: 'select', options: gameOptions(), half: true },
      { key: 'targetDate', label: 'Target date', type: 'date', half: true },
      { key: 'deadline', label: 'Deadline', type: 'date', half: true },
      { key: 'importance', label: 'Importance', type: 'select', options: opts.importance, half: true },
      { key: 'tags', label: 'Tags', type: 'tags', half: true },
      { key: 'description', label: 'Description', type: 'textarea' },
    ],
    submitLabel: 'Save idea',
    onSubmit: (v) => openCreated('ideas', A.createIdea(v), 'Idea'),
  });

  const newGame = (preset = {}) => formModal({
    title: '🎮 New Game', values: { gameplayStatus: 'want', interest: 'maybe', platforms: ['PC'], priority: 'medium', ...preset },
    schema: [
      { key: 'title', label: 'Game title', required: true },
      { key: 'gameplayStatus', label: 'Gameplay status', type: 'select', options: CC.GAMEPLAY_STATUS, half: true },
      { key: 'interest', label: 'Interest', type: 'select', options: CC.INTEREST, half: true },
      { key: 'priority', label: 'Priority', type: 'select', options: opts.importance, half: true },
      { key: 'releaseDate', label: 'Release date', type: 'date', half: true },
      { key: 'estimatedLength', label: 'Estimated length', placeholder: 'e.g. 5 hours', half: true },
      { key: 'cover', label: 'Cover image URL', placeholder: 'https://…', half: true },
      { key: 'genres', label: 'Genres', type: 'chips', options: opts.genres },
      { key: 'platforms', label: 'Platforms', type: 'chips', options: opts.gamePlatforms },
      { key: 'notes', label: 'Notes', type: 'textarea' },
    ],
    onSubmit: (v) => {
      const board = { want: 'want', planned: 'soon', playing: 'playing', finished: 'complete', dropped: 'complete' }[v.gameplayStatus];
      openCreated('games', A.createGame({ ...v, board: v.gameplayStatus === 'finished' ? 'in_progress' : board }), 'Game');
    },
  });

  const releaseSchema = [
    { key: 'title', label: 'Game title', required: true },
    { key: 'releaseDate', label: 'Release date', type: 'date', required: true, half: true },
    { key: 'releaseTime', label: 'Release time (if known)', type: 'time', half: true },
    { key: 'kind', label: 'Release type', type: 'select', options: CC.RELEASE_KINDS, half: true },
    { key: 'interest', label: 'Interest', type: 'select', options: CC.INTEREST, half: true },
    { key: 'platform', label: 'Platform', half: true, placeholder: 'PC' },
    { key: 'store', label: 'Store', half: true, placeholder: 'Steam' },
    { key: 'developer', label: 'Developer', half: true },
    { key: 'publisher', label: 'Publisher', half: true },
    { key: 'url', label: 'URL', type: 'url', half: true },
    { key: 'cover', label: 'Cover image URL', half: true },
    { key: 'genres', label: 'Genre tags', type: 'chips', options: opts.genres },
    { key: 'contentPotential', label: 'Content potential', placeholder: 'e.g. Launch stream + reaction Short' },
    { key: 'notes', label: 'Notes', type: 'textarea' },
  ];
  const newRelease = (preset = {}) => formModal({
    title: '🚀 New Game Release', values: { releaseDate: D.addDays(D.today(), 14), kind: 'full', interest: 'maybe', platform: 'PC', store: 'Steam', ...preset },
    schema: releaseSchema,
    onSubmit: (v) => openCreated('releases', A.createRelease(v), 'Release'),
  });

  const newTask = (preset = {}) => {
    const kind = preset.kind || 'general';
    const info = CC.byKey(CC.TASK_KINDS, kind);
    const projOpts = [{ key: '', label: '— No project —' }, ...L.activeProjects().sort((a, b) => a.title.localeCompare(b.title)).map((p) => ({ key: p.id, label: p.title }))];
    formModal({
      title: `${info.icon} New ${kind === 'recording' ? 'Recording Session' : kind === 'editing' ? 'Editing Task' : kind === 'deadline' ? 'Deadline' : 'Task'}`,
      values: { kind, dueDate: D.today(), importance: kind === 'deadline' ? 'high' : 'medium', ...preset },
      schema: [
        { key: 'title', label: 'Title', required: true },
        { key: 'kind', label: 'Kind', type: 'select', options: CC.TASK_KINDS.map((k) => ({ key: k.key, label: `${k.icon} ${k.label}` })), half: true },
        { key: 'importance', label: 'Importance', type: 'select', options: opts.importance, half: true },
        { key: 'dueDate', label: kind === 'deadline' ? 'Deadline' : 'Date', type: 'date', required: true, half: true },
        { key: 'dueTime', label: 'Time', type: 'time', half: true },
        { key: 'gameId', label: 'Game', type: 'select', options: gameOptions(), half: true },
        { key: 'projectId', label: 'Project', type: 'select', options: projOpts, half: true },
        { key: 'notes', label: 'Notes', type: 'textarea' },
      ],
      onSubmit: (v) => openCreated('tasks', A.createTask(v), info.label),
    });
  };

  const newEvent = (preset = {}) => formModal({
    title: '📌 New Calendar Event', values: { kind: 'personal', date: D.today(), ...preset }, wide: false,
    schema: [
      { key: 'title', label: 'Title', required: true },
      { key: 'kind', label: 'Kind', type: 'select', options: CC.EVENT_KINDS.map((k) => ({ key: k.key, label: `${k.icon} ${k.label}` })) },
      { key: 'date', label: 'Date', type: 'date', required: true, half: true },
      { key: 'time', label: 'Time', type: 'time', half: true },
      { key: 'notes', label: 'Notes', type: 'textarea' },
    ],
    onSubmit: (v) => openCreated('events', A.createEvent(v), 'Event'),
  });

  // Work shift (day job). Pre-fills the times of the most recent shift, since shifts tend to repeat.
  const newWorkShift = (preset = {}) => {
    const last = st.all('events').filter((e) => e.kind === 'work').sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
    const values = { title: last?.title || 'Work', date: D.today(), time: last?.time || null, endTime: last?.endTime || null, breakMins: last?.breakMins || null, ...preset };
    formModal({
      title: '💼 Log a Work Shift', values, wide: false, submitLabel: 'Save shift',
      schema: [
        { key: 'title', label: 'Job / title', required: true, placeholder: 'e.g. Work, Target, Café' },
        { key: 'date', label: 'Date', type: 'date', required: true },
        { key: 'time', label: 'Start', type: 'time', half: true },
        { key: 'endTime', label: 'End', type: 'time', half: true },
        { key: 'breakMins', label: 'Unpaid break (minutes)', type: 'number', half: true, placeholder: '0' },
        { key: 'hours', label: 'Or just the hours', type: 'number', half: true, placeholder: 'e.g. 6.5', hint: 'If you don’t remember the times' },
        { key: 'notes', label: 'Notes', type: 'textarea' },
      ],
      onSubmit: (v) => {
        const e = A.createEvent({ ...v, kind: 'work' });
        const hrs = CC.logic.shiftHours(e);
        toast(`Shift saved${hrs != null ? ` · ${CC.logic.fmtHours(hrs)}` : ''}`, { tone: 'success', action: { label: 'Open', run: () => CC.drawer.open('events', e.id) } });
      },
    });
  };

  // Release → schedule stream / recording (Scenario D)
  const scheduleFromRelease = (r, type = 'stream') => {
    const defaultDate = r.releaseDate >= D.today() ? r.releaseDate : D.addDays(D.today(), 1);
    formModal({
      title: type === 'stream' ? `🔴 Schedule stream: ${r.title}` : `🎙️ Schedule recording: ${r.title}`, wide: false, submitLabel: 'Schedule',
      values: { date: defaultDate, time: type === 'stream' ? '19:00' : null },
      schema: [
        { key: 'date', label: 'Date', type: 'date', required: true, half: true },
        { key: 'time', label: 'Time', type: 'time', half: true },
      ],
      onSubmit: (v) => {
        const p = A.scheduleFromRelease(r.id, { type: type === 'stream' ? 'stream' : 'video', date: v.date, time: v.time });
        if (type !== 'stream') A.createTask({ title: `Record ${r.title}`, kind: 'recording', dueDate: v.date, dueTime: v.time, gameId: p.gameId, projectId: p.id, importance: p.importance });
        toast(`${type === 'stream' ? 'Stream' : 'Recording'} scheduled for ${D.fmt(v.date, { weekday: true })}`, { tone: 'success', action: { label: 'Open', run: () => CC.drawer.open('projects', p.id) } });
      },
    });
  };

  const QUICK_ADD = [
    { label: 'New Idea', icon: '💡', run: () => newIdea() },
    { label: 'New Game', icon: '🎮', run: () => newGame() },
    { label: 'New Game Release', icon: '🚀', run: () => newRelease() },
    '-',
    { label: 'New Stream', icon: '🔴', run: () => newProject({ type: 'stream' }) },
    { label: 'New Video', icon: '🎬', run: () => newProject({ type: 'video' }) },
    { label: 'New Short', icon: '⚡', run: () => newProject({ type: 'short', platforms: ['youtube', 'tiktok', 'instagram'] }) },
    { label: 'New Post', icon: '💬', run: () => newProject({ type: 'post', platforms: ['x', 'bluesky'] }) },
    { label: 'New Project', icon: '📦', run: () => newProject({ type: 'other' }) },
    '-',
    { label: 'New Recording Session', icon: '🎙️', run: () => newTask({ kind: 'recording' }) },
    { label: 'New Editing Task', icon: '🎞️', run: () => newTask({ kind: 'editing' }) },
    { label: 'New Deadline', icon: '⏰', run: () => newTask({ kind: 'deadline' }) },
    { label: 'New Calendar Event', icon: '📌', run: () => newEvent() },
    { label: 'Log Work Shift', icon: '💼', run: () => newWorkShift() },
  ];

  // ---- Project thumbnail pictures --------------------------------------------------------------------------
  const isImageFile = (f) => !!f && (f.type.startsWith('image/') || /\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i.test(f.name || ''));
  const pickImageFile = () => new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
    input.addEventListener('change', () => { resolve(input.files[0] || null); input.remove(); });
    document.body.appendChild(input);
    input.click();
  });
  // Shrinks the image (thumbnails only need ~960px) and attaches it to the project.
  const attachThumb = async (projectId, file) => {
    if (!file) return;
    if (!isImageFile(file)) return toast('That isn\'t an image file', { tone: 'error' });
    try {
      const img = await CC.progress.compressImage(file, { max: 960 });
      const p = A.setProjectThumb(projectId, img);
      if (p) toast(`🖼️ Thumbnail added to “${p.title}”`, { tone: 'success' });
    } catch (err) { toast(err.message || 'The image could not be added', { tone: 'error' }); }
  };
  const chooseThumb = async (projectId) => attachThumb(projectId, await pickImageFile());
  const removeThumb = (p) => {
    const img = { dataUrl: p.thumbImage, width: p.thumbW, height: p.thumbH };
    const status = p.thumbnailStatus;
    A.setProjectThumb(p.id, null);
    toast('Thumbnail image removed', { action: { label: 'Undo', run: () => { A.setProjectThumb(p.id, img); A.updateProject(p.id, { thumbnailStatus: status }); } } });
  };
  // blob: URL for a project's picture (cached; see CC.progress.imageUrl).
  const thumbUrl = (p) => (p && p.thumbImage ? CC.progress.imageUrl({ id: 'thumb:' + p.id, image: p.thumbImage }) : '');
  // Lets an image file dragged from the desktop be dropped onto `el` to attach it to the project.
  const thumbDropTarget = (el, projectId) => {
    const hasFiles = (e) => [...((e.dataTransfer && e.dataTransfer.types) || [])].includes('Files');
    el.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.stopPropagation(); el.classList.add('thumb-over'); } });
    el.addEventListener('dragleave', () => el.classList.remove('thumb-over'));
    el.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); e.stopPropagation();
      el.classList.remove('thumb-over');
      attachThumb(projectId, e.dataTransfer.files[0]);
    });
    return el;
  };

  CC.components = {
    pickImageFile, attachThumb, chooseThumb, removeThumb, thumbUrl, thumbDropTarget,
    projectCard, projectMenu, projectMenuItems, taskRow, form, formModal, scheduleProject, changeDeadline, createShortFlow,
    archiveProject, newProject, newIdea, newGame, newRelease, newTask, newEvent, newWorkShift, scheduleFromRelease, releaseSchema, QUICK_ADD, opts,
  };
})();

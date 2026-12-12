// Detail drawer (§18). One drawer renders any entity; every field autosaves on change.
CC.drawer = (() => {
  const { h, clear, badge, typeBadge, urgencyBadge, stageBadge, select, chipToggle, toast, confirm, menu, gameOptions, shortStatusBadge } = CC.ui;
  const D = CC.dates;
  const A = CC.actions;
  const L = CC.logic;
  const st = CC.store;
  const C = () => CC.components;

  let current = null; // { coll, id }
  let root, panel, body;

  const mount = () => {
    root = document.getElementById('drawer');
    panel = h('aside', { class: 'drawer-panel', role: 'dialog', 'aria-label': 'Details' });
    body = h('div', { class: 'drawer-body' });
    panel.appendChild(body);
    root.appendChild(h('div', { class: 'drawer-scrim', onClick: close }));
    root.appendChild(panel);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && current && !document.querySelector('.modal-overlay') && !document.querySelector('.menu')) close();
    });
  };

  const open = (coll, id) => {
    if (!st.get(coll, id)) return toast('That item no longer exists.', { tone: 'error' });
    const changed = !current || current.id !== id;
    current = { coll, id };
    root.classList.add('open');
    render();
    if (changed) body.scrollTop = 0;
  };
  const close = () => { current = null; root.classList.remove('open'); };
  const closeIf = (coll, id) => { if (current && current.id === id) close(); };

  // ---- Field binding helpers ------------------------------------------------------------------------------
  const fkey = (k) => `${current.coll}:${current.id}:${k}`;
  const save = (patch) => A.update(current.coll, current.id, patch);
  const text = (rec, key, attrs = {}) => h('input', { class: 'input', value: rec[key] || '', dataset: { fkey: fkey(key) }, onChange: (e) => save({ [key]: e.target.value.trim() || (attrs.required ? rec[key] : '') }), ...attrs });
  const area = (rec, key, attrs = {}) => h('textarea', { class: 'input', rows: 3, value: rec[key] || '', dataset: { fkey: fkey(key) }, onChange: (e) => save({ [key]: e.target.value }), ...attrs });
  const dateIn = (rec, key, type = 'date') => h('input', { class: 'input', type, value: rec[key] || '', dataset: { fkey: fkey(key) }, onChange: (e) => save({ [key]: e.target.value || null }) });
  const sel = (rec, key, options) => select(options, rec[key] ?? '', { dataset: { fkey: fkey(key) }, onChange: (e) => save({ [key]: e.target.value || null }) });
  const chips = (rec, key, options) => chipToggle(options, rec[key] || [], (v) => save({ [key]: v }));
  const tagsIn = (rec, key) => h('input', { class: 'input', value: (rec[key] || []).join(', '), placeholder: 'comma, separated', dataset: { fkey: fkey(key) }, onChange: (e) => save({ [key]: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }) });
  const check = (rec, key, label) => h('label', { class: 'check-label' }, h('input', { type: 'checkbox', class: 'check', checked: !!rec[key], onChange: (e) => save({ [key]: e.target.checked }) }), label);
  const fld = (label, control, extra) => h('div', { class: 'dfield' }, h('span', { class: 'field-label' }, label), control, extra || null);
  const section = (title, ...children) => h('section', { class: 'dsection' }, h('h3', null, title), ...children);
  const link = (coll, id, label, icon = '') => h('button', { class: 'link-btn', onClick: () => open(coll, id) }, icon ? icon + ' ' : '', label);

  const head = (rec, icon, titleKey = 'title', extra = []) => h('div', { class: 'drawer-head' },
    h('div', { class: 'drawer-head-row' }, ...extra,
      h('div', { class: 'spacer' }),
      h('button', { class: 'icon-btn', 'aria-label': 'Close details', onClick: close }, '✕')),
    h('div', { class: 'drawer-title-row' }, icon ? h('span', { class: 'drawer-icon' }, icon) : null,
      h('input', { class: 'drawer-title', value: rec[titleKey] || '', 'aria-label': 'Title', dataset: { fkey: fkey(titleKey) }, onChange: (e) => e.target.value.trim() && save({ [titleKey]: e.target.value.trim() }) })));

  const activity = (id) => {
    const items = A.historyFor(id);
    return section('Activity', items.length ? h('ul', { class: 'activity' }, items.slice(0, 30).map((a) => h('li', null, h('span', { class: 'act-date' }, D.fmtIso(a.at)), ' — ', a.message))) : h('p', { class: 'muted-text' }, 'No activity yet.'));
  };

  // ---- Project ----------------------------------------------------------------------------------------------
  const stageTrack = (p) => {
    const stages = p.type === 'stream' ? ['idea', 'planning', 'ready_to_record', 'scheduled', 'published', 'complete'] : CC.STAGES.map((s) => s.key);
    const cur = CC.stageOrder(p.status);
    return h('div', { class: 'stage-track', role: 'group', 'aria-label': 'Pipeline stage' }, stages.map((k) => {
      const o = CC.stageOrder(k);
      return h('button', {
        class: ['stage-step', o < cur && 'past', o === cur && 'current'], title: `Move to ${CC.stageLabel(k, p.type)} (stages can be skipped)`,
        onClick: () => { if (k !== p.status) A.setStage(p.id, k); },
      }, CC.stageLabel(k, p.type));
    }));
  };

  const checklist = (p) => {
    const list = p.checklist || [];
    const setList = (next) => A.updateProject(p.id, { checklist: next });
    const doneCount = list.filter((c) => c.done).length;
    const addIn = h('input', { class: 'input', placeholder: 'Add checklist item…', onKeydown: (e) => { if (e.key === 'Enter' && e.target.value.trim()) { setList([...list, { id: st.uid('chk'), text: e.target.value.trim(), done: false }]); e.target.value = ''; } } });
    const tplKey = CC.checklistKeyForType(p.type);
    return section(`Checklist ${list.length ? `(${doneCount}/${list.length})` : ''}`,
      list.length ? h('div', { class: 'progress' }, h('div', { class: 'progress-bar', style: { width: `${(doneCount / list.length) * 100}%` } })) : null,
      h('ul', { class: 'checklist' }, list.map((c) => h('li', { class: c.done && 'is-done' },
        h('input', { type: 'checkbox', class: 'check', checked: c.done, 'aria-label': c.text, onChange: (e) => setList(list.map((x) => (x.id === c.id ? { ...x, done: e.target.checked } : x))) }),
        h('input', { class: 'input-inline', value: c.text, dataset: { fkey: fkey('chk-' + c.id) }, onChange: (e) => setList(list.map((x) => (x.id === c.id ? { ...x, text: e.target.value } : x))) }),
        h('button', { class: 'icon-btn sm', 'aria-label': 'Remove item', onClick: () => setList(list.filter((x) => x.id !== c.id)) }, '✕')))),
      addIn,
      !list.length && tplKey ? h('button', { class: 'btn btn-ghost btn-sm', onClick: () => setList(A.checklistFor(p.type)) }, `Use ${tplKey} template`) : null);
  };

  const linksSection = (rec) => {
    const links = rec.links || [];
    const setLinks = (next) => save({ links: next });
    const lab = h('input', { class: 'input', placeholder: 'Label' });
    const url = h('input', { class: 'input', placeholder: 'https://…' });
    return section('Links',
      links.length ? h('ul', { class: 'links' }, links.map((l, i) => h('li', null,
        h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, '🔗 ', l.label || l.url),
        h('button', { class: 'icon-btn sm', 'aria-label': 'Remove link', onClick: () => setLinks(links.filter((_, j) => j !== i)) }, '✕')))) : null,
      h('div', { class: 'row' }, lab, url, h('button', { class: 'btn btn-ghost btn-sm', onClick: () => { if (!url.value.trim()) return url.focus(); setLinks([...links, { label: lab.value.trim(), url: url.value.trim() }]); } }, 'Add')));
  };

  const shortSection = (p) => {
    if (!(p.type === 'stream' || L.family(p) === 'long')) return null;
    const s = L.shortStatusFor(p);
    return section('Short-form',
      h('div', { class: 'slot-grid' }, CC.SHORT_SLOTS.map((slot) => h('div', { class: 'slot' }, h('span', null, slot.icon, ' ', slot.label), shortStatusBadge(s.slots[slot.key])))),
      s.children.length ? h('div', { class: 'stack-sm' }, s.children.map((c) => h('div', { class: 'related-row' }, link('projects', c.id, c.title, CC.typeInfo(c.type).icon), stageBadge(c)))) : null,
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn btn-primary btn-sm', onClick: () => C().createShortFlow(p, 'short') }, '⚡ Create Short'),
        h('button', { class: 'btn btn-ghost btn-sm', onClick: () => C().createShortFlow(p, 'tiktok') }, '🎵 TikTok'),
        h('button', { class: 'btn btn-ghost btn-sm', onClick: () => C().createShortFlow(p, 'reel') }, '📸 Reel'),
        h('button', { class: 'btn btn-ghost btn-sm', onClick: () => C().createShortFlow(p, 'clip') }, '✂️ Clip'),
        !s.children.length ? check(p, 'shortSkipped', 'Skip short-form for this') : null));
  };

  // Thumbnail picture box: shows the picture, or a drop/click area to add one. Ctrl+V pastes while open.
  const thumbBox = (p) => {
    const box = p.thumbImage
      ? h('div', { class: 'thumb-box has-pic' },
        h('img', { src: C().thumbUrl(p), alt: `Thumbnail for ${p.title}` }),
        h('div', { class: 'thumb-box-actions' },
          h('button', { class: 'btn btn-ghost btn-sm', onClick: () => C().chooseThumb(p.id) }, 'Replace'),
          h('button', { class: 'btn btn-ghost btn-sm', onClick: () => C().removeThumb(p) }, 'Remove')))
      : h('button', { class: 'thumb-box', onClick: () => C().chooseThumb(p.id) },
        h('span', { class: 'thumb-box-icon' }, '🖼️'), h('b', null, 'Add thumbnail picture'),
        h('span', { class: 'muted-text sm' }, 'Click, drop an image here, or paste with Ctrl+V'));
    return C().thumbDropTarget(box, p.id);
  };
  document.addEventListener('paste', (e) => {
    if (!current || current.coll !== 'projects' || document.querySelector('.modal-overlay')) return;
    const item = [...((e.clipboardData && e.clipboardData.items) || [])].find((x) => x.kind === 'file' && x.type.startsWith('image/'));
    if (item) { e.preventDefault(); C().attachThumb(current.id, item.getAsFile()); }
  });

  const renderProject = (p) => {
    const game = st.get('games', p.gameId);
    const parent = st.get('projects', p.parentId);
    const children = st.all('projects').filter((c) => c.parentId === p.id && !(L.isShortForm(c)));
    const tasks = st.all('tasks').filter((t) => t.projectId === p.id);
    const due = L.projectDue(p);
    const done = L.isProjectDone(p);
    const isStream = p.type === 'stream';
    const recStatus = isStream ? (CC.atLeast(p, 'published') ? 'Streamed ✓' : 'Not streamed yet') : CC.atLeast(p, 'recorded') ? 'Recorded ✓' : 'Not recorded';
    const editStatus = isStream ? '—' : CC.atLeast(p, 'edited') ? 'Edited ✓' : p.status === 'editing' ? 'Editing…' : 'Not started';
    return [
      head(p, CC.typeInfo(p.type).icon, 'title', [typeBadge(p.type), stageBadge(p), urgencyBadge(due, done), p.archived ? badge(p.cancelled ? 'CANCELLED' : 'ARCHIVED', 'muted') : null,
        h('button', { class: 'icon-btn', 'aria-label': 'More actions', onClick: (e) => C().projectMenu(e, p) }, '⋯')]),
      stageTrack(p),
      h('div', { class: 'status-strip' },
        h('div', null, h('span', { class: 'field-label' }, isStream ? 'Stream' : 'Recording'), h('strong', null, recStatus)),
        h('div', null, h('span', { class: 'field-label' }, 'Editing'), h('strong', null, editStatus)),
        h('div', null, h('span', { class: 'field-label' }, 'Thumbnail'), h('strong', null, (CC.byKey(CC.THUMBNAIL_STATUS, p.thumbnailStatus) || {}).label)),
        h('div', null, h('span', { class: 'field-label' }, 'Short-form'), h('strong', null, (isStream || L.family(p) === 'long') ? CC.byKey(CC.SHORT_STATUS, L.shortStatusFor(p).overall).label : '—'))),
      thumbBox(p),
      h('div', { class: 'dgrid' },
        fld('Game', h('div', { class: 'row' }, sel(p, 'gameId', gameOptions()), game ? h('button', { class: 'icon-btn', title: 'Open game', onClick: () => open('games', game.id) }, '↗') : null)),
        fld('Type', sel(p, 'type', CC.PROJECT_TYPES.map((t) => ({ key: t.key, label: `${t.icon} ${t.label}` })))),
        fld('Importance', sel(p, 'importance', CC.IMPORTANCE)),
        fld('Thumbnail', sel(p, 'thumbnailStatus', CC.THUMBNAIL_STATUS)),
        fld(isStream ? 'Stream date' : 'Scheduled date', dateIn(p, 'scheduledDate')),
        fld('Time', dateIn(p, 'scheduledTime', 'time')),
        fld('Start date', dateIn(p, 'startDate')),
        fld('Target date', dateIn(p, 'targetDate')),
        fld('Hard deadline', dateIn(p, 'deadline'), urgencyBadge(p.deadline, done)),
        fld('Final title?', check(p, 'titleFinal', 'Title finalized')),
        fld('Created', h('span', { class: 'ro' }, D.fmtIso(p.createdAt))),
        fld('Last updated', h('span', { class: 'ro' }, `${D.fmtIso(p.updatedAt)} (${D.agoLabel(D.daysSince(p.updatedAt))})`))),
      fld('Platforms', chips(p, 'platforms', CC.PLATFORMS.map((x) => ({ key: x.key, label: x.label, icon: x.icon })))),
      p.urgencyOverride ? h('div', { class: 'note-bar' }, `📌 Manually pinned as ${p.urgencyOverride === 'urgent' ? 'Urgent' : 'Not urgent'} in the priority matrix. `, h('button', { class: 'link-btn', onClick: () => save({ urgencyOverride: null }) }, 'Use automatic urgency')) : null,
      section('Description', area(p, 'description', { placeholder: 'What is this content about?' })),
      shortSection(p),
      checklist(p),
      section('Notes', area(p, 'notes', { rows: 4, placeholder: 'Clip timestamps, ideas, reminders…' })),
      section('Assets', area(p, 'assets', { rows: 2, placeholder: 'Footage location, project files, drive folders…' })),
      linksSection(p),
      section('Tags', tagsIn(p, 'tags')),
      section('Related content',
        game ? h('div', { class: 'related-row' }, link('games', game.id, game.title, '🎮'), badge('GAME', 'plain')) : null,
        parent ? h('div', { class: 'related-row' }, link('projects', parent.id, parent.title, CC.typeInfo(parent.type).icon), badge('PARENT', 'plain')) : null,
        children.map((c) => h('div', { class: 'related-row' }, link('projects', c.id, c.title, CC.typeInfo(c.type).icon), stageBadge(c))),
        tasks.map((t) => h('div', { class: 'related-row' }, link('tasks', t.id, t.title, t.done ? '☑️' : '⬜'), urgencyBadge(t.dueDate, t.done))),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn btn-ghost btn-sm', onClick: () => C().newTask({ projectId: p.id, gameId: p.gameId, title: '' }) }, '+ Task'),
          L.family(p) === 'long' && !children.some((c) => c.type === 'post') ? h('button', { class: 'btn btn-ghost btn-sm', onClick: () => C().createShortFlow(p, 'post') }, '📣 Promo post') : null),
        !game && !parent && !children.length && !tasks.length ? h('p', { class: 'muted-text' }, 'Link a game above to connect this project.') : null),
      activity(p.id),
      h('div', { class: 'drawer-foot' },
        p.archived ? h('button', { class: 'btn btn-ghost', onClick: () => A.restore('projects', p.id) }, '♻️ Restore') : h('button', { class: 'btn btn-ghost', onClick: () => C().archiveProject(p) }, '🗄️ Archive'),
        h('button', { class: 'btn btn-ghost', onClick: async () => { if (await confirm(`Delete “${p.title}” forever?`, { okLabel: 'Delete' })) { A.deleteRecord('projects', p.id); close(); } } }, '🗑️ Delete')),
    ];
  };

  // ---- Game -------------------------------------------------------------------------------------------------
  const renderGame = (g) => {
    const flags = L.gameFlags(g);
    const projects = L.gameProjects(g.id);
    const releases = st.all('releases').filter((r) => r.gameId === g.id);
    const missing = L.gameMissingSteps(g);
    const tasks = st.all('tasks').filter((t) => t.gameId === g.id && !t.done);
    return [
      head(g, '🎮', 'title', [badge(CC.byKey(CC.GAMEPLAY_STATUS, g.gameplayStatus).label, 'stage'), missing.length ? badge('UNFINISHED', 'orange', { title: 'Missing: ' + missing.join(', ') }) : null, g.archived ? badge('ARCHIVED', 'muted') : null]),
      g.cover ? h('img', { class: 'drawer-cover', src: g.cover, alt: '', onError: (e) => e.target.remove() }) : null,
      missing.length ? h('div', { class: 'note-bar warn' }, '⚠️ Still missing: ', missing.join(' · ')) : null,
      h('div', { class: 'dgrid' },
        fld('Gameplay status', sel(g, 'gameplayStatus', CC.GAMEPLAY_STATUS)),
        fld('Board column', sel(g, 'board', CC.GAME_BOARD_COLUMNS)),
        fld('Interest', sel(g, 'interest', CC.INTEREST)),
        fld('Priority', sel(g, 'priority', CC.IMPORTANCE)),
        fld('Release date', dateIn(g, 'releaseDate')),
        fld('Estimated length', text(g, 'estimatedLength')),
        fld('Added', h('span', { class: 'ro' }, D.fmtIso(g.createdAt))),
        fld('Last activity', h('span', { class: 'ro' }, D.agoLabel(D.daysSince(L.gameLastActivity(g)))))),
      fld('Genres', chips(g, 'genres', CC.GENRES.map((x) => ({ key: x, label: x })))),
      fld('Platforms', chips(g, 'platforms', CC.GAME_PLATFORMS.map((x) => ({ key: x, label: x })))),
      fld('Cover image URL', text(g, 'cover', { placeholder: 'https://…' })),
      g.monthPlans && Object.keys(g.monthPlans).length ? fld('Game lists', h('div', { class: 'chip-row' }, Object.keys(g.monthPlans).sort().reverse().map((m) => {
        const info = CC.byKey(CC.MONTH_LIST_STATUS, g.monthPlans[m].status) || CC.MONTH_LIST_STATUS[0];
        return h('button', { class: 'chip', style: { '--pill': info.color }, onClick: () => { CC.viewkit.viewState('gamelist', {}).month = m; close(); CC.app.go('gamelist'); } }, h('span', { class: 'pill-dot' }), ` ${A.monthLabel(m)}: ${info.label}`);
      }))) : null,
      section('Content tracking',
        h('p', { class: 'muted-text sm' }, 'Items marked “auto” come from linked projects. Tick the others manually (e.g. if you streamed before using this app).'),
        h('div', { class: 'flag-grid' }, CC.GAME_FLAGS.map((f) => {
          const v = flags[f.key];
          return h('label', { class: ['flag', v.value && 'on', v.auto && 'auto'] },
            h('input', { type: 'checkbox', class: 'check', checked: v.value, disabled: v.auto, onChange: (e) => A.setGameFlag(g.id, f.key, e.target.checked) }),
            f.label, v.auto ? h('span', { class: 'auto-tag' }, 'auto') : null);
        })),
        check(g, 'shortSkipped', 'Intentionally skip short-form for this game')),
      section(`Content (${projects.length})`,
        projects.length ? h('div', { class: 'stack-sm' }, projects.map((p) => h('div', { class: 'related-row' }, link('projects', p.id, p.title, CC.typeInfo(p.type).icon), stageBadge(p), urgencyBadge(L.projectDue(p), L.isProjectDone(p))))) : h('p', { class: 'muted-text' }, 'No content projects for this game yet.'),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn btn-primary btn-sm', onClick: () => C().newProject({ type: 'stream', gameId: g.id, title: `${g.title} Stream` }) }, '🔴 Schedule Stream'),
          h('button', { class: 'btn btn-ghost btn-sm', onClick: () => { const p = A.createVideoForGame(g.id); open('projects', p.id); } }, '🎬 Create Video'),
          h('button', { class: 'btn btn-ghost btn-sm', onClick: () => { const p = A.createShortForGame(g.id); toast('Short created', { action: { label: 'Open', run: () => open('projects', p.id) } }); } }, '⚡ Create Short'),
          h('button', { class: 'btn btn-ghost btn-sm', onClick: () => C().newTask({ kind: 'recording', gameId: g.id, title: `Record ${g.title}` }) }, '🎙️ Recording session'))),
      tasks.length ? section('Open tasks', tasks.map((t) => C().taskRow(t))) : null,
      releases.length ? section('Releases', releases.map((r) => h('div', { class: 'related-row' }, link('releases', r.id, `${r.title} — ${(CC.byKey(CC.RELEASE_KINDS, r.kind) || {}).label}`, '🚀'), badge(D.fmt(r.releaseDate), 'plain')))) : null,
      section('Notes', area(g, 'notes', { rows: 4 })),
      activity(g.id),
      h('div', { class: 'drawer-foot' },
        g.archived ? h('button', { class: 'btn btn-ghost', onClick: () => A.restore('games', g.id) }, '♻️ Restore') : h('button', { class: 'btn btn-ghost', onClick: () => A.archive('games', g.id) }, '🗄️ Archive'),
        h('button', { class: 'btn btn-ghost', onClick: async () => { if (await confirm(`Delete “${g.title}”? Linked projects are kept but unlinked.`, { okLabel: 'Delete game' })) { A.deleteRecord('games', g.id); close(); } } }, '🗑️ Delete')),
    ];
  };

  // ---- Release ----------------------------------------------------------------------------------------------
  const releaseActions = (r) => h('div', { class: 'row wrap' },
    h('button', { class: 'btn btn-primary btn-sm', onClick: () => C().scheduleFromRelease(r, 'stream') }, '🔴 Schedule Stream'),
    h('button', { class: 'btn btn-ghost btn-sm', onClick: () => C().scheduleFromRelease(r, 'recording') }, '🎙️ Schedule Recording'),
    h('button', { class: 'btn btn-ghost btn-sm', onClick: () => { const g = A.ensureGameForRelease(r.id); toast(`${g.title} is in your Game Library`, { action: { label: 'Open', run: () => open('games', g.id) } }); } }, '📚 Add to Game Library'),
    h('button', { class: 'btn btn-ghost btn-sm', onClick: () => { const g = A.ensureGameForRelease(r.id, { gameplayStatus: 'want', board: 'want' }); toast(`${g.title} added to Want to Play`); } }, '⭐ Want to Play'),
    h('button', { class: 'btn btn-ghost btn-sm', onClick: () => { const g = A.ensureGameForRelease(r.id); const i = A.createIdea({ title: `${r.title} video`, type: 'video', gameId: g.id, targetDate: r.releaseDate >= D.today() ? D.addDays(r.releaseDate, 3) : null }); toast('Video idea added to the Idea Vault', { action: { label: 'Open', run: () => open('ideas', i.id) } }); } }, '💡 Create Video Idea'),
    r.ignored ? h('button', { class: 'btn btn-ghost btn-sm', onClick: () => A.updateRelease(r.id, { ignored: false }) }, '👁️ Un-ignore') : h('button', { class: 'btn btn-ghost btn-sm', onClick: () => { A.updateRelease(r.id, { ignored: true }); toast('Release ignored', { action: { label: 'Undo', run: () => A.updateRelease(r.id, { ignored: false }) } }); } }, '🙈 Ignore'));

  const renderRelease = (r) => {
    const game = st.get('games', r.gameId);
    const linked = st.all('projects').filter((p) => p.releaseId === r.id || (r.gameId && p.gameId === r.gameId));
    const n = D.daysUntil(r.releaseDate);
    return [
      head(r, '🚀', 'title', [badge((CC.byKey(CC.RELEASE_KINDS, r.kind) || {}).label || 'Release', 'stage'), badge((CC.byKey(CC.INTEREST, r.interest) || {}).label, (CC.byKey(CC.INTEREST, r.interest) || {}).tone), badge(n === 0 ? 'Releases today' : n > 0 ? D.relative(r.releaseDate) : `Released ${-n}d ago`, n >= 0 && n <= 1 ? 'red' : 'plain'), r.ignored ? badge('IGNORED', 'muted') : null]),
      r.cover ? h('img', { class: 'drawer-cover', src: r.cover, alt: '', onError: (e) => e.target.remove() }) : null,
      releaseActions(r),
      h('div', { class: 'dgrid' },
        fld('Release date', dateIn(r, 'releaseDate')),
        fld('Release time', dateIn(r, 'releaseTime', 'time')),
        fld('Release type', sel(r, 'kind', CC.RELEASE_KINDS)),
        fld('Interest', sel(r, 'interest', CC.INTEREST)),
        fld('Platform', text(r, 'platform')),
        fld('Store', text(r, 'store')),
        fld('Developer', text(r, 'developer')),
        fld('Publisher', text(r, 'publisher'))),
      fld('Genre tags', chips(r, 'genres', [...new Set([...CC.GENRES, ...(r.genres || [])])].map((x) => ({ key: x, label: x })))),
      fld('URL', h('div', { class: 'row' }, text(r, 'url', { placeholder: 'https://…' }), r.url ? h('a', { class: 'icon-btn', href: r.url, target: '_blank', rel: 'noopener noreferrer', title: 'Open link' }, '↗') : null)),
      fld('Cover image URL', text(r, 'cover')),
      fld('Content potential', text(r, 'contentPotential')),
      section('Notes', area(r, 'notes')),
      section('Connected',
        game ? h('div', { class: 'related-row' }, link('games', game.id, game.title, '🎮'), badge('IN LIBRARY', 'green')) : h('p', { class: 'muted-text' }, 'Not in your Game Library yet.'),
        linked.map((p) => h('div', { class: 'related-row' }, link('projects', p.id, p.title, CC.typeInfo(p.type).icon), stageBadge(p)))),
      activity(r.id),
      h('div', { class: 'drawer-foot' }, h('button', { class: 'btn btn-ghost', onClick: async () => { if (await confirm(`Delete release “${r.title}”?`, { okLabel: 'Delete' })) { A.deleteRecord('releases', r.id); close(); } } }, '🗑️ Delete')),
    ];
  };

  // ---- Idea -------------------------------------------------------------------------------------------------
  const renderIdea = (i) => {
    const converted = st.get('projects', i.convertedTo);
    const due = i.deadline || i.targetDate;
    return [
      head(i, '💡', 'title', [badge((CC.byKey(CC.IDEA_TYPES, i.type) || {}).label || 'Idea', 'stage'), urgencyBadge(due, !!i.convertedTo), i.archived ? badge('ARCHIVED', 'muted') : null]),
      converted ? h('div', { class: 'note-bar' }, '✅ Became project ', link('projects', converted.id, converted.title)) : h('div', { class: 'row wrap' },
        h('button', { class: 'btn btn-primary btn-sm', onClick: () => { const p = A.ideaToProject(i.id); open('projects', p.id); toast('Idea turned into a project'); } }, '🚀 Turn Into Project'),
        h('button', { class: 'btn btn-ghost btn-sm', onClick: async () => { const r = await CC.ui.datePrompt({ title: 'Schedule on the calendar', withTime: true, date: i.targetDate || D.addDays(D.today(), 1) }); if (r) { const p = A.ideaToProject(i.id, { scheduledDate: r.date, scheduledTime: r.time }); open('projects', p.id); toast(`Scheduled for ${D.fmt(r.date)}`); } } }, '📅 Schedule / Add to Calendar'),
        i.archived ? h('button', { class: 'btn btn-ghost btn-sm', onClick: () => A.restore('ideas', i.id) }, '♻️ Restore') : h('button', { class: 'btn btn-ghost btn-sm', onClick: () => { A.archive('ideas', i.id); toast('Idea archived'); } }, '🗄️ Archive')),
      h('div', { class: 'dgrid' },
        fld('Type', sel(i, 'type', CC.IDEA_TYPES.map((t) => ({ key: t.key, label: `${t.icon} ${t.label}` })))),
        fld('Game', sel(i, 'gameId', gameOptions())),
        fld('Target date', dateIn(i, 'targetDate')),
        fld('Deadline', dateIn(i, 'deadline')),
        fld('Importance', sel(i, 'importance', CC.IMPORTANCE)),
        fld('Added', h('span', { class: 'ro' }, D.fmtIso(i.createdAt)))),
      fld('Tags', tagsIn(i, 'tags')),
      section('Description', area(i, 'description')),
      section('Notes', area(i, 'notes', { rows: 4 })),
      activity(i.id),
      h('div', { class: 'drawer-foot' }, h('button', { class: 'btn btn-ghost', onClick: async () => { if (await confirm(`Delete idea “${i.title}”?`, { okLabel: 'Delete' })) { A.deleteRecord('ideas', i.id); close(); } } }, '🗑️ Delete')),
    ];
  };

  // ---- Task / Event -----------------------------------------------------------------------------------------
  const renderTask = (t) => {
    const projOpts = [{ key: '', label: '— No project —' }, ...st.all('projects').filter((p) => !p.archived || p.id === t.projectId).map((p) => ({ key: p.id, label: p.title }))];
    const kind = CC.byKey(CC.TASK_KINDS, t.kind) || CC.TASK_KINDS[5];
    return [
      head(t, kind.icon, 'title', [badge(kind.label, 'stage'), urgencyBadge(t.dueDate, t.done), t.done ? badge('DONE', 'done') : null]),
      h('label', { class: 'check-label big' }, h('input', { type: 'checkbox', class: 'check', checked: t.done, onChange: (e) => A.updateTask(t.id, { done: e.target.checked }) }), t.done ? 'Completed' : 'Mark complete'),
      h('div', { class: 'dgrid' },
        fld('Kind', sel(t, 'kind', CC.TASK_KINDS.map((k) => ({ key: k.key, label: `${k.icon} ${k.label}` })))),
        fld('Importance', sel(t, 'importance', CC.IMPORTANCE)),
        fld('Date / deadline', dateIn(t, 'dueDate')),
        fld('Time', dateIn(t, 'dueTime', 'time')),
        fld('Game', sel(t, 'gameId', gameOptions())),
        fld('Project', sel(t, 'projectId', projOpts))),
      section('Notes', area(t, 'notes', { rows: 4 })),
      activity(t.id),
      h('div', { class: 'drawer-foot' }, h('button', { class: 'btn btn-ghost', onClick: async () => { if (await confirm(`Delete task “${t.title}”?`, { okLabel: 'Delete' })) { A.deleteRecord('tasks', t.id); close(); } } }, '🗑️ Delete')),
    ];
  };
  const renderEvent = (e) => {
    const kind = CC.byKey(CC.EVENT_KINDS, e.kind) || CC.byKey(CC.EVENT_KINDS, 'custom');
    if (e.kind === 'work') {
      const hrs = CC.logic.shiftHours(e);
      const num = (key, ph) => h('input', { class: 'input', type: 'number', min: 0, step: 'any', value: e[key] ?? '', placeholder: ph, dataset: { fkey: fkey(key) }, onChange: (ev) => save({ [key]: ev.target.value === '' ? null : ev.target.value }) });
      return [
        head(e, kind.icon, 'title', [badge(kind.label, 'stage'), hrs != null ? badge(CC.logic.fmtHours(hrs), 'green') : badge('hours?', 'plain')]),
        h('div', { class: 'dgrid' },
          fld('Kind', sel(e, 'kind', CC.EVENT_KINDS.map((k) => ({ key: k.key, label: `${k.icon} ${k.label}` })))),
          fld('Date', dateIn(e, 'date')),
          fld('Start', dateIn(e, 'time', 'time')),
          fld('End', dateIn(e, 'endTime', 'time')),
          fld('Unpaid break (min)', num('breakMins', '0')),
          fld('Hours', e.time && e.endTime ? h('span', { class: 'ro' }, `${CC.logic.fmtHours(hrs)} (from the times)`) : num('hours', 'e.g. 6.5'))),
        section('Notes', area(e, 'notes', { rows: 4 })),
        h('div', { class: 'drawer-foot' }, h('button', { class: 'btn btn-ghost', onClick: async () => { if (await confirm(`Delete this ${D.fmt(e.date)} shift?`, { okLabel: 'Delete' })) { A.deleteRecord('events', e.id); close(); } } }, '🗑️ Delete')),
      ];
    }
    return [
      head(e, kind.icon, 'title', [badge(kind.label, 'stage')]),
      h('div', { class: 'dgrid' },
        fld('Kind', sel(e, 'kind', CC.EVENT_KINDS.map((k) => ({ key: k.key, label: `${k.icon} ${k.label}` })))),
        fld('Date', dateIn(e, 'date')),
        fld('Time', dateIn(e, 'time', 'time'))),
      section('Notes', area(e, 'notes', { rows: 4 })),
      h('div', { class: 'drawer-foot' }, h('button', { class: 'btn btn-ghost', onClick: async () => { if (await confirm(`Delete “${e.title}”?`, { okLabel: 'Delete' })) { A.deleteRecord('events', e.id); close(); } } }, '🗑️ Delete')),
    ];
  };

  const RENDERERS = { projects: renderProject, games: renderGame, releases: renderRelease, ideas: renderIdea, tasks: renderTask, events: renderEvent };

  const render = () => {
    if (!current) return;
    const rec = st.get(current.coll, current.id);
    if (!rec) return close();
    const scroll = body.scrollTop;
    clear(body);
    CC.ui.append(body, RENDERERS[current.coll](rec));
    body.scrollTop = scroll;
  };

  return { mount, open, close, closeIf, render, get current() { return current; } };
})();

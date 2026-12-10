// All data mutations. Keeps timestamps, activity history and relationships consistent so views stay dumb.
CC.actions = (() => {
  const D = CC.dates;
  const st = CC.store;

  const log = (coll, id, message) => {
    st.put('activity', { id: st.uid('act'), coll, entityId: id, at: D.isoNow(), message });
  };
  const historyFor = (id) => st.all('activity').filter((a) => a.entityId === id).sort((a, b) => (a.at < b.at ? 1 : -1));

  const checklistFor = (type) => {
    const key = CC.checklistKeyForType(type);
    const items = key ? CC.settings().checklists[key] || [] : [];
    return items.map((text) => ({ id: st.uid('chk'), text, done: false }));
  };

  // ---- Projects -------------------------------------------------------------------------------------------
  const createProject = (rawFields = {}, { silent } = {}) => {
    const now = D.isoNow();
    // Undefined values must not overwrite defaults.
    const fields = Object.fromEntries(Object.entries(rawFields).filter(([, v]) => v !== undefined));
    const status = fields.status || 'idea';
    const p = {
      id: st.uid('prj'), title: 'Untitled project', type: 'video', platforms: [...CC.settings().defaultPlatforms],
      gameId: null, parentId: null, status, importance: 'medium',
      startDate: null, scheduledDate: null, scheduledTime: null, targetDate: null, deadline: null,
      description: '', notes: '', links: [], assets: '', tags: [],
      thumbnailStatus: 'missing', titleFinal: false, shortSkipped: false, shortSlots: {},
      checklist: null, stageHistory: { [status]: now },
      createdAt: now, updatedAt: now, archived: false, cancelled: false,
      ...fields,
    };
    if (!p.checklist) p.checklist = checklistFor(p.type);
    if (['short', 'tiktok', 'reel', 'clip', 'post'].includes(p.type) && fields.thumbnailStatus === undefined) p.thumbnailStatus = 'not_needed';
    if (p.type === 'tiktok') p.platforms = ['tiktok'];
    if (p.type === 'reel') p.platforms = ['instagram'];
    if (p.type === 'stream' && !fields.platforms) p.platforms = ['twitch'];
    st.put('projects', p);
    if (!silent) log('projects', p.id, `${CC.typeInfo(p.type).label} project created`);
    if (p.gameId) touchGame(p.gameId);
    return p;
  };

  // Generic update. Logs meaningful changes and keeps `updatedAt` honest (it drives forgotten detection).
  const updateProject = (id, patch) => {
    const p = st.get('projects', id);
    if (!p) return null;
    const next = { ...p, ...patch, updatedAt: D.isoNow() };
    if (patch.status && patch.status !== p.status) {
      next.stageHistory = { ...(p.stageHistory || {}), [patch.status]: D.isoNow() };
      log('projects', id, `Moved to ${CC.stageLabel(patch.status, p.type)}`);
      if (patch.status === 'complete' && !next.archived) {
        next.archived = true;
        next.archivedAt = D.isoNow();
        log('projects', id, 'Completed and archived');
      }
    }
    if ('deadline' in patch && patch.deadline !== p.deadline) log('projects', id, patch.deadline ? `Deadline changed to ${D.fmt(patch.deadline)}` : 'Deadline removed');
    if ('scheduledDate' in patch && patch.scheduledDate !== p.scheduledDate) log('projects', id, patch.scheduledDate ? `Scheduled for ${D.fmt(patch.scheduledDate)}` : 'Unscheduled');
    if ('thumbnailStatus' in patch && patch.thumbnailStatus !== p.thumbnailStatus) log('projects', id, `Thumbnail: ${(CC.byKey(CC.THUMBNAIL_STATUS, patch.thumbnailStatus) || {}).label}`);
    if ('gameId' in patch && patch.gameId !== p.gameId && patch.gameId) log('projects', id, `Linked to ${(st.get('games', patch.gameId) || {}).title}`);
    // A deadline/date change clears any manual Eisenhower urgency pin so automatic logic takes over again.
    if (('deadline' in patch && patch.deadline !== p.deadline) || ('targetDate' in patch && patch.targetDate !== p.targetDate)) next.urgencyOverride = patch.urgencyOverride || null;
    st.put('projects', next);
    if (next.gameId) touchGame(next.gameId, true);
    return next;
  };
  // Thumbnail picture for a project (`thumbImage` = JPEG data URL, plus its size). Adding one also marks the
  // thumbnail as done unless the project doesn't need one. Pass null to remove the picture (status is kept).
  const setProjectThumb = (id, img) => {
    const p = st.get('projects', id);
    if (!p) return null;
    if (!img) {
      log('projects', id, 'Thumbnail image removed');
      return updateProject(id, { thumbImage: null, thumbW: null, thumbH: null });
    }
    log('projects', id, p.thumbImage ? 'Thumbnail image replaced' : 'Thumbnail image added');
    const patch = { thumbImage: img.dataUrl, thumbW: img.width, thumbH: img.height };
    if (p.thumbnailStatus !== 'not_needed') patch.thumbnailStatus = 'done';
    return updateProject(id, patch);
  };
  const setStage = (id, status) => updateProject(id, { status });
  const advance = (id) => {
    const p = st.get('projects', id);
    const map = p.type === 'stream' ? CC.NEXT_STAGE_STREAM : CC.NEXT_STAGE;
    const next = map[p.status];
    if (next) setStage(id, next);
    return next;
  };

  const archive = (coll, id) => {
    const r = st.get(coll, id);
    if (!r) return;
    st.put(coll, { ...r, archived: true, archivedAt: D.isoNow(), updatedAt: D.isoNow() });
    log(coll, id, 'Archived');
  };
  const restore = (coll, id) => {
    const r = st.get(coll, id);
    if (!r) return;
    const next = { ...r, archived: false, cancelled: false, archivedAt: null, updatedAt: D.isoNow() };
    if (coll === 'projects' && r.status === 'complete') next.status = 'published';
    if (coll === 'tasks') next.done = false;
    if (coll === 'releases') next.ignored = false;
    st.put(coll, next);
    log(coll, id, 'Restored from archive');
  };
  const cancelProject = (id) => {
    updateProject(id, { cancelled: true, archived: true, archivedAt: D.isoNow() });
    log('projects', id, 'Cancelled');
  };
  const deleteRecord = (coll, id) => {
    st.remove(coll, id);
    st.all('activity').filter((a) => a.entityId === id).forEach((a) => st.remove('activity', a.id));
    // Detach dependants instead of silently deleting user data.
    if (coll === 'games') {
      st.all('projects').filter((p) => p.gameId === id).forEach((p) => st.put('projects', { ...p, gameId: null }));
      st.all('releases').filter((r) => r.gameId === id).forEach((r) => st.put('releases', { ...r, gameId: null }));
      st.all('tasks').filter((t) => t.gameId === id).forEach((t) => st.put('tasks', { ...t, gameId: null }));
      st.all('ideas').filter((i) => i.gameId === id).forEach((i) => st.put('ideas', { ...i, gameId: null }));
    }
    if (coll === 'projects') {
      st.all('projects').filter((p) => p.parentId === id).forEach((p) => st.put('projects', { ...p, parentId: null }));
      st.all('tasks').filter((t) => t.projectId === id).forEach((t) => st.put('tasks', { ...t, projectId: null }));
    }
  };
  const duplicateProject = (id) => {
    const { id: _id, stageHistory, createdAt, updatedAt, archivedAt, thumbImage, thumbW, thumbH, ...rest } = st.get('projects', id);
    return createProject({
      ...rest, title: rest.title + ' (copy)', status: 'idea', archived: false, cancelled: false, urgencyOverride: null,
      checklist: (rest.checklist || []).map((c) => ({ ...c, id: st.uid('chk'), done: false })),
    });
  };

  // Short-form / promo children inherit the parent's game and get linked by parentId.
  const createChild = (parentId, type, extra = {}) => {
    const parent = st.get('projects', parentId);
    const label = { short: 'Short', tiktok: 'TikTok', reel: 'Reel', clip: 'Clip', post: 'Promo post' }[type] || 'Clip';
    const child = createProject({
      title: `${parent.title} — ${label}`, type, gameId: parent.gameId, parentId,
      platforms: type === 'short' ? ['youtube', 'tiktok', 'instagram'] : type === 'post' ? ['x', 'bluesky'] : undefined,
      importance: parent.importance === 'critical' ? 'high' : parent.importance, status: 'planning', ...extra,
    });
    updateProject(parentId, {});
    log('projects', parentId, `${label} created`);
    return child;
  };
  const createShortForGame = (gameId) => {
    const g = st.get('games', gameId);
    return createProject({ title: `${g.title} — Short`, type: 'short', gameId, platforms: ['youtube', 'tiktok', 'instagram'], status: 'planning' });
  };

  // ---- Tasks ----------------------------------------------------------------------------------------------
  const createTask = (fields = {}) => {
    const now = D.isoNow();
    const t = { id: st.uid('tsk'), title: 'New task', kind: 'general', dueDate: null, dueTime: null, projectId: null, gameId: null, importance: 'medium', done: false, notes: '', createdAt: now, updatedAt: now, archived: false, ...fields };
    st.put('tasks', t);
    log('tasks', t.id, 'Task created');
    return t;
  };
  const updateTask = (id, patch) => {
    const t = st.get('tasks', id);
    const next = { ...t, ...patch, updatedAt: D.isoNow() };
    if ('done' in patch && patch.done !== t.done) {
      next.doneAt = patch.done ? D.isoNow() : null;
      log('tasks', id, patch.done ? 'Completed' : 'Reopened');
      if (t.projectId) updateProject(t.projectId, {});
    }
    if ('dueDate' in patch && patch.dueDate !== t.dueDate) {
      log('tasks', id, patch.dueDate ? `Due date changed to ${D.fmt(patch.dueDate)}` : 'Due date removed');
      next.urgencyOverride = null;
    }
    st.put('tasks', next);
    return next;
  };

  // ---- Ideas ----------------------------------------------------------------------------------------------
  const createIdea = (fields = {}) => {
    const now = D.isoNow();
    const i = { id: st.uid('ida'), title: 'New idea', description: '', type: 'video', gameId: null, targetDate: null, deadline: null, importance: 'medium', tags: [], notes: '', createdAt: now, updatedAt: now, archived: false, ...fields };
    st.put('ideas', i);
    log('ideas', i.id, 'Idea added');
    return i;
  };
  const updateIdea = (id, patch) => {
    const i = st.get('ideas', id);
    if ('deadline' in patch && patch.deadline !== i.deadline) patch = { ...patch, urgencyOverride: null };
    return st.put('ideas', { ...i, ...patch, updatedAt: D.isoNow() });
  };
  const ideaToProject = (ideaId, extra = {}) => {
    const i = st.get('ideas', ideaId);
    const p = createProject({
      title: i.title, type: CC.IDEA_TO_PROJECT[i.type] || 'video', gameId: i.gameId, description: i.description,
      notes: i.notes, importance: i.importance, targetDate: i.targetDate, deadline: i.deadline, tags: i.tags || [], status: 'planning', ...extra,
    });
    st.put('ideas', { ...i, convertedTo: p.id, archived: true, archivedAt: D.isoNow(), updatedAt: D.isoNow() });
    log('ideas', ideaId, 'Turned into a project');
    log('projects', p.id, `Created from idea "${i.title}"`);
    return p;
  };

  // ---- Games ----------------------------------------------------------------------------------------------
  const createGame = (fields = {}) => {
    const now = D.isoNow();
    const g = {
      id: st.uid('gam'), title: 'New game', cover: '', genres: [], releaseDate: null, priority: 'medium', interest: 'maybe',
      platforms: ['PC'], estimatedLength: '', notes: '', gameplayStatus: 'want', board: 'want', flags: {}, flagDates: {},
      shortSkipped: false, createdAt: now, updatedAt: now, archived: false, ...fields,
    };
    st.put('games', g);
    log('games', g.id, 'Added to library');
    return g;
  };
  const touchGame = (id, silent) => {
    const g = st.get('games', id);
    if (g && !silent) st.put('games', { ...g, updatedAt: D.isoNow() });
  };
  const updateGame = (id, patch) => {
    const g = st.get('games', id);
    if (!g) return null;
    const next = { ...g, ...patch, updatedAt: D.isoNow() };
    if (patch.gameplayStatus && patch.gameplayStatus !== g.gameplayStatus) log('games', id, `Gameplay: ${CC.byKey(CC.GAMEPLAY_STATUS, patch.gameplayStatus).label}`);
    if (patch.board && patch.board !== g.board) log('games', id, `Moved to ${CC.byKey(CC.GAME_BOARD_COLUMNS, patch.board).label}`);
    return st.put('games', next);
  };
  const setGameFlag = (id, key, value) => {
    const g = st.get('games', id);
    const flags = { ...(g.flags || {}), [key]: value };
    const flagDates = { ...(g.flagDates || {}), [key]: value ? D.isoNow() : null };
    log('games', id, `${CC.byKey(CC.GAME_FLAGS, key).label}: ${value ? 'yes' : 'no'}`);
    return updateGame(id, { flags, flagDates });
  };
  const createVideoForGame = (gameId) => {
    const g = st.get('games', gameId);
    const recorded = g.flags && g.flags.recorded;
    return createProject({ title: `${g.title} — Video`, type: 'video', gameId, status: recorded ? 'recorded' : 'planning' });
  };

  // ---- Monthly game lists ---------------------------------------------------------------------------------
  // Entries live on the game itself (game.monthPlans['2026-10'] = { status, order, note }) so a game is never
  // duplicated across lists – it's the same library record, with a per-month status.
  const monthLabel = (month) => `${D.MONTHS_LONG[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
  const monthEntries = (month) => st.all('games').filter((g) => !g.archived && g.monthPlans && g.monthPlans[month])
    .map((g) => ({ game: g, ...g.monthPlans[month] }))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const setMonthPlan = (gameId, month, patch) => {
    const g = st.get('games', gameId);
    const plans = { ...(g.monthPlans || {}) };
    if (patch === null) delete plans[month];
    else plans[month] = { ...(plans[month] || {}), ...patch };
    return st.put('games', { ...g, monthPlans: plans, updatedAt: D.isoNow() });
  };
  // Adds by game id, or by title (links an existing library game when the name matches, else creates one).
  const addGameToMonth = (month, { gameId, title, status = 'not_started' }) => {
    let g = gameId ? st.get('games', gameId) : st.all('games').find((x) => x.title.trim().toLowerCase() === title.trim().toLowerCase());
    if (!g) g = createGame({ title: title.trim(), gameplayStatus: 'planned', board: 'soon' });
    if (g.archived) restore('games', g.id);
    if (g.monthPlans && g.monthPlans[month]) return { game: g, existed: true };
    const order = Math.max(-1, ...monthEntries(month).map((e) => e.order ?? 0)) + 1;
    setMonthPlan(g.id, month, { status, order, note: '', addedAt: D.isoNow() });
    log('games', g.id, `Added to ${monthLabel(month)} game list`);
    return { game: st.get('games', g.id), existed: false };
  };
  const setMonthStatus = (gameId, month, status) => {
    const info = CC.byKey(CC.MONTH_LIST_STATUS, status);
    setMonthPlan(gameId, month, { status });
    log('games', gameId, `${monthLabel(month)} list: ${info.label}`);
    // Keep the library's gameplay status in step so the two never disagree.
    const g = st.get('games', gameId);
    if (info.gameplay && g.gameplayStatus !== info.gameplay) updateGame(gameId, { gameplayStatus: info.gameplay });
  };
  const removeGameFromMonth = (gameId, month) => {
    setMonthPlan(gameId, month, null);
    log('games', gameId, `Removed from ${monthLabel(month)} game list`);
  };
  const reorderMonth = (month, ids) => ids.forEach((id, i) => {
    const g = st.get('games', id);
    if (g && g.monthPlans && g.monthPlans[month] && g.monthPlans[month].order !== i) {
      st.put('games', { ...g, monthPlans: { ...g.monthPlans, [month]: { ...g.monthPlans[month], order: i } } });
    }
  });
  // Copies everything not yet "Played" from one month's list into another, keeping each status.
  const carryOverMonth = (fromMonth, toMonth) => {
    let n = 0;
    monthEntries(fromMonth).filter((e) => e.status !== 'played').forEach((e) => {
      if (!addGameToMonth(toMonth, { gameId: e.game.id, status: e.status }).existed) n++;
    });
    return n;
  };

  // ---- Releases -------------------------------------------------------------------------------------------
  const createRelease = (fields = {}) => {
    const now = D.isoNow();
    const r = {
      id: st.uid('rel'), title: 'New release', releaseDate: D.addDays(D.today(), 14), releaseTime: null, platform: 'PC', store: 'Steam',
      genres: [], developer: '', publisher: '', kind: 'full', interest: 'maybe', notes: '', url: '', cover: '', contentPotential: '',
      gameId: null, ignored: false, createdAt: now, updatedAt: now, ...fields,
    };
    st.put('releases', r);
    log('releases', r.id, 'Release added');
    return r;
  };
  const updateRelease = (id, patch) => st.put('releases', { ...st.get('releases', id), ...patch, updatedAt: D.isoNow() });
  // Find-or-create the library game for a release so release, game and content all stay linked.
  const ensureGameForRelease = (releaseId, extra = {}) => {
    const r = st.get('releases', releaseId);
    if (r.gameId && st.get('games', r.gameId)) {
      if (Object.keys(extra).length) updateGame(r.gameId, extra);
      return st.get('games', r.gameId);
    }
    const existing = st.all('games').find((g) => g.title.trim().toLowerCase() === r.title.trim().toLowerCase());
    const g = existing || createGame({
      title: r.title, cover: r.cover, genres: r.genres || [], releaseDate: r.releaseDate, platforms: r.platform ? [r.platform] : [],
      interest: r.interest === 'must' ? 'must' : r.interest, notes: r.notes, ...extra,
    });
    if (existing && Object.keys(extra).length) updateGame(existing.id, extra);
    updateRelease(releaseId, { gameId: g.id });
    log('releases', releaseId, `Linked to library game ${g.title}`);
    return g;
  };
  const scheduleFromRelease = (releaseId, { type = 'stream', date, time }) => {
    const r = st.get('releases', releaseId);
    const g = ensureGameForRelease(releaseId, { gameplayStatus: 'planned', board: 'soon' });
    const label = type === 'stream' ? 'Stream' : type === 'video' ? 'Recording' : 'Video idea';
    const p = createProject({
      title: `${r.title} ${type === 'stream' ? 'Stream' : 'Video'}`, type, gameId: g.id, status: date ? (type === 'stream' ? 'scheduled' : 'ready_to_record') : 'idea',
      scheduledDate: date || null, scheduledTime: time || null, importance: r.interest === 'must' ? 'high' : 'medium', releaseId,
    });
    log('releases', releaseId, `${label} planned${date ? ' for ' + D.fmt(date) : ''}`);
    return p;
  };

  // ---- Calendar events ------------------------------------------------------------------------------------
  const createEvent = (fields = {}) => {
    const now = D.isoNow();
    const e = { id: st.uid('evt'), title: 'New event', kind: 'personal', date: D.today(), time: null, notes: '', createdAt: now, updatedAt: now, ...fields };
    return st.put('events', e);
  };
  const updateEvent = (id, patch) => st.put('events', { ...st.get('events', id), ...patch, updatedAt: D.isoNow() });

  // Calendar drag → move whatever the item is to a new date (one source of truth per item type).
  const moveToDate = (coll, id, dateKey) => {
    if (coll === 'projects') return updateProject(id, { scheduledDate: dateKey });
    if (coll === 'tasks') return updateTask(id, { dueDate: dateKey });
    if (coll === 'events') return updateEvent(id, { date: dateKey });
    if (coll === 'releases') { log('releases', id, `Release date changed to ${D.fmt(dateKey)}`); return updateRelease(id, { releaseDate: dateKey }); }
  };

  // ---- Generic dispatch for the detail drawer ------------------------------------------------------------
  const update = (coll, id, patch) => {
    if (coll === 'projects') return updateProject(id, patch);
    if (coll === 'tasks') return updateTask(id, patch);
    if (coll === 'ideas') return updateIdea(id, patch);
    if (coll === 'games') return updateGame(id, patch);
    if (coll === 'releases') return updateRelease(id, patch);
    if (coll === 'events') return updateEvent(id, patch);
  };

  // ---- Alerts (snooze / dismiss, §24) ---------------------------------------------------------------------
  const snooze = (key, untilKey) => st.put('alerts', { id: key, snoozedUntil: untilKey, at: D.isoNow() });
  const dismiss = (key) => st.put('alerts', { id: key, dismissed: true, at: D.isoNow() });
  const clearSnoozes = () => st.all('alerts').forEach((a) => st.remove('alerts', a.id));

  return {
    log, historyFor, createProject, updateProject, setProjectThumb, setStage, advance, archive, restore, cancelProject, deleteRecord,
    duplicateProject, createChild, createShortForGame, createTask, updateTask, createIdea, updateIdea, ideaToProject,
    createGame, updateGame, setGameFlag, createVideoForGame, createRelease, updateRelease, ensureGameForRelease,
    scheduleFromRelease, monthLabel, monthEntries, setMonthPlan, addGameToMonth, setMonthStatus, removeGameFromMonth,
    reorderMonth, carryOverMonth, createEvent, updateEvent, moveToDate, update, snooze, dismiss, clearSnoozes, checklistFor,
  };
})();

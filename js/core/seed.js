// Fictional demo data. All dates are computed relative to *today* so urgency/forgotten logic is exercised
// for real. Every seeded record carries `demo: true` so "Clear Demo Data" can remove exactly these.
CC.seed = (() => {
  const D = CC.dates;
  const A = CC.actions;
  const st = CC.store;
  const day = (n) => D.addDays(D.today(), n);
  const ago = (n) => D.isoDaysAgo(n);

  // Create through the actions layer, then backdate timestamps so the data looks lived-in.
  const project = (fields, { created = 10, updated = 1, stages = {} } = {}) => {
    const p = A.createProject({ ...fields, demo: true }, { silent: true });
    const history = { [p.status]: ago(updated) };
    Object.entries(stages).forEach(([k, v]) => (history[k] = ago(v)));
    const rec = { ...p, createdAt: ago(created), updatedAt: ago(updated), stageHistory: history };
    if (fields.checklistDone) rec.checklist = rec.checklist.map((c, i) => ({ ...c, done: i < fields.checklistDone }));
    delete rec.checklistDone;
    st.put('projects', rec);
    st.put('activity', { id: st.uid('act'), coll: 'projects', entityId: rec.id, at: ago(created), message: 'Project created' });
    Object.entries(stages).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => st.put('activity', { id: st.uid('act'), coll: 'projects', entityId: rec.id, at: ago(v), message: `Moved to ${CC.stageLabel(k, rec.type)}` }));
    return rec;
  };
  const game = (fields, { created = 20, updated = 2 } = {}) => {
    const g = A.createGame({ ...fields, demo: true });
    return st.put('games', { ...g, createdAt: ago(created), updatedAt: ago(updated) });
  };

  const run = () => {
    // ---- Games ------------------------------------------------------------------------------------------
    const plant = game({ title: 'The Plant Shop', genres: ['Cozy Horror', 'Simulation'], gameplayStatus: 'finished', board: 'needs_editing', interest: 'high', priority: 'high', estimatedLength: '4 hours', notes: 'The ending twist is great Short material.' }, { created: 30, updated: 14 });
    const house = game({ title: 'House 2', genres: ['Survival Horror'], gameplayStatus: 'playing', board: 'recorded', interest: 'high', estimatedLength: '8 hours' }, { created: 40, updated: 18 });
    const lantern = game({ title: 'Hollow Lantern', genres: ['Indie Horror', 'Choice-Based'], gameplayStatus: 'playing', board: 'in_progress', interest: 'must', priority: 'critical', estimatedLength: '6 hours', notes: 'Multiple endings – plan a part 2.' }, { created: 25, updated: 1 });
    const grave = game({ title: 'Grave Signal', genres: ['Indie Horror', 'Demo'], gameplayStatus: 'planned', board: 'soon', interest: 'must', releaseDate: day(1) }, { created: 12, updated: 3 });
    const motel = game({ title: 'Static Motel', genres: ['Horror'], gameplayStatus: 'finished', board: 'needs_editing', interest: 'high' }, { created: 35, updated: 5 });
    const crypt = game({ title: 'Cozy Crypt Café', genres: ['Cozy Horror'], gameplayStatus: 'finished', board: 'published', interest: 'maybe' }, { created: 50, updated: 3 });
    const fathom = game({ title: 'Deep Fathom', genres: ['Survival Horror'], gameplayStatus: 'finished', board: 'recorded', interest: 'high', flags: { recorded: true }, flagDates: { recorded: ago(5) } }, { created: 20, updated: 5 });
    game({ title: 'Lantern Keeper', genres: ['Puzzle', 'Cozy'], gameplayStatus: 'finished', board: 'playing', interest: 'maybe' }, { created: 60, updated: 9 });
    game({ title: 'Moth Kingdom', genres: ['Adventure', 'Indie Horror'], gameplayStatus: 'want', board: 'want', interest: 'high', releaseDate: day(4) }, { created: 6, updated: 6 });
    game({ title: 'Bramble Hollow', genres: ['Multiplayer', 'Horror'], gameplayStatus: 'want', board: 'want', interest: 'maybe' }, { created: 8, updated: 8 });

    // Monthly game list for the current month
    const month = D.today().slice(0, 7);
    [[lantern, 'playing', 'Going for all endings'], [house, 'started', ''], [grave, 'not_started', 'Launches tomorrow!'], [plant, 'played', ''], [motel, 'incomplete', 'Stuck on chapter 3'], [crypt, 'replaying', 'Cozy Sunday replay']]
      .forEach(([g, status, note], order) => A.setMonthPlan(g.id, month, { status, order, note, addedAt: D.isoNow() }));

    // ---- Projects ---------------------------------------------------------------------------------------
    // Streamed 14 days ago, no short → Short Opportunity (Scenario A)
    project({ title: 'The Plant Shop Full Stream', type: 'stream', gameId: plant.id, status: 'published', scheduledDate: day(-14), scheduledTime: '19:00', thumbnailStatus: 'done', importance: 'medium', checklistDone: 7 }, { created: 20, updated: 14, stages: { scheduled: 17, published: 14 } });
    // Currently editing, missing thumbnail
    project({ title: 'The Plant Shop — Best Moments', type: 'video', gameId: plant.id, status: 'editing', importance: 'medium', deadline: day(9), thumbnailStatus: 'missing', checklistDone: 3 }, { created: 12, updated: 2, stages: { recorded: 6, editing: 2 } });
    // Recorded and untouched for 18 days → Forgotten (Scenario B)
    project({ title: 'House 2 YouTube Video', type: 'video', gameId: house.id, status: 'recorded', importance: 'high', checklistDone: 2 }, { created: 25, updated: 18, stages: { recorded: 18 } });
    // Hot project: due in 2 days (orange), important → Urgent + Important
    project({ title: 'Hollow Lantern — Part 1', type: 'video', gameId: lantern.id, status: 'editing', importance: 'critical', deadline: day(2), scheduledDate: day(3), scheduledTime: '15:00', thumbnailStatus: 'in_progress', checklistDone: 4 }, { created: 10, updated: 0, stages: { recorded: 4, editing: 1 } });
    // Stream today at 7 PM
    project({ title: 'Hollow Lantern Chill Stream', type: 'stream', gameId: lantern.id, status: 'scheduled', scheduledDate: day(0), scheduledTime: '19:00', thumbnailStatus: 'done', importance: 'high', checklistDone: 4 }, { created: 7, updated: 1, stages: { scheduled: 1 } });
    // Earlier stream that already has a Short in progress
    const blind = project({ title: 'Hollow Lantern Blind Playthrough', type: 'stream', gameId: lantern.id, status: 'published', scheduledDate: day(-5), scheduledTime: '20:00', thumbnailStatus: 'done', checklistDone: 8 }, { created: 9, updated: 5, stages: { scheduled: 7, published: 5 } });
    project({ title: 'Hollow Lantern — Jump Scare Short', type: 'short', gameId: lantern.id, parentId: blind.id, platforms: ['youtube', 'tiktok', 'instagram'], status: 'ready', scheduledDate: day(2), scheduledTime: '12:00', importance: 'medium', checklistDone: 4 }, { created: 4, updated: 1, stages: { recorded: 3, editing: 2, ready: 1 } });
    // Stream tomorrow without a thumbnail
    project({ title: 'Grave Signal Launch Day Stream', type: 'stream', gameId: grave.id, status: 'ready_to_record', scheduledDate: day(1), scheduledTime: '18:00', thumbnailStatus: 'missing', importance: 'high', checklistDone: 1 }, { created: 5, updated: 2 });
    // Overdue
    project({ title: 'Static Motel Full Playthrough', type: 'video', gameId: motel.id, status: 'editing', importance: 'critical', deadline: day(-2), thumbnailStatus: 'missing', checklistDone: 3 }, { created: 21, updated: 5, stages: { recorded: 12, editing: 6 } });
    // Published 3 days ago, has a short, but no promo post → Promotion Opportunity
    const cryptVid = project({ title: 'Cozy Crypt Café Full Playthrough', type: 'video', gameId: crypt.id, status: 'published', scheduledDate: day(-3), thumbnailStatus: 'done', titleFinal: true, importance: 'medium', checklistDone: 11 }, { created: 28, updated: 3, stages: { recorded: 20, editing: 15, edited: 9, scheduled: 6, published: 3 } });
    project({ title: 'Cozy Crypt Café — Spooky Latte Short', type: 'short', gameId: crypt.id, parentId: cryptVid.id, platforms: ['youtube', 'tiktok'], status: 'published', scheduledDate: day(-2), importance: 'low', checklistDone: 6 }, { created: 10, updated: 2, stages: { editing: 6, published: 2 } });
    // Completed & archived
    project({ title: 'Spooky Season Q&A', type: 'stream', status: 'complete', archived: true, archivedAt: ago(20), scheduledDate: day(-24), thumbnailStatus: 'done', shortSkipped: true, checklistDone: 10 }, { created: 35, updated: 20, stages: { published: 24, complete: 20 } });
    // Sponsor – important, not yet urgent
    project({ title: 'Sponsored: Horror Headset Review', type: 'sponsor', status: 'planning', importance: 'high', deadline: day(16), platforms: ['youtube'], checklistDone: 0, description: 'Sponsor wants a 60–90s integration. Talking points in their brief.' }, { created: 3, updated: 1 });
    // Recorded yesterday (not yet unused footage)
    project({ title: 'Grave Signal Demo — First Look', type: 'video', gameId: grave.id, status: 'recorded', importance: 'medium', targetDate: day(6), checklistDone: 1 }, { created: 3, updated: 1, stages: { recorded: 1 } });
    // Social post – coming up
    project({ title: 'Announce October Horror Month', type: 'post', status: 'planning', scheduledDate: day(5), platforms: ['x', 'bluesky', 'instagram'], importance: 'medium' }, { created: 2, updated: 2 });
    // Early ideas in the pipeline
    project({ title: 'Moth Kingdom Demo Reaction', type: 'video', status: 'idea', importance: 'low', platforms: ['youtube'] }, { created: 2, updated: 2 });
    project({ title: 'Duo horror night (collab)', type: 'collab', status: 'planning', importance: 'medium', scheduledDate: day(6), scheduledTime: '21:00', platforms: ['twitch'] }, { created: 6, updated: 3 });

    // ---- Tasks ------------------------------------------------------------------------------------------
    const task = (f, created = 2) => { const t = A.createTask({ ...f, demo: true }); st.put('tasks', { ...t, createdAt: ago(created), updatedAt: ago(created) }); };
    task({ title: 'Finish Hollow Lantern Part 1 thumbnail', kind: 'thumbnail', dueDate: day(0), importance: 'high' });
    task({ title: 'Upload Static Motel video', kind: 'upload', dueDate: day(1), importance: 'critical' });
    task({ title: 'Record House 2 ending', kind: 'recording', dueDate: day(2), dueTime: '16:00', gameId: house.id, importance: 'medium' });
    task({ title: 'Edit Grave Signal first look', kind: 'editing', dueDate: day(4), gameId: grave.id, importance: 'medium' });
    task({ title: 'Reply to sponsor email', kind: 'general', dueDate: day(0), importance: 'low' });
    task({ title: 'Backup stream VODs to drive', kind: 'general', dueDate: day(-1), importance: 'low' }, 5);
    const doneTask = A.createTask({ title: 'Test new OBS scene', kind: 'general', dueDate: day(-1), demo: true });
    st.put('tasks', { ...doneTask, done: true, doneAt: ago(1) });

    // ---- Ideas ------------------------------------------------------------------------------------------
    const idea = (f, updated = 1) => { const i = A.createIdea({ ...f, demo: true }); st.put('ideas', { ...i, createdAt: ago(updated + 2), updatedAt: ago(updated) }); };
    idea({ title: 'Top 10 indie horror games of the year', type: 'video', importance: 'high', targetDate: day(25), tags: ['list', 'evergreen'], description: 'Countdown format, clips from past streams.' });
    idea({ title: 'Horror tier list stream', type: 'stream', importance: 'medium', deadline: day(10), tags: ['community'] }, 16);
    idea({ title: 'Thumbnail: giant plant eating me', type: 'thumbnail', gameId: plant.id, tags: ['thumbnail'] }, 4);
    idea({ title: 'Collab with a fellow horror streamer', type: 'collab', importance: 'medium', tags: ['collab'] }, 6);
    idea({ title: '"I played every cozy horror game" series', type: 'series', importance: 'high', tags: ['series', 'cozy'] }, 3);

    // ---- Releases ---------------------------------------------------------------------------------------
    const rel = (f) => A.createRelease({ ...f, demo: true });
    rel({ title: 'Grave Signal', releaseDate: day(1), releaseTime: '10:00', kind: 'full', interest: 'must', genres: ['Indie Horror'], developer: 'Lowlight Studio', publisher: 'Lowlight Studio', store: 'Steam', gameId: grave.id, contentPotential: 'Launch-day stream + first-look video' });
    rel({ title: 'Moth Kingdom', releaseDate: day(4), kind: 'demo', interest: 'high', genres: ['Indie Horror', 'Demo'], developer: 'Paper Lantern Games', store: 'Steam' });
    rel({ title: 'Bramble Hollow', releaseDate: day(9), kind: 'playtest', interest: 'high', genres: ['Multiplayer', 'Horror'], store: 'Steam' });
    rel({ title: 'Lighthouse at Dusk', releaseDate: day(12), kind: 'early_access', interest: 'maybe', genres: ['Cozy Horror'], store: 'itch.io' });
    rel({ title: 'Static Motel 2', releaseDate: day(20), kind: 'full', interest: 'maybe', genres: ['Horror'], store: 'Steam', platform: 'PC' });
    rel({ title: 'Neon Exorcist', releaseDate: day(35), kind: 'full', interest: 'must', genres: ['AAA', 'Survival Horror'], platform: 'PlayStation', store: 'PlayStation Store' });
    rel({ title: 'Tiny Terrors', releaseDate: day(-3), kind: 'full', interest: 'low', genres: ['Cozy Horror'], store: 'Steam' });

    // ---- Calendar events --------------------------------------------------------------------------------
    A.createEvent({ title: 'Dentist (unavailable)', kind: 'personal', date: day(3), time: '10:00', demo: true });
    A.createEvent({ title: 'Community game night', kind: 'custom', date: day(8), time: '20:00', demo: true });

    // Demo activity only describes demo records; give the forgotten project a meaningful history.
    st.put('meta', { id: 'demoSeeded', at: D.isoNow() });
  };

  const clear = () => {
    const demoIds = new Set();
    ['games', 'releases', 'projects', 'tasks', 'ideas', 'events'].forEach((c) => {
      st.all(c).filter((r) => r.demo).forEach((r) => { demoIds.add(r.id); st.remove(c, r.id); });
    });
    st.all('activity').filter((a) => demoIds.has(a.entityId)).forEach((a) => st.remove('activity', a.id));
    // Unlink real records that pointed at demo records.
    ['projects', 'tasks', 'ideas', 'releases'].forEach((c) => st.all(c).forEach((r) => {
      const patch = {};
      if (r.gameId && demoIds.has(r.gameId)) patch.gameId = null;
      if (r.parentId && demoIds.has(r.parentId)) patch.parentId = null;
      if (r.projectId && demoIds.has(r.projectId)) patch.projectId = null;
      if (Object.keys(patch).length) st.put(c, { ...r, ...patch });
    }));
    return demoIds.size;
  };
  const hasDemo = () => ['games', 'releases', 'projects', 'tasks', 'ideas', 'events'].some((c) => st.all(c).some((r) => r.demo));

  return { run, clear, hasDemo };
})();

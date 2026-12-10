// Game Library / backlog (§9) and Game Kanban (§10).
CC.views.library = (() => {
  const { h, badge, toast, emptyState, menu } = CC.ui;
  const D = CC.dates;
  const L = CC.logic;
  const A = CC.actions;
  const st = CC.store;
  const K = () => CC.viewkit;
  const C = () => CC.components;

  // Compact content-status chips, e.g. Stream ✓ · Long-form: Editing · Short ✗
  const contentChips = (g) => {
    const f = L.gameFlags(g);
    const ps = L.gameProjects(g.id);
    const longs = ps.filter((p) => L.family(p) === 'long');
    const chip = (label, state) => h('span', { class: `cchip cchip-${state}` }, label);
    const out = [];
    if (f.streamed.value) out.push(chip('Stream ✓', 'done'));
    else if (f.streamPlanned.value) out.push(chip('Stream planned', 'plan'));
    if (longs.length) {
      const best = longs.sort((a, b) => CC.stageOrder(b.status) - CC.stageOrder(a.status))[0];
      out.push(chip(`Video: ${CC.stageLabel(best.status, best.type)}`, CC.atLeast(best, 'published') ? 'done' : 'plan'));
    } else if (f.recorded.value) out.push(chip('Recorded — no edit', 'warn'));
    const hasFootage = f.streamed.value || f.recorded.value;
    if (f.shortPosted.value) out.push(chip('Short ✓', 'done'));
    else if (f.shortPlanned.value) out.push(chip('Short planned', 'plan'));
    else if (hasFootage && !g.shortSkipped) out.push(chip('Short ✗', 'warn'));
    if ((f.longPlanned.value || f.streamPlanned.value) && !f.thumbnailCreated.value) out.push(chip('Thumbnail ✗', 'warn'));
    return out;
  };

  const gameMenu = (e, g) => menu(e, [
    { label: 'Schedule Stream', icon: '🔴', run: () => C().newProject({ type: 'stream', gameId: g.id, title: `${g.title} Stream` }) },
    { label: 'Create Video', icon: '🎬', run: () => { const p = A.createVideoForGame(g.id); CC.drawer.open('projects', p.id); } },
    { label: 'Create Short', icon: '⚡', run: () => { A.createShortForGame(g.id); toast('Short created'); } },
    { label: 'Mark Recorded', icon: '🎙️', run: () => A.setGameFlag(g.id, 'recorded', true) },
    { label: 'Mark Streamed', icon: '📺', run: () => A.setGameFlag(g.id, 'streamed', true) },
    '-',
    ...CC.GAMEPLAY_STATUS.map((s) => ({ label: `Gameplay: ${s.label}`, icon: g.gameplayStatus === s.key ? '●' : '○', run: () => A.updateGame(g.id, { gameplayStatus: s.key }) })),
    '-',
    { label: 'Open details', icon: '📂', run: () => CC.drawer.open('games', g.id) },
    { label: 'Archive', icon: '🗄️', run: () => { A.archive('games', g.id); toast('Game archived', { action: { label: 'Undo', run: () => A.restore('games', g.id) } }); } },
  ]);

  const cover = (g, cls = 'game-cover') => h('div', { class: cls, style: g.cover ? { backgroundImage: `url("${g.cover.replace(/"/g, '')}")` } : { '--hue': [...g.title].reduce((a, c) => a + c.charCodeAt(0), 0) % 360 } }, g.cover ? null : h('span', null, g.title.split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase()));

  const gameCard = (g, { board } = {}) => {
    const missing = L.gameMissingSteps(g);
    const interest = CC.byKey(CC.INTEREST, g.interest) || CC.INTEREST[2];
    return h('div', {
      class: ['card', 'game-card', board && 'board-card'], tabindex: '0', role: 'button', dataset: { id: g.id, coll: 'games' },
      onClick: () => CC.drawer.open('games', g.id), onKeydown: (e) => e.key === 'Enter' && CC.drawer.open('games', g.id), onContextmenu: (e) => gameMenu(e, g),
    },
      board ? null : cover(g),
      h('div', { class: 'game-body' },
        h('div', { class: 'card-top' }, badge(CC.byKey(CC.GAMEPLAY_STATUS, g.gameplayStatus).label, 'stage'), badge(interest.label, interest.tone),
          h('button', { class: 'icon-btn card-menu', 'aria-label': 'Game actions', onClick: (e) => gameMenu(e, g) }, '⋯')),
        h('div', { class: 'card-title' }, g.title),
        board ? null : h('div', { class: 'card-sub' }, [(g.genres || []).slice(0, 3).join(', '), g.estimatedLength].filter(Boolean).join(' · ')),
        h('div', { class: 'chip-row sm' }, contentChips(g)),
        missing.length ? h('div', { class: 'missing' }, '⚠️ Missing: ', missing.join(', ')) : null,
        board ? null : h('div', { class: 'card-foot muted-text sm' }, `Last activity ${D.agoLabel(D.daysSince(L.gameLastActivity(g)))}`)));
  };

  const filterGames = (s) => {
    const q = s.q.trim().toLowerCase();
    return st.all('games').filter((g) => !g.archived)
      .filter((g) => !q || [g.title, g.notes, ...(g.genres || [])].join(' ').toLowerCase().includes(q))
      .filter((g) => !s.status || g.gameplayStatus === s.status)
      .filter((g) => !s.genre || (g.genres || []).includes(s.genre))
      .filter((g) => !s.interest || g.interest === s.interest)
      .filter((g) => !s.unfinished || L.gameMissingSteps(g).length > 0)
      .sort((a, b) => {
        if (s.sort === 'title') return a.title.localeCompare(b.title);
        if (s.sort === 'interest') return CC.INTEREST.findIndex((i) => i.key === a.interest) - CC.INTEREST.findIndex((i) => i.key === b.interest);
        return L.gameLastActivity(a) < L.gameLastActivity(b) ? 1 : -1;
      });
  };

  const board = (games) => h('div', { class: 'board', 'data-keep-scroll': 'game-board' }, CC.GAME_BOARD_COLUMNS.map((col) => {
    const items = games.filter((g) => (g.board || 'want') === col.key);
    const list = h('div', { class: 'board-list', dataset: { drop: col.key } }, items.map((g) => gameCard(g, { board: true })));
    K().sortable(list, 'games', ({ id }, column) => { A.updateGame(id, { board: column }); toast(`Moved to ${CC.byKey(CC.GAME_BOARD_COLUMNS, column).label}`); });
    return h('section', { class: 'board-col' }, h('div', { class: 'board-col-head' }, h('span', null, col.label), badge(String(items.length), 'plain')), list);
  }));

  const render = (el) => {
    const s = K().viewState('library', { mode: 'grid', q: '', status: '', genre: '', interest: '', unfinished: false, sort: 'activity' });
    const games = filterGames(s);
    el.appendChild(K().pageHead('🎮 Game Library', 'Your backlog — and exactly what content each game has (and hasn’t) produced.',
      h('button', { class: 'btn btn-primary', onClick: () => C().newGame() }, '＋ Add game')));
    el.appendChild(h('div', { class: 'toolbar' },
      K().tabs([{ key: 'grid', label: '▦ Library' }, { key: 'board', label: '▥ Board' }], s.mode, (mode) => K().setViewState('library', { mode })),
      h('div', { class: 'filter-bar' },
        h('input', { class: 'input', type: 'search', placeholder: 'Search games…', value: s.q, dataset: { fkey: 'library-search' }, 'aria-label': 'Search games', onInput: (e) => K().setViewState('library', { q: e.target.value }) }),
        CC.ui.select([{ key: '', label: 'Any gameplay status' }, ...CC.GAMEPLAY_STATUS], s.status, { 'aria-label': 'Gameplay status', onChange: (e) => K().setViewState('library', { status: e.target.value }) }),
        CC.ui.select([{ key: '', label: 'Any genre' }, ...CC.GENRES.map((g) => ({ key: g, label: g }))], s.genre, { 'aria-label': 'Genre', onChange: (e) => K().setViewState('library', { genre: e.target.value }) }),
        CC.ui.select([{ key: '', label: 'Any interest' }, ...CC.INTEREST], s.interest, { 'aria-label': 'Interest', onChange: (e) => K().setViewState('library', { interest: e.target.value }) }),
        CC.ui.select([{ key: 'activity', label: 'Sort: Recent activity' }, { key: 'title', label: 'Sort: A–Z' }, { key: 'interest', label: 'Sort: Interest' }], s.sort, { 'aria-label': 'Sort', onChange: (e) => K().setViewState('library', { sort: e.target.value }) }),
        h('label', { class: 'check-label sm' }, h('input', { type: 'checkbox', class: 'check', checked: s.unfinished, onChange: (e) => K().setViewState('library', { unfinished: e.target.checked }) }), 'Unfinished content only'))));
    if (!st.all('games').some((g) => !g.archived)) {
      el.appendChild(emptyState('🎮', 'Your library is empty', 'Add games you want to play, are playing, or have finished — then track every stream, video and Short they produce.', { label: '＋ Add your first game', run: () => C().newGame() }));
      return;
    }
    if (s.mode === 'board') {
      el.appendChild(h('p', { class: 'muted-text sm' }, 'Drag games between columns. Detailed content status (stream, video, short, thumbnail) is tracked separately on each card.'));
      el.appendChild(board(games));
    } else {
      el.appendChild(games.length ? h('div', { class: 'game-grid' }, games.map((g) => gameCard(g))) : emptyState('🔍', 'No games match', 'Try clearing a filter.'));
    }
  };

  return { render, gameCard };
})();

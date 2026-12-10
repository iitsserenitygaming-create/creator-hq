// Monthly Game Lists: a simple Notion-style list of games to play each month, with a status per game.
CC.views.gamelist = (() => {
  const { h, badge, toast, emptyState, menu, confirm } = CC.ui;
  const D = CC.dates;
  const A = CC.actions;
  const st = CC.store;
  const K = () => CC.viewkit;

  const statusInfo = (k) => CC.byKey(CC.MONTH_LIST_STATUS, k) || CC.MONTH_LIST_STATUS[0];
  const prevMonth = (m) => D.addMonths(m + '-01', -1).slice(0, 7);
  const nextMonth = (m) => D.addMonths(m + '-01', 1).slice(0, 7);

  const statusPill = (e, month) => {
    const info = statusInfo(e.status);
    return h('button', {
      class: 'status-pill', style: { '--pill': info.color }, 'aria-label': `Status: ${info.label}. Click to change`,
      onClick: (ev) => menu(ev, CC.MONTH_LIST_STATUS.map((s) => ({
        label: s.label, icon: s.key === e.status ? '●' : '○',
        run: () => A.setMonthStatus(e.game.id, month, s.key),
      }))),
    }, h('span', { class: 'pill-dot' }), info.label, h('span', { class: 'pill-caret' }, '▾'));
  };

  const row = (e, month) => {
    const g = e.game;
    const interest = CC.byKey(CC.INTEREST, g.interest);
    const releasingThisMonth = g.releaseDate && g.releaseDate.slice(0, 7) === month;
    return h('div', { class: ['gl-row', e.status === 'played' && 'is-played'], dataset: { id: g.id } },
      h('span', { class: 'gl-handle', title: 'Drag to reorder', 'aria-hidden': 'true' }, '⋮⋮'),
      h('div', { class: 'gl-name' },
        h('button', { class: 'link-btn gl-title', onClick: () => CC.drawer.open('games', g.id) }, g.title),
        h('div', { class: 'gl-meta' },
          (g.genres || []).slice(0, 2).join(', '),
          releasingThisMonth ? badge(`🚀 Out ${D.fmt(g.releaseDate)}`, 'blue') : null,
          interest && ['must', 'high'].includes(interest.key) ? badge(interest.label, interest.tone) : null)),
      statusPill(e, month),
      h('input', { class: 'input-inline gl-note', placeholder: 'Add a note…', value: e.note || '', dataset: { fkey: `gl-note:${month}:${g.id}` }, 'aria-label': `Note for ${g.title}`,
        onChange: (ev) => A.setMonthPlan(g.id, month, { note: ev.target.value }) }),
      h('button', { class: 'icon-btn sm', title: 'Remove from this month', 'aria-label': `Remove ${g.title} from this month`, onClick: () => {
        const prev = { ...g.monthPlans[month] };
        A.removeGameFromMonth(g.id, month);
        toast(`Removed ${g.title} from ${A.monthLabel(month)}`, { action: { label: 'Undo', run: () => A.setMonthPlan(g.id, month, prev) } });
      } }, '✕'));
  };

  const render = (el) => {
    const s = K().viewState('gamelist', { month: D.today().slice(0, 7), filter: '' });
    const month = s.month;
    const entries = A.monthEntries(month);
    const shown = entries.filter((e) => !s.filter || e.status === s.filter);
    const lastMonthLeft = A.monthEntries(prevMonth(month)).filter((e) => e.status !== 'played' && !entries.some((x) => x.game.id === e.game.id));
    // Suggestions: games releasing this month + "Want to Play" games that aren't on the list yet.
    const onList = new Set(entries.map((e) => e.game.id));
    const releases = st.all('releases').filter((r) => !r.ignored && r.releaseDate.slice(0, 7) === month && !['skip', 'low'].includes(r.interest) && !(r.gameId && onList.has(r.gameId)) && !entries.some((e) => e.game.title.toLowerCase() === r.title.toLowerCase()));
    const releaseNames = new Set(releases.map((r) => r.title.toLowerCase()));
    const backlog = st.all('games').filter((g) => !g.archived && !onList.has(g.id) && ['want', 'planned'].includes(g.gameplayStatus) && !releaseNames.has(g.title.toLowerCase()));

    el.appendChild(K().pageHead('📝 Game Lists', 'Your monthly “what should I play?” list. Click a status to change it.'));

    el.appendChild(h('div', { class: 'toolbar' },
      h('div', { class: 'row' },
        h('button', { class: 'icon-btn', 'aria-label': 'Previous month', onClick: () => K().setViewState('gamelist', { month: prevMonth(month), filter: '' }) }, '‹'),
        h('h2', { class: 'toolbar-title gl-month' }, A.monthLabel(month)),
        h('button', { class: 'icon-btn', 'aria-label': 'Next month', onClick: () => K().setViewState('gamelist', { month: nextMonth(month), filter: '' }) }, '›'),
        month !== D.today().slice(0, 7) ? h('button', { class: 'btn btn-ghost btn-sm', onClick: () => K().setViewState('gamelist', { month: D.today().slice(0, 7), filter: '' }) }, 'This month') : null),
      entries.length ? h('div', { class: 'chip-row' },
        h('button', { class: ['chip', !s.filter && 'chip-on'], onClick: () => K().setViewState('gamelist', { filter: '' }) }, `All (${entries.length})`),
        CC.MONTH_LIST_STATUS.map((st_) => {
          const n = entries.filter((e) => e.status === st_.key).length;
          return n ? h('button', { class: ['chip', s.filter === st_.key && 'chip-on'], style: { '--pill': st_.color }, onClick: () => K().setViewState('gamelist', { filter: s.filter === st_.key ? '' : st_.key }) }, h('span', { class: 'pill-dot' }), ` ${st_.label} (${n})`) : null;
        })) : null));

    // Quick add with autocomplete from the library
    const listId = 'gl-games-datalist';
    const input = h('input', { class: 'input capture-input', placeholder: `＋ Add a game to ${A.monthLabel(month)} — type a name and press Enter`, list: listId, dataset: { fkey: 'gl-add' }, 'aria-label': 'Add game to list',
      onKeydown: (e) => {
        if (e.key !== 'Enter' || !e.target.value.trim()) return;
        const r = A.addGameToMonth(month, { title: e.target.value });
        e.target.value = '';
        toast(r.existed ? `${r.game.title} is already on this list` : `Added ${r.game.title}`);
      } });
    el.appendChild(h('div', { class: 'capture' }, input,
      h('datalist', { id: listId }, st.all('games').filter((g) => !onList.has(g.id)).map((g) => h('option', { value: g.title })))));

    if (lastMonthLeft.length) {
      el.appendChild(h('div', { class: 'note-bar row wrap' },
        `↪️ ${lastMonthLeft.length} game(s) from ${A.monthLabel(prevMonth(month))} aren't marked Played yet.`,
        h('button', { class: 'btn btn-primary btn-xs', onClick: () => { const n = A.carryOverMonth(prevMonth(month), month); toast(`Brought over ${n} game(s)`); } }, 'Bring them over')));
    }

    if (!entries.length) {
      el.appendChild(emptyState('🎮', `No games on your ${A.monthLabel(month)} list yet`, 'Type a game above, or add one of the suggestions below. Games you add are also saved to your Game Library.'));
    } else {
      const list = h('div', { class: 'gl-list' },
        h('div', { class: 'gl-row gl-headrow', 'aria-hidden': 'true' }, h('span'), h('span', null, 'Game'), h('span', null, 'Status'), h('span', null, 'Notes'), h('span')),
        h('div', { class: 'gl-body' }, shown.map((e) => row(e, month))));
      el.appendChild(list);
      if (window.Sortable && !s.filter) {
        window.Sortable.create(list.querySelector('.gl-body'), {
          handle: '.gl-handle', animation: 150, ghostClass: 'drag-ghost',
          onEnd: (evt) => A.reorderMonth(month, [...evt.to.children].map((c) => c.dataset.id)),
        });
      }
    }

    if (releases.length || backlog.length) {
      el.appendChild(h('section', { class: 'panel' },
        CC.ui.sectionHead('💡 Ideas for this list', h('span', { class: 'muted-text sm' }, 'One click to add')),
        releases.length ? h('div', { class: 'stack-sm' }, h('span', { class: 'field-label' }, `Releasing in ${A.monthLabel(month)}`),
          h('div', { class: 'chip-row' }, releases.map((r) => h('button', { class: 'chip', onClick: () => {
            const g = A.ensureGameForRelease(r.id);
            A.addGameToMonth(month, { gameId: g.id });
            toast(`Added ${g.title}`);
          } }, `🚀 ${r.title} · ${D.fmt(r.releaseDate)}`)))) : null,
        backlog.length ? h('div', { class: 'stack-sm' }, h('span', { class: 'field-label' }, 'From your backlog (Want to Play / Planned)'),
          h('div', { class: 'chip-row' }, backlog.map((g) => h('button', { class: 'chip', onClick: () => { A.addGameToMonth(month, { gameId: g.id }); toast(`Added ${g.title}`); } }, `＋ ${g.title}`)))) : null));
    }
  };

  return { render };
})();

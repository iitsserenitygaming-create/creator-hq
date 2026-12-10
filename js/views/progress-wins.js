// Progression → Achievements: a celebration wall of wins I write down + milestones the app unlocks by itself,
// and a badge cabinet showing what's earned and how close the next ones are.
CC.progressWins = (() => {
  const { h, toast, menu, confirm, modal, field, emptyState } = CC.ui;
  const D = CC.dates;
  const A = CC.achievements;
  const K = () => CC.viewkit;
  const UI = CC.progressUI;

  const EMOJIS = ['🎉', '💖', '🌟', '🏆', '💪', '🔥', '🥹', '🚀', '🌱', '🎮', '🎬', '✨', '🙌', '👑', '🧠', '☕'];
  const PROMPTS = [
    'Finished an edit I was dreading', 'Posted even though I was nervous', 'Someone said my video made their day',
    'Tried a new format', 'Took a rest day without guilt', 'Hit a new view record', 'Streamed for 3 hours',
  ];

  const winForm = (w) => {
    let emoji = w ? w.emoji : EMOJIS[0];
    const title = h('input', { class: 'input', value: w ? w.title : '', placeholder: 'What are you proud of? Big or tiny — it counts.' });
    const date = h('input', { class: 'input', type: 'date', value: w ? w.date : D.today(), max: D.today() });
    const note = h('textarea', { class: 'input', rows: 3, value: w ? w.note || '' : '', placeholder: 'How did it feel? What made it possible? (optional)' });
    const picker = h('div', { class: 'chip-row sm', role: 'radiogroup', 'aria-label': 'Emoji' });
    const drawPicker = () => {
      CC.ui.clear(picker).append(...EMOJIS.map((e) => h('button', { type: 'button', class: ['win-emoji', e === emoji && 'on'], role: 'radio', 'aria-checked': e === emoji ? 'true' : 'false', 'aria-label': e, onClick: () => { emoji = e; drawPicker(); } }, e)));
    };
    drawPicker();
    const ideas = w ? null : h('div', { class: 'chip-row sm' }, PROMPTS.map((p) => h('button', { type: 'button', class: 'chip chip-xs', onClick: () => { title.value = p; title.focus(); } }, p)));
    modal({
      title: w ? 'Edit win' : '🎉 Celebrate a win',
      body: h('div', { class: 'stack' }, field('My win', title), ideas ? h('div', { class: 'stack-sm' }, h('span', { class: 'muted-text sm' }, 'Need a nudge?'), ideas) : null,
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Emoji'), picker), field('Date', date), field('Note', note)),
      actions: [
        w ? { label: 'Delete', danger: true, run: async (close) => { close(); if (await confirm('Delete this win?', { okLabel: 'Delete' })) A.removeWin(w.id); } } : null,
        { label: 'Cancel', run: (close) => close() },
        { label: w ? 'Save' : 'Celebrate 🎉', primary: true, run: (close) => {
          const t = title.value.trim();
          if (!t) { title.classList.add('invalid'); title.focus(); return; }
          const vals = { title: t, emoji, date: date.value || D.today(), note: note.value.trim() };
          if (w) A.updateWin(w.id, vals);
          else { A.addWin(vals); A.confetti(); toast('🎉 Win saved. Be proud of yourself!', { tone: 'success' }); }
          close();
        } },
      ].filter(Boolean),
    });
  };

  // Wall item: either a written win or an unlocked achievement, newest first.
  const wallItem = (it) => (it.win
    ? h('article', { class: 'win-card' },
      h('div', { class: 'win-card-emoji', 'aria-hidden': 'true' }, it.win.emoji || '🎉'),
      h('div', { class: 'win-card-body' },
        h('div', { class: 'win-card-title' }, it.win.title),
        it.win.note ? h('div', { class: 'win-card-note' }, it.win.note) : null,
        h('div', { class: 'muted-text sm' }, D.fmt(it.date, { weekday: true, year: true }))),
      h('button', { class: 'icon-btn sm', 'aria-label': 'Win options', onClick: (e) => menu(e, [
        { label: 'Edit', icon: '✏️', run: () => winForm(it.win) },
        { label: 'Celebrate again', icon: '🎊', run: () => A.confetti() },
        '-',
        { label: 'Delete', icon: '🗑', danger: true, run: async () => { if (await confirm('Delete this win?', { okLabel: 'Delete' })) A.removeWin(it.win.id); } },
      ]) }, '⋯'))
    : h('article', { class: 'win-card win-card-ach' },
      h('div', { class: 'win-card-emoji', 'aria-hidden': 'true' }, it.def.icon),
      h('div', { class: 'win-card-body' },
        h('div', { class: 'win-card-kicker' }, '🏆 Achievement unlocked'),
        h('div', { class: 'win-card-title' }, it.def.title),
        h('div', { class: 'win-card-note' }, it.def.desc),
        h('div', { class: 'muted-text sm' }, it.date ? D.fmt(it.date, { weekday: true, year: true }) : ''))));

  const badgeTile = (s) => h('div', { class: ['ach', s.unlocked ? 'ach-on' : 'ach-off'], title: s.def.desc },
    h('div', { class: 'ach-icon', 'aria-hidden': 'true' }, s.unlocked ? s.def.icon : '🔒'),
    h('div', { class: 'ach-title' }, s.def.title),
    h('div', { class: 'ach-desc' }, s.def.desc),
    s.unlocked
      ? h('div', { class: 'ach-date' }, s.date ? `Earned ${D.fmt(s.date, { year: true })}` : 'Earned')
      : h('div', { class: 'stack-sm' }, UI.progressBar(s.pct, { label: `${s.def.title} progress` }),
        h('div', { class: 'ach-date' }, `${CC.progress.fmtNum(Math.floor(s.value * 10) / 10)} / ${CC.progress.fmtNum(s.def.target)}`)));

  const render = (el) => {
    const view = K().viewState('progress', { winsShowAll: false });
    const st = A.status();
    const unlocked = st.filter((s) => s.unlocked);
    const wins = A.wins();
    // Closest locked ones (by % done) – "almost there" motivation.
    const next = st.filter((s) => !s.unlocked && s.pct > 0).sort((a, b) => b.pct - a.pct).slice(0, 3);
    const weekAgo = D.addDays(D.today(), -6);
    const thisWeek = wins.filter((w) => w.date >= weekAgo).length + unlocked.filter((s) => s.date && s.date >= weekAgo).length;

    el.appendChild(h('div', { class: 'toolbar' },
      h('div', { class: 'row wrap' }, h('button', { class: 'btn btn-primary', onClick: () => winForm() }, '🎉 Celebrate a win'))));

    el.appendChild(h('section', { class: 'pg-hero win-hero' },
      h('div', { class: 'pg-hero-year' }, '🏆'),
      h('div', { class: 'pg-hero-body stack-sm' },
        h('div', { class: 'pg-hero-label' }, `${unlocked.length} of ${st.length} achievements · ${wins.length} win${wins.length === 1 ? '' : 's'} written down`),
        h('div', { class: 'win-hero-line' }, thisWeek ? `${thisWeek} thing${thisWeek === 1 ? '' : 's'} to celebrate this week. You're doing it! 💖` : 'Every upload, every stream, every brave little step counts. Write one down. 💖'),
        UI.progressBar(unlocked.length / st.length, { tone: 'green', label: 'Achievements unlocked' }),
        h('input', { class: 'input capture-input', placeholder: '＋ Quick win: type it and press Enter', 'aria-label': 'Quick win', dataset: { fkey: 'win-quick' },
          onKeydown: (e) => { if (e.key === 'Enter' && e.target.value.trim()) { A.addWin({ title: e.target.value.trim() }); e.target.value = ''; A.confetti(); toast('🎉 Win saved!', { tone: 'success' }); } } }))));

    if (next.length) {
      el.appendChild(h('section', { class: 'panel' }, CC.ui.sectionHead('🎯 Almost there'),
        h('div', { class: 'ach-grid' }, next.map(badgeTile))));
    }

    // Celebration wall.
    const wall = [
      ...wins.map((w) => ({ date: w.date, win: w, at: w.createdAt })),
      ...unlocked.filter((s) => s.date).map((s) => ({ date: s.date, def: s.def, at: '' })),
    ].sort((a, b) => (a.date === b.date ? (a.at < b.at ? 1 : -1) : a.date < b.date ? 1 : -1));
    const LIMIT = 12;
    el.appendChild(h('section', { class: 'panel' },
      CC.ui.sectionHead('🎊 Celebration wall', wall.length > LIMIT ? h('button', { class: 'btn btn-ghost btn-sm', onClick: () => K().setViewState('progress', { winsShowAll: !view.winsShowAll }) }, view.winsShowAll ? 'Show less' : `Show all ${wall.length}`) : null),
      wall.length ? h('div', { class: 'win-wall' }, (view.winsShowAll ? wall : wall.slice(0, LIMIT)).map(wallItem))
        : emptyState('🌱', 'Your wins will live here', 'Write down something you\'re proud of — finishing an edit, posting when you were nervous, a kind comment. Achievements you unlock show up here too.', { label: '🎉 Add my first win', run: () => winForm() })));

    // Badge cabinet by group.
    el.appendChild(h('section', { class: 'panel' }, CC.ui.sectionHead('🏅 All achievements', h('span', { class: 'muted-text sm' }, `${unlocked.length} / ${st.length} earned`)),
      A.GROUPS.map((g) => {
        const list = st.filter((s) => s.def.group === g);
        return h('div', { class: 'stack-sm' }, h('h3', { class: 'ach-group' }, g, h('span', { class: 'muted-text sm' }, ` · ${list.filter((s) => s.unlocked).length}/${list.length}`)),
          h('div', { class: 'ach-grid' }, list.map(badgeTile)));
      }),
      CC.seed.hasDemo() ? h('p', { class: 'muted-text sm' }, 'ℹ️ Demo data is loaded, so badges are only previewed, not saved. Clear demo data in Settings to start earning them for real.') : null));
  };

  return { render, winForm };
})();

// Progression → Daily Log & Habits: one-tap logging of what you made and where you posted it, custom daily
// habits with a 7-day check grid, streaks, and a 26-week activity heatmap.
CC.progressLog = (() => {
  const { h, badge, toast, emptyState, menu, confirm, modal, field, select, chipToggle } = CC.ui;
  const D = CC.dates;
  const P = CC.progress;
  const st = CC.store;
  const K = () => CC.viewkit;
  const UI = CC.progressUI;

  const kindInfo = (k) => CC.byKey(CC.LOG_KINDS, k) || CC.byKey(CC.LOG_KINDS, 'custom');
  const platformOpts = CC.PLATFORMS.map((p) => ({ key: p.key, label: p.label, icon: p.icon }));

  // ---- Log an activity ------------------------------------------------------------------------------------
  const logForm = (preset = {}, existing = null) => {
    const v = existing || preset;
    let kind = v.kind || 'video';
    let platforms = existing ? [...(existing.platforms || [])] : (v.platforms || kindInfo(kind).platforms);
    const kindSel = select(CC.LOG_KINDS.map((k) => ({ key: k.key, label: `${k.icon} ${k.label}` })), kind);
    const platHost = h('div');
    const drawPlatforms = () => { CC.ui.clear(platHost).appendChild(chipToggle(platformOpts, platforms, (val) => { platforms = val; })); };
    drawPlatforms();
    // Content Calendar link: published kinds show up on the calendar. If it was already planned there, pick
    // that item so it gets marked Published instead of showing up twice.
    const planHost = h('div');
    let planSel = null;
    const drawPlan = () => {
      CC.ui.clear(planHost);
      planSel = null;
      if (!CC.PUBLISH_KINDS.includes(kind)) {
        planHost.appendChild(h('p', { class: 'muted-text sm' }, '📅 Only published things (videos, Shorts, streams, posts) go on the Content Calendar. This stays in your log.'));
        return;
      }
      const date = dateIn.value || D.today();
      const matches = P.plannedMatches(kind, date);
      const linked = existing && existing.projectId && st.get('projects', existing.projectId);
      if (linked && !matches.some((p) => p.id === linked.id)) matches.unshift(linked);
      const sameDay = matches.filter((p) => p.scheduledDate === date);
      const pick = linked ? linked.id : sameDay.length === 1 ? sameDay[0].id : '';
      planSel = select([{ key: '', label: '➕ No — add it to the calendar as a new published item' },
        ...matches.map((p) => ({ key: p.id, label: `✅ Yes, it was: ${CC.typeInfo(p.type).icon} ${p.title} (${p.scheduledDate ? 'planned ' + D.fmt(p.scheduledDate) : 'not scheduled'})` }))], pick);
      planHost.appendChild(field('Was this planned on your Content Calendar?', planSel,
        matches.length ? 'Pick it and it gets marked Published on this day, so it isn\'t on the calendar twice' : 'Nothing planned matches, so it will show on the calendar as published'));
    };
    kindSel.addEventListener('change', () => {
      kind = kindSel.value;
      if (!existing) { platforms = [...kindInfo(kind).platforms]; drawPlatforms(); }
      drawPlan();
    });
    const chans = P.channels();
    const chanSel = select([{ key: '', label: '— Any / not specific —' }, ...chans.map((c) => ({ key: c.id, label: `${CC.platformInfo(c.platform).icon} ${c.name}` }))], v.channelId || '');
    const titleIn = h('input', { class: 'input', value: v.title || '', placeholder: 'What was it? e.g. "House 2 part 3", "Jump scare clip"' });
    const dateIn = h('input', { class: 'input', type: 'date', value: v.date || D.today() });
    const startIn = h('input', { class: 'input', type: 'time', value: v.start || '' });
    const endIn = h('input', { class: 'input', type: 'time', value: v.end || '' });
    dateIn.addEventListener('change', () => drawPlan());
    drawPlan();
    const countIn = h('input', { class: 'input', type: 'number', min: 1, step: 1, value: v.count || 1, inputmode: 'numeric' });
    const noteIn = h('textarea', { class: 'input', rows: 2, value: v.note || '', placeholder: 'Optional note — how it went, what to try next…' });

    // Thumbnail / screenshot: pick a file, drop one on the box, or paste (Ctrl+V) while the form is open.
    let pic = existing && existing.image ? { dataUrl: existing.image, width: existing.width, height: existing.height, url: P.imageUrl(existing) } : null;
    let loading = false;
    const picHost = h('div');
    const takeFile = async (file) => {
      if (!file || loading) return;
      if (!(file.type.startsWith('image/') || /\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i.test(file.name || ''))) return toast('That isn\'t an image file', { tone: 'error' });
      loading = true; drawPic();
      try {
        const img = await P.compressImage(file, { max: 960 });
        pic = { ...img, url: img.dataUrl };
      } catch (err) { toast(err.message || 'The image could not be added', { tone: 'error' }); }
      loading = false; drawPic();
    };
    const choose = () => {
      const input = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
      input.addEventListener('change', () => { takeFile(input.files[0]); input.remove(); });
      document.body.appendChild(input);
      input.click();
    };
    const drawPic = () => {
      const box = h('div', { class: ['pg-thumb-pick', pic && 'has-pic'],
        onDragover: (e) => { if ([...(e.dataTransfer.types || [])].includes('Files')) { e.preventDefault(); box.classList.add('over'); } },
        onDragleave: () => box.classList.remove('over'),
        onDrop: (e) => { e.preventDefault(); box.classList.remove('over'); takeFile(e.dataTransfer.files[0]); },
      }, loading ? h('span', { class: 'muted-text' }, 'Adding image…')
        : pic ? [h('img', { src: pic.url, alt: 'Thumbnail' }),
          h('div', { class: 'pg-thumb-pick-actions' },
            h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: choose }, 'Replace'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => { pic = null; drawPic(); } }, 'Remove'))]
        : h('button', { type: 'button', class: 'pg-thumb-empty', onClick: choose },
          h('span', { class: 'pg-quick-icon' }, '🖼️'), h('b', null, 'Add thumbnail'), h('span', { class: 'muted-text sm' }, 'Click, drag an image here, or paste with Ctrl+V')));
      CC.ui.clear(picHost).appendChild(box);
    };
    drawPic();
    const onPaste = (e) => {
      const item = [...((e.clipboardData && e.clipboardData.items) || [])].find((x) => x.kind === 'file' && x.type.startsWith('image/'));
      if (item) { e.preventDefault(); takeFile(item.getAsFile()); }
    };
    document.addEventListener('paste', onPaste);
    const picVals = () => (pic ? { image: pic.dataUrl, width: pic.width || null, height: pic.height || null } : { image: null, width: null, height: null });

    modal({
      onClose: () => document.removeEventListener('paste', onPaste),
      title: existing ? 'Edit log entry' : '🔥 Log what you did',
      wide: true,
      body: h('div', { class: 'form-grid' },
        h('div', { class: 'form-cell half' }, field('What', kindSel)),
        h('div', { class: 'form-cell half' }, field('When', dateIn)),
        h('div', { class: 'form-cell half' }, field('From', startIn, 'Optional — e.g. when you started editing')),
        h('div', { class: 'form-cell half' }, field('To', endIn, 'Optional — when you stopped')),
        h('div', { class: 'form-cell' }, field('Posted to', platHost, 'Pick every platform it went to')),
        h('div', { class: 'form-cell' }, field('Title', titleIn)),
        h('div', { class: 'form-cell' }, planHost),
        h('div', { class: 'form-cell' }, field('Thumbnail / screenshot', picHost, 'Optional — so you can see what you dropped that day')),
        chans.length ? h('div', { class: 'form-cell half' }, field('Channel / page', chanSel)) : null,
        h('div', { class: 'form-cell half' }, field('How many', countIn, 'e.g. 3 Shorts in one go')),
        h('div', { class: 'form-cell' }, field('Note', noteIn))),
      actions: [
        existing ? { label: 'Delete', danger: true, run: (close) => { P.removeActivity(existing.id); close(); toast('Entry deleted'); } } : null,
        { label: 'Cancel', run: (close) => close() },
        { label: existing ? 'Save' : 'Log it', primary: true, run: (close) => {
          if (loading) return toast('Still adding the image — one sec…');
          const vals = { kind, date: dateIn.value || D.today(), platforms, channelId: chanSel.value || null, title: titleIn.value.trim(), count: countIn.value, start: startIn.value || null, end: endIn.value || null, note: noteIn.value.trim(), ...picVals() };
          const published = CC.PUBLISH_KINDS.includes(kind);
          vals.projectId = published && planSel && planSel.value ? planSel.value : null;
          if (vals.projectId && !vals.title) vals.title = (st.get('projects', vals.projectId) || {}).title || '';
          if (existing) P.updateActivity(existing.id, vals);
          else P.logActivity(vals);
          if (vals.projectId) P.publishPlanned(vals.projectId, vals.date);
          close();
          if (!existing) {
            const streak = P.activeStreak();
            toast(`${kindInfo(kind).icon} Logged!${published ? ' 📅 On your calendar as published.' : ''}${streak > 1 ? ` 🔥 ${streak}-day streak` : ''}`, { tone: 'success' });
          }
        } },
      ].filter(Boolean),
    });
  };

  // ---- Habits ---------------------------------------------------------------------------------------------
  const STARTER_HABITS = [
    { name: 'Reply to comments', icon: '💬' }, { name: 'Post a story / community post', icon: '📣' },
    { name: 'Check analytics', icon: '📊' }, { name: 'Plan tomorrow\'s content', icon: '🗓️' },
    { name: 'Edit for 1 hour', icon: '🎞️' }, { name: 'Engage with other creators', icon: '🤝' },
  ];
  const habitForm = (x) => CC.components.formModal({
    title: x ? 'Edit habit' : 'New daily habit', submitLabel: x ? 'Save' : 'Add habit', wide: false,
    values: x || { icon: '✅', perWeek: 7 },
    schema: [
      { key: 'name', label: 'Habit', required: true, placeholder: 'e.g. Reply to comments' },
      { key: 'icon', label: 'Emoji', half: true },
      { key: 'perWeek', label: 'Target days per week', type: 'number', half: true },
    ],
    onSubmit: (v) => {
      const vals = { name: v.name.trim(), icon: (v.icon || '✅').trim().slice(0, 4), perWeek: Math.min(7, Math.max(1, Math.round(Number(v.perWeek) || 7))) };
      x ? P.updateHabit(x.id, vals) : P.createHabit(vals);
    },
  });

  const habitsPanel = () => {
    const list = P.habits();
    const today = D.today();
    const days = [...Array(7)].map((_, i) => D.addDays(today, i - 6));
    const weekStart = D.startOfWeek(today, CC.settings().weekStartsOn);
    const panel = h('section', { class: 'panel' },
      CC.ui.sectionHead('✅ Daily habits', h('button', { class: 'btn btn-ghost btn-sm', onClick: () => habitForm() }, '＋ Habit')));
    if (!list.length) {
      panel.append(h('p', { class: 'muted-text' }, 'Small things you want to do every day. Tap to add a starter habit, or make your own:'),
        h('div', { class: 'chip-row' }, STARTER_HABITS.map((s) => h('button', { class: 'chip', onClick: () => P.createHabit(s) }, `${s.icon} ${s.name}`))));
      return panel;
    }
    panel.appendChild(h('div', { class: 'pg-habits', style: { '--days': days.length } },
      h('div', { class: 'pg-habit-row pg-habit-head', 'aria-hidden': 'true' }, h('span'),
        days.map((d) => h('span', { class: ['pg-hday', d === today && 'is-today'] }, D.WEEKDAYS[D.parse(d).getDay()].slice(0, 2), h('small', null, D.parse(d).getDate()))), h('span')),
      list.map((x) => {
        const done = P.habitWeekCount(x.id, weekStart);
        const streak = P.habitStreak(x.id);
        return h('div', { class: 'pg-habit-row' },
          h('div', { class: 'pg-habit-name' }, h('span', { class: 'pg-habit-icon' }, x.icon), h('span', null, h('b', null, x.name),
            h('div', { class: 'muted-text sm' }, `${done}/${x.perWeek} this week`, streak > 1 ? ` · 🔥 ${streak} days` : '', done >= x.perWeek ? ' · ✓ goal met' : ''))),
          days.map((d) => {
            const on = P.isChecked(x.id, d);
            return h('button', {
              class: ['pg-check', on && 'on', d === today && 'is-today'], 'aria-pressed': on ? 'true' : 'false',
              'aria-label': `${x.name} on ${D.fmt(d, { weekday: true })}: ${on ? 'done' : 'not done'}`,
              onClick: () => P.toggleHabit(x.id, d),
            }, on ? '✓' : '');
          }),
          h('button', { class: 'icon-btn sm', 'aria-label': `Options for ${x.name}`, onClick: (e) => menu(e, [
            { label: 'Edit', icon: '✏️', run: () => habitForm(x) },
            { label: 'Hide (archive)', icon: '🗄️', run: () => { P.updateHabit(x.id, { archived: true }); toast(`${x.name} hidden`, { action: { label: 'Undo', run: () => P.updateHabit(x.id, { archived: false }) } }); } },
            { label: 'Delete habit & history', icon: '🗑', danger: true, run: async () => { if (await confirm(`Delete "${x.name}" and all its check-ins?`, { okLabel: 'Delete' })) P.deleteHabit(x.id); } },
          ]) }, '⋯'));
      })));
    return panel;
  };

  // ---- Heatmap (26 weeks) ---------------------------------------------------------------------------------
  const heatmap = () => {
    const WEEKS = 26;
    const totals = P.dayTotals();
    const today = D.today();
    const start = D.addDays(D.startOfWeek(today, CC.settings().weekStartsOn), -(WEEKS - 1) * 7);
    const level = (n) => (n <= 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : n <= 5 ? 3 : 4);
    const months = h('div', { class: 'pg-heat-months', style: { '--weeks': WEEKS }, 'aria-hidden': 'true' });
    const grid = h('div', { class: 'pg-heat', style: { '--weeks': WEEKS }, role: 'img', 'aria-label': 'Activity over the last 26 weeks' });
    let lastMonth = null;
    let activeDays = 0;
    for (let w = 0; w < WEEKS; w++) {
      const weekFirst = D.addDays(start, w * 7);
      const m = D.parse(weekFirst).getMonth();
      if (m !== lastMonth) { months.appendChild(h('span', { style: { gridColumn: `${w + 1} / span 3` } }, D.MONTHS[m])); lastMonth = m; }
      for (let d = 0; d < 7; d++) {
        const date = D.addDays(weekFirst, d);
        if (date > today) { grid.appendChild(h('span', { class: 'pg-cell future' })); continue; }
        const t = totals.get(date) || { total: 0, entries: 0, habits: 0 };
        if (t.total) activeDays++;
        const cell = h('span', { class: `pg-cell l${level(t.total)}${date === today ? ' is-today' : ''}` });
        const show = (e) => UI.tip.show(e.clientX, e.clientY, h('div', { class: 'pg-tip-title' }, D.fmt(date, { weekday: true, year: true })),
          t.total ? h('div', null, [t.entries ? `${t.entries} thing${t.entries === 1 ? '' : 's'} logged` : null, t.habits ? `${t.habits} habit${t.habits === 1 ? '' : 's'} done` : null].filter(Boolean).join(' · ')) : h('div', { class: 'pg-tip-sub' }, 'Nothing logged'));
        cell.addEventListener('pointerenter', show);
        cell.addEventListener('pointerdown', show);
        cell.addEventListener('pointerleave', () => UI.tip.hide());
        grid.appendChild(cell);
      }
    }
    return h('section', { class: 'panel' },
      CC.ui.sectionHead('🗓️ Last 6 months', h('span', { class: 'muted-text sm' }, `${activeDays} active day${activeDays === 1 ? '' : 's'}`)),
      h('div', { class: 'pg-heat-wrap', dataset: { keepScroll: 'pg-heat' } }, months, grid),
      h('div', { class: 'pg-heat-legend', 'aria-hidden': 'true' }, 'Less', [0, 1, 2, 3, 4].map((l) => h('span', { class: `pg-cell l${l}` })), 'More'));
  };

  // ---- Platform breakdown -----------------------------------------------------------------------------------
  const breakdown = (sum, title) => {
    const rows = Object.entries(sum.platforms).sort((a, b) => b[1] - a[1]);
    const kinds = Object.entries(sum.kinds).sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, ...rows.map((r) => r[1]));
    return h('section', { class: 'panel' },
      CC.ui.sectionHead(title, h('span', { class: 'muted-text sm' }, `${sum.total} total`)),
      kinds.length ? h('div', { class: 'chip-row' }, kinds.map(([k, n]) => badge(`${kindInfo(k).icon} ${n} ${kindInfo(k).short}${n === 1 ? '' : 's'}`, 'muted'))) : h('p', { class: 'muted-text sm' }, 'Nothing logged yet this month.'),
      rows.length ? h('div', { class: 'pg-hbars' }, rows.map(([p, n]) => h('div', { class: 'pg-hbar' },
        h('span', { class: 'pg-hbar-label' }, `${CC.platformInfo(p).icon} ${CC.platformInfo(p).label}`),
        h('span', { class: 'pg-hbar-track' }, h('span', { class: 'pg-hbar-fill', style: { width: `${(n / max) * 100}%` } })),
        h('span', { class: 'pg-hbar-n' }, n)))) : null);
  };

  // ---- Thumbnails ---------------------------------------------------------------------------------------------
  // Large view of every logged image, newest first, with prev/next.
  const viewer = (e) => {
    const items = P.logEntries().filter((x) => x.image);
    let i = Math.max(0, items.findIndex((x) => x.id === e.id));
    const stage = h('div', { class: 'pg-lightbox' });
    const draw = () => {
      const cur = items[i];
      const k = kindInfo(cur.kind);
      CC.ui.clear(stage).append(
        h('img', { src: P.imageUrl(cur), alt: cur.title || k.label }),
        h('p', { class: 'pg-lightbox-cap' }, `${k.icon} ${cur.title || k.label}`),
        h('div', { class: 'row pg-lightbox-nav' }, h('span', { class: 'muted-text sm' }, D.fmt(cur.date, { weekday: true, year: true })), CC.ui.platformIcons(cur.platforms)),
        items.length > 1 ? h('div', { class: 'row pg-lightbox-nav' },
          h('button', { class: 'btn btn-ghost btn-sm', onClick: () => { i = (i - 1 + items.length) % items.length; draw(); } }, '‹ Newer'),
          h('span', { class: 'muted-text sm' }, `${i + 1} / ${items.length}`),
          h('button', { class: 'btn btn-ghost btn-sm', onClick: () => { i = (i + 1) % items.length; draw(); } }, 'Older ›')) : null);
    };
    draw();
    modal({ title: '🖼️ What you dropped', wide: true, body: stage, actions: [
      { label: 'Edit entry', run: (c) => { const cur = items[i]; c(); logForm({}, cur); } },
      { label: 'Close', primary: true, run: (c) => c() },
    ] });
  };
  const addThumbTo = (e) => {
    const input = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.remove();
      if (!file) return;
      try {
        const img = await P.compressImage(file, { max: 960 });
        P.updateActivity(e.id, { image: img.dataUrl, width: img.width, height: img.height });
        toast('🖼️ Thumbnail added', { tone: 'success' });
      } catch (err) { toast(err.message || 'The image could not be added', { tone: 'error' }); }
    });
    document.body.appendChild(input);
    input.click();
  };
  const thumbTile = (e) => h('button', { class: 'pg-log-thumb', 'aria-label': `View ${e.title || kindInfo(e.kind).label}`, onClick: () => viewer(e) },
    h('img', { src: P.imageUrl(e), alt: '', loading: 'lazy' }),
    h('span', { class: 'pg-log-thumb-tag' }, `${kindInfo(e.kind).icon} ${kindInfo(e.kind).short}`));

  // ---- Recent entries -----------------------------------------------------------------------------------------
  const recent = () => {
    const s = K().viewState('progress', { logLimit: 30 });
    const entries = P.logEntries();
    const chanName = (id) => (st.get('channels', id) || {}).name;
    const shown = entries.slice(0, s.logLimit || 30);
    const groups = [];
    shown.forEach((e) => { const g = groups[groups.length - 1]; if (g && g.date === e.date) g.items.push(e); else groups.push({ date: e.date, items: [e] }); });
    return h('section', { class: 'panel' },
      CC.ui.sectionHead('📒 Log'),
      !entries.length ? h('p', { class: 'muted-text' }, 'Every upload, Short, stream and post you log shows up here, newest first.') : null,
      groups.map((g) => h('div', { class: 'stack-sm' },
        h('div', { class: 'field-label' }, `${D.fmt(g.date, { weekday: true })} · ${D.relative(g.date, { overdueWord: 'ago' })}`),
        g.items.some((e) => e.image) ? h('div', { class: 'pg-log-thumbs' }, g.items.filter((e) => e.image).map(thumbTile)) : null,
        h('div', { class: 'row-list' }, g.items.map((e) => h('div', { class: 'row-item' },
          h('button', { class: 'row-main', onClick: () => logForm({}, e) },
            h('span', { class: 'row-icon' }, kindInfo(e.kind).icon),
            h('span', { class: 'row-verb' }, kindInfo(e.kind).short + (e.count > 1 ? ` ×${e.count}` : '')),
            h('span', { class: 'row-title' }, e.title || h('span', { class: 'muted-text' }, kindInfo(e.kind).label)),
            timeRange(e) ? h('span', { class: 'muted-text sm' }, `${timeRange(e)}${P.minutesOf(e) ? ` · ${P.fmtDuration(P.minutesOf(e))}` : ''}`) : null),
          e.channelId && chanName(e.channelId) ? badge(chanName(e.channelId), 'muted') : null,
          CC.ui.platformIcons(e.platforms),
          e.image ? null : h('button', { class: 'icon-btn sm', title: 'Add thumbnail', 'aria-label': 'Add thumbnail', onClick: () => addThumbTo(e) }, '🖼️'),
          h('button', { class: 'icon-btn sm', 'aria-label': 'Delete entry', onClick: () => {
            P.removeActivity(e.id);
            toast('Entry deleted', { action: { label: 'Undo', run: () => st.put('habitlog', e) } });
          } }, '✕')))))),
      entries.length > shown.length ? h('button', { class: 'btn btn-ghost btn-sm', onClick: () => K().setViewState('progress', { logLimit: (s.logLimit || 30) + 50 }) }, `Show more (${entries.length - shown.length} older)`) : null);
  };

  // ---- Time helpers ---------------------------------------------------------------------------------------------
  const timeRange = (e) => (e.start && e.end ? `${D.fmtTime(e.start)} – ${D.fmtTime(e.end)}` : e.start ? `from ${D.fmtTime(e.start)}` : e.end ? `until ${D.fmtTime(e.end)}` : '');
  const elapsed = (iso) => P.fmtDuration(Math.max(0, Math.floor((D.now() - new Date(iso)) / 60000)));
  const clockOf = (iso) => { const d = new Date(iso); return D.fmtTime(`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`); };

  // ---- Timer ("I'm editing right now") ---------------------------------------------------------------------------
  const timerForm = () => {
    const kindSel = select(CC.LOG_KINDS.map((k) => ({ key: k.key, label: `${k.icon} ${k.label}` })), 'editing');
    const titleIn = h('input', { class: 'input', placeholder: 'Optional — e.g. "House 2 part 3"' });
    modal({
      title: '⏱️ Start a timer', body: h('div', { class: 'form-grid' },
        h('div', { class: 'form-cell' }, field('What are you working on?', kindSel)),
        h('div', { class: 'form-cell' }, field('On what', titleIn, 'When you stop, it is saved to your log with the start and end time'))),
      actions: [
        { label: 'Cancel', run: (c) => c() },
        { label: 'Start', primary: true, run: (c) => { P.startTimer({ kind: kindSel.value, title: titleIn.value.trim() }); c(); toast('⏱️ Timer started — stop it when you\'re done', { tone: 'success' }); } },
      ],
    });
  };
  const timerBar = () => {
    const t = P.timer();
    if (!t) return h('button', { class: 'btn btn-ghost btn-sm', onClick: timerForm }, '⏱️ Start a timer');
    const k = kindInfo(t.kind);
    const clock = h('b', { class: 'pg-timer-clock' }, elapsed(t.startedAt));
    const tick = setInterval(() => { if (!clock.isConnected) clearInterval(tick); else clock.textContent = elapsed(t.startedAt); }, 20000);
    return h('div', { class: 'pg-timer' },
      h('span', { class: 'pg-timer-dot', 'aria-hidden': 'true' }),
      h('span', null, `${k.icon} ${k.short}${t.title ? ` — ${t.title}` : ''}`, h('span', { class: 'muted-text sm' }, ` · since ${clockOf(t.startedAt)} · `), clock),
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => { const e = P.stopTimer(); if (e) toast(`✅ Saved: ${k.short} ${timeRange(e)} (${P.fmtDuration(P.minutesOf(e))})`, { tone: 'success' }); } }, '■ Stop & save'),
      h('button', { class: 'btn btn-ghost btn-sm', onClick: async () => { if (await confirm('Throw this timer away without saving it?', { okLabel: 'Discard' })) P.cancelTimer(); } }, 'Discard'));
  };

  // ---- Day recap ("what did I do on this day?") -------------------------------------------------------------------
  let recapDate = null; // the day being looked at; not saved, so the page opens on today
  const dayRecap = () => {
    const today = D.today();
    const date = recapDate && recapDate <= today ? recapDate : today;
    const go = (d) => { recapDate = d > today ? today : d; CC.app.render(); };
    const r = P.dayRecap(date);
    const kinds = Object.entries(r.summary.kinds).sort((a, b) => b[1] - a[1]);
    const dateIn = h('input', { class: 'input input-sm', type: 'date', value: date, max: today, 'aria-label': 'Pick a day', onChange: (e) => e.target.value && go(e.target.value) });
    const empty = !r.entries.length && !r.auto.length;
    return h('section', { class: 'panel' },
      CC.ui.sectionHead(`📆 ${date === today ? 'Today' : D.fmt(date, { weekday: true })} recap`,
        h('div', { class: 'row pg-recap-nav' },
          h('button', { class: 'icon-btn sm', 'aria-label': 'Previous day', onClick: () => go(D.addDays(date, -1)) }, '‹'),
          dateIn,
          h('button', { class: 'icon-btn sm', 'aria-label': 'Next day', disabled: date >= today, onClick: () => go(D.addDays(date, 1)) }, '›'),
          date !== today ? h('button', { class: 'btn btn-ghost btn-sm', onClick: () => go(today) }, 'Today') : null)),
      empty ? h('p', { class: 'muted-text' }, date === today
        ? 'Nothing yet today. Log something above, or start a timer while you work. Changes you make to projects show up here too.'
        : 'Nothing was logged on this day.') : null,
      !empty ? h('div', { class: 'chip-row' },
        r.minutes ? badge(`⏱️ ${P.fmtDuration(r.minutes)} tracked`, 'green') : null,
        Object.entries(r.minutesByKind).sort((a, b) => b[1] - a[1]).map(([k, m]) => badge(`${kindInfo(k).icon} ${P.fmtDuration(m)} ${kindInfo(k).short.toLowerCase()}`, 'muted')),
        kinds.filter(([k]) => !r.minutesByKind[k]).map(([k, n]) => badge(`${kindInfo(k).icon} ${n} ${kindInfo(k).short}${n === 1 ? '' : 's'}`, 'muted'))) : null,
      r.entries.length ? h('div', { class: 'pg-timeline' }, r.entries.map((e) => h('button', { class: 'pg-tl-row', onClick: () => logForm({}, e) },
        h('span', { class: 'pg-tl-time' }, timeRange(e) || h('span', { class: 'muted-text' }, 'no time')),
        h('span', { class: 'pg-tl-what' }, h('span', { class: 'row-icon' }, kindInfo(e.kind).icon),
          h('b', null, kindInfo(e.kind).short + (e.count > 1 ? ` ×${e.count}` : '')),
          e.title ? h('span', null, e.title) : null,
          CC.ui.platformIcons(e.platforms)),
        h('span', { class: 'pg-tl-dur' }, P.fmtDuration(P.minutesOf(e)))))) : null,
      r.auto.length ? h('details', { class: 'pg-recap-auto', open: !r.entries.length },
        h('summary', null, `🤖 Also done in the app (${r.auto.length})`),
        h('div', { class: 'pg-timeline' }, r.auto.map((a) => h('div', { class: 'pg-tl-row is-auto' },
          h('span', { class: 'pg-tl-time' }, D.fmtTime(a.time)),
          h('span', { class: 'pg-tl-what' }, a.type ? h('span', { class: 'row-icon' }, CC.typeInfo(a.type).icon || '•') : null, h('b', null, a.name), h('span', { class: 'muted-text' }, a.message)))))) : null);
  };

  const render = (el) => {
    const today = D.today();
    const weekStart = D.startOfWeek(today, CC.settings().weekStartsOn);
    const monthStart = D.startOfMonth(today);
    const week = P.summary(weekStart, D.addDays(weekStart, 6));
    const month = P.summary(monthStart, D.addDays(D.addMonths(monthStart, 1), -1));
    const todays = P.summary(today, today);
    const streak = P.activeStreak();
    const pubStreak = P.publishStreak();

    // One-tap logging
    el.appendChild(h('section', { class: 'panel pg-quicklog' },
      CC.ui.sectionHead('What did you do today?', todays.total ? badge(`${todays.total} logged today`, 'green') : null),
      h('div', { class: 'pg-quick-grid' }, CC.LOG_KINDS.map((k) => h('button', { class: 'pg-quick', onClick: () => logForm({ kind: k.key }) },
        h('span', { class: 'pg-quick-icon' }, k.icon), h('span', null, k.label), todays.kinds[k.key] ? h('span', { class: 'pg-quick-n' }, todays.kinds[k.key]) : null))),
      h('div', { class: 'pg-timer-row' }, timerBar())));
    el.appendChild(dayRecap());

    el.appendChild(h('div', { class: 'stat-grid' },
      h('div', { class: ['stat', !streak && 'is-zero', streak && 'stat-orange'] }, h('span', { class: 'stat-icon' }, '🔥'), h('span', { class: 'stat-value' }, streak), h('span', { class: 'stat-label' }, 'Day streak (anything logged)')),
      h('div', { class: ['stat', !pubStreak && 'is-zero'] }, h('span', { class: 'stat-icon' }, '📤'), h('span', { class: 'stat-value' }, pubStreak), h('span', { class: 'stat-label' }, 'Day posting streak')),
      h('div', { class: ['stat', !week.total && 'is-zero', 'stat-blue'] }, h('span', { class: 'stat-icon' }, '📅'), h('span', { class: 'stat-value' }, week.total), h('span', { class: 'stat-label' }, 'Logged this week')),
      h('div', { class: ['stat', !(week.kinds.short) && 'is-zero'] }, h('span', { class: 'stat-icon' }, '⚡'), h('span', { class: 'stat-value' }, week.kinds.short || 0), h('span', { class: 'stat-label' }, 'Shorts this week')),
      h('div', { class: ['stat', !(week.kinds.video) && 'is-zero'] }, h('span', { class: 'stat-icon' }, '🎬'), h('span', { class: 'stat-value' }, week.kinds.video || 0), h('span', { class: 'stat-label' }, 'Videos this week'))));

    el.appendChild(h('div', { class: 'pg-two' }, habitsPanel(), breakdown(month, `📊 ${D.MONTHS_LONG[D.parse(today).getMonth()]} by platform`)));
    el.appendChild(heatmap());
    el.appendChild(recent());
  };

  return { render, logForm };
})();

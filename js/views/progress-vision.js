// Progression → Vision Board: a yearly manifestation board (default 2027) with a theme line, goals (which can
// track a channel's numbers automatically) and inspiration photos picked from the device.
CC.progressVision = (() => {
  const { h, toast, emptyState, menu, confirm, modal, field, select } = CC.ui;
  const D = CC.dates;
  const P = CC.progress;
  const st = CC.store;
  const K = () => CC.viewkit;
  const UI = CC.progressUI;

  const year = () => K().viewState('progress', { visionYear: CC.VISION_YEAR_DEFAULT }).visionYear || CC.VISION_YEAR_DEFAULT;

  // ---- Photos -----------------------------------------------------------------------------------------------
  let busy = false;
  const addPhotos = async (files, yr) => {
    const list = [...files].filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i.test(f.name));
    if (!list.length) return toast('Pick image files (photos, screenshots…)', { tone: 'error' });
    busy = true;
    toast(`Adding ${list.length} photo${list.length === 1 ? '' : 's'}…`);
    let ok = 0;
    for (const f of list) {
      try {
        const img = await P.compressImage(f);
        P.addVision({ year: yr, kind: 'photo', image: img.dataUrl, width: img.width, height: img.height, caption: '' });
        ok++;
      } catch (err) {
        console.error(err);
        toast(err.message || 'A photo could not be added', { tone: 'error' });
      }
    }
    busy = false;
    if (ok) toast(`✨ ${ok} photo${ok === 1 ? '' : 's'} added to your ${yr} board`, { tone: 'success' });
  };
  const pickPhotos = (yr) => {
    if (busy) return;
    const input = h('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' } });
    input.addEventListener('change', () => { if (input.files.length) addPhotos(input.files, yr); input.remove(); });
    document.body.appendChild(input);
    input.click();
  };

  const lightbox = (v) => {
    const items = P.visionItems(v.year).filter((x) => x.kind === 'photo' || x.kind === 'note');
    let i = Math.max(0, items.findIndex((x) => x.id === v.id));
    const stage = h('div', { class: 'pg-lightbox' });
    const draw = () => {
      const cur = items[i];
      CC.ui.clear(stage).append(
        cur.kind === 'photo' ? h('img', { src: P.imageUrl(cur), alt: cur.caption || 'Vision board photo' }) : h('div', { class: 'pg-note pg-note-big' }, cur.text),
        cur.caption ? h('p', { class: 'pg-lightbox-cap' }, cur.caption) : null,
        items.length > 1 ? h('div', { class: 'row pg-lightbox-nav' },
          h('button', { class: 'btn btn-ghost btn-sm', onClick: () => { i = (i - 1 + items.length) % items.length; draw(); } }, '‹ Prev'),
          h('span', { class: 'muted-text sm' }, `${i + 1} / ${items.length}`),
          h('button', { class: 'btn btn-ghost btn-sm', onClick: () => { i = (i + 1) % items.length; draw(); } }, 'Next ›')) : null);
    };
    draw();
    modal({ title: `✨ ${v.year} Vision`, wide: true, body: stage, actions: [{ label: 'Close', run: (c) => c() }] });
  };

  const noteForm = (yr, existing) => {
    const text = h('textarea', { class: 'input', rows: 4, value: existing ? existing.text : '', placeholder: 'e.g. "I am a full-time creator." · "100K subscribers." · "My community feels like home."' });
    modal({
      title: existing ? 'Edit affirmation' : '✍️ Add an affirmation or quote',
      body: field('Write it like it already happened', text),
      actions: [
        { label: 'Cancel', run: (c) => c() },
        { label: existing ? 'Save' : 'Add to board', primary: true, run: (c) => {
          const t = text.value.trim();
          if (!t) return text.classList.add('invalid');
          existing ? P.updateVision(existing.id, { text: t }) : P.addVision({ year: yr, kind: 'note', text: t });
          c();
        } },
      ],
    });
  };

  const boardItem = (v) => {
    const actions = h('div', { class: 'pg-tile-actions' },
      h('button', { class: 'icon-btn sm', 'aria-label': 'View large', onClick: () => lightbox(v) }, '⤢'),
      h('button', { class: 'icon-btn sm', 'aria-label': 'Options', onClick: (e) => menu(e, [
        v.kind === 'note' ? { label: 'Edit text', icon: '✏️', run: () => noteForm(v.year, v) } : null,
        { label: 'Move to another year', icon: '📆', run: () => {
          const yrs = [...new Set([...P.visionYears(), v.year - 1, v.year + 1])].sort();
          menu(e, yrs.filter((y) => y !== v.year).map((y) => ({ label: String(y), run: () => P.updateVision(v.id, { year: y }) })));
        } },
        '-',
        { label: 'Remove from board', icon: '🗑', danger: true, run: async () => { if (await confirm(v.kind === 'photo' ? 'Remove this photo from your vision board?' : 'Remove this affirmation?', { okLabel: 'Remove' })) P.removeVision(v.id); } },
      ]) }, '⋯'));
    if (v.kind === 'note') {
      return h('figure', { class: 'pg-tile pg-tile-note', dataset: { id: v.id } }, h('div', { class: 'pg-note', onClick: () => lightbox(v) }, v.text), actions);
    }
    return h('figure', { class: 'pg-tile', dataset: { id: v.id } },
      h('img', { src: P.imageUrl(v), alt: v.caption || 'Vision board photo', loading: 'lazy', width: v.width || null, height: v.height || null, onClick: () => lightbox(v) }),
      h('figcaption', null, h('input', { class: 'input-inline pg-cap', value: v.caption || '', placeholder: 'Add a caption…', 'aria-label': 'Photo caption', dataset: { fkey: `cap:${v.id}` },
        onChange: (e) => P.updateVision(v.id, { caption: e.target.value.trim() }) })),
      actions);
  };

  // ---- Goals ------------------------------------------------------------------------------------------------
  const goalForm = (yr, g) => {
    const chans = P.channels({ includeArchived: true });
    const text = h('input', { class: 'input', value: g ? g.text : '', placeholder: 'e.g. Reach 10K subscribers · Go full-time · Upload every week' });
    const chanSel = select([{ key: '', label: '— Not linked (I\'ll tick it off myself) —' }, ...chans.map((c) => ({ key: c.id, label: `${CC.platformInfo(c.platform).icon} ${c.name}` }))], g ? g.channelId || '' : '');
    const fieldSel = select(CC.METRIC_FIELDS.map((f) => ({ key: f.key, label: f.label })), g ? g.field || 'followers' : 'followers');
    const target = h('input', { class: 'input', type: 'number', min: 0, value: g && g.target != null ? g.target : '', placeholder: 'e.g. 10000', inputmode: 'numeric' });
    const linkBox = h('div', { class: 'form-grid' }, h('div', { class: 'form-cell half' }, field('Number', fieldSel)), h('div', { class: 'form-cell half' }, field('Target', target)));
    const sync = () => { linkBox.hidden = !chanSel.value; };
    chanSel.addEventListener('change', sync);
    sync();
    modal({
      title: g ? 'Edit goal' : `🎯 New ${yr} goal`,
      body: h('div', { class: 'stack' }, field('Goal', text),
        chans.length ? field('Track it automatically from a channel', chanSel, 'Its progress bar fills in whenever you log that channel\'s numbers') : h('p', { class: 'muted-text sm' }, 'Tip: add your channels in the Growth tab and goals like "10K subscribers" can track themselves.'),
        chans.length ? linkBox : null),
      actions: [
        g ? { label: 'Delete', danger: true, run: async (c) => { c(); if (await confirm(`Delete the goal "${g.text}"?`, { okLabel: 'Delete' })) P.removeVision(g.id); } } : null,
        { label: 'Cancel', run: (c) => c() },
        { label: g ? 'Save' : 'Add goal', primary: true, run: (c) => {
          const t = text.value.trim();
          if (!t) return text.classList.add('invalid');
          const linked = !!chanSel.value;
          const vals = { text: t, channelId: linked ? chanSel.value : null, field: linked ? fieldSel.value : null, target: linked ? target.value : null };
          g ? P.updateVision(g.id, vals) : P.addVision({ year: yr, kind: 'goal', ...vals });
          c();
        } },
      ].filter(Boolean),
    });
  };

  const goalsPanel = (yr) => {
    const goals = P.visionItems(yr, 'goal');
    const done = goals.filter((g) => g.done || (P.goalProgress(g) || {}).reached).length;
    const listEl = h('div', { class: 'pg-goals' }, goals.map((g) => {
      const prog = P.goalProgress(g);
      const reached = g.done || (prog && prog.reached);
      const chan = g.channelId ? st.get('channels', g.channelId) : null;
      return h('div', { class: ['pg-goal-row', reached && 'is-done'], dataset: { id: g.id } },
        h('span', { class: 'gl-handle', title: 'Drag to reorder', 'aria-hidden': 'true' }, '⋮⋮'),
        h('input', { type: 'checkbox', class: 'pg-goal-check', checked: !!reached, disabled: !!(prog && prog.auto && prog.reached), 'aria-label': `Mark "${g.text}" achieved`,
          onChange: (e) => { P.updateVision(g.id, { done: e.target.checked }); if (e.target.checked) toast('🌟 Manifested! Proud of you.', { tone: 'success' }); } }),
        h('div', { class: 'pg-goal-body' },
          h('button', { class: 'link-btn pg-goal-text', onClick: () => goalForm(yr, g) }, g.text),
          prog && prog.auto ? h('div', { class: 'stack-sm' },
            UI.progressBar(prog.pct, { tone: prog.reached ? 'green' : 'accent', label: `${g.text} progress` }),
            h('span', { class: 'muted-text sm' }, `${P.fmtNum(prog.value, g.field)} / ${P.fmtNum(g.target, g.field)} ${(CC.byKey(CC.METRIC_FIELDS, g.field) || {}).short || ''}${chan ? ` · ${chan.name}` : ''} · ${Math.round(prog.pct * 100)}%`)) : null));
    }));
    const add = h('input', { class: 'input capture-input', placeholder: `＋ Add a ${yr} goal and press Enter`, dataset: { fkey: 'vision-goal-add' }, 'aria-label': 'New goal',
      onKeydown: (e) => { if (e.key === 'Enter' && e.target.value.trim()) { P.addVision({ year: yr, kind: 'goal', text: e.target.value.trim() }); e.target.value = ''; } } });
    const panel = h('section', { class: 'panel' },
      CC.ui.sectionHead(`🎯 ${yr} goals`, goals.length ? h('span', { class: 'muted-text sm' }, `${done} of ${goals.length} achieved`) : null),
      goals.length ? UI.progressBar(goals.length ? done / goals.length : 0, { tone: 'green', label: 'Goals achieved' }) : null,
      listEl, add,
      h('button', { class: 'btn btn-ghost btn-sm', style: { alignSelf: 'flex-start' }, onClick: () => goalForm(yr) }, '🔗 Add a goal that tracks a channel'));
    if (window.Sortable && goals.length > 1) window.Sortable.create(listEl, { handle: '.gl-handle', animation: 150, ghostClass: 'drag-ghost', onEnd: () => P.reorderVision([...listEl.children].map((x) => x.dataset.id)) });
    return panel;
  };

  // ---- Render -----------------------------------------------------------------------------------------------
  const render = (el) => {
    const yr = year();
    const years = [...new Set([...P.visionYears(), yr])].sort();
    const items = P.visionItems(yr).filter((v) => v.kind === 'photo' || v.kind === 'note');
    const intro = P.introFor(yr);
    const daysTo = D.diffDays(D.today(), `${yr}-01-01`);
    const countdown = daysTo > 0 ? `${daysTo} day${daysTo === 1 ? '' : 's'} until ${yr} begins` : yr === Number(D.today().slice(0, 4)) ? `${D.diffDays(D.today(), `${yr}-12-31`)} days left in ${yr}` : null;

    el.appendChild(h('div', { class: 'toolbar' },
      h('div', { class: 'chip-row' }, years.map((y) => h('button', { class: ['chip', y === yr && 'chip-on'], onClick: () => K().setViewState('progress', { visionYear: y }) }, String(y))),
        h('button', { class: 'chip', title: 'Start a board for the next year', onClick: () => K().setViewState('progress', { visionYear: Math.max(...years) + 1 }) }, '＋')),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn btn-primary', onClick: () => pickPhotos(yr) }, '📷 Add photos'),
        h('button', { class: 'btn btn-ghost', onClick: () => noteForm(yr) }, '✍️ Affirmation'))));

    el.appendChild(h('section', { class: 'pg-hero' },
      h('div', { class: 'pg-hero-year' }, String(yr)),
      h('div', { class: 'pg-hero-body' },
        h('div', { class: 'pg-hero-label' }, `My ${yr} manifestation`, countdown ? h('span', { class: 'pg-hero-count' }, ` · ${countdown}`) : null),
        h('textarea', { class: 'pg-hero-text', rows: 2, value: intro ? intro.text : '', placeholder: `Write your ${yr} vision in one or two lines — e.g. "The year I go full-time and my channel becomes a community."`,
          'aria-label': `${yr} vision statement`, dataset: { fkey: `vision-intro:${yr}` }, onChange: (e) => P.setIntro(yr, e.target.value.trim()) }))));

    el.appendChild(goalsPanel(yr));

    const board = h('section', { class: 'pg-board', dataset: { keepScroll: 'pg-board' } }, items.map(boardItem));
    // Drop photos straight from the desktop onto the page.
    const zone = h('div', { class: 'pg-dropzone',
      onDragover: (e) => { if ([...(e.dataTransfer.types || [])].includes('Files')) { e.preventDefault(); zone.classList.add('over'); } },
      onDragleave: () => zone.classList.remove('over'),
      onDrop: (e) => { e.preventDefault(); zone.classList.remove('over'); if (e.dataTransfer.files.length) addPhotos(e.dataTransfer.files, yr); },
    }, items.length ? board : emptyState('🌠', `Start your ${yr} vision board`, 'Add photos from your computer, iPad or phone — the setup you want, the milestone screenshot you\'ll post, places, people, vibes. Or drag images straight onto this page.', { label: '📷 Add photos', run: () => pickPhotos(yr) }));
    el.appendChild(zone);
    if (window.Sortable && items.length > 1) {
      window.Sortable.create(board, { animation: 150, ghostClass: 'drag-ghost', filter: 'input, button', preventOnFilter: false, delay: 150, delayOnTouchOnly: true,
        onEnd: () => P.reorderVision([...board.children].map((x) => x.dataset.id)) });
    }
  };

  return { render, pickPhotos };
})();

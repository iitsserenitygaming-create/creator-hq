// Progression → Creators I Love: profile cards for fellow creators (photo, socials + follower growth, brand deals,
// keywords, consistency, what they do well) and a "what they have in common" panel to learn how creators thrive.
CC.progressCreators = (() => {
  const { h, toast, emptyState, menu, confirm, modal, field, select, chipToggle, badge, clear } = CC.ui;
  const D = CC.dates;
  const C = CC.creators;
  const P = CC.progress;
  const K = () => CC.viewkit;
  const UI = CC.progressUI;

  const pf = (k) => CC.platformInfo(k);
  // Like CC.ui.field but a <div>: a <label> around chip buttons would toggle the first chip when its text is clicked.
  const group = (label, control) => h('div', { class: 'field' }, h('span', { class: 'field-label' }, label), control);
  const fmtMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }); };
  const initials = (name) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
  const avatar = (c, size = 'md') => (c.photo
    ? h('img', { class: `cr-avatar cr-avatar-${size}`, src: P.imageUrl({ id: `cr:${c.id}`, image: c.photo }), alt: '' })
    : h('span', { class: `cr-avatar cr-avatar-${size} cr-avatar-blank`, 'aria-hidden': 'true' }, initials(c.name)));
  const consistencyInfo = (k) => CC.byKey(CC.CREATOR_CONSISTENCY, k);
  const dayLabels = (days) => CC.WEEKDAYS.filter((d) => (days || []).includes(d.key)).map((d) => d.label).join(' · ');
  const linkify = (text) => {
    const url = String(text).match(/https?:\/\/\S+/);
    if (!url) return text;
    const before = text.slice(0, url.index).trim();
    return h('span', null, before ? `${before} ` : '', h('a', { href: url[0], target: '_blank', rel: 'noopener' }, before ? '↗' : url[0]));
  };
  const toIdea = (text, c) => {
    const i = CC.actions.createIdea({ title: text, type: 'video', tags: ['inspiration'], description: `Inspired by ${c.name}` });
    toast('💡 Saved to your Idea Vault', { tone: 'success', action: { label: 'Open', run: () => CC.drawer.open('ideas', i.id) } });
  };

  // ---- Photo picker (click, drop or paste) ----------------------------------------------------------------------
  const photoPicker = (initial) => {
    let value = initial || '';
    const preview = h('div', { class: 'cr-photo-pick', tabindex: 0, role: 'button', 'aria-label': 'Choose a photo' });
    const draw = () => {
      clear(preview).append(value ? h('img', { src: value, alt: '' }) : h('span', null, '📷', h('small', null, 'Add photo')));
    };
    const take = async (file) => {
      if (!file || !(file.type.startsWith('image/') || /\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i.test(file.name || ''))) return toast('Pick an image file', { tone: 'error' });
      try { value = (await P.compressImage(file, { max: 480 })).dataUrl; draw(); }
      catch (err) { toast(err.message || 'That photo could not be read', { tone: 'error' }); }
    };
    const pick = () => {
      const input = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
      input.addEventListener('change', () => { if (input.files[0]) take(input.files[0]); input.remove(); });
      document.body.appendChild(input);
      input.click();
    };
    preview.addEventListener('click', pick);
    preview.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    preview.addEventListener('dragover', (e) => { e.preventDefault(); preview.classList.add('over'); });
    preview.addEventListener('dragleave', () => preview.classList.remove('over'));
    preview.addEventListener('drop', (e) => { e.preventDefault(); preview.classList.remove('over'); take(e.dataTransfer.files[0]); });
    preview.addEventListener('paste', (e) => { const f = [...(e.clipboardData.files || [])][0]; if (f) { e.preventDefault(); take(f); } });
    draw();
    const wrap = h('div', { class: 'cr-photo-wrap' }, preview,
      h('div', { class: 'stack-sm' },
        h('span', { class: 'muted-text sm' }, 'Click, drop or paste (Ctrl+V) a photo — a screenshot of their profile picture works great.'),
        h('button', { type: 'button', class: 'link-btn', onClick: () => { value = ''; draw(); } }, 'Remove photo')));
    wrap.getValue = () => value;
    return wrap;
  };

  // ---- Editable list of rows (socials, brand deals) -----------------------------------------------------------
  const rowList = (items, makeRow, blank, addLabel) => {
    const host = h('div', { class: 'cr-rows' });
    const rows = [];
    const add = (item) => {
      const r = makeRow(item);
      const el = h('div', { class: 'cr-row' }, r.el, h('button', { type: 'button', class: 'icon-btn sm', 'aria-label': 'Remove row', onClick: () => { el.remove(); rows.splice(rows.indexOf(r), 1); } }, '✕'));
      rows.push(r);
      host.appendChild(el);
    };
    items.forEach(add);
    const wrap = h('div', { class: 'stack-sm' }, host, h('button', { type: 'button', class: 'btn btn-ghost btn-sm', style: { alignSelf: 'flex-start' }, onClick: () => { add(blank()); host.lastChild.querySelector('input, select').focus(); } }, addLabel));
    wrap.getValue = () => rows.map((r) => r.value()).filter(Boolean);
    return wrap;
  };

  // ---- Add / edit form ------------------------------------------------------------------------------------------
  const creatorForm = (c, then) => {
    const v = c || {};
    const photo = photoPicker(v.photo);
    const name = h('input', { class: 'input', value: v.name || '', placeholder: 'Their creator name' });
    const niche = h('input', { class: 'input', value: v.niche || '', placeholder: 'e.g. Indie horror, cozy games, Let\'s Plays' });
    const tagline = h('input', { class: 'input', value: v.tagline || '', placeholder: 'Their vibe in one line' });
    const why = h('textarea', { class: 'input', rows: 2, value: v.why || '', placeholder: 'What drew you to them? What do you admire?' });

    const accounts = rowList(
      (v.accounts || []).map((a) => ({ ...a, followers: (C.latest(v.id, a.id) || {}).value ?? '' })),
      (a) => {
        const plat = select(CC.PLATFORMS.map((p) => ({ key: p.key, label: `${p.icon} ${p.label}` })), a.platform || 'youtube', { 'aria-label': 'Platform' });
        const handle = h('input', { class: 'input', value: a.handle || '', placeholder: '@handle', 'aria-label': 'Handle' });
        const url = h('input', { class: 'input', type: 'url', value: a.url || '', placeholder: 'Link (https://…)', 'aria-label': 'Link' });
        const fol = h('input', { class: 'input', type: 'number', min: 0, inputmode: 'numeric', value: a.followers ?? '', placeholder: 'Followers now', 'aria-label': 'Followers now' });
        const main = h('input', { type: 'checkbox', checked: !!a.main, 'aria-label': 'Main account' });
        return {
          el: h('div', { class: 'cr-row-fields cr-acct' }, plat, handle, url, fol, h('label', { class: 'row sm cr-main', title: 'Chart this account first' }, main, 'Main')),
          value: () => (handle.value.trim() || url.value.trim() || fol.value !== ''
            ? { id: a.id || CC.store.uid('acc'), platform: plat.value, handle: handle.value.trim(), url: url.value.trim(), main: main.checked, followers: fol.value } : null),
        };
      },
      () => ({ platform: 'youtube' }), '＋ Add a social account');

    const deals = rowList(v.deals || [], (d) => {
      const brand = h('input', { class: 'input', value: d.brand || '', placeholder: 'Brand / company', 'aria-label': 'Brand' });
      const kind = select(CC.DEAL_KINDS.map((k) => ({ key: k.key, label: `${k.icon} ${k.label}` })), d.kind || 'sponsor', { 'aria-label': 'Kind of deal' });
      const date = h('input', { class: 'input', type: 'month', value: d.date || '', 'aria-label': 'When' });
      const note = h('input', { class: 'input', value: d.note || '', placeholder: 'How they did it (optional)', 'aria-label': 'Note' });
      return {
        el: h('div', { class: 'cr-row-fields cr-deal' }, brand, kind, date, note),
        value: () => (brand.value.trim() ? { id: d.id || CC.store.uid('deal'), brand: brand.value.trim(), kind: kind.value, date: date.value, note: note.value.trim() } : null),
      };
    }, () => ({ kind: 'sponsor' }), '＋ Add a brand partnership');

    const keywords = h('input', { class: 'input', value: (v.keywords || []).join(', '), placeholder: 'e.g. scary, funny reactions, lore, cozy — comma separated' });
    const formats = chipToggle(CC.CREATOR_FORMATS, v.formats || [], () => {});
    const ppw = h('input', { class: 'input', type: 'number', min: 0, step: 'any', value: v.postsPerWeek ?? '', placeholder: 'e.g. 3' });
    const days = chipToggle(CC.WEEKDAYS, v.uploadDays || [], () => {});
    const consistency = select([{ key: '', label: '— Pick one —' }, ...CC.CREATOR_CONSISTENCY.map((x) => ({ key: x.key, label: `${x.icon} ${x.label}` }))], v.consistency || '');
    const postTime = h('input', { class: 'input', value: v.postTime || '', placeholder: 'e.g. 3 PM EST, streams 8–11 PM' });
    const strengths = h('textarea', { class: 'input', rows: 4, value: v.strengths || '', placeholder: 'One per line — e.g.\nHooks you in the first 5 seconds\nSame thumbnail style every time\nReplies to every comment' });
    const tryIdeas = h('textarea', { class: 'input', rows: 3, value: v.tryIdeas || '', placeholder: 'One per line — things you want to try in your own content' });
    const favorites = h('textarea', { class: 'input', rows: 3, value: v.favorites || '', placeholder: 'One per line — favorite videos/streams, with links' });
    const notes = h('textarea', { class: 'input', rows: 2, value: v.notes || '', placeholder: 'Anything else' });

    const sec = (title, ...kids) => h('section', { class: 'cr-form-sec' }, h('h3', null, title), ...kids);
    const half = (...kids) => h('div', { class: 'form-grid' }, kids.map((k) => h('div', { class: 'form-cell half' }, k)));
    modal({
      title: c ? `Edit ${c.name}` : '🌟 Add a creator you love',
      wide: true,
      body: h('div', { class: 'stack cr-form' },
        sec('👤 Who they are', h('div', { class: 'cr-form-top' }, photo, h('div', { class: 'stack' }, field('Name', name), half(field('Niche', niche), field('Tagline', tagline)))), field('Why I look up to them', why)),
        sec('📱 Socials & channels', h('p', { class: 'muted-text sm' }, 'Follower numbers are saved with today\'s date, so updating them later draws a growth line.'), accounts),
        sec('🤝 Brand partnerships', deals),
        sec('📅 Consistency', half(field('Posts per week (about)', ppw), field('How consistent are they?', consistency)), group('Usual upload / stream days', days), field('Usual time', postTime)),
        sec('🔑 Content', field('Keywords', keywords, 'Words that show up in their titles, tags or vibe'), group('Formats they use', formats)),
        sec('📚 Learn from them', field('What they do well', strengths), field('Ideas I want to try', tryIdeas), field('Favorite videos', favorites), field('Notes', notes))),
      actions: [
        { label: 'Cancel', run: (close) => close() },
        { label: c ? 'Save' : 'Add creator', primary: true, run: (close) => {
          if (!name.value.trim()) { name.classList.add('invalid'); name.focus(); return; }
          const accts = accounts.getValue();
          const vals = {
            name: name.value.trim(), photo: photo.getValue(), niche: niche.value.trim(), tagline: tagline.value.trim(), why: why.value.trim(),
            accounts: accts.map(({ followers, ...a }) => a), deals: deals.getValue(),
            keywords: keywords.value.split(',').map((s) => s.trim()).filter(Boolean), formats: formats.getValue(),
            postsPerWeek: ppw.value, uploadDays: days.getValue(), consistency: consistency.value, postTime: postTime.value.trim(),
            strengths: strengths.value.trim(), tryIdeas: tryIdeas.value.trim(), favorites: favorites.value.trim(), notes: notes.value.trim(),
          };
          const saved = c ? C.update(c.id, vals) : C.create(vals);
          // Log follower numbers that changed (or are new) under today's date.
          accts.forEach((a) => { if (a.followers !== '' && (C.latest(saved.id, a.id) || {}).value !== Number(a.followers)) C.logFollowers(saved.id, a.id, D.today(), a.followers); });
          close();
          toast(c ? 'Saved' : `🌟 ${saved.name} added`, { tone: 'success' });
          if (then) then(saved);
        } },
      ],
    });
  };

  // ---- Update follower numbers for everyone at once -------------------------------------------------------------
  const updateNumbers = (onlyId) => {
    const list = C.list().filter((c) => (!onlyId || c.id === onlyId) && (c.accounts || []).length);
    if (!list.length) return toast('Add a social account to a creator first', { tone: 'info' });
    const dateIn = h('input', { type: 'date', class: 'input', value: D.today(), max: D.today() });
    const inputs = [];
    const host = h('div', { class: 'pg-log-rows' });
    const draw = () => {
      clear(host);
      inputs.length = 0;
      list.forEach((c) => host.appendChild(h('div', { class: 'pg-log-row' },
        h('div', { class: 'pg-log-name' }, avatar(c, 'xs'), h('b', null, c.name)),
        h('div', { class: 'pg-log-fields' }, c.accounts.map((a) => {
          const prev = C.latest(c.id, a.id);
          const today = CC.store.get('creatorstats', `cs_${c.id}_${a.id}_${dateIn.value}`);
          const inp = h('input', { class: 'input', type: 'number', min: 0, inputmode: 'numeric', value: today ? today.followers : '', placeholder: prev ? `last: ${prev.value}` : '' });
          inputs.push({ c, a, inp, had: !!today });
          return field(`${pf(a.platform).icon} ${a.handle || pf(a.platform).label}`, inp);
        })))));
    };
    dateIn.addEventListener('change', draw);
    draw();
    modal({
      title: onlyId ? `📝 Update ${list[0].name}'s numbers` : '📝 Update creator numbers',
      wide: true,
      body: h('div', { class: 'stack' }, h('p', { class: 'muted-text sm' }, 'Peek at their profiles and copy the follower counts. Blank = skip. Doing this every week or month draws their growth line.'), field('Date', dateIn), host),
      actions: [
        { label: 'Cancel', run: (close) => close() },
        { label: 'Save numbers', primary: true, run: (close) => {
          let n = 0;
          inputs.forEach(({ c, a, inp, had }) => { if ((inp.value !== '' || had) && C.logFollowers(c.id, a.id, dateIn.value || D.today(), inp.value)) n++; });
          close();
          toast(n ? `Saved ${n} number${n === 1 ? '' : 's'} 📈` : 'Nothing changed', { tone: n ? 'success' : 'info' });
        } },
      ],
    });
  };

  // ---- Full profile -------------------------------------------------------------------------------------------
  const profile = (id) => {
    const c = C.get(id);
    if (!c) return;
    const cons = consistencyInfo(c.consistency);
    const lessonList = (text, empty) => {
      const items = C.lines(text);
      return items.length ? h('ul', { class: 'cr-lessons' }, items.map((t) => h('li', null, h('span', null, t),
        h('button', { class: 'btn btn-xs btn-ghost', title: 'Save this as an idea in your Idea Vault', onClick: () => toIdea(t, c) }, '💡 Idea Vault')))) : h('p', { class: 'muted-text sm' }, empty);
    };
    const accts = c.accounts || [];
    let close;
    const body = h('div', { class: 'stack cr-profile' },
      h('div', { class: 'cr-profile-head' }, avatar(c, 'lg'),
        h('div', { class: 'stack-sm' },
          h('h2', null, c.name),
          c.niche ? h('div', { class: 'muted-text' }, c.niche) : null,
          c.tagline ? h('div', { class: 'cr-tagline' }, `“${c.tagline}”`) : null,
          h('div', { class: 'row wrap' },
            accts.length ? badge(`👥 ${P.fmtNum(C.totalFollowers(c))} followers`, 'blue') : null,
            cons ? badge(`${cons.icon} ${cons.label}`, cons.tone) : null,
            (c.deals || []).length ? badge(`🤝 ${c.deals.length} brand deal${c.deals.length === 1 ? '' : 's'}`, 'purple') : null))),
      c.why ? h('div', { class: 'cr-why' }, h('b', null, '💖 Why I look up to them: '), c.why) : null,
      accts.length ? h('section', { class: 'stack-sm' }, h('h3', null, '📱 Socials'),
        h('div', { class: 'pg-table-wrap' }, h('table', { class: 'pg-table' },
          h('thead', null, h('tr', null, h('th', null, 'Platform'), h('th', null, 'Account'), h('th', null, 'Followers'), h('th', null, '30 days'), h('th', null, 'Updated'))),
          h('tbody', null, accts.map((a) => {
            const last = C.latest(c.id, a.id);
            const ch = C.change(c.id, a.id, 30);
            return h('tr', null, h('td', null, `${pf(a.platform).icon} ${pf(a.platform).label}`),
              h('td', null, a.url ? h('a', { href: a.url, target: '_blank', rel: 'noopener' }, a.handle || 'Open ↗') : a.handle || '—'),
              h('td', { class: 'num' }, last ? P.fmtNum(last.value) : '—'),
              h('td', { class: 'num' }, ch ? UI.deltaChip(ch, 'followers', 30) : '—'),
              h('td', null, last ? D.fmt(last.date, { year: true }) : '—'));
          }))))) : null,
      h('div', { class: 'cr-profile-grid' },
        h('section', { class: 'stack-sm' }, h('h3', null, '📅 Consistency'),
          h('div', null, c.postsPerWeek != null ? h('b', null, `~${c.postsPerWeek} post${c.postsPerWeek === 1 ? '' : 's'} a week`) : h('span', { class: 'muted-text' }, 'Posting rate not set')),
          c.uploadDays && c.uploadDays.length ? h('div', null, '🗓️ ', dayLabels(c.uploadDays)) : null,
          c.postTime ? h('div', null, '⏰ ', c.postTime) : null),
        h('section', { class: 'stack-sm' }, h('h3', null, '🔑 Content'),
          (c.formats || []).length ? h('div', { class: 'chip-row sm' }, c.formats.map((k) => { const f = CC.byKey(CC.CREATOR_FORMATS, k); return f ? h('span', { class: 'chip chip-xs' }, `${f.icon} ${f.label}`) : null; })) : null,
          (c.keywords || []).length ? h('div', { class: 'chip-row sm' }, c.keywords.map((k) => h('span', { class: 'cr-kw' }, `#${k}`))) : h('span', { class: 'muted-text sm' }, 'No keywords yet'))),
      (c.deals || []).length ? h('section', { class: 'stack-sm' }, h('h3', null, '🤝 Brand partnerships'),
        h('ul', { class: 'cr-deals' }, c.deals.slice().sort((a, b) => ((b.date || '') > (a.date || '') ? 1 : -1)).map((d) => {
          const k = CC.byKey(CC.DEAL_KINDS, d.kind) || CC.DEAL_KINDS[6];
          return h('li', null, h('span', { class: 'cr-deal-icon' }, k.icon), h('div', null, h('b', null, d.brand), h('span', { class: 'muted-text sm' }, ` · ${k.label}${d.date ? ` · ${fmtMonth(d.date)}` : ''}`), d.note ? h('div', { class: 'muted-text sm' }, d.note) : null));
        }))) : null,
      h('section', { class: 'stack-sm' }, h('h3', null, '📚 What they do well'), lessonList(c.strengths, 'Nothing noted yet — what makes their content work?')),
      C.lines(c.tryIdeas).length ? h('section', { class: 'stack-sm' }, h('h3', null, '🧪 Ideas I want to try'), lessonList(c.tryIdeas, '')) : null,
      C.lines(c.favorites).length ? h('section', { class: 'stack-sm' }, h('h3', null, '⭐ Favorite videos'), h('ul', { class: 'cr-favs' }, C.lines(c.favorites).map((t) => h('li', null, linkify(t))))) : null,
      c.notes ? h('section', { class: 'stack-sm' }, h('h3', null, '📝 Notes'), h('p', { class: 'cr-pre' }, c.notes)) : null);
    close = modal({
      title: `🌟 ${c.name}`, wide: true, body,
      actions: [
        accts.length ? { label: '📝 Update numbers', run: (cl) => { cl(); updateNumbers(c.id); } } : null,
        { label: 'Close', run: (cl) => cl() },
        { label: '✏️ Edit', primary: true, run: (cl) => { cl(); creatorForm(c, (saved) => profile(saved.id)); } },
      ].filter(Boolean),
    });
    return close;
  };

  // ---- Card ---------------------------------------------------------------------------------------------------
  const card = (c, chartPick) => {
    const accts = c.accounts || [];
    const withData = accts.filter((a) => C.series(c.id, a.id).length);
    const main = C.mainAccount(c);
    const acct = accts.find((a) => a.id === chartPick[c.id] && C.series(c.id, a.id).length) || (main && C.series(c.id, main.id).length ? main : withData[0]) || main;
    const pts = acct ? C.series(c.id, acct.id) : [];
    const total = C.totalFollowers(c);
    const cons = consistencyInfo(c.consistency);
    const lastDate = C.lastUpdated(c);
    const stale = lastDate ? D.diffDays(lastDate, D.today()) : null;
    return h('article', { class: 'pg-channel cr-card', dataset: { id: c.id } },
      h('div', { class: 'pg-ch-head' },
        h('span', { class: 'pg-ch-handle', title: 'Drag to reorder', 'aria-hidden': 'true' }, '⋮⋮'),
        h('button', { class: 'cr-card-open', onClick: () => profile(c.id), 'aria-label': `Open ${c.name}'s profile` }, avatar(c),
          h('div', { class: 'pg-ch-name' }, h('h3', null, c.name), h('div', { class: 'muted-text sm' }, c.niche || accts.map((a) => pf(a.platform).icon).join(' ') || 'Creator'))),
        h('button', { class: 'icon-btn sm', 'aria-label': `More for ${c.name}`, onClick: (e) => menu(e, [
          { label: 'Open profile', icon: '🌟', run: () => profile(c.id) },
          accts.length ? { label: 'Update numbers', icon: '📝', run: () => updateNumbers(c.id) } : null,
          { label: 'Edit', icon: '✏️', run: () => creatorForm(c) },
          '-',
          { label: 'Archive (hide)', icon: '🗄️', run: () => { C.update(c.id, { archived: true }); toast(`${c.name} archived`, { action: { label: 'Undo', run: () => C.update(c.id, { archived: false }) } }); } },
          { label: 'Delete', icon: '🗑', danger: true, run: async () => { if (await confirm(`Delete ${c.name}'s profile and follower history? This can't be undone.`, { okLabel: 'Delete' })) C.remove(c.id); } },
        ].filter(Boolean)) }, '⋯')),
      c.tagline ? h('div', { class: 'cr-tagline' }, `“${c.tagline}”`) : null,
      h('div', { class: 'pg-ch-stats' },
        h('div', null,
          h('div', { class: 'pg-big' }, accts.length && lastDate ? P.fmtNum(total) : '—'),
          h('div', { class: 'muted-text sm' }, `Total followers${accts.length > 1 ? ` · ${accts.length} accounts` : ''}`)),
        acct ? h('div', { class: 'pg-deltas' }, UI.deltaChip(C.change(c.id, acct.id, 7), 'followers', 7), UI.deltaChip(C.change(c.id, acct.id, 30), 'followers', 30)) : null),
      accts.length ? h('div', { class: 'cr-accts' }, accts.map((a) => {
        const last = C.latest(c.id, a.id);
        const on = acct && a.id === acct.id;
        return h('button', {
          class: ['cr-acct-chip', on && 'on'], title: `${pf(a.platform).label}${a.handle ? ` ${a.handle}` : ''} — show this account's growth`, 'aria-pressed': on ? 'true' : 'false',
          onClick: () => K().setViewState('progress', { creatorChart: { ...chartPick, [c.id]: a.id } }),
        }, pf(a.platform).icon, ' ', last ? P.fmtNum(last.value) : a.handle || pf(a.platform).label);
      })) : null,
      accts.length ? UI.lineChart(pts, { field: 'followers', label: `followers on ${acct ? pf(acct.platform).label : ''}` }) : h('div', { class: 'pg-chart-empty' }, 'Add their socials to track their growth'),
      h('div', { class: 'cr-facts' },
        cons ? badge(`${cons.icon} ${cons.label}`, cons.tone) : null,
        c.postsPerWeek != null ? h('span', null, `📅 ~${c.postsPerWeek}/week`) : null,
        (c.uploadDays || []).length ? h('span', { class: 'muted-text' }, dayLabels(c.uploadDays)) : null,
        (c.deals || []).length ? h('span', null, `🤝 ${c.deals.length} brand deal${c.deals.length === 1 ? '' : 's'}`) : null),
      (c.keywords || []).length ? h('div', { class: 'chip-row sm' }, c.keywords.slice(0, 8).map((k) => h('span', { class: 'cr-kw' }, `#${k}`)), c.keywords.length > 8 ? h('span', { class: 'muted-text sm' }, `+${c.keywords.length - 8}`) : null) : null,
      stale != null && stale >= 30 ? h('div', { class: 'pg-stale' }, `⏳ Numbers from ${D.agoLabel(stale)}`, h('button', { class: 'link-btn', onClick: () => updateNumbers(c.id) }, 'Update')) : null);
  };

  // ---- What thriving creators have in common ------------------------------------------------------------------
  const patternsPanel = (open) => {
    const p = C.patterns();
    const mine = CC.achievements.publishedDates().filter((d) => d > D.addDays(D.today(), -28)).length / 4;
    const dayName = (k) => (CC.byKey(CC.WEEKDAYS, k) || {}).label || k;
    const top = (arr, n, fmt) => arr.slice(0, n).map(([k, cnt]) => h('span', { class: 'chip chip-xs' }, fmt(k), h('span', { class: 'muted-text' }, ` ×${cnt}`)));
    const fact = (icon, title, ...body) => h('div', { class: 'cr-fact' }, h('div', { class: 'cr-fact-icon' }, icon), h('div', { class: 'stack-sm' }, h('b', null, title), ...body));
    const facts = [
      p.avgPostsPerWeek != null ? fact('📅', `They post ~${Math.round(p.avgPostsPerWeek * 10) / 10}× a week`,
        h('span', { class: 'muted-text sm' }, `Average of ${p.postsPerWeekCount} creator${p.postsPerWeekCount === 1 ? '' : 's'} · you: `, h('b', { class: mine >= p.avgPostsPerWeek ? 'pg-good' : 'pg-warn' }, `${Math.round(mine * 10) / 10}×/week`), ' (last 4 weeks)')) : null,
      p.rated ? fact('⏰', `${p.consistent} of ${p.rated} are consistent`, h('span', { class: 'muted-text sm' }, 'Showing up on a rhythm is what they share most.')) : null,
      p.days.length ? fact('🗓️', 'Favorite posting days', h('div', { class: 'chip-row sm' }, top(p.days, 4, dayName))) : null,
      p.keywords.length ? fact('🔑', 'Keywords that keep coming up', h('div', { class: 'chip-row sm' }, top(p.keywords, 10, (k) => `#${k}`))) : null,
      p.formats.length ? fact('🎬', 'Formats they use', h('div', { class: 'chip-row sm' }, top(p.formats, 5, (k) => { const f = CC.byKey(CC.CREATOR_FORMATS, k); return f ? `${f.icon} ${f.label}` : k; }))) : null,
      p.platforms.length ? fact('📱', 'Where they are', h('div', { class: 'chip-row sm' }, top(p.platforms, 6, (k) => `${pf(k).icon} ${pf(k).label}`))) : null,
      p.withDeals ? fact('🤝', `${p.withDeals} of ${p.creators} have brand deals`, h('div', { class: 'chip-row sm' }, top(p.dealKinds, 4, (k) => { const d = CC.byKey(CC.DEAL_KINDS, k); return d ? `${d.icon} ${d.label}` : k; }))) : null,
    ].filter(Boolean);
    const toggle = () => K().setViewState('progress', { creatorPatterns: !open });
    return h('section', { class: 'panel' },
      CC.ui.sectionHead('🧠 What thriving creators have in common', h('button', { class: 'btn btn-ghost btn-sm', 'aria-expanded': open ? 'true' : 'false', onClick: toggle }, open ? 'Hide' : 'Show')),
      open ? (facts.length ? h('div', { class: 'cr-facts-grid' }, facts) : h('p', { class: 'muted-text sm' }, 'Fill in posting rate, days, keywords and brand deals on your creators and the patterns show up here.')) : null,
      open && p.lessons.length ? h('div', { class: 'stack-sm' }, h('h3', null, '📚 Lessons from everyone'),
        h('ul', { class: 'cr-lessons' }, p.lessons.map((l) => h('li', null, avatar(l.creator, 'xs'), h('span', null, l.text, h('span', { class: 'muted-text sm' }, ` — ${l.creator.name}`)),
          h('button', { class: 'btn btn-xs btn-ghost', onClick: () => toIdea(l.text, l.creator) }, '💡 Idea Vault'))))) : null);
  };

  // ---- Render -------------------------------------------------------------------------------------------------
  const render = (el) => {
    const view = K().viewState('progress', { creatorChart: {}, creatorPatterns: true, creatorQuery: '' });
    const all = C.list();
    const archived = C.list({ includeArchived: true }).filter((c) => c.archived);
    const q = (view.creatorQuery || '').trim().toLowerCase();
    const shown = q ? all.filter((c) => [c.name, c.niche, c.tagline, ...(c.keywords || []), ...(c.accounts || []).map((a) => a.handle), ...(c.deals || []).map((d) => d.brand)].join(' ').toLowerCase().includes(q)) : all;

    el.appendChild(h('div', { class: 'toolbar' },
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn btn-primary', onClick: () => creatorForm() }, '＋ Add creator'),
        all.some((c) => (c.accounts || []).length) ? h('button', { class: 'btn btn-ghost', onClick: () => updateNumbers() }, '📝 Update numbers') : null,
        all.length > 3 ? h('input', { class: 'input', type: 'search', placeholder: 'Find by name, keyword, brand…', value: view.creatorQuery || '', 'aria-label': 'Filter creators', dataset: { fkey: 'creator-filter' }, style: { maxWidth: '240px' },
          onInput: (e) => K().setViewState('progress', { creatorQuery: e.target.value }) }) : null),
      archived.length ? h('button', { class: 'btn btn-ghost btn-sm', onClick: (e) => menu(e, archived.map((c) => ({ label: `Restore ${c.name}`, icon: '↩️', run: () => C.update(c.id, { archived: false }) }))) }, `🗄️ Archived (${archived.length})`) : null));

    if (!all.length) {
      el.appendChild(emptyState('🌟', 'Learn from the creators you love', 'Add creators who inspire you — their photo, socials, brand deals, keywords and how often they post. Track their growth like your own, and see what the ones who thrive have in common.', { label: '＋ Add your first creator', run: () => creatorForm() }));
      return;
    }
    el.appendChild(patternsPanel(view.creatorPatterns !== false));
    if (!shown.length) { el.appendChild(h('p', { class: 'muted-text' }, `No creator matches “${view.creatorQuery}”.`)); return; }
    const grid = h('div', { class: 'pg-channels' }, shown.map((c) => card(c, view.creatorChart || {})));
    el.appendChild(grid);
    if (window.Sortable && !q) window.Sortable.create(grid, { handle: '.pg-ch-handle', animation: 150, ghostClass: 'drag-ghost', onEnd: () => C.reorder([...grid.children].map((x) => x.dataset.id)) });
  };

  return { render, profile, creatorForm };
})();

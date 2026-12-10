// Settings (§36) including backup / restore (§26) and demo data controls (§35).
CC.views.settings = (() => {
  const { h, toast, confirm, select, chipToggle, field } = CC.ui;
  const D = CC.dates;
  const st = CC.store;
  const K = () => CC.viewkit;

  const num = (value, onChange, min = 0, max = 365) => h('input', { class: 'input num', type: 'number', min, max, value, onChange: (e) => {
    const n = Math.max(min, Math.min(max, parseInt(e.target.value, 10)));
    if (Number.isNaN(n)) return CC.app.render();
    onChange(n);
  } });

  const checklistEditor = (s) => h('div', { class: 'stack' }, Object.entries(s.checklists).map(([key, items]) => field(`${key[0].toUpperCase() + key.slice(1)} checklist (one item per line)`,
    h('textarea', { class: 'input', rows: Math.min(14, items.length + 1), value: items.join('\n'), onChange: (e) => CC.updateSettings({ checklists: { ...s.checklists, [key]: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean) } }) }))),
  h('button', { class: 'btn btn-ghost btn-sm', onClick: async () => { if (await confirm('Restore the default checklist templates?', { okLabel: 'Restore defaults', danger: false })) CC.updateSettings({ checklists: CC.DEFAULT_CHECKLISTS }); } }, '↺ Restore default templates'));

  const importFile = () => {
    const input = h('input', { type: 'file', accept: 'application/json,.json', style: { display: 'none' } });
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.remove();
      if (!file) return;
      try {
        const data = CC.backup.parse(await file.text());
        const n = ['projects', 'games', 'ideas', 'releases', 'tasks'].reduce((a, c) => a + data[c].length, 0);
        if (!(await confirm(`Restore this backup (${n} items)? It REPLACES everything currently in the app. Tip: export a backup of your current data first.`, { okLabel: 'Replace my data' }))) return;
        await st.replaceAll(data);
        CC.app.applyTheme();
        CC.drawer.close();
        toast('Backup restored ✓', { tone: 'success' });
      } catch (err) {
        toast('Import failed: ' + err.message, { tone: 'error', timeout: 7000 });
      }
    });
    document.body.appendChild(input);
    input.click();
  };

  // ---- Cloud sync (PC ⇄ iPad) -------------------------------------------------------------------------------
  // Typed values live here so a re-render (autosave, incoming sync) never wipes a half-typed form.
  const form = { url: '', key: '', email: '', password: '', busy: false, editServer: false };
  let statusLine = null;
  let renderedLinked = null;

  const ago = (t) => {
    if (!t) return 'not yet';
    const s = Math.round((Date.now() - t) / 1000);
    if (s < 10) return 'just now';
    if (s < 60) return `${s} seconds ago`;
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    return new Date(t).toLocaleString();
  };
  const statusText = (s) => {
    const pending = CC.sync.pendingCount();
    if (s.state === 'offline') return `📴 Offline. ${pending ? pending + ' change(s) will upload when you are back online.' : 'Changes will sync when you are back online.'}`;
    if (s.state === 'error') return `⚠️ ${s.error}${pending ? ` · ${pending} change(s) waiting` : ''}`;
    if (s.state === 'syncing' || s.state === 'pending') return '☁️ Syncing…';
    return `☁️ Up to date · last synced ${ago(s.lastSync)}`;
  };
  CC.sync.onStatus((s) => {
    if (CC.app.route.name !== 'settings') return;
    if (renderedLinked !== CC.sync.isLinked()) return CC.app.render();
    if (statusLine) {
      statusLine.textContent = statusText(s);
      const dot = statusLine.parentElement && statusLine.parentElement.querySelector('.sync-dot');
      if (dot) dot.className = ['sync-dot', s.state === 'offline' && 'offline', s.state === 'error' && 'error'].filter(Boolean).join(' ');
    }
  });

  const withBusy = async (fn) => {
    if (form.busy) return;
    form.busy = true;
    CC.app.render();
    try { await fn(); } catch (err) { toast(err.message || String(err), { tone: 'error', timeout: 8000 }); }
    finally { form.busy = false; CC.app.render(); }
  };

  const localCount = () => ['projects', 'games', 'ideas', 'releases', 'tasks', 'events'].reduce((a, c) => a + st.all(c).length, 0);

  // First connection of this device: decide how its data and the cloud's data come together.
  const connectDevice = () => withBusy(async () => {
    const cloud = await CC.sync.inspectCloud();
    if (cloud.isEmpty) {
      await CC.sync.link('upload', cloud);
      toast('☁️ Connected. This device\'s data is now in the cloud.', { tone: 'success', timeout: 6000 });
      return;
    }
    const cloudItems = cloud.live.filter((r) => r.coll !== 'meta').length;
    const mine = localCount();
    const choice = await new Promise((resolve) => {
      let chosen = false;
      const pick = (v) => (close) => { chosen = true; resolve(v); close(); };
      CC.ui.modal({
        title: '☁️ Your cloud already has data',
        body: h('div', { class: 'stack' },
          h('p', null, `The cloud has ${cloudItems} item(s), probably from your other device. This device has ${mine} item(s).`),
          h('p', { class: 'muted-text sm' }, h('b', null, 'Use cloud data'), ' replaces what is on this device with the cloud copy. This is right for a new device, or one that only has demo data.'),
          h('p', { class: 'muted-text sm' }, h('b', null, 'Merge both'), ' keeps everything from both. If the same item exists on both, the cloud version wins.')),
        onClose: () => !chosen && resolve(null),
        actions: [
          { label: 'Cancel', run: pick(null) },
          { label: '🔀 Merge both', run: pick('merge') },
          { label: '☁️ Use cloud data', primary: true, run: pick('cloud') },
        ],
      });
    });
    if (!choice) return;
    await CC.sync.link(choice, cloud);
    CC.app.applyTheme();
    CC.drawer.close();
    toast(choice === 'cloud' ? '☁️ Connected. This device now shows your cloud data.' : '☁️ Connected. Both sets of data are merged.', { tone: 'success', timeout: 6000 });
  });

  const syncSection = () => {
    const sec = h('section', { class: 'panel settings' }, h('h2', null, '☁️ Sync between devices'));
    const box = h('div', { class: 'sync-box' });
    sec.appendChild(box);
    const cfg = CC.sync.config();
    const user = CC.sync.user();
    renderedLinked = CC.sync.isLinked();
    statusLine = null;
    const input = (k, attrs) => h('input', { class: 'input', value: form[k], 'data-fkey': 'sync-' + k, onInput: (e) => { form[k] = e.target.value; }, ...attrs });

    // 1. Not set up: where is the cloud database?
    if (!CC.sync.isConfigured() || form.editServer) {
      if (!form.url && !form.key) { form.url = cfg.url; form.key = cfg.key; }
      box.append(
        h('p', { class: 'muted-text sm' }, 'Keep this PC and your iPad (or any other device) in sync through a free Supabase database. Your data stays on each device too, so the app still works offline.'),
        h('ol', { class: 'sync-steps' },
          h('li', null, 'Create a free project at ', h('code', null, 'supabase.com'), '.'),
          h('li', null, 'In its ', h('b', null, 'SQL Editor'), ', paste and run the file ', h('code', null, 'supabase-setup.sql'), ' from the app folder.'),
          h('li', null, 'In ', h('b', null, 'Project Settings → API'), ', copy the ', h('b', null, 'Project URL'), ' and the ', h('b', null, 'publishable / anon'), ' key (never the secret one).')),
        h('div', { class: 'settings-grid' },
          field('Project URL', input('url', { type: 'url', placeholder: 'https://xxxx.supabase.co', autocomplete: 'off' })),
          field('Publishable (anon) key', input('key', { type: 'text', placeholder: 'sb_publishable_… or eyJ…', autocomplete: 'off', spellcheck: 'false' }))),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn btn-primary', onClick: () => {
            if (!/^https:\/\/.+/.test(form.url.trim()) || !form.key.trim()) return toast('Enter the https:// project URL and the key.', { tone: 'error' });
            CC.sync.setConfig(form.url, form.key);
            form.editServer = false;
            CC.app.render();
          } }, 'Save'),
          form.editServer ? h('button', { class: 'btn btn-ghost', onClick: () => { form.editServer = false; CC.app.render(); } }, 'Cancel') : null));
      return sec;
    }

    // 2. Set up but not signed in.
    if (!user) {
      const go = (fn, done) => withBusy(async () => {
        if (!form.email.trim() || form.password.length < 6) throw new Error('Enter your email and a password of at least 6 characters.');
        const s = await fn(form.email.trim(), form.password);
        form.password = '';
        if (!s) { toast('Account created. Check your email for a confirmation link, then come back and sign in.', { tone: 'success', timeout: 10000 }); return; }
        done && toast(done, { tone: 'success' });
      });
      box.append(
        h('p', { class: 'muted-text sm' }, 'Sign in with the same account on every device. First time? Create an account here on one device, then sign in with it on the others.'),
        h('div', { class: 'settings-grid' },
          field('Email', input('email', { type: 'email', autocomplete: 'username', placeholder: 'you@example.com' })),
          field('Password', input('password', { type: 'password', autocomplete: 'current-password', onKeydown: (e) => { if (e.key === 'Enter') go(CC.sync.signIn); } }))),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn btn-primary', disabled: form.busy, onClick: () => go(CC.sync.signIn) }, form.busy ? 'Working…' : 'Sign in'),
          h('button', { class: 'btn btn-ghost', disabled: form.busy, onClick: () => go(CC.sync.signUp, 'Account created and signed in.') }, 'Create account'),
          h('button', { class: 'link-btn', onClick: () => { form.editServer = true; form.url = cfg.url; form.key = cfg.key; CC.app.render(); } }, 'Change sync server')));
      return sec;
    }

    // 3. Signed in, but this device hasn't joined its data to the account yet.
    if (!CC.sync.isLinked()) {
      box.append(
        h('div', { class: 'sync-who' }, h('span', null, `Signed in as `, h('b', null, user.email))),
        h('p', { class: 'muted-text sm' }, 'One last step: connect this device. If the cloud is empty, this device\'s data is uploaded. If it already has data, you\'ll choose to use the cloud copy or merge.'),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn btn-primary', disabled: form.busy, onClick: connectDevice }, form.busy ? 'Connecting…' : '🔗 Connect this device'),
          h('button', { class: 'btn btn-ghost', onClick: () => CC.sync.signOut() }, 'Sign out')));
      return sec;
    }

    // 4. Syncing.
    const s = CC.sync.status;
    statusLine = h('span', { class: 'muted-text sm' }, statusText(s));
    box.append(
      h('div', { class: 'sync-who' },
        h('span', { class: ['sync-dot', s.state === 'offline' && 'offline', s.state === 'error' && 'error'] }),
        h('span', null, 'Syncing as ', h('b', null, user.email)), statusLine),
      h('p', { class: 'muted-text sm' }, 'Changes upload within a second or two and other devices pick them up within about 10 seconds, or as soon as you switch back to the app. Sign in with the same account on your iPad to share everything.'),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn btn-primary', onClick: () => CC.sync.syncNow({ force: true }) }, '↻ Sync now'),
        h('button', { class: 'btn btn-ghost', onClick: async () => {
          if (!(await confirm('Stop syncing this device? Its data stays here, and nothing is deleted from the cloud.', { okLabel: 'Sign out', danger: false }))) return;
          await CC.sync.signOut();
          toast('Signed out of sync');
        } }, 'Sign out')));
    return sec;
  };

  const render = (el) => {
    const s = CC.settings();
    const set = (patch) => CC.updateSettings(patch);
    el.appendChild(K().pageHead('⚙️ Settings', CC.sync.isLinked()
      ? `Data is stored on this device (${st.backendName}) and synced to the cloud.`
      : `Data is stored locally in this browser (${st.backendName}). Export backups regularly.`));
    el.appendChild(syncSection());

    el.appendChild(h('section', { class: 'panel settings' }, h('h2', null, '🎨 General'),
      h('div', { class: 'settings-grid' },
        field('Theme', select([{ key: 'dark', label: '🌙 Dark' }, { key: 'light', label: '☀️ Light' }, { key: 'pink', label: '🌸 Pink' }], s.theme, { onChange: (e) => { set({ theme: e.target.value }); CC.app.applyTheme(); } })),
        field('Default calendar view', select([{ key: 'month', label: 'Month' }, { key: 'week', label: 'Week' }, { key: 'day', label: 'Day' }], s.defaultCalendarView, { onChange: (e) => { set({ defaultCalendarView: e.target.value }); CC.viewkit.viewState('calendar', {}).view = e.target.value; } })),
        field('Week starts on', select([{ key: '0', label: 'Sunday' }, { key: '1', label: 'Monday' }], String(s.weekStartsOn), { onChange: (e) => set({ weekStartsOn: Number(e.target.value) }) }))),
      field('Default platforms for new projects', chipToggle(CC.PLATFORMS.map((p) => ({ key: p.key, label: p.label, icon: p.icon })), s.defaultPlatforms, (v) => set({ defaultPlatforms: v }))),
      field('Content types offered in Quick Add forms', chipToggle(CC.PROJECT_TYPES.map((t) => ({ key: t.key, label: t.label, icon: t.icon })), s.enabledTypes, (v) => set({ enabledTypes: v.length ? v : ['video'] })))));

    el.appendChild(h('section', { class: 'panel settings' }, h('h2', null, '⏰ Deadline urgency'),
      h('p', { class: 'muted-text sm' }, 'Days remaining at or below which each color starts. More than the yellow value = green.'),
      h('div', { class: 'settings-grid' },
        field('🟡 Yellow starts at (days)', num(s.urgency.yellow, (n) => set({ urgency: { ...s.urgency, yellow: Math.max(n, s.urgency.orange + 1) } }), 1)),
        field('🟠 Orange starts at (days)', num(s.urgency.orange, (n) => set({ urgency: { ...s.urgency, orange: Math.min(Math.max(n, s.urgency.red + 1), s.urgency.yellow - 1) } }), 1)),
        field('🔴 Red starts at (days)', num(s.urgency.red, (n) => set({ urgency: { ...s.urgency, red: Math.min(n, s.urgency.orange - 1) } }), 0)))));

    el.appendChild(h('section', { class: 'panel settings' }, h('h2', null, '🕸️ Detectors'),
      h('div', { class: 'settings-grid' },
        field('Needs Attention after (days inactive)', num(s.forgotten.attention, (n) => set({ forgotten: { ...s.forgotten, attention: Math.min(n, s.forgotten.forgotten) } }), 1)),
        field('Forgotten after (days)', num(s.forgotten.forgotten, (n) => set({ forgotten: { ...s.forgotten, forgotten: Math.max(n, s.forgotten.attention) } }), 1)),
        field('Stale after (days)', num(s.forgotten.stale, (n) => set({ forgotten: { ...s.forgotten, stale: Math.max(n, s.forgotten.forgotten) } }), 1)),
        field('Unused footage after (days)', num(s.unusedFootageDays, (n) => set({ unusedFootageDays: n }), 0)),
        field('Short opportunity after (days)', num(s.shortOpportunityDays, (n) => set({ shortOpportunityDays: n }), 0), '0 = flag right after streaming/publishing')),
      h('div', { class: 'row wrap' },
        h('span', { class: 'muted-text sm' }, `${st.all('alerts').length} snoozed/dismissed alert(s).`),
        h('button', { class: 'btn btn-ghost btn-sm', onClick: async () => { if (await confirm('Un-snooze and un-dismiss every alert?', { okLabel: 'Reset alerts', danger: false })) { CC.actions.clearSnoozes(); toast('Alerts reset'); } } }, '↺ Reset snoozes & dismissals'))));

    el.appendChild(h('section', { class: 'panel settings' }, h('h2', null, '✅ Checklist templates'), h('p', { class: 'muted-text sm' }, 'New projects start with these checklists. Existing projects are not changed.'), checklistEditor(s)));

    el.appendChild(h('section', { class: 'panel settings' }, h('h2', null, '💾 Backup & restore'),
      h('p', { class: 'muted-text sm' }, CC.sync.isLinked()
        ? 'Cloud sync keeps a copy online, but a JSON backup is still a good safety net (sync copies mistakes too).'
        : 'Your data lives only in this browser. Export a JSON backup to keep it safe or move it to another computer.'),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn btn-primary', onClick: () => { CC.backup.exportJSON(); toast('Backup downloaded'); } }, '⬇️ Export JSON backup'),
        h('button', { class: 'btn btn-ghost', onClick: importFile }, '⬆️ Import / restore from JSON'))));

    const hasDemo = CC.seed.hasDemo();
    el.appendChild(h('section', { class: 'panel settings danger-zone' }, h('h2', null, '🧪 Demo data & reset'),
      h('p', { class: 'muted-text sm' }, hasDemo ? 'The app is showing sample creator data so you can explore every feature. Clear it when you are ready to use your own.' : 'No demo data is loaded.'),
      h('div', { class: 'row wrap' },
        hasDemo ? h('button', { class: 'btn btn-danger', onClick: async () => {
          if (!(await confirm('Remove all demo/sample data? Anything you created yourself is kept.', { okLabel: 'Clear demo data' }))) return;
          const n = CC.seed.clear();
          st.put('meta', { id: 'demoCleared', at: D.isoNow() });
          CC.drawer.close();
          toast(`Removed ${n} demo items`);
        } }, '🧹 Clear Demo Data') : h('button', { class: 'btn btn-ghost', onClick: () => { CC.seed.run(); toast('Demo data loaded'); } }, '🧪 Load demo data'),
        h('button', { class: 'btn btn-danger', onClick: async () => {
          if (!(await confirm(`Erase EVERYTHING (projects, games, ideas, settings)${CC.sync.isLinked() ? ' on ALL your synced devices' : ''}? This cannot be undone. Export a backup first if you might want it back.`, { okLabel: 'Erase everything' }))) return;
          await st.replaceAll({ meta: [{ id: 'demoCleared', at: D.isoNow() }] });
          CC.app.applyTheme();
          CC.drawer.close();
          toast('All data erased');
        } }, '🗑️ Erase all data'))));

    el.appendChild(h('p', { class: 'muted-text sm center' }, 'Creator Command Center · local-first · v1'));
  };

  return { render };
})();

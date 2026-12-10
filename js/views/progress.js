// Progression page: tabs for channel Growth, the Daily Log (habits + what was published where) and the yearly
// Vision Board. This file holds the page shell, shared chart helpers and the Growth tab; the other tabs live in
// progress-log.js and progress-vision.js.
CC.progressUI = (() => {
  const { h, clear } = CC.ui;
  const D = CC.dates;

  // ---- Floating tooltip shared by the charts ----------------------------------------------------------------
  let tipEl = null;
  const tip = {
    show(x, y, ...content) {
      if (!tipEl) { tipEl = h('div', { class: 'pg-tip', role: 'tooltip' }); document.body.appendChild(tipEl); }
      clear(tipEl).append(...content.flat().filter(Boolean).map((c) => (c instanceof Node ? c : document.createTextNode(String(c)))));
      tipEl.classList.add('on');
      const w = tipEl.offsetWidth, ht = tipEl.offsetHeight;
      let left = x + 14, top = y - ht - 10;
      if (left + w > window.innerWidth - 8) left = x - w - 14;
      if (top < 8) top = y + 16;
      tipEl.style.left = Math.max(8, left) + 'px';
      tipEl.style.top = top + 'px';
    },
    hide() { if (tipEl) tipEl.classList.remove('on'); },
  };
  window.addEventListener('scroll', () => tip.hide(), true);

  // "Nice" axis steps (1, 2, 2.5, 5 × 10^n) so gridlines land on round numbers.
  const niceTicks = (min, max, count = 3) => {
    if (min === max) { const pad = Math.max(1, Math.abs(max) * 0.1); min -= pad; max += pad; }
    const raw = (max - min) / count;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
    const lo = Math.floor(min / step) * step;
    const hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10));
    return { lo, hi, ticks };
  };

  // Single-series line chart over time with a hover crosshair. points: [{date, value}] oldest first.
  const NS = 'http://www.w3.org/2000/svg';
  const s = (tag, attrs = {}) => { const el = document.createElementNS(NS, tag); Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v)); return el; };
  const lineChart = (points, { field, label } = {}) => {
    const fmt = (v) => CC.progress.fmtNum(v, field);
    if (points.length < 2) {
      return h('div', { class: 'pg-chart-empty' }, points.length ? 'Log one more day to start your growth line 📈' : 'No numbers logged yet');
    }
    const W = 560, H = 170, L = 46, R = 12, T = 10, B = 24;
    const t0 = D.parse(points[0].date).getTime();
    const t1 = D.parse(points[points.length - 1].date).getTime();
    const vals = points.map((p) => p.value);
    const { lo, hi, ticks } = niceTicks(Math.min(...vals), Math.max(...vals));
    const x = (p) => L + ((D.parse(p.date).getTime() - t0) / (t1 - t0 || 1)) * (W - L - R);
    const y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'pg-chart', role: 'img', 'aria-label': `${label || 'Growth'} over time: from ${fmt(vals[0])} on ${D.fmt(points[0].date)} to ${fmt(vals[vals.length - 1])} on ${D.fmt(points[points.length - 1].date)}` });
    ticks.forEach((tv) => {
      svg.appendChild(s('line', { x1: L, x2: W - R, y1: y(tv), y2: y(tv), class: 'pg-grid' }));
      const t = s('text', { x: L - 8, y: y(tv) + 4, class: 'pg-axis', 'text-anchor': 'end' });
      t.textContent = fmt(tv);
      svg.appendChild(t);
    });
    [points[0], points[points.length - 1]].forEach((p, i) => {
      const t = s('text', { x: x(p), y: H - 6, class: 'pg-axis', 'text-anchor': i ? 'end' : 'start' });
      t.textContent = D.fmt(p.date);
      svg.appendChild(t);
    });
    const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
    svg.appendChild(s('path', { d: `${d}L${x(points[points.length - 1]).toFixed(1)},${H - B}L${L},${H - B}Z`, class: 'pg-area' }));
    svg.appendChild(s('path', { d, class: 'pg-line' }));
    const last = points[points.length - 1];
    svg.appendChild(s('circle', { cx: x(last), cy: y(last.value), r: 4, class: 'pg-dot' }));
    // Hover layer: snaps to the nearest logged day.
    const cross = s('line', { y1: T, y2: H - B, class: 'pg-cross', visibility: 'hidden' });
    const hoverDot = s('circle', { r: 5, class: 'pg-dot pg-dot-hover', visibility: 'hidden' });
    svg.append(cross, hoverDot);
    const hit = s('rect', { x: L, y: 0, width: W - L - R, height: H, fill: 'transparent' });
    const move = (e) => {
      const r = svg.getBoundingClientRect();
      const vx = ((e.clientX - r.left) / r.width) * W;
      let best = points[0];
      points.forEach((p) => { if (Math.abs(x(p) - vx) < Math.abs(x(best) - vx)) best = p; });
      const i = points.indexOf(best);
      const prev = points[i - 1];
      cross.setAttribute('x1', x(best)); cross.setAttribute('x2', x(best)); cross.setAttribute('visibility', 'visible');
      hoverDot.setAttribute('cx', x(best)); hoverDot.setAttribute('cy', y(best.value)); hoverDot.setAttribute('visibility', 'visible');
      tip.show(e.clientX, e.clientY,
        h('div', { class: 'pg-tip-title' }, D.fmt(best.date, { weekday: true, year: true })),
        h('div', null, h('b', null, fmt(best.value)), ` ${label || ''}`),
        prev ? h('div', { class: 'pg-tip-sub' }, `${CC.progress.fmtDelta(best.value - prev.value, field)} since ${D.fmt(prev.date)}`) : null);
    };
    const leave = () => { cross.setAttribute('visibility', 'hidden'); hoverDot.setAttribute('visibility', 'hidden'); tip.hide(); };
    hit.addEventListener('pointermove', move);
    hit.addEventListener('pointerdown', move);
    hit.addEventListener('pointerleave', leave);
    svg.appendChild(hit);
    return svg;
  };

  const deltaChip = (ch, field, days) => {
    if (!ch) return null;
    const dir = ch.delta > 0 ? 'up' : ch.delta < 0 ? 'down' : 'flat';
    return h('span', { class: `pg-delta pg-delta-${dir}`, title: `Change between ${D.fmt(ch.from.date)} and ${D.fmt(ch.to.date)}` },
      `${dir === 'up' ? '▲' : dir === 'down' ? '▼' : '•'} ${CC.progress.fmtDelta(ch.delta, field)}`,
      h('span', { class: 'pg-delta-sub' }, ch.days < days ? ` in ${ch.days}d` : ` ${days}d`));
  };

  const progressBar = (pct, { tone = 'accent', label } = {}) => h('div', { class: `pg-bar pg-bar-${tone}`, role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(pct * 100), 'aria-label': label || 'Progress' },
    h('div', { class: 'pg-bar-fill', style: { width: `${Math.round(pct * 1000) / 10}%` } }));

  return { tip, lineChart, deltaChip, progressBar, niceTicks };
})();

CC.views.progress = (() => {
  const { h, badge, toast, emptyState, menu, confirm, modal, field, select } = CC.ui;
  const D = CC.dates;
  const P = CC.progress;
  const st = CC.store;
  const K = () => CC.viewkit;
  const UI = CC.progressUI;

  const platformOpts = CC.PLATFORMS.map((p) => ({ key: p.key, label: `${p.icon} ${p.label}` }));
  const metricOpts = CC.METRIC_FIELDS.map((f) => ({ key: f.key, label: f.label }));
  const metricLabel = (k) => (CC.byKey(CC.METRIC_FIELDS, k) || CC.METRIC_FIELDS[0]).short;

  // ---- Channel add/edit -------------------------------------------------------------------------------------
  const channelForm = (c) => CC.components.formModal({
    title: c ? `Edit ${c.name}` : 'Add a channel or page',
    submitLabel: c ? 'Save' : 'Add channel',
    values: c || { platform: 'youtube', mainMetric: 'followers', goalDate: `${CC.VISION_YEAR_DEFAULT}-12-31` },
    schema: [
      { key: 'name', label: 'Name', required: true, placeholder: 'e.g. Main channel, Clips channel, Gaming TikTok' },
      { key: 'platform', label: 'Platform', type: 'select', options: platformOpts, half: true },
      { key: 'handle', label: 'Handle', placeholder: '@yourname', half: true },
      { key: 'url', label: 'Link', type: 'url', placeholder: 'https://…' },
      { key: 'mainMetric', label: 'Main number to track', type: 'select', options: metricOpts, half: true },
      { key: 'goalTarget', label: 'Goal (optional)', type: 'number', placeholder: 'e.g. 10000', half: true },
      { key: 'goalDate', label: 'Goal date', type: 'date', half: true, hint: 'When you want to reach the goal' },
      { key: 'notes', label: 'Notes', type: 'textarea' },
    ],
    onSubmit: (v) => {
      if (c) { P.updateChannel(c.id, v); toast('Channel saved'); }
      else { const n = P.createChannel(v); toast(`${n.name} added — log its numbers to start tracking`, { tone: 'success', action: { label: 'Log numbers', run: () => logNumbers(n.id) } }); }
    },
  });

  // ---- Log numbers (all channels at once, or one) -----------------------------------------------------------
  const logNumbers = (onlyId) => {
    const list = P.channels().filter((c) => !onlyId || c.id === onlyId);
    if (!list.length) return channelForm();
    const view = K().viewState('progress', {});
    let more = !!view.moreFields;
    const dateIn = h('input', { type: 'date', class: 'input', value: D.today(), max: D.addDays(D.today(), 1) });
    const rowsHost = h('div', { class: 'pg-log-rows' });
    const inputs = {}; // channelId → {field → input}
    const fields = () => CC.METRIC_FIELDS.filter((f) => more || ['followers', 'views', 'posts'].includes(f.key));
    const renderRows = () => {
      CC.ui.clear(rowsHost);
      const date = dateIn.value || D.today();
      list.forEach((c) => {
        const existing = st.get('metrics', `m_${c.id}_${date}`) || {};
        inputs[c.id] = {};
        rowsHost.appendChild(h('div', { class: 'pg-log-row' },
          h('div', { class: 'pg-log-name' }, h('span', null, CC.platformInfo(c.platform).icon), ' ', h('b', null, c.name),
            existing.id ? badge('already logged — editing', 'blue') : null),
          h('div', { class: 'pg-log-fields' }, fields().map((f) => {
            const prev = P.latest(c.id, f.key);
            const inp = h('input', { class: 'input', type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: existing[f.key] ?? '', placeholder: prev ? `last: ${prev.value}` : '' });
            inputs[c.id][f.key] = inp;
            return field(`${f.icon} ${f.short}`, inp);
          }))));
      });
    };
    dateIn.addEventListener('change', renderRows);
    const moreBox = h('label', { class: 'row sm' }, h('input', { type: 'checkbox', checked: more, onChange: (e) => { more = e.target.checked; K().viewState('progress', {}).moreFields = more; renderRows(); } }), 'Show watch hours & revenue');
    renderRows();
    modal({
      title: onlyId ? `Log numbers — ${list[0].name}` : '📝 Log today\'s numbers',
      wide: true,
      body: h('div', { class: 'stack' },
        h('p', { class: 'muted-text sm' }, 'Copy the numbers from YouTube Studio, TikTok, Twitch… Leave anything you don\'t track blank. One entry per channel per day — logging the same day again updates it.'),
        h('div', { class: 'row wrap' }, field('Date', dateIn), moreBox),
        rowsHost),
      actions: [
        { label: 'Cancel', run: (close) => close() },
        { label: 'Save numbers', primary: true, run: (close) => {
          const date = dateIn.value || D.today();
          let saved = 0;
          list.forEach((c) => {
            const vals = {};
            Object.entries(inputs[c.id]).forEach(([k, inp]) => { vals[k] = inp.value; });
            const existed = st.get('metrics', `m_${c.id}_${date}`);
            if (!existed && Object.values(vals).every((v) => v === '')) return;
            if (P.logMetrics(c.id, date, vals)) saved++;
          });
          close();
          toast(saved ? `Saved numbers for ${saved} channel${saved === 1 ? '' : 's'} 📈` : 'Nothing entered', { tone: saved ? 'success' : 'info' });
        } },
      ],
    });
  };

  // ---- History table ----------------------------------------------------------------------------------------
  const historyModal = (c) => {
    const body = h('div');
    const draw = () => {
      CC.ui.clear(body);
      const snaps = P.snapshots(c.id).slice().reverse();
      if (!snaps.length) return body.appendChild(h('p', { class: 'muted-text' }, 'Nothing logged yet.'));
      const used = CC.METRIC_FIELDS.filter((f) => snaps.some((m) => m[f.key] != null));
      body.appendChild(h('div', { class: 'pg-table-wrap' }, h('table', { class: 'pg-table' },
        h('thead', null, h('tr', null, h('th', null, 'Date'), used.map((f) => h('th', null, f.short)), h('th'))),
        h('tbody', null, snaps.map((m) => h('tr', null,
          h('td', null, D.fmt(m.date, { year: true })),
          used.map((f) => h('td', { class: 'num' }, m[f.key] != null ? P.fmtNum(m[f.key], f.key) : '—')),
          h('td', null, h('button', { class: 'icon-btn sm', 'aria-label': `Delete entry for ${D.fmt(m.date)}`, onClick: async () => {
            if (!(await confirm(`Delete the numbers logged for ${D.fmt(m.date, { year: true })}?`, { okLabel: 'Delete' }))) return;
            P.deleteSnapshot(m.id); draw();
          } }, '🗑')))))))) ;
    };
    draw();
    modal({ title: `📊 ${c.name} — history`, wide: true, body, actions: [{ label: 'Close', run: (close) => close() }] });
  };

  // ---- Channel card -----------------------------------------------------------------------------------------
  const channelCard = (c, viewField) => {
    const fieldKey = viewField[c.id] && P.series(c.id, viewField[c.id]).length ? viewField[c.id] : c.mainMetric || 'followers';
    const pts = P.series(c.id, fieldKey);
    const cur = pts.length ? pts[pts.length - 1] : null;
    const pf = CC.platformInfo(c.platform);
    const fieldsWithData = CC.METRIC_FIELDS.filter((f) => P.series(c.id, f.key).length);
    const goal = fieldKey === (c.mainMetric || 'followers') ? P.goalInfo(c) : null;
    const lastDate = P.snapshots(c.id).slice(-1)[0];
    const stale = lastDate ? D.diffDays(lastDate.date, D.today()) : null;
    return h('article', { class: 'pg-channel', dataset: { id: c.id } },
      h('div', { class: 'pg-ch-head' },
        h('span', { class: 'pg-ch-handle', title: 'Drag to reorder', 'aria-hidden': 'true' }, '⋮⋮'),
        h('span', { class: 'pg-ch-icon', 'aria-hidden': 'true' }, pf.icon),
        h('div', { class: 'pg-ch-name' }, h('h3', null, c.name), h('div', { class: 'muted-text sm' }, [pf.label, c.handle].filter(Boolean).join(' · '))),
        h('button', { class: 'btn btn-xs', onClick: () => logNumbers(c.id) }, '＋ Log'),
        h('button', { class: 'icon-btn sm', 'aria-label': `More for ${c.name}`, onClick: (e) => menu(e, [
          { label: 'Log numbers', icon: '📝', run: () => logNumbers(c.id) },
          { label: 'History', icon: '📊', run: () => historyModal(c) },
          { label: 'Edit channel & goal', icon: '✏️', run: () => channelForm(c) },
          c.url ? { label: 'Open channel', icon: '↗️', run: () => window.open(c.url, '_blank', 'noopener') } : null,
          '-',
          { label: 'Archive (hide)', icon: '🗄️', run: () => { P.updateChannel(c.id, { archived: true }); toast(`${c.name} archived`, { action: { label: 'Undo', run: () => P.updateChannel(c.id, { archived: false }) } }); } },
          { label: 'Delete channel & history', icon: '🗑', danger: true, run: async () => {
            if (await confirm(`Delete ${c.name} and all ${P.snapshots(c.id).length} logged entries? This can't be undone (export a backup in Settings first if unsure).`, { okLabel: 'Delete' })) P.deleteChannel(c.id);
          } },
        ]) }, '⋯')),
      h('div', { class: 'pg-ch-stats' },
        h('div', null,
          h('div', { class: 'pg-big' }, cur ? P.fmtNum(cur.value, fieldKey) : '—'),
          h('div', { class: 'muted-text sm' }, metricLabel(fieldKey), cur ? ` · ${D.fmt(cur.date)}` : '')),
        h('div', { class: 'pg-deltas' }, UI.deltaChip(P.change(c.id, fieldKey, 7), fieldKey, 7), UI.deltaChip(P.change(c.id, fieldKey, 30), fieldKey, 30))),
      fieldsWithData.length > 1 ? h('div', { class: 'chip-row sm' }, fieldsWithData.map((f) => h('button', {
        class: ['chip chip-xs', f.key === fieldKey && 'chip-on'], 'aria-pressed': f.key === fieldKey ? 'true' : 'false',
        onClick: () => K().setViewState('progress', { chartField: { ...viewField, [c.id]: f.key } }),
      }, f.short))) : null,
      UI.lineChart(pts, { field: fieldKey, label: metricLabel(fieldKey).toLowerCase() }),
      goal ? h('div', { class: 'pg-goal' },
        h('div', { class: 'row wrap pg-goal-top' },
          h('span', null, goal.reached ? '🏆 ' : '🎯 ', h('b', null, `${P.fmtNum(c.goalTarget, fieldKey)} ${metricLabel(fieldKey).toLowerCase()}`), c.goalDate ? ` by ${D.fmt(c.goalDate, { year: true })}` : ''),
          h('span', { class: 'pg-goal-pct' }, `${Math.round(goal.pct * 100)}%`)),
        UI.progressBar(goal.pct, { tone: goal.reached ? 'green' : 'accent', label: `${c.name} goal progress` }),
        !goal.reached && goal.perMonth != null ? h('div', { class: 'muted-text sm' },
          `Need about ${P.fmtNum(Math.ceil(goal.perMonth), fieldKey)}/month`,
          goal.recentPerMonth != null ? h('span', null, ' · recent pace ', h('b', { class: goal.onPace ? 'pg-good' : 'pg-warn' }, `${P.fmtDelta(Math.round(goal.recentPerMonth), fieldKey)}/mo`), goal.onPace ? ' ✓ on pace' : ' — keep pushing!') : null) : null) : null,
      stale != null && stale >= 7 ? h('div', { class: 'pg-stale' }, `⏳ Last logged ${D.agoLabel(stale)}`, h('button', { class: 'link-btn', onClick: () => logNumbers(c.id) }, 'Update now')) : null);
  };

  const renderGrowth = (el) => {
    const view = K().viewState('progress', { chartField: {} });
    const chans = P.channels();
    const archived = P.channels({ includeArchived: true }).filter((c) => c.archived);
    el.appendChild(h('div', { class: 'toolbar' },
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn btn-primary', onClick: () => logNumbers() }, '📝 Log numbers'),
        h('button', { class: 'btn btn-ghost', onClick: () => channelForm() }, '＋ Add channel / page')),
      archived.length ? h('button', { class: 'btn btn-ghost btn-sm', onClick: (e) => menu(e, archived.map((c) => ({ label: `Restore ${c.name}`, icon: '↩️', run: () => P.updateChannel(c.id, { archived: false }) }))) }, `🗄️ Archived (${archived.length})`) : null));

    if (!chans.length) {
      el.appendChild(emptyState('📈', 'Track every channel in one place', 'Add each YouTube channel, TikTok, Twitch, Instagram or other page you run. Then log their numbers every week (or every day) and watch your growth lines climb.', { label: '＋ Add your first channel', run: () => channelForm() }));
      return;
    }

    // Overview across all channels (main metric = followers only, so different metrics aren't added together).
    const withFollowers = chans.filter((c) => P.latest(c.id, 'followers'));
    const total = withFollowers.reduce((n, c) => n + P.latest(c.id, 'followers').value, 0);
    const gain30 = withFollowers.reduce((n, c) => n + ((P.change(c.id, 'followers', 30) || {}).delta || 0), 0);
    const last = P.lastLoggedDate();
    const since = last ? D.diffDays(last, D.today()) : null;
    el.appendChild(h('div', { class: 'stat-grid' },
      h('div', { class: 'stat' }, h('span', { class: 'stat-icon' }, '👥'), h('span', { class: 'stat-value' }, P.fmtNum(total)), h('span', { class: 'stat-label' }, `Total followers · ${withFollowers.length} channel${withFollowers.length === 1 ? '' : 's'}`)),
      h('div', { class: 'stat' }, h('span', { class: 'stat-icon' }, gain30 >= 0 ? '🚀' : '📉'), h('span', { class: 'stat-value' }, P.fmtDelta(gain30)), h('span', { class: 'stat-label' }, 'Followers gained (30 days)')),
      h('div', { class: ['stat', since != null && since >= 7 && 'stat-yellow'] }, h('span', { class: 'stat-icon' }, '🗓️'), h('span', { class: 'stat-value' }, since == null ? '—' : since === 0 ? 'Today' : `${since}d`), h('span', { class: 'stat-label' }, 'Since numbers were last logged'))));

    const grid = h('div', { class: 'pg-channels' }, chans.map((c) => channelCard(c, view.chartField || {})));
    el.appendChild(grid);
    if (window.Sortable) window.Sortable.create(grid, { handle: '.pg-ch-handle', animation: 150, ghostClass: 'drag-ghost', onEnd: () => P.reorderChannels([...grid.children].map((x) => x.dataset.id)) });
  };

  // ---- Page shell -------------------------------------------------------------------------------------------
  const TABS = [
    { key: 'growth', label: '📈 Growth' },
    { key: 'log', label: '🔥 Daily Log & Habits' },
    { key: 'vision', label: `✨ ${CC.VISION_YEAR_DEFAULT} Vision Board` },
    { key: 'creators', label: '🌟 Creators I Love' },
    { key: 'wins', label: '🏆 Achievements' },
  ];
  const render = (el) => {
    UI.tip.hide(); // the page is rebuilt on every change; don't leave a tooltip from the old DOM behind
    const p = CC.app.consumeParams();
    if (p && p.tab && TABS.some((t) => t.key === p.tab)) K().viewState('progress', { tab: 'growth' }).tab = p.tab;
    const s = K().viewState('progress', { tab: 'growth', chartField: {} });
    el.appendChild(K().pageHead('📈 Progression', 'Your growth, your habits and where you\'re headed — saved on this device and synced to your others.'));
    el.appendChild(h('div', { class: 'toolbar' }, K().tabs(TABS, s.tab, (tab) => K().setViewState('progress', { tab }), 'Progression section')));
    if (s.tab === 'log') CC.progressLog.render(el);
    else if (s.tab === 'vision') CC.progressVision.render(el);
    else if (s.tab === 'creators') CC.progressCreators.render(el);
    else if (s.tab === 'wins') CC.progressWins.render(el);
    else renderGrowth(el);
  };

  return { render, logNumbers, channelForm };
})();

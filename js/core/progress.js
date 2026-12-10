// Progression: channel growth metrics, the daily creator log, custom habits and the yearly vision board.
// Business logic + mutations only (no DOM except image compression). Everything goes through CC.store, so it
// is saved to IndexedDB and synced to other devices like the rest of the app.
//
// Collections
//   channels  { id, name, platform, handle, url, mainMetric, goalTarget, goalDate, notes, archived, order }
//   metrics   { id: m_<channelId>_<date>, channelId, date, followers, views, posts, watchHours, revenue, note }
//             One snapshot per channel per day (deterministic id), so logging the same day twice updates it and
//             two devices logging the same day can't create duplicates.
//   habitlog  { id, date, kind, platforms[], channelId, title, count, note, image, width, height, start, end }
//             – things you did (uploads, Shorts…). `image` is an optional JPEG data URL (e.g. the thumbnail).
//             `start`/`end` are optional local 'HH:MM' times ("I edited 2 PM – 5:30 PM"); end < start = past midnight.
//   meta/logTimer { kind, title, startedAt } – a running "I'm working on this now" timer (synced, one at a time).
//             Habit check-ins are also stored here: { id: h_<habitId>_<date>, kind: 'habit', habitId, date }.
//   habits    { id, name, icon, perWeek, order, archived }
//   vision    { id, year, kind: 'photo'|'note'|'goal'|'intro', image, caption, text, done,
//               channelId, field, target, order }
CC.METRIC_FIELDS = [
  { key: 'followers', label: 'Subscribers / Followers', short: 'Followers', icon: '👥' },
  { key: 'views', label: 'Total views', short: 'Views', icon: '👁️' },
  { key: 'posts', label: 'Videos / posts', short: 'Posts', icon: '🎞️' },
  { key: 'watchHours', label: 'Watch hours', short: 'Watch hrs', icon: '⏱️' },
  { key: 'revenue', label: 'Revenue ($)', short: 'Revenue', icon: '💵' },
];

// What can be logged in the daily log. `platforms` = suggested defaults when picking this kind.
CC.LOG_KINDS = [
  { key: 'video', label: 'Uploaded video', short: 'Video', icon: '🎬', platforms: ['youtube'] },
  { key: 'short', label: 'Posted a Short', short: 'Short', icon: '⚡', platforms: ['youtube', 'tiktok', 'instagram'] },
  { key: 'stream', label: 'Went live', short: 'Stream', icon: '🔴', platforms: ['twitch'] },
  { key: 'post', label: 'Social post', short: 'Post', icon: '💬', platforms: ['x', 'bluesky', 'instagram'] },
  { key: 'recording', label: 'Recorded', short: 'Recording', icon: '🎙️', platforms: [] },
  { key: 'editing', label: 'Edited', short: 'Editing', icon: '🎞️', platforms: [] },
  { key: 'thumbnail', label: 'Made a thumbnail', short: 'Thumbnail', icon: '🖼️', platforms: [] },
  { key: 'community', label: 'Engaged with community', short: 'Community', icon: '💜', platforms: [] },
  { key: 'custom', label: 'Something else', short: 'Other', icon: '✨', platforms: [] },
];
// Kinds that count as "published something" for the upload streak. These (and only these) also appear on the
// Content Calendar as done items: the calendar is the plan, the log is what actually went out. One-way only.
CC.PUBLISH_KINDS = ['video', 'short', 'stream', 'post'];
// Which planned project types a published log kind can stand for ("I posted the Short I had planned").
CC.LOG_KIND_PROJECT_TYPES = { video: ['video', 'collab', 'sponsor', 'other'], short: ['short', 'tiktok', 'reel', 'clip'], stream: ['stream'], post: ['post'] };

CC.VISION_YEAR_DEFAULT = 2027;

CC.progress = (() => {
  const D = CC.dates;
  const st = CC.store;
  const now = () => D.isoNow();
  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt < b.createdAt ? -1 : 1);
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  const num = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));

  // ---- Channels ---------------------------------------------------------------------------------------------
  const channels = ({ includeArchived = false } = {}) => st.all('channels').filter((c) => includeArchived || !c.archived).sort(byOrder);
  const createChannel = (fields) => {
    const t = now();
    const c = {
      id: st.uid('ch'), name: 'New channel', platform: 'youtube', handle: '', url: '', mainMetric: 'followers',
      goalTarget: null, goalDate: `${CC.VISION_YEAR_DEFAULT}-12-31`, notes: '', archived: false,
      order: channels({ includeArchived: true }).length, createdAt: t, updatedAt: t, ...clean(fields),
    };
    c.goalTarget = num(c.goalTarget);
    return st.put('channels', c);
  };
  const updateChannel = (id, patch) => {
    const c = st.get('channels', id);
    if (!c) return null;
    const next = { ...c, ...clean(patch), updatedAt: now() };
    if ('goalTarget' in patch) next.goalTarget = num(patch.goalTarget);
    return st.put('channels', next);
  };
  // Deletes the channel and its history. Log entries/goals that pointed at it are unlinked, not deleted.
  const deleteChannel = (id) => {
    st.all('metrics').filter((m) => m.channelId === id).forEach((m) => st.remove('metrics', m.id));
    st.all('habitlog').filter((e) => e.channelId === id).forEach((e) => st.put('habitlog', { ...e, channelId: null, updatedAt: now() }));
    st.all('vision').filter((v) => v.channelId === id).forEach((v) => st.put('vision', { ...v, channelId: null, updatedAt: now() }));
    st.remove('channels', id);
  };
  const reorderChannels = (ids) => ids.forEach((id, i) => { const c = st.get('channels', id); if (c && c.order !== i) st.put('channels', { ...c, order: i }); });

  // ---- Metrics ----------------------------------------------------------------------------------------------
  const metricId = (channelId, date) => `m_${channelId}_${date}`;
  const snapshots = (channelId) => st.all('metrics').filter((m) => m.channelId === channelId).sort((a, b) => (a.date < b.date ? -1 : 1));
  // values: { followers, views, … } – blank fields are left out. Returns null if nothing was entered.
  const logMetrics = (channelId, date, values, note) => {
    const id = metricId(channelId, date);
    const prev = st.get('metrics', id);
    const rec = { ...(prev || { id, channelId, date, createdAt: now() }), updatedAt: now() };
    let any = false;
    CC.METRIC_FIELDS.forEach((f) => {
      if (!(f.key in values)) return;
      const v = num(values[f.key]);
      if (v === null) delete rec[f.key]; else { rec[f.key] = v; any = true; }
    });
    if (note !== undefined) rec.note = note;
    if (!any && !CC.METRIC_FIELDS.some((f) => rec[f.key] != null)) { if (prev) st.remove('metrics', id); return null; }
    st.put('metrics', rec);
    const c = st.get('channels', channelId);
    if (c) st.put('channels', { ...c, updatedAt: now() });
    return rec;
  };
  const deleteSnapshot = (id) => st.remove('metrics', id);
  // [{date, value}] for one field, oldest first.
  const series = (channelId, field) => snapshots(channelId).filter((m) => m[field] != null).map((m) => ({ date: m.date, value: m[field] }));
  const latest = (channelId, field) => { const s = series(channelId, field); return s.length ? s[s.length - 1] : null; };
  // Growth over the last `days`: compares the latest value with the newest snapshot on/before (latest − days).
  // Falls back to the oldest snapshot when history is shorter, and says how many days that really covers.
  const change = (channelId, field, days) => {
    const s = series(channelId, field);
    if (s.length < 2) return null;
    const last = s[s.length - 1];
    const cutoff = D.addDays(last.date, -days);
    let base = null;
    for (const p of s) { if (p.date <= cutoff) base = p; else break; }
    if (!base) base = s[0];
    if (base === last) return null;
    return { delta: last.value - base.value, from: base, to: last, days: D.diffDays(base.date, last.date), pct: base.value ? (last.value - base.value) / base.value : null };
  };
  // Goal pace: how much per month is still needed to hit the goal by goalDate.
  const goalInfo = (c) => {
    if (!c.goalTarget) return null;
    const cur = latest(c.id, c.mainMetric || 'followers');
    const value = cur ? cur.value : 0;
    const pct = Math.max(0, Math.min(1, value / c.goalTarget));
    const left = Math.max(0, c.goalTarget - value);
    const daysLeft = c.goalDate ? D.daysUntil(c.goalDate) : null;
    const perMonth = daysLeft && daysLeft > 0 ? left / (daysLeft / 30.44) : null;
    // Recent pace (last 30 days) projected forward.
    const ch = change(c.id, c.mainMetric || 'followers', 30);
    const recentPerMonth = ch && ch.days > 0 ? (ch.delta / ch.days) * 30.44 : null;
    return { value, pct, left, daysLeft, perMonth, recentPerMonth, reached: value >= c.goalTarget, onPace: recentPerMonth != null && perMonth != null ? recentPerMonth >= perMonth : null };
  };
  const lastLoggedDate = () => st.all('metrics').reduce((m, r) => (r.date > m ? r.date : m), '');

  // ---- Daily log --------------------------------------------------------------------------------------------
  const logEntries = () => st.all('habitlog').filter((e) => e.kind !== 'habit').sort((a, b) => (a.date === b.date ? (a.createdAt < b.createdAt ? 1 : -1) : a.date < b.date ? 1 : -1));
  const logActivity = (fields) => {
    const t = now();
    const e = {
      id: st.uid('log'), date: D.today(), kind: 'video', platforms: [], channelId: null, title: '', count: 1, note: '',
      createdAt: t, updatedAt: t, ...clean(fields),
    };
    e.count = Math.max(1, Math.round(num(e.count) || 1));
    return st.put('habitlog', e);
  };
  const updateActivity = (id, patch) => {
    const e = st.get('habitlog', id);
    if (!e) return null;
    const next = { ...e, ...clean(patch), updatedAt: now() };
    next.count = Math.max(1, Math.round(num(next.count) || 1)); // the edit form hands over text ("1")
    return st.put('habitlog', next);
  };
  const removeActivity = (id) => st.remove('habitlog', id);

  // ---- Log → Content Calendar ----------------------------------------------------------------------------------
  // Unfinished planned projects a published log entry could be, closest scheduled date first (unscheduled last).
  const plannedMatches = (kind, date) => {
    const types = CC.LOG_KIND_PROJECT_TYPES[kind];
    if (!types) return [];
    const dist = (p) => (p.scheduledDate ? Math.abs(D.diffDays(p.scheduledDate, date)) : 999);
    return st.all('projects')
      .filter((p) => types.includes(p.type) && !CC.logic.isProjectDone(p) && (!p.scheduledDate || dist(p) <= 30))
      .sort((a, b) => dist(a) - dist(b) || (a.title < b.title ? -1 : 1))
      .slice(0, 15);
  };
  // "This log entry IS that planned item": mark the project Published on the day it actually went out.
  const publishPlanned = (projectId, date) => {
    const p = st.get('projects', projectId);
    if (!p) return;
    const patch = {};
    if (!CC.atLeast(p, 'published')) patch.status = 'published';
    if (p.scheduledDate !== date) patch.scheduledDate = date;
    if (Object.keys(patch).length) CC.actions.updateProject(projectId, patch);
  };
  // Published log entries the calendar shows on their own (linked ones are shown through their project).
  const calendarEntries = (from, to) => logEntries().filter((e) => CC.PUBLISH_KINDS.includes(e.kind) && !(e.projectId && st.get('projects', e.projectId)) && D.inRange(e.date, from, to));

  // ---- Time tracking ------------------------------------------------------------------------------------------
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const toMin = (t) => { const [a, b] = String(t).split(':').map(Number); return a * 60 + (b || 0); };
  // Minutes an entry covers, or null when it has no start/end. An end before the start means it ran past midnight.
  const minutesOf = (e) => {
    if (!e.start || !e.end) return null;
    const m = toMin(e.end) - toMin(e.start);
    return m < 0 ? m + 1440 : m;
  };
  const fmtDuration = (m) => {
    if (m == null) return '';
    const hrs = Math.floor(m / 60);
    const mins = Math.round(m % 60);
    return hrs ? `${hrs}h${mins ? ` ${mins}m` : ''}` : `${mins}m`;
  };
  const timer = () => st.get('meta', 'logTimer') || null;
  const startTimer = ({ kind = 'editing', title = '' } = {}) => st.put('meta', { id: 'logTimer', kind, title, startedAt: now() });
  const cancelTimer = () => st.remove('meta', 'logTimer');
  // Stops the timer and saves it as a log entry on the day it started, with its start and end times.
  const stopTimer = (extra = {}) => {
    const t = timer();
    if (!t) return null;
    const from = new Date(t.startedAt);
    const to = D.now();
    cancelTimer();
    const info = CC.byKey(CC.LOG_KINDS, t.kind) || {};
    return logActivity({ kind: t.kind, title: t.title, platforms: [...(info.platforms || [])], date: D.toKey(from), start: hhmm(from), end: hhmm(to), ...extra });
  };
  // Everything for one day: log entries in time order (timed ones first), time spent per kind, and what the app
  // itself recorded that day (project stage moves, thumbnails, completed tasks…) so un-logged work still shows.
  const dayRecap = (date) => {
    const entries = logEntries().filter((e) => e.date === date)
      .sort((a, b) => (a.start && b.start ? (a.start < b.start ? -1 : 1) : a.start ? -1 : b.start ? 1 : a.createdAt < b.createdAt ? -1 : 1));
    const minutesByKind = {};
    let minutes = 0;
    entries.forEach((e) => { const m = minutesOf(e); if (m) { minutes += m; minutesByKind[e.kind] = (minutesByKind[e.kind] || 0) + m; } });
    const QUIET = /^(Deadline|Scheduled for|Unscheduled|Linked to|Due date|Release date)/; // planning noise, not "work done"
    const auto = st.all('activity')
      .filter((a) => a.at && D.toKey(new Date(a.at)) === date && !QUIET.test(a.message || ''))
      .map((a) => {
        const rec = st.get(a.coll, a.entityId);
        return { ...a, time: hhmm(new Date(a.at)), name: rec ? rec.title || rec.text || rec.name || '' : '', type: rec && rec.type };
      })
      .filter((a) => a.name)
      .sort((a, b) => (a.at < b.at ? -1 : 1));
    return { entries, minutes, minutesByKind, summary: summary(date, date), auto };
  };

  // ---- Habits -----------------------------------------------------------------------------------------------
  const habits = ({ includeArchived = false } = {}) => st.all('habits').filter((x) => includeArchived || !x.archived).sort(byOrder);
  const createHabit = (fields) => {
    const t = now();
    return st.put('habits', { id: st.uid('hab'), name: 'New habit', icon: '✅', perWeek: 7, order: habits({ includeArchived: true }).length, archived: false, createdAt: t, updatedAt: t, ...clean(fields) });
  };
  const updateHabit = (id, patch) => { const x = st.get('habits', id); return x ? st.put('habits', { ...x, ...clean(patch), updatedAt: now() }) : null; };
  const deleteHabit = (id) => {
    st.all('habitlog').filter((e) => e.habitId === id).forEach((e) => st.remove('habitlog', e.id));
    st.remove('habits', id);
  };
  const checkId = (habitId, date) => `h_${habitId}_${date}`;
  const isChecked = (habitId, date) => !!st.get('habitlog', checkId(habitId, date));
  const toggleHabit = (habitId, date = D.today()) => {
    const id = checkId(habitId, date);
    if (st.get('habitlog', id)) { st.remove('habitlog', id); return false; }
    const t = now();
    st.put('habitlog', { id, kind: 'habit', habitId, date, createdAt: t, updatedAt: t });
    return true;
  };
  const habitWeekCount = (habitId, weekStart) => {
    let n = 0;
    for (let i = 0; i < 7; i++) if (isChecked(habitId, D.addDays(weekStart, i))) n++;
    return n;
  };
  const habitStreak = (habitId) => streakOf((d) => isChecked(habitId, d));

  // ---- Stats ------------------------------------------------------------------------------------------------
  // Consecutive days ending today (or yesterday, if today isn't done yet) where test(day) is true.
  const streakOf = (test) => {
    let d = D.today();
    if (!test(d)) d = D.addDays(d, -1);
    let n = 0;
    while (test(d) && n < 3660) { n++; d = D.addDays(d, -1); }
    return n;
  };
  // Map date → { total, entries, habits } for the activity heatmap.
  const dayTotals = () => {
    const m = new Map();
    st.all('habitlog').forEach((e) => {
      const r = m.get(e.date) || { total: 0, entries: 0, habits: 0 };
      if (e.kind === 'habit') { if (!st.get('habits', e.habitId)) return; r.habits++; r.total++; }
      else { const k = Math.max(1, Number(e.count) || 1); r.entries += k; r.total += k; }
      m.set(e.date, r);
    });
    return m;
  };
  const publishStreak = () => {
    const days = new Set(logEntries().filter((e) => CC.PUBLISH_KINDS.includes(e.kind)).map((e) => e.date));
    return streakOf((d) => days.has(d));
  };
  const activeStreak = () => {
    const totals = dayTotals();
    return streakOf((d) => (totals.get(d) || {}).total > 0);
  };
  // Counts per kind and per platform for entries in [from, to].
  const summary = (from, to) => {
    const kinds = {};
    const platforms = {};
    let total = 0;
    logEntries().filter((e) => D.inRange(e.date, from, to)).forEach((e) => {
      const n = Math.max(1, Number(e.count) || 1); // older edited entries may hold the count as text
      total += n;
      kinds[e.kind] = (kinds[e.kind] || 0) + n;
      (e.platforms || []).forEach((p) => { platforms[p] = (platforms[p] || 0) + n; });
    });
    return { total, kinds, platforms };
  };

  // ---- Vision board -----------------------------------------------------------------------------------------
  const visionItems = (year, kind) => st.all('vision').filter((v) => v.year === year && (!kind || v.kind === kind)).sort(byOrder);
  const visionYears = () => [...new Set([CC.VISION_YEAR_DEFAULT, ...st.all('vision').map((v) => v.year)])].sort();
  const addVision = (fields) => {
    const t = now();
    const year = fields.year || CC.VISION_YEAR_DEFAULT;
    const v = { id: st.uid('vis'), year, kind: 'note', caption: '', text: '', done: false, order: visionItems(year).reduce((m, x) => Math.max(m, (x.order ?? 0) + 1), 0), createdAt: t, updatedAt: t, ...clean(fields) };
    if (v.target !== undefined) v.target = num(v.target);
    return st.put('vision', v);
  };
  const updateVision = (id, patch) => {
    const v = st.get('vision', id);
    if (!v) return null;
    const next = { ...v, ...clean(patch), updatedAt: now() };
    if ('target' in patch) next.target = num(patch.target);
    return st.put('vision', next);
  };
  const removeVision = (id) => st.remove('vision', id);
  const reorderVision = (ids) => ids.forEach((id, i) => { const v = st.get('vision', id); if (v && v.order !== i) st.put('vision', { ...v, order: i }); });
  const introFor = (year) => st.get('vision', `intro_${year}`);
  const setIntro = (year, text) => {
    const id = `intro_${year}`;
    const prev = st.get('vision', id);
    st.put('vision', { ...(prev || { id, year, kind: 'intro', createdAt: now() }), text, updatedAt: now() });
  };
  // A goal can be tied to a channel metric ("Reach 10K subscribers") – its progress then fills in by itself.
  const goalProgress = (g) => {
    if (g.done) return { pct: 1, auto: false, value: null };
    if (g.channelId && g.target) {
      const cur = latest(g.channelId, g.field || 'followers');
      const value = cur ? cur.value : 0;
      return { pct: Math.max(0, Math.min(1, value / g.target)), auto: true, value, reached: value >= g.target };
    }
    return null;
  };

  // ---- Photos -----------------------------------------------------------------------------------------------
  // Shrinks a picked photo to a JPEG data URL (long side ≤ 1600px, then smaller if still big) so it fits in the
  // local database and syncs quickly. iPad/iPhone hand HEIC photos over as JPEG when picked through a file input.
  const loadImage = (file) => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`${file.name || 'That file'} could not be read as an image.`)); };
    img.src = url;
  });
  // `max` lowers the size limit (daily-log thumbnails only need ~960px, which keeps them small to sync).
  const compressImage = async (file, { max: limit } = {}) => {
    const { img, url } = await loadImage(file);
    try {
      const attempts = limit ? [[limit, 0.82], [Math.round(limit * 0.8), 0.72]] : [[1600, 0.82], [1280, 0.72], [1000, 0.65]];
      let out = null;
      for (const [max, q] of attempts) {
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const hgt = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = hgt;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; // transparent PNGs would turn black as JPEG
        ctx.fillRect(0, 0, w, hgt);
        ctx.drawImage(img, 0, 0, w, hgt);
        out = { dataUrl: canvas.toDataURL('image/jpeg', q), width: w, height: hgt };
        if (out.dataUrl.length < 450 * 1024) break;
      }
      return out;
    } finally { URL.revokeObjectURL(url); }
  };
  // Data URLs are turned into blob: URLs once per photo version, so re-renders don't re-decode big strings.
  const blobCache = new Map(); // id → { key, url }
  const imageUrl = (v) => {
    if (!v.image) return '';
    const key = v.image.length + ':' + v.image.slice(-40); // content-based, so unrelated edits don't re-decode
    const hit = blobCache.get(v.id);
    if (hit && hit.key === key) return hit.url;
    if (hit) URL.revokeObjectURL(hit.url);
    try {
      const [head, b64] = v.image.split(',');
      const mime = (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
      blobCache.set(v.id, { key, url });
      return url;
    } catch { return v.image; }
  };

  // ---- Formatting -------------------------------------------------------------------------------------------
  const fmtNum = (n, field) => {
    if (n === null || n === undefined) return '—';
    const sign = n < 0 ? '-' : '';
    const a = Math.abs(n);
    const money = field === 'revenue' ? '$' : '';
    if (a >= 1e6) return `${sign}${money}${parseFloat((a / 1e6).toFixed(a >= 1e7 ? 1 : 2))}M`;
    if (a >= 1e4) return `${sign}${money}${parseFloat((a / 1e3).toFixed(1))}K`;
    return `${sign}${money}${a.toLocaleString(undefined, { maximumFractionDigits: field === 'revenue' || field === 'watchHours' ? 2 : 0 })}`;
  };
  const fmtDelta = (n, field) => (n > 0 ? '+' : n < 0 ? '−' : '±') + fmtNum(Math.abs(n), field);

  return {
    channels, createChannel, updateChannel, deleteChannel, reorderChannels,
    snapshots, logMetrics, deleteSnapshot, series, latest, change, goalInfo, lastLoggedDate,
    logEntries, logActivity, updateActivity, removeActivity,
    plannedMatches, publishPlanned, calendarEntries,
    minutesOf, fmtDuration, timer, startTimer, stopTimer, cancelTimer, dayRecap,
    habits, createHabit, updateHabit, deleteHabit, isChecked, toggleHabit, habitWeekCount, habitStreak,
    dayTotals, publishStreak, activeStreak, summary,
    visionItems, visionYears, addVision, updateVision, removeVision, reorderVision, introFor, setIntro, goalProgress,
    compressImage, imageUrl, fmtNum, fmtDelta,
  };
})();

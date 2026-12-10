// Achievements & wins: milestones the app spots by itself from my real data (uploads, streams, streaks,
// followers…), plus "wins" I add myself to celebrate anything, big or small.
//
// Collection `wins`
//   { id, kind: 'win', date, title, emoji, note }                  – a win I wrote down
//   { id: ach_<key>, kind: 'auto', key, date }                     – an achievement that unlocked (kept forever,
//                                                                    so it stays earned even if a number dips later)
// Unlocks are only saved while no demo data is loaded, so sample data never earns real badges.
CC.achievements = (() => {
  const D = CC.dates;
  const st = CC.store;
  const now = () => D.isoNow();
  const day = (iso) => (iso ? D.toKey(new Date(iso)) : null);

  // ---- Data the milestones are measured on ---------------------------------------------------------------------
  // Everything published, as one date per piece: published projects + published log entries not tied to a project.
  const publishedDates = (kinds) => {
    const types = kinds ? kinds.flatMap((k) => CC.LOG_KIND_PROJECT_TYPES[k] || []) : null;
    const out = [];
    st.all('projects').filter((p) => !p.demo && !p.cancelled && CC.atLeast(p, 'published') && (!types || types.includes(p.type)))
      .forEach((p) => out.push(day((p.stageHistory || {}).published || (p.stageHistory || {}).complete) || p.scheduledDate || day(p.updatedAt)));
    CC.progress.logEntries().filter((e) => CC.PUBLISH_KINDS.includes(e.kind) && (!kinds || kinds.includes(e.kind)) && !(e.projectId && st.get('projects', e.projectId)))
      .forEach((e) => { for (let i = 0; i < Math.max(1, Number(e.count) || 1); i++) out.push(e.date); });
    return out.filter(Boolean).sort();
  };
  // Longest run of consecutive days in a set of date keys.
  const bestRun = (dates) => {
    const days = [...new Set(dates)].sort();
    let best = 0, run = 0, prev = null;
    days.forEach((d) => { run = prev && D.diffDays(prev, d) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = d; });
    return best;
  };
  const totalOf = (field) => CC.progress.channels({ includeArchived: true }).reduce((n, c) => n + ((CC.progress.latest(c.id, field) || {}).value || 0), 0);
  const trackedHours = () => CC.progress.logEntries().reduce((n, e) => n + (CC.progress.minutesOf(e) || 0), 0) / 60;
  const thumbsDone = () => st.all('projects').filter((p) => !p.demo && p.thumbnailStatus === 'done').map((p) => day(p.updatedAt)).sort();
  const gamesFinished = () => st.all('games').filter((g) => !g.demo && g.gameplayStatus === 'finished').map((g) => day(g.updatedAt)).sort();
  const visionDone = () => st.all('vision').filter((v) => v.kind === 'goal' && (v.done || (CC.progress.goalProgress(v) || {}).reached)).map((v) => day(v.updatedAt)).sort();
  const myWins = () => st.all('wins').filter((w) => w.kind === 'win').map((w) => w.date).sort();
  const habitDays = () => st.all('habitlog').filter((e) => e.kind === 'habit' && st.get('habits', e.habitId)).map((e) => e.date);
  const activeDays = () => st.all('habitlog').map((e) => e.date).filter(Boolean);
  const loggedWeeks = () => new Set(st.all('metrics').map((m) => D.addDays(m.date, -((D.parse(m.date).getDay() + 6) % 7)))).size;

  // ---- Definitions ----------------------------------------------------------------------------------------------
  // `dates()` returns one date per counted thing (the unlock date is then the date the target was reached);
  // `value()` returns a plain number (unlock date = the day the app noticed).
  const tiers = (base, list) => list.map(([target, icon, title, desc]) => ({ ...base, key: `${base.id}_${target}`, target, icon, title, desc }));
  const DEFS = [
    ...tiers({ id: 'pub', group: 'Publishing', dates: () => publishedDates() }, [
      [1, '🌱', 'It begins', 'Published your first piece of content'],
      [10, '🎬', 'Double digits', 'Published 10 pieces of content'],
      [25, '📦', 'Content machine', 'Published 25 pieces of content'],
      [50, '🚀', 'Half a hundred', 'Published 50 pieces of content'],
      [100, '💯', 'The 100 club', 'Published 100 pieces of content'],
      [250, '👑', 'Unstoppable', 'Published 250 pieces of content'],
    ]),
    ...tiers({ id: 'vid', group: 'Publishing', dates: () => publishedDates(['video']) }, [
      [1, '▶️', 'First upload', 'Uploaded your first long video'],
      [10, '🎞️', 'Ten videos deep', 'Uploaded 10 long videos'],
      [50, '🏛️', 'Library builder', 'Uploaded 50 long videos'],
    ]),
    ...tiers({ id: 'short', group: 'Publishing', dates: () => publishedDates(['short']) }, [
      [1, '⚡', 'Short & sweet', 'Posted your first Short / TikTok / Reel'],
      [25, '🌪️', 'Clip machine', 'Posted 25 short-form videos'],
      [100, '🔥', 'Short-form legend', 'Posted 100 short-form videos'],
    ]),
    ...tiers({ id: 'stream', group: 'Publishing', dates: () => publishedDates(['stream']) }, [
      [1, '🔴', 'Going live', 'Did your first stream'],
      [10, '🎙️', 'Regular broadcaster', 'Did 10 streams'],
      [50, '📡', 'Always on air', 'Did 50 streams'],
    ]),
    ...tiers({ id: 'pubrun', group: 'Consistency', value: () => bestRun(publishedDates()) }, [
      [3, '📆', 'Hat trick', 'Published 3 days in a row'],
      [7, '🔥', 'Week on fire', 'Published 7 days in a row'],
      [30, '🌋', 'Unbreakable', 'Published 30 days in a row'],
    ]),
    ...tiers({ id: 'active', group: 'Consistency', value: () => bestRun(activeDays()) }, [
      [7, '🗓️', 'Showing up', 'Logged something 7 days in a row'],
      [30, '💪', 'Habit formed', 'Logged something 30 days in a row'],
      [100, '🏔️', '100-day climb', 'Logged something 100 days in a row'],
    ]),
    ...tiers({ id: 'habit', group: 'Consistency', dates: () => habitDays().sort() }, [
      [1, '✅', 'First check-in', 'Ticked off a habit for the first time'],
      [50, '🧱', 'Brick by brick', 'Ticked off 50 habit check-ins'],
    ]),
    ...tiers({ id: 'weeks', group: 'Consistency', value: loggedWeeks }, [
      [4, '📊', 'Numbers nerd', 'Logged your channel numbers in 4 different weeks'],
      [12, '📈', 'Data-driven', 'Logged your channel numbers in 12 different weeks'],
    ]),
    ...tiers({ id: 'fol', group: 'Community', value: () => totalOf('followers') }, [
      [100, '👋', 'First hundred', '100 followers across your channels'],
      [500, '🎉', 'Growing crowd', '500 followers across your channels'],
      [1000, '🥳', '1K family', '1,000 followers across your channels'],
      [5000, '🌟', 'Rising star', '5,000 followers across your channels'],
      [10000, '💎', '10K strong', '10,000 followers across your channels'],
      [50000, '🏟️', 'Packed stadium', '50,000 followers across your channels'],
      [100000, '🏆', 'Six figures', '100,000 followers across your channels'],
    ]),
    ...tiers({ id: 'views', group: 'Community', value: () => totalOf('views') }, [
      [1000, '👀', 'People are watching', '1,000 total views'],
      [10000, '📺', 'Ten thousand eyes', '10,000 total views'],
      [100000, '🌍', 'Going places', '100,000 total views'],
      [1000000, '🪐', 'Millionaire (views)', '1,000,000 total views'],
    ]),
    ...tiers({ id: 'rev', group: 'Business', value: () => totalOf('revenue') }, [
      [1, '💵', 'First dollar', 'Earned your first money from content'],
      [1000, '💰', 'Four figures', '$1,000 earned from content'],
    ]),
    ...tiers({ id: 'hours', group: 'Craft', value: trackedHours }, [
      [10, '⏱️', 'Clocked in', '10 hours of work tracked'],
      [100, '⌛', 'Hundred-hour grind', '100 hours of work tracked'],
    ]),
    ...tiers({ id: 'thumb', group: 'Craft', dates: thumbsDone }, [
      [10, '🖼️', 'Thumbnail artist', 'Finished 10 thumbnails'],
      [50, '🎨', 'Click magnet', 'Finished 50 thumbnails'],
    ]),
    ...tiers({ id: 'games', group: 'Craft', dates: gamesFinished }, [
      [1, '🎮', 'Credits rolled', 'Finished a game'],
      [10, '🕹️', 'Completionist', 'Finished 10 games'],
    ]),
    ...tiers({ id: 'vision', group: 'Self', dates: visionDone }, [
      [1, '✨', 'Manifested', 'Achieved a vision board goal'],
      [5, '🌠', 'Dream chaser', 'Achieved 5 vision board goals'],
    ]),
    ...tiers({ id: 'wins', group: 'Self', dates: myWins }, [
      [1, '💖', 'Proud of me', 'Wrote down your first win'],
      [10, '🎊', 'Self-celebrator', 'Wrote down 10 wins'],
      [50, '🌈', 'Hype champion', 'Wrote down 50 wins'],
    ]),
  ];
  const GROUPS = ['Publishing', 'Consistency', 'Community', 'Business', 'Craft', 'Self'];

  // Current status of every achievement: { def, value, pct, unlocked, date, saved }.
  const status = () => {
    const cache = {};
    return DEFS.map((def) => {
      if (!(def.id in cache)) {
        const dates = def.dates ? def.dates() : null;
        cache[def.id] = { dates, value: dates ? dates.length : def.value() };
      }
      const { dates, value } = cache[def.id];
      const saved = st.get('wins', `ach_${def.key}`);
      const live = value >= def.target;
      return {
        def, value, pct: Math.max(0, Math.min(1, value / def.target)),
        unlocked: !!saved || live,
        date: saved ? saved.date : live ? (dates ? dates[def.target - 1] : D.today()) : null,
        saved: !!saved,
      };
    });
  };

  // Saves newly reached achievements. Returns the defs that were new this time.
  const check = () => {
    if (CC.seed && CC.seed.hasDemo()) return [];
    const fresh = status().filter((s) => s.unlocked && !s.saved);
    const t = now();
    fresh.forEach((s) => st.put('wins', { id: `ach_${s.def.key}`, kind: 'auto', key: s.def.key, date: s.date || D.today(), createdAt: t, updatedAt: t }));
    return fresh.map((s) => s.def);
  };

  // ---- Wins I write down ----------------------------------------------------------------------------------------
  const wins = () => st.all('wins').filter((w) => w.kind === 'win').sort((a, b) => (a.date === b.date ? (a.createdAt < b.createdAt ? 1 : -1) : a.date < b.date ? 1 : -1));
  const addWin = (fields) => {
    const t = now();
    return st.put('wins', { id: st.uid('win'), kind: 'win', date: D.today(), title: '', emoji: '🎉', note: '', createdAt: t, updatedAt: t, ...fields });
  };
  const updateWin = (id, patch) => { const w = st.get('wins', id); return w ? st.put('wins', { ...w, ...patch, updatedAt: now() }) : null; };
  const removeWin = (id) => st.remove('wins', id);

  // ---- Celebrations ---------------------------------------------------------------------------------------------
  // Watches every change (debounced) and celebrates achievements the moment they unlock. The very first check on a
  // device saves what was already earned quietly, so installing this doesn't fire a dozen pop-ups at once.
  let timer = null;
  const celebrate = (defs) => {
    if (!defs.length || !CC.ui) return;
    const first = defs.reduce((a, b) => (b.target > a.target ? b : a)); // the biggest milestone in this batch
    CC.ui.toast(defs.length === 1 ? `${first.icon} Achievement unlocked: ${first.title}!` : `🏆 ${defs.length} achievements unlocked, including ${first.title}!`,
      { tone: 'success', timeout: 7000, action: { label: 'See it', run: () => CC.app.go('progress', { tab: 'wins' }) } });
    confetti();
  };
  const run = () => {
    timer = null;
    if (CC.seed && CC.seed.hasDemo()) return;
    const quiet = !st.get('meta', 'achievementsInit');
    const fresh = check();
    if (quiet) st.put('meta', { id: 'achievementsInit', at: now() });
    else celebrate(fresh);
  };
  const watch = () => {
    st.subscribe(() => { if (!timer) timer = setTimeout(run, 1500); });
    timer = setTimeout(run, 2500); // after start-up (and the first sync pull) settle
  };

  // A short burst of confetti; skipped for people who prefer reduced motion.
  const confetti = () => {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = document.createElement('div');
    box.className = 'confetti';
    box.setAttribute('aria-hidden', 'true');
    const colors = ['#f472b6', '#a78bfa', '#60a5fa', '#34d399', '#fbbf24', '#fb7185'];
    for (let i = 0; i < 70; i++) {
      const p = document.createElement('i');
      p.style.left = `${Math.random() * 100}%`;
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = `${Math.random() * 0.5}s`;
      p.style.animationDuration = `${1.8 + Math.random() * 1.4}s`;
      p.style.setProperty('--drift', `${(Math.random() - 0.5) * 220}px`);
      p.style.setProperty('--spin', `${(Math.random() - 0.5) * 1440}deg`);
      box.appendChild(p);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 4000);
  };

  return { DEFS, GROUPS, status, check, wins, addWin, updateWin, removeWin, watch, confetti, publishedDates };
})();

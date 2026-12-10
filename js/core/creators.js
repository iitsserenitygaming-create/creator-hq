// Creators I look up to: profiles of fellow creators (photo, socials, brand deals, keywords, how consistent they
// are, what they do well) plus a follower history per social account, so their growth can be charted the same way
// as my own channels on the Growth tab. Business logic only; everything goes through CC.store (saved + synced).
//
// Collections
//   creators      { id, name, photo, photoW, photoH, niche, tagline, why, accounts[], deals[], keywords[], formats[],
//                   postsPerWeek, uploadDays[], consistency, postTime, strengths, tryIdeas, favorites, notes,
//                   order, archived }
//                 accounts[] = { id, platform, handle, url, main }   (follower numbers live in creatorstats)
//                 deals[]    = { id, brand, kind, date, note }
//   creatorstats  { id: cs_<creatorId>_<accountId>_<date>, creatorId, accountId, date, followers }
//                 One number per account per day (deterministic id, like the Growth tab's metrics).
CC.CREATOR_CONSISTENCY = [
  { key: 'clockwork', label: 'Like clockwork', icon: '⏰', tone: 'green', score: 4 },
  { key: 'mostly', label: 'Mostly consistent', icon: '📅', tone: 'blue', score: 3 },
  { key: 'onoff', label: 'On and off', icon: '🌊', tone: 'yellow', score: 2 },
  { key: 'rare', label: 'Rarely posts', icon: '🐢', tone: 'muted', score: 1 },
];
CC.CREATOR_FORMATS = [
  { key: 'longform', label: 'Long videos', icon: '🎬' },
  { key: 'shorts', label: 'Shorts / Reels / TikToks', icon: '⚡' },
  { key: 'streams', label: 'Live streams', icon: '🔴' },
  { key: 'series', label: 'Series', icon: '📺' },
  { key: 'podcast', label: 'Podcast', icon: '🎙️' },
  { key: 'photos', label: 'Photos / carousels', icon: '📸' },
  { key: 'community', label: 'Community posts', icon: '💬' },
  { key: 'collabs', label: 'Collabs', icon: '🤝' },
];
CC.DEAL_KINDS = [
  { key: 'sponsor', label: 'Sponsored video', icon: '💼' },
  { key: 'ambassador', label: 'Ambassador / long-term', icon: '⭐' },
  { key: 'affiliate', label: 'Affiliate / code', icon: '🔗' },
  { key: 'gamekey', label: 'Game key / publisher', icon: '🎮' },
  { key: 'merch', label: 'Merch / own product', icon: '👕' },
  { key: 'event', label: 'Event / appearance', icon: '🎟️' },
  { key: 'other', label: 'Other', icon: '✨' },
];
CC.WEEKDAYS = [
  { key: 'mon', label: 'Mon' }, { key: 'tue', label: 'Tue' }, { key: 'wed', label: 'Wed' }, { key: 'thu', label: 'Thu' },
  { key: 'fri', label: 'Fri' }, { key: 'sat', label: 'Sat' }, { key: 'sun', label: 'Sun' },
];

CC.creators = (() => {
  const D = CC.dates;
  const st = CC.store;
  const now = () => D.isoNow();
  const num = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt < b.createdAt ? -1 : 1);

  const list = ({ includeArchived = false } = {}) => st.all('creators').filter((c) => includeArchived || !c.archived).sort(byOrder);
  const get = (id) => st.get('creators', id);
  const blank = () => ({
    name: '', photo: '', niche: '', tagline: '', why: '', accounts: [], deals: [], keywords: [], formats: [],
    postsPerWeek: null, uploadDays: [], consistency: '', postTime: '', strengths: '', tryIdeas: '', favorites: '', notes: '',
  });
  const create = (fields) => {
    const t = now();
    const c = { id: st.uid('cr'), ...blank(), order: list({ includeArchived: true }).length, archived: false, createdAt: t, updatedAt: t, ...fields };
    c.postsPerWeek = num(c.postsPerWeek);
    return st.put('creators', c);
  };
  const update = (id, patch) => {
    const c = get(id);
    if (!c) return null;
    const next = { ...c, ...patch, updatedAt: now() };
    if ('postsPerWeek' in patch) next.postsPerWeek = num(patch.postsPerWeek);
    // Stats of accounts that were removed from the profile go with them.
    const keep = new Set((next.accounts || []).map((a) => a.id));
    st.all('creatorstats').filter((s) => s.creatorId === id && !keep.has(s.accountId)).forEach((s) => st.remove('creatorstats', s.id));
    return st.put('creators', next);
  };
  const remove = (id) => {
    st.all('creatorstats').filter((s) => s.creatorId === id).forEach((s) => st.remove('creatorstats', s.id));
    st.remove('creators', id);
  };
  const reorder = (ids) => ids.forEach((id, i) => { const c = get(id); if (c && c.order !== i) st.put('creators', { ...c, order: i }); });

  // ---- Follower numbers ---------------------------------------------------------------------------------------
  const statId = (creatorId, accountId, date) => `cs_${creatorId}_${accountId}_${date}`;
  // Saves (or clears, when blank) one account's follower count for a day. Returns true if something changed.
  const logFollowers = (creatorId, accountId, date, value) => {
    const id = statId(creatorId, accountId, date);
    const prev = st.get('creatorstats', id);
    const v = num(value);
    if (v === null) { if (prev) { st.remove('creatorstats', id); return true; } return false; }
    if (prev && prev.followers === v) return false;
    st.put('creatorstats', { ...(prev || { id, creatorId, accountId, date, createdAt: now() }), followers: v, updatedAt: now() });
    return true;
  };
  const series = (creatorId, accountId) => st.all('creatorstats')
    .filter((s) => s.creatorId === creatorId && s.accountId === accountId && s.followers != null)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((s) => ({ date: s.date, value: s.followers, id: s.id }));
  const latest = (creatorId, accountId) => { const s = series(creatorId, accountId); return s.length ? s[s.length - 1] : null; };
  // Same rule as the Growth tab: latest value vs. the newest one on/before (latest − days), else the oldest.
  const change = (creatorId, accountId, days) => {
    const s = series(creatorId, accountId);
    if (s.length < 2) return null;
    const last = s[s.length - 1];
    const cutoff = D.addDays(last.date, -days);
    let base = null;
    for (const p of s) { if (p.date <= cutoff) base = p; else break; }
    if (!base) base = s[0];
    if (base === last) return null;
    return { delta: last.value - base.value, from: base, to: last, days: D.diffDays(base.date, last.date) };
  };
  const totalFollowers = (c) => (c.accounts || []).reduce((n, a) => n + ((latest(c.id, a.id) || {}).value || 0), 0);
  // The account to chart by default: the one marked main, else the biggest, else the first.
  const mainAccount = (c) => {
    const accts = c.accounts || [];
    return accts.find((a) => a.main) || accts.slice().sort((a, b) => ((latest(c.id, b.id) || {}).value || 0) - ((latest(c.id, a.id) || {}).value || 0))[0] || null;
  };
  const lastUpdated = (c) => st.all('creatorstats').filter((s) => s.creatorId === c.id).reduce((m, s) => (s.date > m ? s.date : m), '');

  const lines = (text) => String(text || '').split('\n').map((s) => s.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);

  // ---- "What thriving creators have in common" ----------------------------------------------------------------
  // Patterns across every creator saved: how often they post, which days, keywords, formats and deal types.
  const patterns = () => {
    const cs = list();
    const count = (arr) => { const m = {}; arr.forEach((k) => { if (k) m[k] = (m[k] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
    const ppw = cs.map((c) => c.postsPerWeek).filter((n) => n != null && n > 0);
    return {
      creators: cs.length,
      avgPostsPerWeek: ppw.length ? ppw.reduce((a, b) => a + b, 0) / ppw.length : null,
      postsPerWeekCount: ppw.length,
      days: count(cs.flatMap((c) => c.uploadDays || [])),
      keywords: count(cs.flatMap((c) => (c.keywords || []).map((k) => k.toLowerCase()))),
      formats: count(cs.flatMap((c) => c.formats || [])),
      platforms: count(cs.flatMap((c) => [...new Set((c.accounts || []).map((a) => a.platform))])),
      dealKinds: count(cs.flatMap((c) => (c.deals || []).map((d) => d.kind))),
      withDeals: cs.filter((c) => (c.deals || []).length).length,
      consistent: cs.filter((c) => ['clockwork', 'mostly'].includes(c.consistency)).length,
      rated: cs.filter((c) => c.consistency).length,
      lessons: cs.flatMap((c) => lines(c.strengths).map((text) => ({ text, creator: c }))),
    };
  };

  return { list, get, create, update, remove, reorder, logFollowers, series, latest, change, totalFollowers, mainAccount, lastUpdated, lines, patterns };
})();

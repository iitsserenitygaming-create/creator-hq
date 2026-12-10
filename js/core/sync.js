// Cloud sync between devices (PC ⇄ iPad) through Supabase, using plain fetch() – no SDK needed.
//
// How it works
// - IndexedDB stays the working copy on each device, so the app is just as fast and still works offline.
// - Every local change adds "coll/id" to an outbox (localStorage). The outbox is uploaded as upserts into one
//   table, public.records (one row per record, soft-deleted rows mark deletions). See supabase-setup.sql.
// - Each upload gets a server-side, ever-increasing `seq`. Devices download rows with seq > the last one they
//   saw, every few seconds while visible, and when the app regains focus or comes back online.
// - Conflicts: last upload wins, per record. A downloaded row never overwrites a local change still waiting in
//   the outbox (the local change is newer and will be uploaded next).
// - Only one window per device talks to the cloud (the main app or the Focus Widget, whichever got the Web Lock
//   first); the others share its results through the BroadcastChannel in db.js.
CC.sync = (() => {
  const LS = 'cc-sync:';
  const PAGE = 250; // rows per download page (kept modest: vision-board photos make rows large)
  const POLL_VISIBLE = 10000;
  const POLL_HIDDEN = 60000;

  const lsGet = (k, fallback) => {
    try { const v = localStorage.getItem(LS + k); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
  };
  const lsSet = (k, v) => {
    try { if (v === undefined || v === null) localStorage.removeItem(LS + k); else localStorage.setItem(LS + k, JSON.stringify(v)); }
    catch (err) { console.warn('Sync state could not be saved', err); }
  };

  // ---- Configuration & session ---------------------------------------------------------------------------
  const config = () => {
    const own = lsGet('config', null) || {};
    const built = CC.SYNC_CONFIG || {};
    return { url: String(own.url || built.url || '').trim().replace(/\/+$/, '').replace(/\/(rest|auth)\/v1$/, ''), key: String(own.key || built.key || '').trim() };
  };
  const isConfigured = () => { const c = config(); return !!(c.url && c.key); };
  const setConfig = (url, key) => lsSet('config', { url: url.trim(), key: key.trim() });
  const session = () => lsGet('session', null);
  const user = () => (session() || {}).user || null;
  // "Linked" = this device's data has been joined to the signed-in account (first-connect choice made).
  const isLinked = () => { const u = user(); return !!(u && isConfigured() && lsGet('linked', null) === u.id); };

  // ---- Status (for the top bar and Settings) -------------------------------------------------------------
  let status = { state: 'off', lastSync: lsGet('lastSync', null), error: null };
  const statusListeners = new Set();
  const setStatus = (patch) => { status = { ...status, ...patch }; statusListeners.forEach((fn) => fn(status)); };
  // Linked earlier but the sign-in expired: keep recording changes and say so, instead of silently stopping.
  const wasLinked = () => !!lsGet('linked', null) && isConfigured();
  const refreshState = () => {
    if (!isLinked()) {
      if (wasLinked() && !session()) return setStatus({ state: 'error', error: 'Signed out of sync. Sign in again in Settings.' });
      return setStatus({ state: 'off' });
    }
    if (status.state === 'off') setStatus({ state: 'idle' });
  };

  // ---- Outbox ---------------------------------------------------------------------------------------------
  // { "coll/id": token }. The token lets an upload clear only the entries it actually sent, so a change made
  // while an upload is in flight is not lost.
  const outbox = () => lsGet('outbox', {});
  const pendingCount = () => Object.keys(outbox()).length;
  const markDirty = (changes) => {
    if (!isLinked() && !wasLinked()) return;
    const ob = outbox();
    const token = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    changes.forEach((c) => { ob[`${c.coll}/${c.id}`] = token; });
    lsSet('outbox', ob);
    schedulePush();
  };
  const markAllDirty = (exceptKeys = new Set()) => {
    const changes = [];
    CC.COLLECTIONS.forEach((coll) => CC.store.all(coll).forEach((r) => { if (!exceptKeys.has(`${coll}/${r.id}`)) changes.push({ coll, id: r.id }); }));
    markDirty(changes);
  };
  CC.store.onLocalWrite(markDirty);

  // ---- HTTP -----------------------------------------------------------------------------------------------
  class SyncError extends Error {
    constructor(message, status) { super(message); this.status = status; }
  }
  const raw = async (path, { method = 'GET', body, headers = {}, token } = {}) => {
    const c = config();
    if (!c.url || !c.key) throw new SyncError('Sync is not set up yet.');
    let res;
    try {
      res = await fetch(c.url + path, {
        method,
        headers: { apikey: c.key, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (err) {
      throw new SyncError(navigator.onLine === false ? 'You are offline.' : 'Could not reach the sync server.', 0);
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (!res.ok) {
      const msg = (json && (json.msg || json.message || json.error_description || json.error)) || res.statusText || 'Request failed';
      throw new SyncError(msg, res.status);
    }
    return json;
  };

  const saveSession = (j) => {
    if (!j || !j.access_token) return null;
    const s = {
      access_token: j.access_token,
      refresh_token: j.refresh_token,
      expires_at: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600),
      user: { id: j.user.id, email: j.user.email },
    };
    lsSet('session', s);
    return s;
  };

  let refreshing = null;
  const refresh = () => {
    if (refreshing) return refreshing;
    const before = session();
    refreshing = (async () => {
      if (!before) throw new SyncError('Not signed in.', 401);
      try {
        return saveSession(await raw('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: before.refresh_token } }));
      } catch (err) {
        // Another window may have refreshed (and rotated) the token a moment ago – use its result.
        const now = session();
        if (now && now.refresh_token !== before.refresh_token) return now;
        if (err.status >= 400 && err.status < 500) {
          lsSet('session', null);
          refreshState();
          throw new SyncError('Your sync sign-in expired. Sign in again in Settings.', 401);
        }
        throw err;
      }
    })().finally(() => { refreshing = null; });
    return refreshing;
  };
  const validSession = async () => {
    const s = session();
    if (!s) throw new SyncError('Not signed in.', 401);
    if (s.expires_at - 60 < Date.now() / 1000) return refresh();
    return s;
  };
  // Authenticated request with one automatic token refresh on 401.
  const api = async (path, opts = {}) => {
    let s = await validSession();
    try {
      return await raw(path, { ...opts, token: s.access_token });
    } catch (err) {
      if (err.status !== 401) throw err;
      s = await refresh();
      return raw(path, { ...opts, token: s.access_token });
    }
  };

  // ---- Auth -----------------------------------------------------------------------------------------------
  const signIn = async (email, password) => {
    const s = saveSession(await raw('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }));
    refreshState();
    return s;
  };
  // Returns the session, or null when Supabase wants the email confirmed first.
  const signUp = async (email, password) => {
    const j = await raw('/auth/v1/signup', { method: 'POST', body: { email, password } });
    const s = j && j.access_token ? saveSession(j) : null;
    refreshState();
    return s;
  };
  // Signing out keeps this device's data; it just stops syncing.
  const signOut = async () => {
    const s = session();
    if (s) raw('/auth/v1/logout', { method: 'POST', token: s.access_token }).catch(() => {});
    ['session', 'linked', 'cursor', 'outbox', 'lastSync'].forEach((k) => lsSet(k, null));
    setStatus({ state: 'off', error: null, lastSync: null });
  };

  // ---- Upload / download ----------------------------------------------------------------------------------
  const splitKey = (k) => { const i = k.indexOf('/'); return [k.slice(0, i), k.slice(i + 1)]; };

  const push = async () => {
    const sent = outbox();
    const keys = Object.keys(sent);
    const uid = user().id;
    // Batches of at most 500 rows or ~2 MB, so a few vision-board photos don't make one huge request.
    const MAX_BYTES = 2 * 1024 * 1024;
    let batch = [];
    let bytes = 0;
    const send = async () => {
      if (!batch.length) return;
      await api('/rest/v1/records?on_conflict=user_id,coll,id', { method: 'POST', body: batch.map((b) => b.row), headers: { Prefer: 'resolution=merge-duplicates,return=minimal' } });
      const now = outbox();
      batch.forEach(({ key }) => { if (now[key] === sent[key]) delete now[key]; });
      lsSet('outbox', now);
      batch = [];
      bytes = 0;
    };
    for (const key of keys) {
      const [coll, id] = splitKey(key);
      const rec = CC.store.get(coll, id);
      const row = { user_id: uid, coll, id, data: rec || null, deleted: !rec };
      const size = rec ? JSON.stringify(rec).length : 100;
      if (batch.length && (batch.length >= 500 || bytes + size > MAX_BYTES)) await send();
      batch.push({ key, row });
      bytes += size;
    }
    await send();
  };

  // Downloads every row with seq > after (paged). Returns { rows, maxSeq }.
  const fetchSince = async (after, { includeDeleted = true } = {}) => {
    const rows = [];
    let cursor = after;
    for (;;) {
      const page = await api(`/rest/v1/records?select=coll,id,data,deleted,seq&seq=gt.${cursor}${includeDeleted ? '' : '&deleted=eq.false'}&order=seq.asc&limit=${PAGE}`);
      if (!page || !page.length) break;
      rows.push(...page);
      cursor = page[page.length - 1].seq;
      if (page.length < PAGE) break;
    }
    return { rows, maxSeq: cursor };
  };

  const pull = async () => {
    const { rows, maxSeq } = await fetchSince(lsGet('cursor', 0));
    if (!rows.length) return 0;
    const waiting = outbox();
    const ops = rows
      .filter((r) => !waiting[`${r.coll}/${r.id}`])
      .map((r) => (r.deleted || !r.data ? { coll: r.coll, type: 'delete', id: r.id } : { coll: r.coll, type: 'put', rec: r.data }));
    const n = CC.store.applyRemote(ops);
    lsSet('cursor', maxSeq);
    return n;
  };

  // ---- First connection of a device -----------------------------------------------------------------------
  // Looks at what is already in the cloud so Settings can ask how to combine it with this device's data.
  const inspectCloud = async () => {
    const { rows, maxSeq } = await fetchSince(0);
    const live = rows.filter((r) => !r.deleted && r.data);
    const counts = {};
    live.forEach((r) => { counts[r.coll] = (counts[r.coll] || 0) + 1; });
    return { rows, live, maxSeq, counts, isEmpty: !live.some((r) => r.coll !== 'meta') };
  };
  // mode: 'upload' (cloud is empty – send everything here), 'cloud' (replace this device with the cloud copy),
  // 'merge' (keep both; the cloud copy wins where the same record exists on both).
  const link = async (mode, cloud) => {
    const uid = user().id;
    lsSet('outbox', {});
    if (mode === 'cloud') {
      const data = {};
      cloud.live.forEach((r) => { if (CC.COLLECTIONS.includes(r.coll)) (data[r.coll] = data[r.coll] || []).push(r.data); });
      await CC.store.replaceAll(data, { fromSync: true });
    } else if (mode === 'merge') {
      CC.store.applyRemote(cloud.live.map((r) => ({ coll: r.coll, type: 'put', rec: r.data })));
    }
    lsSet('cursor', cloud.maxSeq);
    lsSet('linked', uid);
    refreshState();
    if (mode !== 'cloud') markAllDirty(new Set(mode === 'merge' ? cloud.live.map((r) => `${r.coll}/${r.id}`) : []));
    await syncNow({ force: true });
  };

  // ---- Sync loop ------------------------------------------------------------------------------------------
  let leader = false;
  let running = null;
  let again = false;
  let pollTimer = null;
  let pushTimer = null;

  const schedulePoll = () => {
    clearTimeout(pollTimer);
    if (leader) pollTimer = setTimeout(() => syncNow(), document.hidden ? POLL_HIDDEN : POLL_VISIBLE);
  };
  function schedulePush() {
    if (!leader) return; // the leader window notices through the storage event
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => syncNow(), 800);
  }

  // force: run even in a window that isn't the sync leader (used right after linking from Settings).
  async function syncNow({ force = false } = {}) {
    if ((!leader && !force) || !isLinked()) { refreshState(); schedulePoll(); return; }
    if (running) { again = true; return running; }
    running = (async () => {
      setStatus({ state: 'syncing' });
      try {
        await push();
        await pull();
        const now = Date.now();
        lsSet('lastSync', now);
        setStatus({ state: pendingCount() ? 'pending' : 'idle', lastSync: now, error: null });
      } catch (err) {
        console.warn('Sync failed', err);
        if (!isLinked()) refreshState();
        else setStatus({ state: err.status === 0 ? 'offline' : 'error', error: err.message });
      }
    })();
    try { await running; } finally {
      running = null;
      if (again) { again = false; syncNow({ force }); } else schedulePoll();
    }
  }

  const start = () => {
    refreshState();
    const becomeLeader = () => { leader = true; syncNow(); };
    if (navigator.locks && navigator.locks.request) {
      // Held until the window closes; then another window of this app takes over.
      navigator.locks.request('cc-sync-leader', () => { becomeLeader(); return new Promise(() => {}); })
        .catch((err) => { console.warn('Web Locks unavailable, syncing from this window', err); becomeLeader(); });
    } else becomeLeader();

    document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); else schedulePoll(); });
    window.addEventListener('focus', () => syncNow());
    window.addEventListener('online', () => syncNow());
    // Other windows (e.g. the Focus Widget) write to the shared outbox / sign in or out.
    window.addEventListener('storage', (e) => {
      if (!e.key || !e.key.startsWith(LS)) return;
      if (e.key === LS + 'outbox') schedulePush();
      else if (e.key === LS + 'lastSync' && !leader) setStatus({ lastSync: lsGet('lastSync', null), state: isLinked() ? 'idle' : 'off', error: null });
      else if (e.key === LS + 'linked' || e.key === LS + 'session') { refreshState(); syncNow(); }
    });
  };

  return {
    start, syncNow, signIn, signUp, signOut, inspectCloud, link,
    config, setConfig, isConfigured, isLinked, user, pendingCount,
    get status() { return status; },
    onStatus(fn) { statusListeners.add(fn); return () => statusListeners.delete(fn); },
  };
})();

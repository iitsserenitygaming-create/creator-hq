// Local-first data layer.
// All records are kept in memory for fast synchronous reads and written through to IndexedDB on every change.
// Views never touch IndexedDB directly – they go through CC.store – so a cloud-sync adapter can later replace
// the `backend` object without rewriting the app.
CC.COLLECTIONS = ['games', 'releases', 'projects', 'tasks', 'ideas', 'events', 'activity', 'alerts', 'meta',
  // Progression page: channels + their stat snapshots, the daily activity log, custom habits, vision board.
  'channels', 'metrics', 'habitlog', 'habits', 'vision',
  // v3: creators I look up to (+ their follower history) and my achievements & wins.
  'creators', 'creatorstats', 'wins'];
CC.SCHEMA_VERSION = 3; // v2 adds the Progression collections, v3 creators + wins (new empty stores; existing data untouched)

CC.store = (() => {
  const data = {};
  CC.COLLECTIONS.forEach((c) => (data[c] = new Map()));
  const listeners = new Set();
  let pending = 0;
  let saveListeners = new Set();
  let lastError = null;
  let version = 0; // bumps on every change; lets logic memoize derived data

  // ---- Backends -------------------------------------------------------------------------------------------
  const DB_NAME = 'creator-command-center';

  const idbBackend = {
    name: 'IndexedDB',
    db: null,
    open() {
      return new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error('IndexedDB unavailable'));
        const req = indexedDB.open(DB_NAME, CC.SCHEMA_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          CC.COLLECTIONS.forEach((c) => {
            if (!db.objectStoreNames.contains(c)) db.createObjectStore(c, { keyPath: 'id' });
          });
        };
        req.onsuccess = () => {
          this.db = req.result;
          // A newer version of the app opened elsewhere wants to upgrade the database: step aside and reload
          // so this window runs the new code too.
          this.db.onversionchange = () => { this.db.close(); location.reload(); };
          resolve();
        };
        req.onerror = () => reject(req.error);
        // An older window (e.g. the Focus Widget) still has the database open. Wait for it instead of falling
        // back to an empty localStorage copy; the upgrade continues as soon as that window closes.
        req.onblocked = () => {
          const boot = document.querySelector('.boot');
          if (boot) boot.textContent = 'Updating your data… close any other Creator HQ windows (like the Focus Widget) to continue.';
        };
      });
    },
    loadAll() {
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(CC.COLLECTIONS, 'readonly');
        const out = {};
        CC.COLLECTIONS.forEach((c) => {
          const r = tx.objectStore(c).getAll();
          r.onsuccess = () => (out[c] = r.result);
        });
        tx.oncomplete = () => resolve(out);
        tx.onerror = () => reject(tx.error);
      });
    },
    // ops: [{coll, type:'put'|'delete'|'clear', rec?, id?}]
    write(ops) {
      return new Promise((resolve, reject) => {
        const colls = [...new Set(ops.map((o) => o.coll))];
        const tx = this.db.transaction(colls, 'readwrite');
        ops.forEach((o) => {
          const s = tx.objectStore(o.coll);
          if (o.type === 'put') s.put(o.rec);
          else if (o.type === 'delete') s.delete(o.id);
          else if (o.type === 'clear') s.clear();
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
      });
    },
  };

  // Used only if IndexedDB cannot be opened (e.g. some privacy modes).
  const lsBackend = {
    name: 'localStorage',
    key: DB_NAME + ':data',
    open() { return Promise.resolve(); },
    loadAll() {
      try { return Promise.resolve(JSON.parse(localStorage.getItem(this.key) || '{}')); }
      catch { return Promise.resolve({}); }
    },
    write() {
      const out = {};
      CC.COLLECTIONS.forEach((c) => (out[c] = [...data[c].values()]));
      localStorage.setItem(this.key, JSON.stringify(out));
      return Promise.resolve();
    },
  };

  let backend = idbBackend;

  // ---- Write queue (batched per animation frame) ----------------------------------------------------------
  let queue = [];
  let flushScheduled = false;
  const scheduleFlush = () => {
    if (flushScheduled) return;
    flushScheduled = true;
    setTimeout(flush, 0);
  };
  const flush = async () => {
    flushScheduled = false;
    const ops = queue;
    queue = [];
    if (!ops.length) return;
    pending++;
    emitSave();
    try {
      await backend.write(ops);
      lastError = null;
    } catch (err) {
      lastError = err;
      console.error('Save failed', err);
      CC.ui && CC.ui.toast('⚠️ Could not save changes: ' + (err.message || err), { tone: 'error' });
    } finally {
      pending--;
      emitSave();
    }
  };
  const emitSave = () => saveListeners.forEach((fn) => fn({ saving: pending > 0 || queue.length > 0, error: lastError }));

  // ---- Change notifications -------------------------------------------------------------------------------
  let notifyScheduled = false;
  const notify = () => {
    if (notifyScheduled) return;
    notifyScheduled = true;
    const run = () => {
      notifyScheduled = false;
      listeners.forEach((fn) => fn());
    };
    // Hidden/minimized windows get no animation frames, so changes synced from another window would wait;
    // fall back to a timer there.
    if (document.hidden) setTimeout(run, 50);
    else requestAnimationFrame(run);
  };

  // ---- Cross-window sync ----------------------------------------------------------------------------------
  // The main app and the pop-out Focus Widget each hold an in-memory copy. Every local change is broadcast so
  // the other windows apply it to memory (they don't re-write it to IndexedDB – the sender already does) and
  // never save over it with stale data.
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel(DB_NAME + ':sync') : null;
  const broadcast = (msg) => { try { channel && channel.postMessage(msg); } catch (err) { console.warn('Sync broadcast failed', err); } };
  const reloadFromBackend = async () => {
    const loaded = await backend.loadAll();
    CC.COLLECTIONS.forEach((c) => { data[c].clear(); (loaded[c] || []).forEach((r) => data[c].set(r.id, r)); });
    version++;
    notify();
  };
  if (channel) {
    channel.onmessage = ({ data: m }) => {
      if (!m || (m.type !== 'reload' && !CC.COLLECTIONS.includes(m.coll))) return;
      if (m.type === 'put') data[m.coll].set(m.rec.id, m.rec);
      else if (m.type === 'delete') data[m.coll].delete(m.id);
      else if (m.type === 'reload') return void reloadFromBackend().catch((err) => console.error('Sync reload failed', err));
      version++;
      notify();
    };
  }

  // ---- Cloud sync hooks -----------------------------------------------------------------------------------
  // Changes made on this device are reported to the sync engine (js/core/sync.js) so it can upload them.
  // Changes that arrive from the cloud go through applyRemote() and are NOT reported back.
  let localWriteHook = null;
  const reportLocal = (ops) => { if (localWriteHook && ops.length) try { localWriteHook(ops); } catch (err) { console.error('Sync hook failed', err); } };
  // Key-order-insensitive comparison: the cloud database returns JSON objects with their keys reordered.
  const stable = (v) => JSON.stringify(v, (k, val) => (val && typeof val === 'object' && !Array.isArray(val)
    ? Object.keys(val).sort().reduce((o, key) => ((o[key] = val[key]), o), {}) : val));

  const uid = (prefix = 'id') => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

  return {
    uid,
    get backendName() { return backend.name; },
    get version() { return version; },
    async init() {
      try {
        await idbBackend.open();
        backend = idbBackend;
      } catch (err) {
        console.warn('Falling back to localStorage:', err);
        backend = lsBackend;
      }
      const loaded = await backend.loadAll();
      CC.COLLECTIONS.forEach((c) => (loaded[c] || []).forEach((r) => data[c].set(r.id, r)));
    },
    isEmpty() {
      return ['games', 'releases', 'projects', 'tasks', 'ideas', 'events'].every((c) => data[c].size === 0);
    },
    all(coll) { return [...data[coll].values()]; },
    get(coll, id) { return id ? data[coll].get(id) || null : null; },
    put(coll, rec) {
      version++;
      data[coll].set(rec.id, rec);
      const copy = JSON.parse(JSON.stringify(rec));
      queue.push({ coll, type: 'put', rec: copy });
      broadcast({ coll, type: 'put', rec: copy });
      reportLocal([{ coll, id: rec.id }]);
      scheduleFlush();
      emitSave();
      notify();
      return rec;
    },
    remove(coll, id) {
      version++;
      data[coll].delete(id);
      queue.push({ coll, type: 'delete', id });
      broadcast({ coll, type: 'delete', id });
      reportLocal([{ coll, id }]);
      scheduleFlush();
      emitSave();
      notify();
    },
    // Apply changes downloaded from the cloud: ops = [{coll, type:'put', rec} | {coll, type:'delete', id}].
    // Unchanged records are skipped so polling doesn't cause needless re-renders. Returns the number applied.
    applyRemote(ops) {
      const changed = ops.filter((o) => CC.COLLECTIONS.includes(o.coll) && (o.type === 'delete'
        ? data[o.coll].has(o.id)
        : o.rec && typeof o.rec.id === 'string' && stable(data[o.coll].get(o.rec.id) || null) !== stable(o.rec)));
      if (!changed.length) return 0;
      version++;
      changed.forEach((o) => {
        if (o.type === 'put') data[o.coll].set(o.rec.id, o.rec);
        else data[o.coll].delete(o.id);
        queue.push(o);
        broadcast(o);
      });
      scheduleFlush();
      emitSave();
      notify();
      return changed.length;
    },
    onLocalWrite(fn) { localWriteHook = fn; },
    // Replace everything (import / reset). Writes are a single transaction so a failed import can't half-apply.
    // { fromSync: true } = the new data came from the cloud, so don't report it back as local changes.
    async replaceAll(newData, { fromSync = false } = {}) {
      if (!fromSync) {
        const changes = [];
        CC.COLLECTIONS.forEach((c) => {
          const ids = new Set([...data[c].keys(), ...(newData[c] || []).map((r) => r.id)]);
          ids.forEach((id) => changes.push({ coll: c, id }));
        });
        reportLocal(changes);
      }
      const ops = [];
      CC.COLLECTIONS.forEach((c) => {
        ops.push({ coll: c, type: 'clear' });
        (newData[c] || []).forEach((rec) => ops.push({ coll: c, type: 'put', rec }));
      });
      version++;
      CC.COLLECTIONS.forEach((c) => {
        data[c].clear();
        (newData[c] || []).forEach((r) => data[c].set(r.id, r));
      });
      pending++;
      emitSave();
      try { await backend.write(ops); } finally { pending--; emitSave(); }
      broadcast({ type: 'reload' });
      notify();
    },
    snapshot() {
      const out = {};
      CC.COLLECTIONS.forEach((c) => (out[c] = [...data[c].values()]));
      return JSON.parse(JSON.stringify(out));
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    onSave(fn) { saveListeners.add(fn); return () => saveListeners.delete(fn); },
    notify,
    flushNow: flush,
  };
})();

// ---- Settings (stored as a single record in `meta`) ------------------------------------------------------
CC.settings = () => {
  const s = CC.store.get('meta', 'settings') || {};
  const d = CC.DEFAULT_SETTINGS;
  return {
    ...d, ...s,
    urgency: { ...d.urgency, ...(s.urgency || {}) },
    forgotten: { ...d.forgotten, ...(s.forgotten || {}) },
    checklists: { ...d.checklists, ...(s.checklists || {}) },
  };
};
CC.updateSettings = (patch) => CC.store.put('meta', { ...CC.settings(), ...patch, id: 'settings' });

// ---- Backup / restore ------------------------------------------------------------------------------------
CC.backup = {
  exportJSON() {
    const payload = { app: 'creator-command-center', schemaVersion: CC.SCHEMA_VERSION, exportedAt: CC.dates.isoNow(), data: CC.store.snapshot() };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `creator-command-center-backup-${CC.dates.today()}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  },
  // Validates before touching anything so a bad file never wipes existing data.
  parse(text) {
    let payload;
    try { payload = JSON.parse(text); } catch { throw new Error('That file is not valid JSON.'); }
    if (!payload || payload.app !== 'creator-command-center' || typeof payload.data !== 'object') {
      throw new Error('That file is not a Creator Command Center backup.');
    }
    const clean = {};
    CC.COLLECTIONS.forEach((c) => {
      const list = payload.data[c] || [];
      if (!Array.isArray(list)) throw new Error(`Backup section "${c}" is corrupted.`);
      clean[c] = list.filter((r) => r && typeof r.id === 'string');
    });
    return clean;
  },
};

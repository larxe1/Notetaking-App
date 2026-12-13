import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

// ═══════════════════════════════════════════════════════════════════════════
// Browser-global mock harness (installed BEFORE importing app modules)
// ═══════════════════════════════════════════════════════════════════════════

function createMockLocalStorage() {
  const store = new Map();
  return {
    get length() { return store.size; },
    key(i) { return Array.from(store.keys())[i] ?? null; },
    getItem(k) { return store.has(String(k)) ? store.get(String(k)) : null; },
    setItem(k, v) { store.set(String(k), String(v)); },
    removeItem(k) { store.delete(String(k)); },
    clear() { store.clear(); },
  };
}

const dispatchedEvents = [];
const windowListeners = new Map();

const origSetInterval = globalThis.setInterval;
const _activeIntervals = [];
globalThis.setInterval = (fn, ms, ...args) => {
  const t = origSetInterval(fn, ms, ...args);
  if (t && typeof t.unref === 'function') t.unref();
  _activeIntervals.push(t);
  return t;
};

const origSetTimeout = globalThis.setTimeout;
const _activeTimeouts = [];
globalThis.setTimeout = (fn, ms, ...args) => {
  const t = origSetTimeout(fn, ms, ...args);
  if (t && typeof t.unref === 'function' && (Number(ms) || 0) >= 500) t.unref();
  _activeTimeouts.push(t);
  return t;
};

globalThis.BroadcastChannel = class MockBroadcastChannel {
  constructor(name) { this.name = name; }
  postMessage() {}
  close() {}
};

globalThis.localStorage = createMockLocalStorage();
Object.defineProperty(globalThis, 'navigator', {
  value: { onLine: true },
  configurable: true,
  writable: true,
});
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.detail = init.detail;
  }
};
globalThis.window = {
  APP_CONFIG: {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_KEY: 'anon-key',
    GOOGLE_CLIENT_ID: 'client-id',
  },
  addEventListener(type, fn) {
    if (!windowListeners.has(type)) windowListeners.set(type, []);
    windowListeners.get(type).push(fn);
  },
  removeEventListener(type, fn) {
    const arr = windowListeners.get(type);
    if (!arr) return;
    const idx = arr.indexOf(fn);
    if (idx >= 0) arr.splice(idx, 1);
  },
  dispatchEvent(ev) {
    dispatchedEvents.push(ev);
    for (const fn of (windowListeners.get(ev.type) || [])) fn(ev);
    return true;
  },
};
globalThis.document = {
  getElementById() { return null; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
};

const supabaseUpserts = [];
const supabaseUpdates = [];
let mockAppSettingsByKey = {};

globalThis.supabase = {
  createClient() {
    return {
      from(table) {
        return {
          upsert: async (row) => {
            supabaseUpserts.push({ table, row });
            return { error: null };
          },
          update: (patch) => ({
            eq: async (col, val) => {
              supabaseUpdates.push({ table, patch, col, val });
              return { error: null };
            },
          }),
          select: () => ({
            eq: (_col, keyVal) => ({
              maybeSingle: async () => ({
                data: Object.prototype.hasOwnProperty.call(mockAppSettingsByKey, keyVal)
                  ? { value: mockAppSettingsByKey[keyVal] }
                  : null,
                error: null,
              }),
            }),
            like: async () => ({ data: [], error: null }),
            order: () => ({
              order: () => ({
                range: async () => ({ data: [], error: null }),
                order: () => ({
                  range: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          }),
        };
      },
    };
  },
};

// Minimal in-memory IndexedDB mock supporting upgrades, keyPath, get/put/delete
function createMockIndexedDB({ initialVersion = 4, initialStores = ['pdf_blobs', 'fs_config', 'notepad_history', 'group_notes_cache', 'pdf_text_index'] } = {}) {
  let dbVersion = initialVersion;
  const stores = new Map();
  for (const name of initialStores) {
    stores.set(name, { keyPath: name === 'codal_ref_cache' ? 'key' : 'id', data: new Map() });
  }
  const upgradeCalls = [];

  const api = {
    upgradeCalls,
    stores,
    get version() { return dbVersion; },
    open(_name, requestedVersion) {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null };
      const db = {
        objectStoreNames: {
          contains: (n) => stores.has(n),
        },
        createObjectStore(n, opts = {}) {
          if (!stores.has(n)) {
            stores.set(n, { keyPath: opts.keyPath || 'key', data: new Map() });
          }
          return {};
        },
        transaction(storeName) {
          const tx = {
            oncomplete: null,
            onabort: null,
            onerror: null,
            objectStore() {
              const st = stores.get(storeName);
              if (!st) throw new Error(`Missing store: ${storeName}`);
              return {
                get(key) {
                  const r = { onsuccess: null, onerror: null, result: st.data.get(key) };
                  queueMicrotask(() => { if (r.onsuccess) r.onsuccess(); });
                  return r;
                },
                put(val) {
                  const key = val[st.keyPath];
                  st.data.set(key, structuredClone(val));
                  const r = { onsuccess: null, onerror: null, result: key };
                  queueMicrotask(() => {
                    if (r.onsuccess) r.onsuccess();
                    if (tx.oncomplete) tx.oncomplete();
                  });
                  return r;
                },
                delete(key) {
                  st.data.delete(key);
                  const r = { onsuccess: null, onerror: null, result: undefined };
                  queueMicrotask(() => {
                    if (r.onsuccess) r.onsuccess();
                    if (tx.oncomplete) tx.oncomplete();
                  });
                  return r;
                },
              };
            },
          };
          return tx;
        },
      };

      queueMicrotask(() => {
        req.result = db;
        if (requestedVersion > dbVersion) {
          upgradeCalls.push({ from: dbVersion, to: requestedVersion });
          dbVersion = requestedVersion;
          if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: db } });
        }
        if (req.onsuccess) req.onsuccess({ target: { result: db } });
      });
      return req;
    },
  };
  return api;
}

globalThis.localStorage.setItem(
  'local_codal_default_pdfs_v1',
  JSON.stringify({ updatedAt: 42, subjects: { 'subj-boot': 'pdf-boot' }, folders: {} })
);

const { S } = await import('../src/state.js');
const initialCodalDefaultPdfs = structuredClone(S.codalDefaultPdfs);
const pdfcache = await import('../src/pdfcache.js');
const dbMod = await import('../src/db.js');

after(() => {
  for (const h of _activeIntervals) clearInterval(h);
  for (const h of _activeTimeouts) clearTimeout(h);
  globalThis.setInterval = origSetInterval;
  globalThis.setTimeout = origSetTimeout;
  delete globalThis.indexedDB;
});

beforeEach(() => {
  globalThis.localStorage.clear();
  dispatchedEvents.length = 0;
  supabaseUpserts.length = 0;
  supabaseUpdates.length = 0;
  mockAppSettingsByKey = {};
  S.subjects = [{ id: 'subj-1', name: 'Civil Law' }];
  S.folders = [{ id: 'fold-1', subject_id: 'subj-1', name: 'Damages', notes: '' }];
  S.pdfs = [{ id: 'pdf-1', name: 'Civil Code.pdf' }];
  S.folderNotesMap = {};
  S.codalDefaultPdfs = { updatedAt: 0, subjects: {}, folders: {} };
});

describe('State initial codalDefaultPdfs', () => {
  it('loads initial S.codalDefaultPdfs from local_codal_default_pdfs_v1 on startup', () => {
    assert.deepEqual(initialCodalDefaultPdfs, {
      updatedAt: 42,
      subjects: { 'subj-boot': 'pdf-boot' },
      folders: {},
    });
  });

  it('exposes S.codalDefaultPdfs with default shape', () => {
    assert.deepEqual(S.codalDefaultPdfs, { updatedAt: 0, subjects: {}, folders: {} });
  });
});

describe('applyCodalDefaultPdfsMap & dbSaveCodalDefaultPdfs', () => {
  it('normalizes { updatedAt, subjects, folders }, rejects invalid shapes safely, and enforces timestamp-wins merge', () => {
    const initial = dbMod.applyCodalDefaultPdfsMap({
      updatedAt: 2000,
      subjects: { 'subj-1': 'pdf-1', '  ': 'bad', 'subj-bad': 123 },
      folders: { 'fold-1': 'pdf-2' },
    });
    assert.deepEqual(initial, {
      updatedAt: 2000,
      subjects: { 'subj-1': 'pdf-1' },
      folders: { 'fold-1': 'pdf-2' },
    });
    assert.deepEqual(S.codalDefaultPdfs, initial);

    // Stale remote snapshot must be ignored
    const afterStale = dbMod.applyCodalDefaultPdfsMap({
      updatedAt: 1000,
      subjects: { 'subj-1': 'pdf-old' },
      folders: {},
    });
    assert.deepEqual(afterStale, initial);
    assert.deepEqual(S.codalDefaultPdfs, initial);

    // Invalid shapes must not corrupt S.codalDefaultPdfs
    assert.deepEqual(dbMod.applyCodalDefaultPdfsMap(null), initial);
    assert.deepEqual(dbMod.applyCodalDefaultPdfsMap(['bad']), initial);
    assert.deepEqual(dbMod.applyCodalDefaultPdfsMap('not-valid-json'), initial);

    // Newer snapshot overwrites cleanly
    const newer = dbMod.applyCodalDefaultPdfsMap(JSON.stringify({
      updatedAt: 3000,
      subjects: { 'subj-1': 'pdf-3' },
      folders: {},
    }));
    assert.deepEqual(newer, {
      updatedAt: 3000,
      subjects: { 'subj-1': 'pdf-3' },
      folders: {},
    });
    assert.equal(
      JSON.parse(globalThis.localStorage.getItem('local_codal_default_pdfs_v1')).updatedAt,
      3000
    );
  });

  it('dbSaveCodalDefaultPdfs persists localStorage, upserts app_settings, and dispatches la:codal-default-pdfs-changed', async () => {
    await dbMod.dbSaveCodalDefaultPdfs(
      { updatedAt: 5000, subjects: { 'subj-1': 'pdf-1' }, folders: { 'fold-1': 'pdf-9' } },
      { source: 'picker' }
    );

    const stored = JSON.parse(globalThis.localStorage.getItem('local_codal_default_pdfs_v1'));
    assert.equal(stored.updatedAt, 5000);
    assert.equal(stored.subjects['subj-1'], 'pdf-1');
    assert.equal(stored.folders['fold-1'], 'pdf-9');

    const upsert = supabaseUpserts.find(u => u.table === 'app_settings' && u.row.key === 'codal_default_pdfs_v1');
    assert.ok(upsert, 'expected upsert into app_settings under codal_default_pdfs_v1');
    assert.equal(JSON.parse(upsert.row.value).folders['fold-1'], 'pdf-9');

    const ev = dispatchedEvents.find(e => e.type === 'la:codal-default-pdfs-changed');
    assert.ok(ev, 'expected la:codal-default-pdfs-changed event');
    assert.equal(ev.detail.source, 'picker');
  });

  it('dbLoad fetches codal_default_pdfs_v1 from app_settings and restores from localStorage when offline', async () => {
    mockAppSettingsByKey = {
      codal_default_pdfs_v1: JSON.stringify({
        updatedAt: 9000,
        subjects: { 'subj-1': 'pdf-remote' },
        folders: {},
      }),
    };
    await dbMod.dbLoad(0);
    assert.equal(S.codalDefaultPdfs.updatedAt, 9000);
    assert.equal(S.codalDefaultPdfs.subjects['subj-1'], 'pdf-remote');

    // Reset in-memory state and simulate offline fallback restore
    S.codalDefaultPdfs = { updatedAt: 0, subjects: {}, folders: {} };
    globalThis.localStorage.setItem(
      'local_codal_default_pdfs_v1',
      JSON.stringify({ updatedAt: 9500, subjects: { 'subj-1': 'pdf-offline' }, folders: {} })
    );
    globalThis.localStorage.setItem(
      'local_lib_snapshot',
      JSON.stringify({ subjects: [], folders: [], pdfs: [], colorCats: [], saved_at: Date.now() })
    );
    globalThis.navigator.onLine = false;
    try {
      await dbMod.dbLoad(0);
    } finally {
      globalThis.navigator.onLine = true;
    }
    assert.equal(S.codalDefaultPdfs.updatedAt, 9500);
    assert.equal(S.codalDefaultPdfs.subjects['subj-1'], 'pdf-offline');
  });
});

describe('dbUpdateFolderNotes event dispatch', () => {
  it('dispatches la:folder-notes-updated with { folderId, notes }', async () => {
    await dbMod.dbUpdateFolderNotes('fold-1', '<p>Article 2205 applies.</p>');
    const ev = dispatchedEvents.find(e => e.type === 'la:folder-notes-updated');
    assert.ok(ev, 'expected la:folder-notes-updated event');
    assert.deepEqual(ev.detail, {
      folderId: 'fold-1',
      notes: '<p>Article 2205 applies.</p>',
    });
  });
});

describe('IndexedDB v5 codal_ref_cache helpers', () => {
  it('returns null/false gracefully when indexedDB is unavailable', async () => {
    delete globalThis.indexedDB;
    assert.equal(await pdfcache.getCodalRefCache('provisions:pdf-1'), null);
    assert.equal(await pdfcache.setCodalRefCache({ key: 'provisions:pdf-1', provisions: {} }), false);
    assert.equal(await pdfcache.deleteCodalRefCache('provisions:pdf-1'), false);
  });

  it('upgrades to DB_VERSION 5, creates codal_ref_cache store, and round-trips records', async () => {
    const mockIdb = createMockIndexedDB({ initialVersion: 4 });
    globalThis.indexedDB = mockIdb;

    const okSet = await pdfcache.setCodalRefCache({
      key: 'provisions:pdf-1',
      pdf_id: 'pdf-1',
      provisions: { 'article:2205': { num: '2205', page: 161 } },
    });
    assert.equal(okSet, true);
    assert.equal(mockIdb.version, 5);
    assert.ok(mockIdb.stores.has('codal_ref_cache'));

    const got = await pdfcache.getCodalRefCache('provisions:pdf-1');
    assert.ok(got);
    assert.equal(got.key, 'provisions:pdf-1');
    assert.equal(got.provisions['article:2205'].page, 161);

    const okDel = await pdfcache.deleteCodalRefCache('provisions:pdf-1');
    assert.equal(okDel, true);
    assert.equal(await pdfcache.getCodalRefCache('provisions:pdf-1'), null);
  });
});

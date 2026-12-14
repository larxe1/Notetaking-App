import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

// ═══════════════════════════════════════════════════════════════════════════
// Browser-global mock harness (installed BEFORE importing app modules)
// ═══════════════════════════════════════════════════════════════════════════

function createMockLocalStorage() {
  const store = new Map();
  let setItemHook = null;
  return {
    get length() { return store.size; },
    key(i) { return Array.from(store.keys())[i] ?? null; },
    getItem(k) { return store.has(String(k)) ? store.get(String(k)) : null; },
    setItem(k, v) {
      if (setItemHook) setItemHook(String(k), String(v));
      store.set(String(k), String(v));
    },
    removeItem(k) { store.delete(String(k)); },
    clear() { store.clear(); },
    _setHook(fn) { setItemHook = fn; },
  };
}

const mockLS = createMockLocalStorage();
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

globalThis.localStorage = mockLS;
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

// Minimal in-memory IndexedDB mock starting at DB_VERSION 5 with codal_ref_cache
function createMockIndexedDB() {
  let dbVersion = 5;
  const stores = new Map([
    ['pdf_blobs', { keyPath: 'id', data: new Map() }],
    ['fs_config', { keyPath: 'key', data: new Map() }],
    ['notepad_history', { keyPath: 'pdf_id', data: new Map() }],
    ['group_notes_cache', { keyPath: 'doc_id', data: new Map() }],
    ['pdf_text_index', { keyPath: 'pdf_id', data: new Map() }],
    ['codal_ref_cache', { keyPath: 'key', data: new Map() }],
  ]);
  const upgradeCalls = [];

  return {
    stores,
    upgradeCalls,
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
}

const mockIdb = createMockIndexedDB();
globalThis.indexedDB = mockIdb;

const storeMod = await import('../src/bulk-annotate-store.js');
const {
  FOLDER_SYNC_STORAGE_KEY,
  UNDO_HISTORY_STORAGE_KEY,
  MAX_UNDO_HISTORY,
  computeFolderNotesHash,
  getAllFolderSyncRecords,
  getFolderSyncStatus,
  markFolderSynced,
  getUndoHistory,
  pushUndoHistoryEntry,
  removeUndoHistoryEntry,
  pruneItemFromUndoHistory,
  computeOcrSignature,
  getCachedBulkPageTokens,
  setCachedBulkPageTokens,
  clearCachedBulkPageTokens,
} = storeMod;

after(() => {
  for (const h of _activeIntervals) clearInterval(h);
  for (const h of _activeTimeouts) clearTimeout(h);
  globalThis.setInterval = origSetInterval;
  globalThis.setTimeout = origSetTimeout;
  delete globalThis.indexedDB;
});

beforeEach(() => {
  mockLS._setHook(null);
  mockLS.clear();
  dispatchedEvents.length = 0;
  mockIdb.stores.get('codal_ref_cache').data.clear();
});

describe('computeFolderNotesHash', () => {
  it('returns empty string for empty or markup-only HTML', () => {
    assert.equal(computeFolderNotesHash(''), '');
    assert.equal(computeFolderNotesHash(null), '');
    assert.equal(computeFolderNotesHash('   <p><br></p>  &nbsp; '), '');
    assert.equal(computeFolderNotesHash('<span class="folder-ref-flash"></span>'), '');
  });

  it('produces deterministic 8-char hex hash and ignores .folder-ref-flash and whitespace/tag noise', () => {
    const base = computeFolderNotesHash('<p>Art. 19 — Abuse of Rights</p>');
    assert.match(base, /^[0-9a-f]{8}$/);

    const withFlash = computeFolderNotesHash('<p class="folder-ref-flash">Art.&nbsp;19 &mdash; Abuse of Rights</p>');
    const withPlainDash = computeFolderNotesHash('<p>Art.&nbsp;19 — Abuse of Rights</p>');
    assert.equal(withPlainDash, base);

    const flashVariant = computeFolderNotesHash('<div class="foo folder-ref-flash bar">  Art.   19   —   Abuse of Rights  </div>');
    assert.equal(flashVariant, base);

    const changed = computeFolderNotesHash('<p>Art. 20 — Abuse of Rights</p>');
    assert.notEqual(changed, base);
    assert.notEqual(withFlash, '');
  });
});

describe('Folder sync registry (getFolderSyncStatus / markFolderSynced)', () => {
  it('returns none when unsynced, synced on match or undefined, and stale on edit', () => {
    assert.deepEqual(getFolderSyncStatus('fold-1', '<p>Art. 19</p>'), { state: 'none', record: null });

    const rec = markFolderSynced('fold-1', {
      pdfId: 'pdf-civil',
      pdfName: 'Civil Code.pdf',
      notesHtml: '<p>Art. 19</p>',
      itemCount: 3,
      tag: 'Obligations › Abuse',
    });
    assert.equal(rec.folderId, 'fold-1');
    assert.equal(rec.pdfId, 'pdf-civil');
    assert.equal(rec.itemCount, 3);
    assert.match(rec.contentHash, /^[0-9a-f]{8}$/);

    assert.equal(dispatchedEvents.length, 1);
    assert.equal(dispatchedEvents[0].type, 'la:folder-sync-changed');
    assert.equal(dispatchedEvents[0].detail.folderId, 'fold-1');

    // Exact match -> synced
    assert.equal(getFolderSyncStatus('fold-1', '<p class="folder-ref-flash">Art. 19</p>').state, 'synced');

    // Unloaded folder notes (undefined) -> synced
    assert.equal(getFolderSyncStatus('fold-1', undefined).state, 'synced');

    // Modified notes -> stale
    assert.equal(getFolderSyncStatus('fold-1', '<p>Art. 19 + Art. 20</p>').state, 'stale');
  });

  it('recovers cleanly from corrupt localStorage JSON', () => {
    mockLS.setItem(FOLDER_SYNC_STORAGE_KEY, '{not-valid-json');
    assert.deepEqual(getAllFolderSyncRecords(), {});
    assert.deepEqual(getFolderSyncStatus('fold-1', '<p>x</p>'), { state: 'none', record: null });
  });
});

describe('Undo history persistence & pruning', () => {
  it('prepends entries and enforces MAX_UNDO_HISTORY = 10', () => {
    assert.equal(MAX_UNDO_HISTORY, 10);
    for (let i = 1; i <= 13; i++) {
      pushUndoHistoryEntry({
        runId: `run-${i}`,
        pdfId: 'pdf-1',
        pdfName: 'Civil Code.pdf',
        sourceLabel: `Run ${i}`,
        tag: 'Topic',
        totalItems: i,
        batches: [{
          targetPdfId: 'pdf-1',
          pdfName: 'Civil Code.pdf',
          batchResult: { createdAnnIds: [`ann-${i}`], appendedNotes: [], replacedNotes: [], itemResults: [] },
        }],
      });
    }

    const hist = getUndoHistory();
    assert.equal(hist.length, 10);
    assert.equal(hist[0].runId, 'run-13');
    assert.equal(hist[9].runId, 'run-4');

    const afterRemove = removeUndoHistoryEntry('run-10');
    assert.equal(afterRemove.length, 9);
    assert.equal(afterRemove.some(e => e.runId === 'run-10'), false);
  });

  it('gracefully trims oldest entries on QuotaExceededError', () => {
    pushUndoHistoryEntry({
      runId: 'old-1',
      pdfId: 'pdf-1',
      pdfName: 'Civil.pdf',
      totalItems: 1,
      batches: [{ targetPdfId: 'pdf-1', pdfName: 'Civil.pdf', batchResult: { createdAnnIds: ['a1'] } }],
    });
    pushUndoHistoryEntry({
      runId: 'old-2',
      pdfId: 'pdf-1',
      pdfName: 'Civil.pdf',
      totalItems: 1,
      batches: [{ targetPdfId: 'pdf-1', pdfName: 'Civil.pdf', batchResult: { createdAnnIds: ['a2'] } }],
    });

    // Reject writes larger than 480 chars with QuotaExceededError
    mockLS._setHook((key, val) => {
      if (key === UNDO_HISTORY_STORAGE_KEY && val.length > 480) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
    });

    const result = pushUndoHistoryEntry({
      runId: 'newest',
      pdfId: 'pdf-1',
      pdfName: 'Civil.pdf',
      totalItems: 1,
      batches: [{ targetPdfId: 'pdf-1', pdfName: 'Civil.pdf', batchResult: { createdAnnIds: ['a3'] } }],
    });

    assert.ok(result.length >= 1 && result.length < 3);
    assert.equal(result[0].runId, 'newest');
    assert.equal(getUndoHistory()[0].runId, 'newest');
  });

  it('pruneItemFromUndoHistory removes undone create/append/replace items and drops empty runs', () => {
    pushUndoHistoryEntry({
      runId: 'run-prune',
      pdfId: 'pdf-1',
      pdfName: 'Civil.pdf',
      totalItems: 3,
      batches: [
        {
          targetPdfId: 'pdf-1',
          pdfName: 'Civil.pdf',
          batchResult: {
            createdAnnIds: ['ann-create-1'],
            appendedNotes: [{ noteId: 'note-append-1', annId: 'ann-existing' }],
            replacedNotes: [{ id: 'note-repl-1' }],
            itemResults: [
              { action: 'create', annId: 'ann-create-1', label: 'Art. 1' },
              { action: 'append', createdNoteIds: ['note-append-1'], label: 'Art. 2' },
              { action: 'replace', deletedNotes: [{ id: 'note-repl-1' }], label: 'Art. 3' },
            ],
          },
        },
      ],
    });

    let hist = pruneItemFromUndoHistory('pdf-1', { action: 'create', annId: 'ann-create-1' });
    assert.equal(hist.length, 1);
    assert.deepEqual(hist[0].batches[0].batchResult.createdAnnIds, []);
    assert.equal(hist[0].batches[0].batchResult.itemResults.length, 2);

    hist = pruneItemFromUndoHistory('pdf-1', { action: 'append', createdNoteIds: ['note-append-1'] });
    assert.equal(hist.length, 1);
    assert.deepEqual(hist[0].batches[0].batchResult.appendedNotes, []);

    hist = pruneItemFromUndoHistory('pdf-1', { action: 'replace', deletedNotes: [{ id: 'note-repl-1' }] });
    assert.equal(hist.length, 0);
  });
});

describe('computeOcrSignature & persistent page token cache', () => {
  it('computes deterministic OCR signatures and detects OCR additions/page count changes', () => {
    const emptySig = computeOcrSignature('pdf-1', 10, () => null);
    assert.equal(emptySig, '10:0');
    assert.equal(computeOcrSignature('pdf-1', 10, () => null), emptySig);

    const ocrMap = new Map([
      [2, { lines: [{ text: 'Art. 1' }, { text: 'Test' }] }],
      [5, { lines: [{ text: 'Art. 2' }] }],
    ]);
    const sigWithOcr = computeOcrSignature('pdf-1', 10, (_id, p) => ocrMap.get(p) || null);
    assert.notEqual(sigWithOcr, emptySig);
    assert.equal(sigWithOcr, computeOcrSignature('pdf-1', 10, (_id, p) => ocrMap.get(p) || null));

    const sigDiffPages = computeOcrSignature('pdf-1', 11, (_id, p) => ocrMap.get(p) || null);
    assert.notEqual(sigDiffPages, sigWithOcr);
  });

  it('round-trips page token Map in IDB codal_ref_cache without bumping DB_VERSION and invalidates on mismatch', async () => {
    const tokens = new Map([
      [1, { pageData: { pageNum: 1, tokens: [{ text: 'Art.' }, { text: '19' }] }, hadOcr: false }],
      [2, { pageData: { pageNum: 2, tokens: [{ text: 'Art.' }, { text: '20' }] }, hadOcr: true }],
    ]);

    const ok = await setCachedBulkPageTokens('pdf-42', 12, '12:1:abcd1234', tokens);
    assert.equal(ok, true);
    assert.equal(mockIdb.upgradeCalls.length, 0);

    const rawStored = mockIdb.stores.get('codal_ref_cache').data.get('ba_tokens_v1:pdf-42');
    assert.ok(rawStored);
    assert.equal(rawStored.version, 1);

    const hit = await getCachedBulkPageTokens('pdf-42', 12, '12:1:abcd1234');
    assert.ok(hit instanceof Map);
    assert.equal(hit.size, 2);
    assert.deepEqual(hit.get(1), { pageData: { pageNum: 1, tokens: [{ text: 'Art.' }, { text: '19' }] }, hadOcr: false });
    assert.equal(hit.get(2).hadOcr, true);

    // Invalidations
    assert.equal(await getCachedBulkPageTokens('pdf-42', 13, '12:1:abcd1234'), null);
    assert.equal(await getCachedBulkPageTokens('pdf-42', 12, '12:2:deadbeef'), null);

    // Corrupt version
    rawStored.version = 999;
    assert.equal(await getCachedBulkPageTokens('pdf-42', 12, '12:1:abcd1234'), null);

    // Clear
    rawStored.version = 1;
    assert.equal(await clearCachedBulkPageTokens('pdf-42'), true);
    assert.equal(await getCachedBulkPageTokens('pdf-42', 12, '12:1:abcd1234'), null);
  });
});

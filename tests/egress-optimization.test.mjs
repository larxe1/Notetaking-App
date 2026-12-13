import test, { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';

// ═══════════════════════════════════════════════════════════════════════════
// Browser-global mock harness (installed BEFORE importing any app modules)
// ═══════════════════════════════════════════════════════════════════════════

function sha256HexSync(str) {
  return createHash('sha256').update(str ?? '', 'utf8').digest('hex');
}

// 1. Mock localStorage
function createMockLocalStorage() {
  const store = new Map();
  return {
    get length() { return store.size; },
    key(i) { return Array.from(store.keys())[i] ?? null; },
    getItem(k) { return store.has(String(k)) ? store.get(String(k)) : null; },
    setItem(k, v) { store.set(String(k), String(v)); },
    removeItem(k) { store.delete(String(k)); },
    clear() { store.clear(); },
    _dump() { return Object.fromEntries(store.entries()); },
  };
}

// 2. Mock DOM / window / document
function createMockElement(id = '') {
  const classes = new Set();
  const listeners = new Map();
  const attrs = new Map();
  const el = {
    id,
    tagName: 'DIV',
    innerHTML: '',
    outerHTML: `<div id="${id}"></div>`,
    textContent: '',
    value: '',
    disabled: false,
    hidden: false,
    title: '',
    href: '',
    download: '',
    offsetWidth: 400,
    dataset: {},
    children: [],
    childNodes: [],
    firstChild: null,
    parentNode: null,
    parentElement: null,
    style: {
      setProperty() {},
      removeProperty() {},
    },
    classList: {
      _set: classes,
      add(...names) { names.forEach(n => classes.add(n)); },
      remove(...names) { names.forEach(n => classes.delete(n)); },
      contains(name) { return classes.has(name); },
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) { classes.delete(name); return false; }
          classes.add(name); return true;
        }
        if (force) classes.add(name);
        else classes.delete(name);
        return !!force;
      },
    },
    setAttribute(k, v) { attrs.set(String(k), String(v)); },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    removeAttribute(k) { attrs.delete(String(k)); },
    hasAttribute(k) { return attrs.has(String(k)); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    async dispatchEvent(ev) {
      const list = [...(listeners.get(ev?.type) || [])];
      for (const fn of list) await fn(ev);
    },
    async click() {
      await el.dispatchEvent({ type: 'click', target: el, preventDefault() {}, stopPropagation() {} });
    },
    focus() {},
    blur() {},
    remove() {},
    appendChild(child) { return child; },
    removeChild(child) { return child; },
    insertBefore(node) { return node; },
    replaceWith() {},
    scrollIntoView() {},
    getBoundingClientRect() { return { left: 0, top: 0, right: 100, bottom: 20, width: 100, height: 20 }; },
    querySelector(sel) { return createMockElement(sel); },
    querySelectorAll() { return []; },
    closest() { return null; },
    contains() { return false; },
    getContext() {
      return {
        font: '',
        measureText: () => ({ width: 50 }),
      };
    },
    setPointerCapture() {},
    releasePointerCapture() {},
    _listeners: listeners,
  };
  return el;
}

const domElements = new Map();
const docListeners = new Map();
const winListeners = new Map();

function getOrCreateEl(id) {
  if (!domElements.has(id)) domElements.set(id, createMockElement(id));
  return domElements.get(id);
}

const mockLocalStorage = createMockLocalStorage();
globalThis.localStorage = mockLocalStorage;

const mockDocument = {
  visibilityState: 'visible',
  activeElement: null,
  documentElement: createMockElement('html'),
  body: createMockElement('body'),
  getElementById(id) { return getOrCreateEl(id); },
  createElement(tag) {
    const el = createMockElement('');
    el.tagName = String(tag || 'DIV').toUpperCase();
    return el;
  },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  createRange() {
    return {
      selectNodeContents() {},
      collapse() {},
      cloneRange() { return this; },
      getClientRects() { return []; },
    };
  },
  execCommand() { return true; },
  addEventListener(type, fn) {
    if (!docListeners.has(type)) docListeners.set(type, []);
    docListeners.get(type).push(fn);
  },
  removeEventListener(type, fn) {
    const list = docListeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  },
  async _dispatch(type, ev = {}) {
    const list = [...(docListeners.get(type) || [])];
    for (const fn of list) await fn({ type, ...ev });
  },
};
globalThis.document = mockDocument;

const mockWindow = {
  APP_CONFIG: {
    SUPABASE_URL: 'https://mock.supabase.co',
    SUPABASE_KEY: 'mock-anon-key',
    GOOGLE_CLIENT_ID: '',
  },
  innerWidth: 1280,
  innerHeight: 800,
  location: { search: '', href: 'http://localhost/' },
  addEventListener(type, fn) {
    if (!winListeners.has(type)) winListeners.set(type, []);
    winListeners.get(type).push(fn);
  },
  removeEventListener(type, fn) {
    const list = winListeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  },
  async dispatchEvent(ev) {
    const list = [...(winListeners.get(ev?.type) || [])];
    for (const fn of list) await fn(ev);
    return true;
  },
  async _dispatch(type, ev = {}) {
    const list = [...(winListeners.get(type) || [])];
    for (const fn of list) await fn({ type, ...ev });
  },
  getSelection() {
    return {
      isCollapsed: true,
      toString: () => '',
      removeAllRanges() {},
      addRange() {},
    };
  },
};
globalThis.window = mockWindow;
globalThis.location = mockWindow.location;

// Node 24 defines `navigator` and `crypto` as getter-only configurable properties.
const origNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const mockNavigator = { onLine: true, userAgent: 'node-test' };
Object.defineProperty(globalThis, 'navigator', {
  value: mockNavigator,
  writable: true,
  configurable: true,
});

const origCryptoDesc = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
Object.defineProperty(globalThis, 'crypto', {
  value: webcrypto,
  writable: true,
  configurable: true,
});

// 3. Mock BroadcastChannel
const broadcastChannels = [];
const broadcastPosts = [];
class MockBroadcastChannel {
  constructor(name) {
    this.name = name;
    this.onmessage = null;
    broadcastChannels.push(this);
  }
  postMessage(data) {
    broadcastPosts.push({ channel: this.name, data });
  }
  close() {}
}
globalThis.BroadcastChannel = MockBroadcastChannel;

// 4. Mock fetch / Blob / FormData / URL / Event / CustomEvent for backup.js & drive.js
const fetchCalls = [];
let fetchHandler = async (url) => ({
  ok: true,
  status: 200,
  async json() {
    if (String(url).includes('files?q=')) return { files: [{ id: 'backup_folder_1' }] };
    return { id: 'drive_file_1' };
  },
});
globalThis.fetch = async (url, opts = {}) => {
  fetchCalls.push({ url: String(url), opts });
  return fetchHandler(String(url), opts);
};
if (typeof globalThis.Blob === 'undefined') {
  globalThis.Blob = class MockBlob {
    constructor(parts, opts = {}) { this.parts = parts; this.type = opts.type || ''; }
  };
}
if (typeof globalThis.FormData === 'undefined') {
  globalThis.FormData = class MockFormData {
    constructor() { this.entries = []; }
    append(k, v) { this.entries.push([k, v]); }
  };
}
if (typeof globalThis.URL?.createObjectURL !== 'function') {
  globalThis.URL = globalThis.URL || {};
  globalThis.URL.createObjectURL = () => 'blob:mock-url';
  globalThis.URL.revokeObjectURL = () => {};
} else {
  globalThis.URL.createObjectURL = () => 'blob:mock-url';
  globalThis.URL.revokeObjectURL = () => {};
}
if (typeof globalThis.Event === 'undefined') {
  globalThis.Event = class MockEvent { constructor(type) { this.type = type; } };
}
if (typeof globalThis.CustomEvent === 'undefined') {
  globalThis.CustomEvent = class MockCustomEvent {
    constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
  };
}
if (typeof globalThis.MutationObserver === 'undefined') {
  globalThis.MutationObserver = class MockMutationObserver {
    observe() {}
    disconnect() {}
    takeRecords() { return []; }
  };
}
if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}

// 5. Timer instrumentation (prevents open handle leaks from 24h / 30m / 10m / 15s timers)
const origSetTimeout = globalThis.setTimeout;
const origClearTimeout = globalThis.clearTimeout;
const origSetInterval = globalThis.setInterval;
const origClearInterval = globalThis.clearInterval;

const capturedTimers = [];
let nextSyntheticId = 900000;
const clearedSyntheticIds = new Set();

globalThis.setTimeout = (fn, delay = 0, ...args) => {
  if (delay >= 15000) {
    const id = ++nextSyntheticId;
    capturedTimers.push({ type: 'timeout', fn, delay, args, id });
    return id;
  }
  const handle = origSetTimeout(fn, delay, ...args);
  handle?.unref?.();
  capturedTimers.push({ type: 'timeout', fn, delay, args, id: handle });
  return handle;
};
globalThis.clearTimeout = (id) => {
  if (typeof id === 'number' && id >= 900000) {
    clearedSyntheticIds.add(id);
    return;
  }
  origClearTimeout(id);
};
globalThis.setInterval = (fn, delay = 0, ...args) => {
  if (delay >= 15000) {
    const id = ++nextSyntheticId;
    capturedTimers.push({ type: 'interval', fn, delay, args, id });
    return id;
  }
  const handle = origSetInterval(fn, delay, ...args);
  handle?.unref?.();
  capturedTimers.push({ type: 'interval', fn, delay, args, id: handle });
  return handle;
};
globalThis.clearInterval = (id) => {
  if (typeof id === 'number' && id >= 900000) {
    clearedSyntheticIds.add(id);
    return;
  }
  origClearInterval(id);
};

// 6. Mock Supabase client (shared controller for db.js & backup.js)
const mockSupabase = {
  queryCalls: [],
  rpcCalls: [],
  realtimeChannels: [],
  realtimeHandlers: new Map(), // table -> [fn]
  queryHandler: null,
  rpcHandler: null,

  reset() {
    this.queryCalls.length = 0;
    this.rpcCalls.length = 0;
    this.queryHandler = null;
    this.rpcHandler = null;
  },
};

function createSupabaseClientMock() {
  return {
    from(table) {
      const desc = {
        table,
        op: 'select',
        selectCols: null,
        payload: null,
        upsertOpts: null,
        filters: [],
        orders: [],
        rangeArgs: null,
        singleMode: null,
      };
      const builder = {
        select(cols) { desc.selectCols = cols; return builder; },
        upsert(payload, opts) { desc.op = 'upsert'; desc.payload = payload; desc.upsertOpts = opts; return builder; },
        update(payload) { desc.op = 'update'; desc.payload = payload; return builder; },
        insert(payload) { desc.op = 'insert'; desc.payload = payload; return builder; },
        delete() { desc.op = 'delete'; return builder; },
        eq(col, val) { desc.filters.push({ op: 'eq', col, val }); return builder; },
        neq(col, val) { desc.filters.push({ op: 'neq', col, val }); return builder; },
        in(col, val) { desc.filters.push({ op: 'in', col, val }); return builder; },
        like(col, val) { desc.filters.push({ op: 'like', col, val }); return builder; },
        ilike(col, val) { desc.filters.push({ op: 'ilike', col, val }); return builder; },
        is(col, val) { desc.filters.push({ op: 'is', col, val }); return builder; },
        not(col, matchOp, val) { desc.filters.push({ op: 'not', col, matchOp, val }); return builder; },
        order(col, opts) { desc.orders.push({ col, opts }); return builder; },
        range(from, to) { desc.rangeArgs = [from, to]; return builder; },
        limit(n) { desc.limit = n; return builder; },
        maybeSingle() { desc.singleMode = 'maybeSingle'; return builder; },
        single() { desc.singleMode = 'single'; return builder; },
        then(onFulfilled, onRejected) {
          mockSupabase.queryCalls.push(desc);
          let p;
          try {
            p = Promise.resolve(
              mockSupabase.queryHandler
                ? mockSupabase.queryHandler(desc)
                : { data: desc.singleMode ? null : [], error: null }
            );
          } catch (err) {
            p = Promise.reject(err);
          }
          return p.then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
    async rpc(fnName, params) {
      mockSupabase.rpcCalls.push({ fnName, params });
      if (mockSupabase.rpcHandler) {
        return await mockSupabase.rpcHandler(fnName, params);
      }
      return { data: null, error: null };
    },
    channel(name) {
      const ch = {
        name,
        handlers: [],
        on(type, filter, handler) {
          this.handlers.push({ type, filter, handler });
          if (type === 'postgres_changes' && filter?.table) {
            if (!mockSupabase.realtimeHandlers.has(filter.table)) {
              mockSupabase.realtimeHandlers.set(filter.table, []);
            }
            mockSupabase.realtimeHandlers.get(filter.table).push(handler);
          }
          return ch;
        },
        subscribe() { return ch; },
      };
      mockSupabase.realtimeChannels.push(ch);
      return ch;
    },
  };
}

globalThis.supabase = { createClient: () => createSupabaseClientMock() };
mockWindow.supabase = globalThis.supabase;

// ═══════════════════════════════════════════════════════════════════════════
// Import app modules AFTER globals are ready
// ═══════════════════════════════════════════════════════════════════════════
const { S } = await import('../src/state.js');
const dbMod = await import('../src/db.js');
const syncMod = await import('../src/sync.js');
const backupMod = await import('../src/backup.js');
const ocrMod = await import('../src/ocr.js');
const notepadMod = await import('../src/notepad.js');
const viewerMod = await import('../src/viewer.js');
const printStudioMod = await import('../src/print-studio.js');

function resetAppState() {
  mockLocalStorage.clear();
  mockSupabase.reset();
  fetchCalls.length = 0;
  broadcastPosts.length = 0;
  mockNavigator.onLine = true;
  mockDocument.visibilityState = 'visible';
  mockDocument.activeElement = null;
  // Reset mutable element fields while preserving listeners attached at module load/init time
  for (const el of domElements.values()) {
    el.innerHTML = '';
    el.textContent = '';
    el.value = '';
    el.disabled = false;
    el.hidden = false;
    el.title = '';
    el.classList._set.clear();
    delete el.style.display;
  }

  S.subjects = [];
  S.folders = [];
  S.pdfs = [];
  S.bookmarks = [];
  S.colorCats = [];
  S.archivedSubjects = new Set();
  S.selectedIds = new Set();
  S.curPDF = null;
  S.pdfDoc = null;
  S.totalPages = 0;
  S.curPage = 1;
  S.pages = {};
  S.annotations = [];
  S.annCounts = {};
  S.digestMap = {};
  S.folderNotesMap = {};
  S.pageTextCache = {};
  S.activeFolderId = null;
}

after(() => {
  globalThis.setTimeout = origSetTimeout;
  globalThis.clearTimeout = origClearTimeout;
  globalThis.setInterval = origSetInterval;
  globalThis.clearInterval = origClearInterval;
  if (origNavigatorDesc) Object.defineProperty(globalThis, 'navigator', origNavigatorDesc);
  if (origCryptoDesc) Object.defineProperty(globalThis, 'crypto', origCryptoDesc);
});

// ═══════════════════════════════════════════════════════════════════════════
// 1. dbLoadAnnCounts() — get_library_badges RPC + fallback
// ═══════════════════════════════════════════════════════════════════════════
describe('dbLoadAnnCounts()', () => {
  beforeEach(() => resetAppState());

  it('populates S.annCounts, S.digestMap, and S.folderNotesMap via get_library_badges RPC with 0 full-table reads', async () => {
    mockSupabase.rpcHandler = (fnName) => {
      assert.equal(fnName, 'get_library_badges');
      return {
        data: {
          ann_counts: { pdf_1: 5, pdf_2: 2 },
          digest_ids: ['pdf_1'],
          folder_note_ids: ['fold_a', 'fold_b'],
        },
        error: null,
      };
    };

    await dbMod.dbLoadAnnCounts();

    assert.equal(mockSupabase.rpcCalls.length, 1);
    assert.equal(mockSupabase.rpcCalls[0].fnName, 'get_library_badges');
    // Zero full-table annotations / pdf_notes / folders queries
    assert.equal(mockSupabase.queryCalls.length, 0);

    assert.deepEqual(S.annCounts, { pdf_1: 5, pdf_2: 2 });
    assert.deepEqual(S.digestMap, { pdf_1: true });
    assert.deepEqual(S.folderNotesMap, { fold_a: true, fold_b: true });

    assert.deepEqual(JSON.parse(mockLocalStorage.getItem('local_ann_counts')), { pdf_1: 5, pdf_2: 2 });
    assert.deepEqual(JSON.parse(mockLocalStorage.getItem('local_digest_map')), { pdf_1: true });
    assert.deepEqual(JSON.parse(mockLocalStorage.getItem('local_folder_notes_map')), { fold_a: true, fold_b: true });
  });

  it('falls back cleanly to legacy queries when get_library_badges RPC returns an error', async () => {
    mockSupabase.rpcHandler = () => ({ data: null, error: { message: 'RPC missing' } });
    mockSupabase.queryHandler = (desc) => {
      if (desc.table === 'annotations') {
        return { data: [{ pdf_file_id: 'pdf_9' }, { pdf_file_id: 'pdf_9' }], error: null };
      }
      if (desc.table === 'pdf_notes') {
        return { data: [{ pdf_id: 'pdf_9', digest: '<p>Digest body</p>' }], error: null };
      }
      if (desc.table === 'folders') {
        return { data: [{ id: 'fold_z', notes: '<p>Folder note</p>' }], error: null };
      }
      return { data: [], error: null };
    };

    await dbMod.dbLoadAnnCounts();

    assert.equal(mockSupabase.rpcCalls.length, 1);
    assert.ok(mockSupabase.queryCalls.some(q => q.table === 'annotations'));
    assert.ok(mockSupabase.queryCalls.some(q => q.table === 'pdf_notes'));
    assert.deepEqual(S.annCounts, { pdf_9: 2 });
    assert.deepEqual(S.digestMap, { pdf_9: true });
    assert.deepEqual(S.folderNotesMap, { fold_z: true });
  });

  it('restores S.annCounts, S.digestMap, and S.folderNotesMap from localStorage when offline', async () => {
    mockNavigator.onLine = false;
    mockLocalStorage.setItem('local_ann_counts', JSON.stringify({ pdf_off: 3 }));
    mockLocalStorage.setItem('local_digest_map', JSON.stringify({ pdf_off: true }));
    mockLocalStorage.setItem('local_folder_notes_map', JSON.stringify({ fold_off: true }));

    await dbMod.dbLoadAnnCounts();

    assert.equal(mockSupabase.rpcCalls.length, 0);
    assert.deepEqual(S.annCounts, { pdf_off: 3 });
    assert.deepEqual(S.digestMap, { pdf_off: true });
    assert.deepEqual(S.folderNotesMap, { fold_off: true });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 2. dbLoad() & dbLoadFolderNotes() — lazy folder notes + snapshot + cooldown
// ═══════════════════════════════════════════════════════════════════════════
describe('dbLoad() and dbLoadFolderNotes()', () => {
  beforeEach(() => resetAppState());

  it('omits folders.notes by default, preserves loaded fold.notes, strips notes from local_lib_snapshot, and throttles default_page_% fetches', async () => {
    // Pre-existing loaded notes in memory
    S.folders = [{ id: 'f1', subject_id: 's1', name: 'Obligations', notes: '<p>Loaded note</p>' }];

    mockSupabase.queryHandler = (desc) => {
      if (desc.table === 'subjects') return { data: [{ id: 's1', name: 'Civil Law' }], error: null };
      if (desc.table === 'folders') {
        return {
          data: [
            { id: 'f1', subject_id: 's1', name: 'Obligations', folder_type: 'custom', sort_order: 0, parent_folder_id: null },
            { id: 'f2', subject_id: 's1', name: 'Contracts', folder_type: 'custom', sort_order: 1, parent_folder_id: null },
          ],
          error: null,
        };
      }
      if (desc.table === 'pdf_files') return { data: [], error: null };
      if (desc.table === 'color_categories') return { data: [], error: null };
      if (desc.table === 'app_settings') {
        if (desc.filters.some(f => f.op === 'like' && f.val === 'default_page_%')) {
          return { data: [{ key: 'default_page_p1', value: '7' }], error: null };
        }
        return { data: null, error: null };
      }
      return { data: [], error: null };
    };

    await dbMod.dbLoad(0);
    // Allow background default_page_% promise to resolve
    await new Promise(r => origSetTimeout(r, 15));

    const folderQuery = mockSupabase.queryCalls.find(q => q.table === 'folders');
    assert.ok(folderQuery, 'folders query should run');
    assert.notEqual(folderQuery.selectCols, '*');
    assert.ok(!String(folderQuery.selectCols).includes('notes'), `folders select should omit notes, got: ${folderQuery.selectCols}`);

    // Preserved in-memory fold.notes
    const f1 = S.folders.find(f => f.id === 'f1');
    assert.equal(f1?.notes, '<p>Loaded note</p>');

    // local_lib_snapshot must strip `notes` from folders
    const snap = JSON.parse(mockLocalStorage.getItem('local_lib_snapshot'));
    assert.equal(snap.folders.length, 2);
    assert.equal('notes' in snap.folders[0], false);
    assert.equal('notes' in snap.folders[1], false);

    // default_page_% ran once on first dbLoad
    const defaultPageCalls1 = mockSupabase.queryCalls.filter(
      q => q.table === 'app_settings' && q.filters.some(f => f.op === 'like' && f.val === 'default_page_%')
    );
    assert.equal(defaultPageCalls1.length, 1);
    assert.equal(mockLocalStorage.getItem('default_page_p1'), '7');

    // Second immediate dbLoad() must skip default_page_% due to 10-minute cooldown
    mockSupabase.queryCalls.length = 0;
    await dbMod.dbLoad(0);
    await new Promise(r => origSetTimeout(r, 15));
    const defaultPageCalls2 = mockSupabase.queryCalls.filter(
      q => q.table === 'app_settings' && q.filters.some(f => f.op === 'like' && f.val === 'default_page_%')
    );
    assert.equal(defaultPageCalls2.length, 0);
  });

  it('includes folders.notes when { includeFolderNotes: true } is passed', async () => {
    mockSupabase.queryHandler = (desc) => {
      if (desc.table === 'folders') {
        return {
          data: [{ id: 'f1', subject_id: 's1', name: 'Obligations', notes: '<p>Cloud notes</p>' }],
          error: null,
        };
      }
      if (desc.table === 'app_settings') return { data: null, error: null };
      return { data: [], error: null };
    };

    await dbMod.dbLoad(0, { includeFolderNotes: true });

    const folderQuery = mockSupabase.queryCalls.find(q => q.table === 'folders');
    assert.ok(folderQuery);
    assert.ok(
      folderQuery.selectCols === '*' || String(folderQuery.selectCols).includes('notes'),
      `expected includeFolderNotes:true to select notes, got: ${folderQuery.selectCols}`
    );
    assert.equal(S.folders[0].notes, '<p>Cloud notes</p>');
  });

  it('dbLoadFolderNotes(id) fetches only that folder notes and updates S.folders, S.folderNotesMap, and localStorage', async () => {
    S.folders = [{ id: 'f_lazy', subject_id: 's1', name: 'Lazy Folder' }];
    mockSupabase.queryHandler = (desc) => {
      if (desc.table === 'folders') {
        return { data: { notes: '<p>Fetched lazily</p>' }, error: null };
      }
      return { data: null, error: null };
    };

    const notes = await dbMod.dbLoadFolderNotes('f_lazy');

    assert.equal(notes, '<p>Fetched lazily</p>');
    const q = mockSupabase.queryCalls.find(c => c.table === 'folders');
    assert.ok(q);
    assert.equal(q.selectCols, 'notes');
    assert.ok(q.filters.some(f => f.op === 'eq' && f.col === 'id' && f.val === 'f_lazy'));
    assert.equal(q.singleMode, 'maybeSingle');

    assert.equal(S.folders[0].notes, '<p>Fetched lazily</p>');
    assert.equal(S.folderNotesMap.f_lazy, true);
    assert.equal(mockLocalStorage.getItem('local_folder_notes_f_lazy'), '<p>Fetched lazily</p>');
    assert.equal(JSON.parse(mockLocalStorage.getItem('local_folder_notes_map')).f_lazy, true);

    // Clearing notes removes folder from S.folderNotesMap
    mockSupabase.queryHandler = () => ({ data: { notes: '' }, error: null });
    const cleared = await dbMod.dbLoadFolderNotes('f_lazy');
    assert.equal(cleared, '');
    assert.equal(S.folderNotesMap.f_lazy, undefined);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 3. backup.js — ocr_cache_% exclusion, 24h cooldown, fingerprint, manual
// ═══════════════════════════════════════════════════════════════════════════
describe('backup.js egress optimizations', () => {
  beforeEach(() => resetAppState());

  it('registers 24h auto-backup interval and 15s initial timeout on load', () => {
    const interval24h = capturedTimers.find(t => t.type === 'interval' && t.delay === 24 * 60 * 60 * 1000);
    const startup15s = capturedTimers.find(t => t.type === 'timeout' && t.delay === 15000);
    assert.ok(interval24h, 'expected 24h auto-backup interval');
    assert.ok(startup15s, 'expected 15s initial auto-backup timeout');
  });

  it('silent driveBackup skips when within 24h cooldown or matching get_backup_fingerprint()', async () => {
    mockLocalStorage.setItem('driveToken', 'tok_123');
    mockLocalStorage.setItem('driveFolderId', 'drv_root');

    const startupTimer = capturedTimers.find(t => t.type === 'timeout' && t.delay === 15000);
    const triggerSilentBackup = async () => {
      if (typeof backupMod.driveBackup === 'function') {
        await backupMod.driveBackup({ silent: true });
      } else {
        await startupTimer.fn();
      }
    };

    // Case A: within 24h cooldown -> 0 RPCs, 0 table queries, 0 Drive fetches
    mockLocalStorage.setItem('backup_last_auto_ts', String(Date.now() - 60_000));
    await triggerSilentBackup();
    assert.equal(mockSupabase.rpcCalls.length, 0);
    assert.equal(mockSupabase.queryCalls.length, 0);
    assert.equal(fetchCalls.length, 0);

    // Case B: cooldown expired, fingerprint matches backup_last_fingerprint -> calls RPC once, skips _collectData()
    mockLocalStorage.setItem('backup_last_auto_ts', String(Date.now() - 25 * 60 * 60 * 1000));
    const fp = { max_updated: '2026-11-29T10:00:00Z', total_rows: 42 };
    mockLocalStorage.setItem('backup_last_fingerprint', JSON.stringify(fp));
    mockSupabase.rpcHandler = (fnName) => {
      if (fnName === 'get_backup_fingerprint') return { data: fp, error: null };
      return { data: null, error: null };
    };

    await triggerSilentBackup();
    assert.equal(mockSupabase.rpcCalls.filter(r => r.fnName === 'get_backup_fingerprint').length, 1);
    assert.equal(mockSupabase.queryCalls.length, 0, '_collectData should be skipped when fingerprint matches');
    assert.equal(fetchCalls.length, 0);
    assert.ok(Number(mockLocalStorage.getItem('backup_last_auto_ts')) > Date.now() - 10_000);
  });

  it('manual driveBackup({ silent: false }) always runs _collectData() and excludes ocr_cache_%', async () => {
    mockLocalStorage.setItem('driveToken', 'tok_123');
    mockLocalStorage.setItem('driveFolderId', 'drv_root');
    // Set both cooldown AND matching fingerprint — manual backup must ignore both!
    mockLocalStorage.setItem('backup_last_auto_ts', String(Date.now()));
    const fp = { max_updated: '2026-11-29T10:00:00Z', total_rows: 42 };
    mockLocalStorage.setItem('backup_last_fingerprint', JSON.stringify(fp));

    mockSupabase.rpcHandler = (fnName) => {
      if (fnName === 'get_backup_fingerprint') return { data: fp, error: null };
      return { data: null, error: null };
    };
    mockSupabase.queryHandler = (desc) => {
      if (desc.table === 'app_settings') {
        return { data: [{ key: 'app_ui_theme', value: 'dark' }], error: null };
      }
      return { data: [], error: null };
    };

    if (typeof backupMod.driveBackup === 'function') {
      await backupMod.driveBackup({ silent: false });
    } else {
      await mockDocument.getElementById('backup-drive-btn').click();
    }

    const appSettingsSelects = mockSupabase.queryCalls.filter(q => q.table === 'app_settings' && q.op === 'select');
    assert.equal(appSettingsSelects.length, 1);
    assert.ok(
      appSettingsSelects[0].filters.some(
        f => f.op === 'not' && f.col === 'key' && f.matchOp === 'like' && f.val === 'ocr_cache_%'
      ),
      'backup app_settings query must exclude ocr_cache_% via .not("key", "like", "ocr_cache_%")'
    );
    assert.ok(
      appSettingsSelects[0].filters.some(
        f => f.op === 'neq' && f.col === 'key' && f.val === 'backup_last_meta_v1'
      ),
      'backup app_settings query must exclude backup_last_meta_v1 via .neq("key", "backup_last_meta_v1")'
    );
    const metaUpsert = mockSupabase.queryCalls.find(
      q => q.table === 'app_settings' && q.op === 'upsert' && q.payload?.key === 'backup_last_meta_v1'
    );
    assert.ok(metaUpsert, 'successful Drive backup must upsert backup_last_meta_v1 in app_settings');
    assert.equal(JSON.parse(metaUpsert.payload.value).fp, JSON.stringify(fp));
    assert.ok(mockSupabase.queryCalls.some(q => q.table === 'subjects'));
    assert.ok(fetchCalls.length > 0, 'manual driveBackup should upload to Drive');
  });

  it('silent driveBackup on Device B skips _collectData() and Drive upload when cloud backup_last_meta_v1 matches fingerprint', async () => {
    mockLocalStorage.setItem('driveToken', 'tok_dev_b');
    mockLocalStorage.setItem('driveFolderId', 'drv_root');
    // Device B has NO local backup_last_auto_ts or backup_last_fingerprint
    const fp = { subjects: [3, '2026-12-01T00:00:00Z'], total_rows: 99 };
    const fpStr = JSON.stringify(fp);

    mockSupabase.rpcHandler = (fnName) => {
      if (fnName === 'get_backup_fingerprint') return { data: fp, error: null };
      return { data: null, error: null };
    };
    mockSupabase.queryHandler = (desc) => {
      if (
        desc.table === 'app_settings' &&
        desc.op === 'select' &&
        desc.filters.some(f => f.op === 'eq' && f.col === 'key' && f.val === 'backup_last_meta_v1')
      ) {
        return { data: { value: JSON.stringify({ fp: fpStr, ts: Date.now() - 5000 }) }, error: null };
      }
      return { data: [], error: null };
    };

    const startupTimer = capturedTimers.find(t => t.type === 'timeout' && t.delay === 15000);
    if (typeof backupMod.driveBackup === 'function') {
      await backupMod.driveBackup({ silent: true });
    } else {
      await startupTimer.fn();
    }

    assert.equal(mockSupabase.rpcCalls.filter(r => r.fnName === 'get_backup_fingerprint').length, 1);
    const metaLookups = mockSupabase.queryCalls.filter(
      q => q.table === 'app_settings' && q.op === 'select' && q.filters.some(f => f.col === 'key' && f.val === 'backup_last_meta_v1')
    );
    assert.equal(metaLookups.length, 1, 'Device B must check backup_last_meta_v1 in app_settings');
    assert.equal(mockSupabase.queryCalls.some(q => q.table === 'subjects'), false, 'Device B must skip _collectData() when cloud backup_last_meta_v1 matches');
    assert.equal(mockSupabase.queryCalls.some(q => q.table === 'folders'), false);
    assert.equal(fetchCalls.length, 0, 'Device B must not upload duplicate backup to Drive');
    assert.equal(mockLocalStorage.getItem('backup_last_fingerprint'), fpStr);
    assert.ok(Number(mockLocalStorage.getItem('backup_last_auto_ts')) > Date.now() - 10_000);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 4. ocr.js — 200 KB cloud cap & single remote check guard
// ═══════════════════════════════════════════════════════════════════════════
describe('ocr.js egress optimizations', () => {
  beforeEach(() => resetAppState());

  it('flushOcrCacheToStorage skips cloud dbSetSetting when serialized payload > 200 KB', async () => {
    const tid = 'pdf_ocr_big';
    const bigText = 'A'.repeat(210_000);
    await ocrMod.saveOcrPageData(tid, 1, {
      lines: [{ str: bigText, x: 0, y: 0, w: 100, h: 10, rx: 0, ry: 0, rw: 0.1, rh: 0.01 }],
    }, { deferCloudFlush: true });

    await ocrMod.flushOcrCacheToStorage(tid);
    await new Promise(r => origSetTimeout(r, 10));

    // Local cache still written (<= 2.2 MB)
    assert.ok(mockLocalStorage.getItem('ocr_cache_' + tid), 'localStorage should store >200KB OCR cache');
    // Cloud app_settings upsert skipped (> 200 KB)
    const cloudWrites = mockSupabase.queryCalls.filter(q => q.table === 'app_settings' && q.op === 'upsert');
    assert.equal(cloudWrites.length, 0);

    // Small payload (<= 200 KB) syncs to cloud app_settings
    const smallTid = 'pdf_ocr_small';
    await ocrMod.saveOcrPageData(smallTid, 1, {
      lines: [{ str: 'Hello World', x: 0, y: 0, w: 50, h: 10, rx: 0, ry: 0, rw: 0.1, rh: 0.01 }],
    }, { deferCloudFlush: true });
    await ocrMod.flushOcrCacheToStorage(smallTid);
    await new Promise(r => origSetTimeout(r, 10));

    const smallWrites = mockSupabase.queryCalls.filter(
      q => q.table === 'app_settings' && q.op === 'upsert' && q.payload?.key === 'ocr_cache_' + smallTid
    );
    assert.equal(smallWrites.length, 1);
  });

  it('loadOcrForCurrentPdf skips dbGetSetting when localStorage has pages or after first remote check', async () => {
    // Case A: localStorage already has cached pages -> 0 app_settings reads
    const tidLocal = 'pdf_ocr_local_hit';
    mockLocalStorage.setItem('ocr_cache_' + tidLocal, JSON.stringify({
      1: { lines: [{ str: 'Cached page 1' }], updatedAt: Date.now() },
    }));

    await ocrMod.loadOcrForCurrentPdf(tidLocal);
    assert.equal(mockSupabase.queryCalls.filter(q => q.table === 'app_settings').length, 0);

    // Case B: empty localStorage -> 1st load checks remote once, 2nd load skips remote check
    const tidRemote = 'pdf_ocr_remote_once';
    mockSupabase.queryHandler = () => ({ data: null, error: null });

    await ocrMod.loadOcrForCurrentPdf(tidRemote);
    await ocrMod.loadOcrForCurrentPdf(tidRemote);

    const remoteLookups = mockSupabase.queryCalls.filter(
      q => q.table === 'app_settings' && q.filters.some(f => f.col === 'key' && f.val === 'ocr_cache_' + tidRemote)
    );
    assert.equal(remoteLookups.length, 1);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 5. notepad.js — SHA-256 RPC verification + raw fallback
// ═══════════════════════════════════════════════════════════════════════════
describe('notepad.js SHA-256 verification and fallback', () => {
  beforeEach(() => resetAppState());

  it('_saveChangedFields verifies via get_pdf_note_hashes RPC with 0 raw select calls on hash match, and falls back on mismatch or missing WebCrypto', async () => {
    const pdfId = 'pdf_np_1';
    const noteHtml = '<p>Initial legal note</p>';
    const editedHtml = '<p>Updated legal note</p>';

    S.pdfs = [{ id: pdfId, name: 'Case1.pdf', folder_id: 'f1' }];
    S.curPDF = S.pdfs[0];
    mockSupabase.queryHandler = (desc) => {
      if (desc.table === 'pdf_notes' && desc.op === 'select') {
        return { data: { content: noteHtml, digest: '' }, error: null };
      }
      return { data: null, error: null };
    };

    await notepadMod.openNotepad(pdfId);
    mockSupabase.reset();

    // 1) Matching SHA-256 via RPC -> 0 raw pdf_notes select calls!
    mockSupabase.rpcHandler = (fnName, params) => {
      assert.equal(fnName, 'get_pdf_note_hashes');
      assert.deepEqual(params.p_pdf_ids, [pdfId]);
      return {
        data: [{
          pdf_id: pdfId,
          content_len: editedHtml.length,
          content_sha256: sha256HexSync(editedHtml),
          digest_len: 0,
          digest_sha256: sha256HexSync(''),
          updated_at: new Date().toISOString(),
        }],
        error: null,
      };
    };

    mockDocument.getElementById('np-editor').innerHTML = editedHtml;
    await notepadMod.flushNotepadSave(pdfId);

    assert.equal(mockSupabase.rpcCalls.filter(r => r.fnName === 'get_pdf_note_hashes').length, 1);
    assert.equal(
      mockSupabase.queryCalls.filter(q => q.table === 'pdf_notes' && q.op === 'select').length,
      0,
      'must not select raw pdf_notes when get_pdf_note_hashes matches'
    );

    // 2) Hash mismatch -> falls back to dbFetchCloudNotepadRaw (raw pdf_notes select)
    mockSupabase.reset();
    const editedHtml2 = '<p>Second edit</p>';
    mockSupabase.rpcHandler = () => ({
      data: [{
        pdf_id: pdfId,
        content_len: 999,
        content_sha256: '0'.repeat(64),
        digest_len: 0,
        digest_sha256: sha256HexSync(''),
      }],
      error: null,
    });
    mockSupabase.queryHandler = (desc) => {
      if (desc.table === 'pdf_notes' && desc.op === 'select') {
        return { data: { content: editedHtml2, digest: '' }, error: null };
      }
      return { data: null, error: null };
    };

    mockDocument.getElementById('np-editor').innerHTML = editedHtml2;
    await notepadMod.flushNotepadSave(pdfId);

    assert.equal(mockSupabase.rpcCalls.filter(r => r.fnName === 'get_pdf_note_hashes').length, 1);
    assert.ok(
      mockSupabase.queryCalls.filter(q => q.table === 'pdf_notes' && q.op === 'select').length >= 1,
      'must fall back to dbFetchCloudNotepadRaw on hash mismatch'
    );

    // 3) Unavailable WebCrypto -> falls back to dbFetchCloudNotepadRaw
    mockSupabase.reset();
    const editedHtml3 = '<p>Third edit without WebCrypto</p>';
    mockSupabase.rpcHandler = () => ({
      data: [{
        pdf_id: pdfId,
        content_len: editedHtml3.length,
        content_sha256: sha256HexSync(editedHtml3),
        digest_len: 0,
        digest_sha256: sha256HexSync(''),
      }],
      error: null,
    });
    mockSupabase.queryHandler = (desc) => {
      if (desc.table === 'pdf_notes' && desc.op === 'select') {
        return { data: { content: editedHtml3, digest: '' }, error: null };
      }
      return { data: null, error: null };
    };

    Object.defineProperty(globalThis, 'crypto', { value: {}, writable: true, configurable: true });
    try {
      mockDocument.getElementById('np-editor').innerHTML = editedHtml3;
      await notepadMod.flushNotepadSave(pdfId);
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: webcrypto, writable: true, configurable: true });
    }

    assert.ok(
      mockSupabase.queryCalls.filter(q => q.table === 'pdf_notes' && q.op === 'select').length >= 1,
      'must fall back to dbFetchCloudNotepadRaw when crypto.subtle is unavailable'
    );
  });

  it('verifyRandomNotesAgainstCloud uses a single batched get_pdf_note_hashes RPC and skips raw reads on match, falling back only for mismatches', async () => {
    await notepadMod.openNotepad(null); // unbind active editor
    S.pdfs = [
      { id: 'pdf_v1', name: 'V1.pdf' },
      { id: 'pdf_v2', name: 'V2.pdf' },
    ];
    const c1 = '<p>Note V1</p>';
    const d1 = '<p>Digest V1</p>';
    const c2 = '<p>Note V2</p>';
    const d2 = '<p>Digest V2</p>';

    mockLocalStorage.setItem('local_notepad_pdf_v1', c1);
    mockLocalStorage.setItem('local_digest_pdf_v1', d1);
    mockLocalStorage.setItem('local_notepad_pdf_v2', c2);
    mockLocalStorage.setItem('local_digest_pdf_v2', d2);
    // Older than 15s so candidates are eligible
    const oldTs = String(Date.now() - 60_000);
    mockLocalStorage.setItem('local_notepad_write_ts_pdf_v1', oldTs);
    mockLocalStorage.setItem('local_notepad_sync_ts_pdf_v1', oldTs);
    mockLocalStorage.setItem('local_notepad_write_ts_pdf_v2', oldTs);
    mockLocalStorage.setItem('local_notepad_sync_ts_pdf_v2', oldTs);

    // 1) All hashes match -> 1 batched RPC, 0 raw pdf_notes selects
    mockSupabase.rpcHandler = (fnName) => {
      assert.equal(fnName, 'get_pdf_note_hashes');
      return {
        data: [
          {
            pdf_id: 'pdf_v1',
            content_len: c1.length,
            content_sha256: sha256HexSync(c1),
            digest_len: d1.length,
            digest_sha256: sha256HexSync(d1),
          },
          {
            pdf_id: 'pdf_v2',
            content_len: c2.length,
            content_sha256: sha256HexSync(c2),
            digest_len: d2.length,
            digest_sha256: sha256HexSync(d2),
          },
        ],
        error: null,
      };
    };

    await notepadMod.verifyRandomNotesAgainstCloud({ sampleSize: 2, silent: true });

    assert.equal(mockSupabase.rpcCalls.filter(r => r.fnName === 'get_pdf_note_hashes').length, 1);
    assert.equal(mockSupabase.queryCalls.filter(q => q.table === 'pdf_notes' && q.op === 'select').length, 0);

    // 2) One mismatch (pdf_v2) -> raw fetch ONLY for pdf_v2
    mockSupabase.reset();
    mockSupabase.rpcHandler = () => ({
      data: [
        {
          pdf_id: 'pdf_v1',
          content_len: c1.length,
          content_sha256: sha256HexSync(c1),
          digest_len: d1.length,
          digest_sha256: sha256HexSync(d1),
        },
        {
          pdf_id: 'pdf_v2',
          content_len: 10,
          content_sha256: 'f'.repeat(64),
          digest_len: d2.length,
          digest_sha256: sha256HexSync(d2),
        },
      ],
      error: null,
    });
    mockSupabase.queryHandler = (desc) => {
      if (desc.table === 'pdf_notes' && desc.op === 'select') {
        return { data: { content: c2, digest: d2 }, error: null };
      }
      return { data: null, error: null };
    };

    await notepadMod.verifyRandomNotesAgainstCloud({ sampleSize: 2, silent: true });
    const rawSelects = mockSupabase.queryCalls.filter(q => q.table === 'pdf_notes' && q.op === 'select');
    assert.equal(rawSelects.length, 1);
    assert.ok(rawSelects[0].filters.some(f => f.col === 'pdf_id' && f.val === 'pdf_v2'));
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 6. sync.js — senderId self-ignore, FOLDER_NOTES_CHANGED, incremental Realtime
// ═══════════════════════════════════════════════════════════════════════════
describe('sync.js egress optimizations', () => {
  beforeEach(() => resetAppState());

  it('ignores self-originated BroadcastChannel messages via senderId and avoids full dbLoad on FOLDER_NOTES_CHANGED', async () => {
    syncMod.initRealtimeSync();
    const syncChannel = broadcastChannels.at(-1);
    assert.ok(syncChannel && typeof syncChannel.onmessage === 'function');

    // Capture TAB_ID via broadcastSync
    syncMod.broadcastSync({ type: 'PING' });
    const sent = broadcastPosts.at(-1)?.data;
    assert.ok(sent?.senderId, 'broadcastSync must attach senderId');

    // Self-originated LIBRARY_CHANGED -> ignored!
    mockSupabase.reset();
    syncChannel.onmessage({ data: { type: 'LIBRARY_CHANGED', senderId: sent.senderId } });
    await new Promise(r => origSetTimeout(r, 150));
    assert.equal(mockSupabase.queryCalls.length, 0, 'self-originated BroadcastChannel message must be ignored');

    // Foreign FOLDER_NOTES_CHANGED -> does NOT trigger full dbLoad (no subjects/pdf_files queries)
    S.folders = [{ id: 'f_doc_1', subject_id: 's1', name: 'Doc Folder', notes: '<p>Old</p>' }];
    mockSupabase.queryHandler = (desc) => {
      if (desc.table === 'folders') return { data: { notes: '<p>Refreshed note</p>' }, error: null };
      return { data: [], error: null };
    };
    syncChannel.onmessage({ data: { type: 'FOLDER_NOTES_CHANGED', folderId: 'f_doc_1', senderId: 'other-tab-id' } });
    await new Promise(r => origSetTimeout(r, 150));

    assert.equal(mockSupabase.queryCalls.some(q => q.table === 'subjects'), false);
    assert.equal(mockSupabase.queryCalls.some(q => q.table === 'pdf_files'), false);
    assert.equal(S.folders[0].notes, '<p>Refreshed note</p>');
  });

  it('applies Realtime INSERT/UPDATE/DELETE payloads incrementally for subjects, folders (preserving notes), pdf_files, and color_categories without dbLoad()', async () => {
    const subjHandlers = mockSupabase.realtimeHandlers.get('subjects') || [];
    const foldHandlers = mockSupabase.realtimeHandlers.get('folders') || [];
    const pdfHandlers = mockSupabase.realtimeHandlers.get('pdf_files') || [];
    const colorHandlers = mockSupabase.realtimeHandlers.get('color_categories') || [];
    assert.ok(subjHandlers.length > 0 && foldHandlers.length > 0 && pdfHandlers.length > 0 && colorHandlers.length > 0);

    S.subjects = [{ id: 's1', name: 'Crim', hex_color: '#111111' }];
    S.folders = [{ id: 'f1', subject_id: 's1', name: 'Old Fold', notes: '<p>Keep me!</p>', sort_order: 0 }];
    S.pdfs = [{ id: 'p1', folder_id: 'f1', name: 'Case A.pdf' }];
    S.colorCats = [{ id: 'c1', name: 'Rule', hex_color: '#ff0000' }];

    mockSupabase.reset();

    // 1. subjects INSERT
    for (const h of subjHandlers) h({ eventType: 'INSERT', new: { id: 's2', name: 'CivPro', hex_color: '#222222' } });
    // 2. folders UPDATE without notes field -> must preserve S.folders[0].notes!
    for (const h of foldHandlers) h({ eventType: 'UPDATE', new: { id: 'f1', subject_id: 's1', name: 'Renamed Fold', sort_order: 1 } });
    // 3. pdf_files INSERT + DELETE
    for (const h of pdfHandlers) {
      h({ eventType: 'INSERT', new: { id: 'p2', folder_id: 'f1', name: 'Case B.pdf' } });
      h({ eventType: 'DELETE', old: { id: 'p1' } });
    }
    // 4. color_categories UPDATE
    for (const h of colorHandlers) h({ eventType: 'UPDATE', new: { id: 'c1', name: 'Holding', hex_color: '#00ff00' } });

    await new Promise(r => origSetTimeout(r, 150));

    // Zero dbLoad / dbLoadAnnCounts / full table queries!
    assert.equal(mockSupabase.queryCalls.length, 0, 'incremental Realtime updates must not trigger dbLoad or full table fetches');
    assert.equal(mockSupabase.rpcCalls.length, 0, 'metadata Realtime updates must not re-run get_library_badges');

    assert.equal(S.subjects.length, 2);
    assert.equal(S.subjects[1].name, 'CivPro');
    assert.equal(S.folders[0].name, 'Renamed Fold');
    assert.equal(S.folders[0].notes, '<p>Keep me!</p>');
    assert.deepEqual(S.pdfs.map(p => p.id), ['p2']);
    assert.equal(S.colorCats[0].name, 'Holding');

    const snap = JSON.parse(mockLocalStorage.getItem('local_lib_snapshot'));
    assert.equal(snap.subjects.length, 2);
    assert.equal('notes' in snap.folders[0], false);
    assert.equal(snap.colorCats[0].name, 'Holding');
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 7. viewer.js (openFolderDoc race guard) & main.js (reading pos cooldown)
// ═══════════════════════════════════════════════════════════════════════════
describe('viewer.js openFolderDoc and main.js reading position cooldown', () => {
  beforeEach(() => resetAppState());

  it('openFolderDoc lazy-loads folder notes without clobbering concurrent user edits', async () => {
    const fold = { id: 'f_edit', subject_id: 's1', name: 'Notes Folder' }; // notes === undefined
    S.folders = [fold];

    let resolveCloudNotes;
    mockSupabase.queryHandler = (desc) => {
      if (desc.table === 'folders' && desc.op === 'select') {
        return new Promise((resolve) => {
          resolveCloudNotes = () => resolve({ data: { notes: '<p>Stale cloud text</p>' }, error: null });
        });
      }
      return { data: null, error: null };
    };

    await viewerMod.openFolderDoc(fold);
    const ed = mockDocument.getElementById('folder-doc-editor');
    assert.equal(ed.innerHTML, '');

    // User types before cloud fetch finishes
    ed.innerHTML = '<p>User typed immediately</p>';
    resolveCloudNotes();
    await new Promise(r => origSetTimeout(r, 20));

    assert.equal(ed.innerHTML, '<p>User typed immediately</p>', 'lazy folder notes load must not overwrite user edits');
  });

  it('main.js _checkCloudReadingPos enforces 30s per-PDF cooldown on focus/visibilitychange bursts', async () => {
    // Prepare clean state before importing main.js (which auto-runs init())
    mockSupabase.queryHandler = () => ({ data: [], error: null });
    await import('../src/main.js');
    await new Promise(r => origSetTimeout(r, 40));

    mockSupabase.reset();
    S.curPDF = { id: 'pdf_read_1', name: 'Read.pdf' };
    S.curPage = 1;
    S.totalPages = 10;
    mockSupabase.queryHandler = () => ({ data: null, error: null });

    mockDocument.visibilityState = 'visible';
    await mockDocument._dispatch('visibilitychange');
    await mockWindow._dispatch('focus');
    await mockDocument._dispatch('visibilitychange');

    const readPosCalls = mockSupabase.queryCalls.filter(
      q => q.table === 'app_settings' && q.filters.some(f => f.col === 'key' && f.val === 'read_pos_pdf_read_1')
    );
    assert.equal(readPosCalls.length, 1, '30s per-PDF cooldown must deduplicate rapid visibilitychange/focus bursts');
  });
});

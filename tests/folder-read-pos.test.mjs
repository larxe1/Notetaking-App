import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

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
    _dump() { return Object.fromEntries(store.entries()); },
  };
}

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
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 0,
    offsetTop: 0,
    offsetHeight: 0,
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
    scrollTo(arg) {
      if (arg && typeof arg === 'object' && typeof arg.top === 'number') {
        el.scrollTop = arg.top;
      }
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
      return { font: '', measureText: () => ({ width: 50 }) };
    },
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
    return { isCollapsed: true, toString: () => '', removeAllRanges() {}, addRange() {} };
  },
};
globalThis.window = mockWindow;
globalThis.location = mockWindow.location;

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

class MockBroadcastChannel {
  constructor(name) {
    this.name = name;
    this.onmessage = null;
  }
  postMessage() {}
  close() {}
}
globalThis.BroadcastChannel = MockBroadcastChannel;

const fetchCalls = [];
globalThis.fetch = async (url, opts = {}) => {
  fetchCalls.push({ url: String(url), opts });
  return { ok: true, status: 204, async json() { return {}; } };
};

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

// Track and unref timers so Node exits cleanly after tests
const origSetTimeout = globalThis.setTimeout;
const origClearTimeout = globalThis.clearTimeout;
const origSetInterval = globalThis.setInterval;
const origClearInterval = globalThis.clearInterval;

globalThis.setTimeout = (fn, delay = 0, ...args) => {
  const h = origSetTimeout(fn, delay, ...args);
  h?.unref?.();
  return h;
};
globalThis.setInterval = (fn, delay = 0, ...args) => {
  const h = origSetInterval(fn, delay, ...args);
  h?.unref?.();
  return h;
};

// Mock Supabase client
const mockSupabase = {
  queryCalls: [],
  rpcCalls: [],
  realtimeHandlers: new Map(),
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
        order() { return builder; },
        range() { return builder; },
        limit() { return builder; },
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
      if (mockSupabase.rpcHandler) return await mockSupabase.rpcHandler(fnName, params);
      return { data: null, error: null };
    },
    channel(name) {
      const ch = {
        name,
        on(type, filter, handler) {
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
      return ch;
    },
  };
}

globalThis.supabase = { createClient: () => createSupabaseClientMock() };
mockWindow.supabase = globalThis.supabase;

// Import modules under test AFTER mocks are installed
const { S } = await import('../src/state.js');
const uiMod = await import('../src/ui.js');
const viewerMod = await import('../src/viewer.js');
const syncMod = await import('../src/sync.js');

const wait = (ms) => new Promise(r => origSetTimeout(r, ms));

function resetState() {
  mockLocalStorage.clear();
  mockSupabase.reset();
  fetchCalls.length = 0;
  mockNavigator.onLine = true;
  mockDocument.visibilityState = 'visible';
  mockDocument.activeElement = null;
  uiMod.setIsJumping(false);
  uiMod.setFolderJumping(false);

  for (const el of domElements.values()) {
    el.innerHTML = '';
    el.textContent = '';
    el.value = '';
    el.disabled = false;
    el.hidden = false;
    el.scrollTop = 0;
    el.scrollHeight = 0;
    el.clientHeight = 0;
    el.offsetTop = 0;
    el.offsetHeight = 0;
    el.classList._set.clear();
    delete el.style.display;
  }

  S.subjects = [{ id: 'sub1', name: 'Civil Law' }];
  S.folders = [];
  S.pdfs = [];
  S.selectedIds = new Set();
  S.curPDF = null;
  S.pdfDoc = null;
  S.totalPages = 0;
  S.curPage = 1;
  S.pages = {};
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

describe('Folder Notes reading position sync & keepalive unload flushes', () => {
  beforeEach(() => resetState());

  it('1. saves folder scroll position locally and restores it on reopen', async () => {
    const foldA = { id: 'fold_a', subject_id: 'sub1', name: 'Obligations', notes: '<p>Long notes...</p>' };
    S.folders = [foldA];

    const fdv = mockDocument.getElementById('folder-doc-viewer');
    fdv.scrollHeight = 2400;
    fdv.clientHeight = 600;

    await viewerMod.openFolderDoc(foldA);
    assert.equal(fdv.scrollTop, 0);

    // User scrolls to 900px (ratio = 900 / 1800 = 0.5)
    fdv.scrollTop = 900;
    await fdv.dispatchEvent({ type: 'scroll' });
    await wait(400); // > 350ms local debounce

    const rawSaved = mockLocalStorage.getItem('folder_read_pos_fold_a');
    assert.ok(rawSaved, 'folder_read_pos_fold_a must be persisted in localStorage');
    const saved = uiMod.parseFolderReadPosPayload(rawSaved);
    assert.equal(saved.scrollTop, 900);
    assert.equal(saved.ratio, 0.5);
    assert.equal(saved.scrollHeight, 2400);
    assert.ok(saved.updatedAt > 0);

    // Close viewer and reset scrollTop to 0
    await viewerMod.closeActivePDF();
    fdv.scrollTop = 0;

    // Reopen Folder A -> immediately restores saved scrollTop = 900
    await viewerMod.openFolderDoc(foldA);
    assert.equal(fdv.scrollTop, 900, 'reopening Folder A must restore last saved scrollTop');
  });

  it('2. switching Folder A -> Folder B flushes Folder A scroll BEFORE overwriting state and resets Folder B scrollTop to 0', async () => {
    const foldA = { id: 'fold_switch_a', subject_id: 'sub1', name: 'Folder A', notes: '<p>Notes A</p>' };
    const foldB = { id: 'fold_switch_b', subject_id: 'sub1', name: 'Folder B', notes: '<p>Notes B</p>' };
    S.folders = [foldA, foldB];

    const fdv = mockDocument.getElementById('folder-doc-viewer');
    fdv.scrollHeight = 2000;
    fdv.clientHeight = 500; // maxScroll = 1500

    await viewerMod.openFolderDoc(foldA);
    // Scroll Folder A and switch IMMEDIATELY without waiting for debounce
    fdv.scrollTop = 750;
    await fdv.dispatchEvent({ type: 'scroll' });

    mockSupabase.reset();
    await viewerMod.openFolderDoc(foldB);
    await wait(30); // allow dynamic import('./db.js').then(dbSetSetting) to complete

    // Folder A scroll must have been flushed to localStorage AND cloud before switching
    const savedA = uiMod.parseFolderReadPosPayload(mockLocalStorage.getItem('folder_read_pos_fold_switch_a'));
    assert.equal(savedA.scrollTop, 750);
    assert.equal(savedA.ratio, 0.5);

    const cloudWriteA = mockSupabase.queryCalls.find(
      q => q.table === 'app_settings' && q.op === 'upsert' && q.payload?.key === 'folder_read_pos_fold_switch_a'
    );
    assert.ok(cloudWriteA, 'departing Folder A scroll must flush immediately to Supabase app_settings');

    // Folder B has no saved position -> must reset scrollTop to 0 (no bleed from Folder A)
    assert.equal(fdv.scrollTop, 0, 'Folder B with no saved position must reset scrollTop to 0');
    assert.equal(S.activeFolderId, 'fold_switch_b');
  });

  it('3. newer cloud folder_read_pos_<id> wins over stale local position on open', async () => {
    const foldC = { id: 'fold_cloud_c', subject_id: 'sub1', name: 'Folder C', notes: '<p>Notes C</p>' };
    S.folders = [foldC];

    const fdv = mockDocument.getElementById('folder-doc-viewer');
    fdv.scrollHeight = 2500;
    fdv.clientHeight = 500; // maxScroll = 2000

    const staleLocal = { scrollTop: 200, ratio: 0.1, scrollHeight: 2500, updatedAt: 1000 };
    const newerCloud = { scrollTop: 1200, ratio: 0.6, scrollHeight: 2500, updatedAt: 9000 };
    mockLocalStorage.setItem('folder_read_pos_fold_cloud_c', JSON.stringify(staleLocal));

    let resolveCloudPos;
    mockSupabase.queryHandler = (desc) => {
      if (
        desc.table === 'app_settings' &&
        desc.op === 'select' &&
        desc.filters.some(f => f.col === 'key' && f.val === 'folder_read_pos_fold_cloud_c')
      ) {
        return new Promise((resolve) => {
          resolveCloudPos = () => resolve({ data: { value: JSON.stringify(newerCloud) }, error: null });
        });
      }
      return { data: null, error: null };
    };

    await viewerMod.openFolderDoc(foldC);
    // Immediate local restore happens first
    assert.equal(fdv.scrollTop, 200);

    // Cloud resolves with newer updatedAt
    resolveCloudPos();
    await wait(30);

    assert.equal(fdv.scrollTop, 1200, 'newer cloud folder_read_pos must win over stale local position');
    const cached = uiMod.parseFolderReadPosPayload(mockLocalStorage.getItem('folder_read_pos_fold_cloud_c'));
    assert.equal(cached.scrollTop, 1200);
    assert.equal(cached.updatedAt, 9000);
  });

  it('4. uses proportional ratio fallback when scrollHeight differs across screen sizes, and exact scrollTop within 40px', () => {
    const fdv = mockDocument.getElementById('folder-doc-viewer');
    fdv.style.display = 'flex';

    // Saved on a desktop screen with scrollHeight=1600, maxScroll=1000, scrollTop=500 (ratio=0.5)
    const savedPos = { scrollTop: 500, ratio: 0.5, scrollHeight: 1600, updatedAt: 5000 };

    // Case A: Opened on a narrower screen where scrollHeight=2600, clientHeight=600 (maxScroll=2000, diff=1000 > 40)
    fdv.scrollHeight = 2600;
    fdv.clientHeight = 600;
    uiMod.restoreFolderScrollPosition('fold_ratio', savedPos, false);
    assert.equal(fdv.scrollTop, 1000, 'must fall back to proportional ratio * maxScroll when scrollHeight differs by > 40px');

    // Case B: Opened on a nearly identical screen where scrollHeight=1620, clientHeight=600 (diff=20 <= 40)
    fdv.scrollHeight = 1620;
    fdv.clientHeight = 600;
    uiMod.restoreFolderScrollPosition('fold_ratio', savedPos, false);
    assert.equal(fdv.scrollTop, 500, 'must use exact scrollTop when scrollHeight differs by <= 40px');
  });

  it('5. user-scroll and user-edit guards prevent late async cloud load from yanking the viewport', async () => {
    // Subcase A: User scrolls before cloud position resolves
    const foldScroll = { id: 'fold_guard_scroll', subject_id: 'sub1', name: 'Guard Scroll', notes: '<p>Text</p>' };
    S.folders = [foldScroll];

    const fdv = mockDocument.getElementById('folder-doc-viewer');
    fdv.scrollHeight = 2500;
    fdv.clientHeight = 500;

    let resolveCloudScroll;
    mockSupabase.queryHandler = (desc) => {
      if (
        desc.table === 'app_settings' &&
        desc.op === 'select' &&
        desc.filters.some(f => f.col === 'key' && f.val === 'folder_read_pos_fold_guard_scroll')
      ) {
        return new Promise((resolve) => {
          resolveCloudScroll = () => resolve({
            data: { value: JSON.stringify({ scrollTop: 1400, ratio: 0.7, scrollHeight: 2500, updatedAt: 99999 }) },
            error: null,
          });
        });
      }
      return { data: null, error: null };
    };

    await viewerMod.openFolderDoc(foldScroll);
    assert.equal(fdv.scrollTop, 0);

    // User manually scrolls before cloud resolves
    fdv.scrollTop = 320;
    await fdv.dispatchEvent({ type: 'scroll' });

    resolveCloudScroll();
    await wait(30);
    assert.equal(fdv.scrollTop, 320, 'late cloud folder_read_pos must NOT yank viewport after user scrolled');

    // Subcase B: User edits before cloud position resolves
    const foldEdit = { id: 'fold_guard_edit', subject_id: 'sub1', name: 'Guard Edit', notes: '<p>Initial</p>' };
    S.folders = [foldEdit];

    let resolveCloudEdit;
    mockSupabase.queryHandler = (desc) => {
      if (
        desc.table === 'app_settings' &&
        desc.op === 'select' &&
        desc.filters.some(f => f.col === 'key' && f.val === 'folder_read_pos_fold_guard_edit')
      ) {
        return new Promise((resolve) => {
          resolveCloudEdit = () => resolve({
            data: { value: JSON.stringify({ scrollTop: 1100, ratio: 0.55, scrollHeight: 2500, updatedAt: 99999 }) },
            error: null,
          });
        });
      }
      return { data: null, error: null };
    };

    await viewerMod.openFolderDoc(foldEdit);
    assert.equal(fdv.scrollTop, 0);

    // User edits the folder notes before cloud resolves
    const ed = mockDocument.getElementById('folder-doc-editor');
    ed.innerHTML = '<p>User edited this</p>';
    await ed.dispatchEvent({ type: 'input' });

    resolveCloudEdit();
    await wait(30);
    assert.equal(fdv.scrollTop, 0, 'late cloud folder_read_pos must NOT yank viewport after user edited notes');
  });

  it('6. Realtime app_settings folder_read_pos_<id> updates open folder viewer while S.curPDF === null (and skips while typing)', async () => {
    syncMod.initRealtimeSync();
    const handlers = mockSupabase.realtimeHandlers.get('app_settings') || [];
    assert.ok(handlers.length > 0, 'app_settings realtime handler must be registered');

    const foldRt = { id: 'fold_rt_1', subject_id: 'sub1', name: 'Realtime Folder', notes: '<p>RT</p>' };
    S.folders = [foldRt];

    const fdv = mockDocument.getElementById('folder-doc-viewer');
    const ed = mockDocument.getElementById('folder-doc-editor');
    fdv.scrollHeight = 2200;
    fdv.clientHeight = 600; // maxScroll = 1600

    await viewerMod.openFolderDoc(foldRt);
    assert.equal(S.curPDF, null);
    assert.equal(S.activeFolderId, 'fold_rt_1');

    const incomingPos = { scrollTop: 800, ratio: 0.5, scrollHeight: 2200, updatedAt: Date.now() + 10_000 };
    for (const h of handlers) {
      await h({
        eventType: 'UPDATE',
        new: { key: 'folder_read_pos_fold_rt_1', value: JSON.stringify(incomingPos) },
      });
    }

    assert.equal(fdv.scrollTop, 800, 'Realtime folder_read_pos must update open folder viewer even when S.curPDF is null');
    const stored = uiMod.parseFolderReadPosPayload(mockLocalStorage.getItem('folder_read_pos_fold_rt_1'));
    assert.equal(stored.scrollTop, 800);

    // When user is actively typing in #folder-doc-editor, Realtime update must NOT yank viewport
    mockDocument.activeElement = ed;
    const newerPos = { scrollTop: 1400, ratio: 0.875, scrollHeight: 2200, updatedAt: Date.now() + 20_000 };
    for (const h of handlers) {
      await h({
        eventType: 'UPDATE',
        new: { key: 'folder_read_pos_fold_rt_1', value: JSON.stringify(newerPos) },
      });
    }
    assert.equal(fdv.scrollTop, 800, 'Realtime folder_read_pos must not yank viewport while user is typing in editor');
  });

  it('7. beforeunload flush uses fetch(..., { keepalive: true }) to persist read_pos_<pdfId> and folder_read_pos_<folderId>', async () => {
    // Part A: Active PDF unload keepalive flush
    S.curPDF = { id: 'pdf_unload_1', name: 'Case.pdf' };
    S.curPage = 4;
    const canvasScroll = mockDocument.getElementById('canvas-scroll');
    canvasScroll.scrollTop = 1200;
    S.pages = {
      4: { wrap: { offsetTop: 1000, offsetHeight: 800 } }, // ratio = (1200 - 1000) / 800 = 0.25
    };
    uiMod.setIsJumping(false);

    fetchCalls.length = 0;
    await mockWindow._dispatch('beforeunload');

    const pdfKeepalive = fetchCalls.find(c => {
      if (!c.url.includes('/rest/v1/app_settings?on_conflict=key')) return false;
      try { return JSON.parse(c.opts.body).key === 'read_pos_pdf_unload_1'; } catch { return false; }
    });
    assert.ok(pdfKeepalive, 'beforeunload must call fetch with keepalive for read_pos_<pdfId>');
    assert.equal(pdfKeepalive.opts.method, 'POST');
    assert.equal(pdfKeepalive.opts.keepalive, true);
    assert.equal(pdfKeepalive.opts.headers.apikey, 'mock-anon-key');
    assert.equal(pdfKeepalive.opts.headers.Authorization, 'Bearer mock-anon-key');
    assert.equal(pdfKeepalive.opts.headers.Prefer, 'resolution=merge-duplicates,return=minimal');
    const pdfVal = JSON.parse(JSON.parse(pdfKeepalive.opts.body).value);
    assert.equal(pdfVal.page, 4);
    assert.equal(pdfVal.ratio, 0.25);

    // Part B: Active Folder Note unload keepalive flush
    S.curPDF = null;
    S.curPage = 1;
    const foldUnload = { id: 'fold_unload_h', subject_id: 'sub1', name: 'Unload Folder', notes: '<p>Notes</p>' };
    S.folders = [foldUnload];

    const fdv = mockDocument.getElementById('folder-doc-viewer');
    fdv.scrollHeight = 2000;
    fdv.clientHeight = 500; // maxScroll = 1500
    await viewerMod.openFolderDoc(foldUnload);
    uiMod.setFolderJumping(false);
    fdv.scrollTop = 600; // ratio = 600 / 1500 = 0.4

    fetchCalls.length = 0;
    await mockWindow._dispatch('beforeunload');

    const folderKeepalive = fetchCalls.find(c => {
      if (!c.url.includes('/rest/v1/app_settings?on_conflict=key')) return false;
      try { return JSON.parse(c.opts.body).key === 'folder_read_pos_fold_unload_h'; } catch { return false; }
    });
    assert.ok(folderKeepalive, 'beforeunload must call fetch with keepalive for folder_read_pos_<folderId>');
    assert.equal(folderKeepalive.opts.method, 'POST');
    assert.equal(folderKeepalive.opts.keepalive, true);
    assert.equal(folderKeepalive.opts.headers.apikey, 'mock-anon-key');
    assert.equal(folderKeepalive.opts.headers.Authorization, 'Bearer mock-anon-key');
    assert.equal(folderKeepalive.opts.headers.Prefer, 'resolution=merge-duplicates,return=minimal');
    const folderVal = JSON.parse(JSON.parse(folderKeepalive.opts.body).value);
    assert.equal(folderVal.scrollTop, 600);
    assert.equal(folderVal.ratio, 0.4);
    assert.equal(folderVal.scrollHeight, 2000);
  });
});

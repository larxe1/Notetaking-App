import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

// ═══════════════════════════════════════════════════════════════════════════
// Interactive DOM, IndexedDB & Browser Global Harness for bulk-annotate.js v3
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

function createMockIndexedDB() {
  const stores = new Map([
    ['pdf_blobs', { keyPath: 'id', data: new Map() }],
    ['fs_config', { keyPath: 'key', data: new Map() }],
    ['notepad_history', { keyPath: 'pdf_id', data: new Map() }],
    ['group_notes_cache', { keyPath: 'doc_id', data: new Map() }],
    ['pdf_text_index', { keyPath: 'pdf_id', data: new Map() }],
    ['codal_ref_cache', { keyPath: 'key', data: new Map() }],
  ]);

  return {
    stores,
    open() {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null };
      const db = {
        objectStoreNames: { contains: (n) => stores.has(n) },
        createObjectStore(n, opts = {}) {
          if (!stores.has(n)) stores.set(n, { keyPath: opts.keyPath || 'key', data: new Map() });
        },
        transaction(storeNames) {
          const names = Array.isArray(storeNames) ? storeNames : [storeNames];
          const tx = {
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore(name) {
              const st = stores.get(name) || stores.get(names[0]);
              return {
                get(key) {
                  const r = { result: undefined, error: null, onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    r.result = st?.data?.get(String(key));
                    r.onsuccess?.({ target: r });
                  });
                  return r;
                },
                put(val) {
                  const r = { result: val, error: null, onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    const k = String(val?.[st.keyPath] ?? '');
                    st.data.set(k, structuredClone(val));
                    r.onsuccess?.({ target: r });
                    tx.oncomplete?.();
                  });
                  return r;
                },
                delete(key) {
                  const r = { result: undefined, error: null, onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    st?.data?.delete(String(key));
                    r.onsuccess?.({ target: r });
                    tx.oncomplete?.();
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
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
}

function createMockElement(tagName = 'DIV', id = '') {
  const classes = new Set();
  const listeners = new Map();
  const attrs = new Map();
  const styleObj = {
    cssText: '',
    display: '',
    position: '',
    opacity: '',
    background: '',
    setProperty() {},
    getPropertyValue() { return ''; },
    removeProperty() {},
  };
  let _textContent = '';
  let _innerHTML = '';

  const el = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    id,
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    title: '',
    dataset: {},
    children: [],
    childNodes: [],
    parentNode: null,
    parentElement: null,
    style: styleObj,
    get className() { return Array.from(classes).join(' '); },
    set className(val) {
      classes.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    },
    get textContent() {
      return el.childNodes.length ? el.childNodes.map(c => c.textContent || '').join('') : _textContent;
    },
    set textContent(val) {
      el.childNodes.length = 0;
      el.children.length = 0;
      _textContent = String(val ?? '');
    },
    get innerHTML() { return _innerHTML; },
    set innerHTML(val) {
      _innerHTML = String(val ?? '');
      el.childNodes.length = 0;
      el.children.length = 0;
    },
    classList: {
      add(...names) { names.forEach(n => { if (n) classes.add(n); }); },
      remove(...names) { names.forEach(n => classes.delete(n)); },
      contains(name) { return classes.has(name); },
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) { classes.delete(name); return false; }
          classes.add(name); return true;
        }
        if (force) classes.add(name); else classes.delete(name);
        return !!force;
      },
    },
    setAttribute(k, v) {
      attrs.set(String(k), String(v));
      if (k === 'id') el.id = String(v);
      if (k === 'class') el.className = String(v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        el.dataset[camel] = String(v);
      }
    },
    getAttribute(k) {
      if (k === 'id') return el.id || null;
      return attrs.has(String(k)) ? attrs.get(String(k)) : null;
    },
    removeAttribute(k) { attrs.delete(String(k)); },
    appendChild(child) {
      if (!child) return child;
      child.parentNode = el;
      child.parentElement = el;
      if (!el.childNodes.includes(child)) el.childNodes.push(child);
      if (child.nodeType === 1 && !el.children.includes(child)) el.children.push(child);
      return child;
    },
    removeChild(child) {
      const i = el.childNodes.indexOf(child);
      if (i >= 0) el.childNodes.splice(i, 1);
      const ci = el.children.indexOf(child);
      if (ci >= 0) el.children.splice(ci, 1);
      child.parentNode = null;
      child.parentElement = null;
      return child;
    },
    remove() { if (el.parentNode) el.parentNode.removeChild(el); },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    closest(selector) {
      if (!selector) return null;
      if (selector.startsWith('.')) {
        return classes.has(selector.slice(1)) ? el : null;
      }
      const attrMatch = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (attrMatch) {
        const attrName = attrMatch[1];
        const expected = attrMatch[2];
        const val = el.getAttribute(attrName);
        if (val === null) return null;
        if (expected !== undefined && val !== expected) return null;
        return el;
      }
      return null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    async dispatchEvent(ev) {
      const list = [...(listeners.get(ev?.type) || [])];
      for (const fn of list) {
        await fn(ev);
      }
      return true;
    },
    focus() {},
    blur() {},
    select() {},
    scrollIntoView() {},
    getBoundingClientRect() { return { left: 0, top: 0, right: 600, bottom: 800, width: 600, height: 800 }; },
  };
  return el;
}

function makeSyntheticTarget({ tag = 'BUTTON', cls = '', dataset = {}, checked = false, value = '', id = '' } = {}) {
  const el = createMockElement(tag, id);
  if (cls) el.className = cls;
  el.checked = checked;
  el.value = value;
  for (const [k, v] of Object.entries(dataset)) {
    const kebab = k.replace(/([A-Z])/g, '-$1').toLowerCase();
    el.setAttribute(`data-${kebab}`, String(v));
  }
  return el;
}

const elementsById = new Map();
const docListeners = new Map();
const winListeners = new Map();
const mockBody = createMockElement('BODY', 'body');
const mockHtml = createMockElement('HTML', 'html');
mockHtml.appendChild(mockBody);

function registerEl(id, tag = 'DIV') {
  const el = createMockElement(tag, id);
  mockBody.appendChild(el);
  elementsById.set(id, el);
  return el;
}

function resetModalDom() {
  elementsById.clear();
  docListeners.clear();
  mockBody.childNodes.length = 0;
  mockBody.children.length = 0;

  registerEl('mo-bulk-annotate', 'DIV');
  registerEl('ba-modal-sub', 'DIV');
  registerEl('ba-tab-annotate', 'BUTTON').classList.add('active');
  registerEl('ba-tab-duplicates', 'BUTTON');
  registerEl('ba-annotate-view', 'DIV');
  const dupView = registerEl('ba-duplicates-view', 'DIV');
  dupView.hidden = true;
  registerEl('ba-target-pdf-bar', 'DIV');
  registerEl('ba-target-pdf-select', 'SELECT');
  const srcBadge = registerEl('ba-source-folder-badge', 'SPAN');
  srcBadge.hidden = true;
  registerEl('ba-input', 'TEXTAREA');
  registerEl('ba-colors', 'DIV');
  const scope = registerEl('ba-scope', 'SELECT');
  scope.value = 'smart';
  registerEl('ba-custom-range', 'DIV');
  const pFrom = registerEl('ba-page-from', 'INPUT');
  pFrom.value = '1';
  const pTo = registerEl('ba-page-to', 'INPUT');
  pTo.value = '1';
  registerEl('ba-combine-notes', 'INPUT');
  registerEl('ba-apply-tag-wrap', 'DIV');
  const applyTag = registerEl('ba-apply-tag', 'INPUT');
  applyTag.checked = true;
  registerEl('ba-apply-tag-name', 'STRONG');
  registerEl('ba-tag-input', 'INPUT');
  registerEl('ba-btn-analyze', 'BUTTON');
  registerEl('ba-btn-clear', 'BUTTON');
  registerEl('ba-btn-clear-paste', 'BUTTON');
  const undoBtn = registerEl('ba-btn-undo', 'BUTTON');
  undoBtn.classList.add('ba-hidden');
  const undoHistBtn = registerEl('ba-btn-undo-history', 'BUTTON');
  undoHistBtn.classList.add('ba-hidden');
  const undoHistPanel = registerEl('ba-undo-history-panel', 'DIV');
  undoHistPanel.hidden = true;
  registerEl('ba-btn-insert', 'BUTTON');
  registerEl('ba-progress', 'DIV');
  registerEl('ba-summary', 'DIV');
  const fb = registerEl('ba-fallback-picker', 'DIV');
  fb.hidden = true;
  registerEl('ba-fallback-manual-input', 'INPUT');
  registerEl('ba-preview-list', 'DIV');
  const rr = registerEl('ba-run-results', 'DIV');
  rr.hidden = true;
  const pickBanner = registerEl('ba-pick-banner', 'DIV');
  pickBanner.hidden = true;
  registerEl('ba-pick-banner-text', 'SPAN');
  registerEl('ba-pick-cancel-btn', 'BUTTON');
  registerEl('ba-dup-scan-btn', 'BUTTON');
  registerEl('ba-dup-summary', 'DIV');
  registerEl('ba-dup-list', 'DIV');
  registerEl('toast-container', 'DIV');
}

resetModalDom();
globalThis.localStorage = createMockLocalStorage();
let mockIDB = createMockIndexedDB();
globalThis.indexedDB = mockIDB;

globalThis.document = {
  visibilityState: 'visible',
  activeElement: null,
  documentElement: mockHtml,
  body: mockBody,
  getElementById(id) {
    if (!elementsById.has(id)) return registerEl(id, 'DIV');
    return elementsById.get(id);
  },
  createElement(tag) { return createMockElement(tag, ''); },
  createDocumentFragment() { return createMockElement('FRAGMENT', ''); },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener(type, fn) {
    if (!docListeners.has(type)) docListeners.set(type, []);
    docListeners.get(type).push(fn);
  },
  removeEventListener(type, fn) {
    const list = docListeners.get(type);
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  },
  async dispatchEvent(ev) {
    const list = [...(docListeners.get(ev?.type) || [])];
    for (const fn of list) await fn(ev);
    return true;
  },
};

globalThis.window = {
  APP_CONFIG: {
    SUPABASE_URL: 'https://mock.supabase.co',
    SUPABASE_KEY: 'mock-anon-key',
    GOOGLE_CLIENT_ID: '',
  },
  innerWidth: 1280,
  innerHeight: 900,
  location: { search: '', href: 'http://localhost/' },
  addEventListener(type, fn) {
    if (!winListeners.has(type)) winListeners.set(type, []);
    winListeners.get(type).push(fn);
  },
  removeEventListener(type, fn) {
    const list = winListeners.get(type);
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  },
  dispatchEvent(ev) {
    const list = [...(winListeners.get(ev?.type) || [])];
    for (const fn of list) fn(ev);
    return true;
  },
  getSelection() { return { isCollapsed: true, rangeCount: 0, toString: () => '', removeAllRanges() {} }; },
};
globalThis.location = globalThis.window.location;

const clipboardState = {
  readImpl: null,
  readTextImpl: null,
  writes: [],
};

Object.defineProperty(globalThis, 'navigator', {
  value: {
    onLine: true,
    userAgent: 'node-test',
    clipboard: {
      async writeText(text) { clipboardState.writes.push(String(text)); },
      async read() {
        if (typeof clipboardState.readImpl === 'function') return clipboardState.readImpl();
        return [];
      },
      async readText() {
        if (typeof clipboardState.readTextImpl === 'function') return clipboardState.readTextImpl();
        return '';
      },
    },
  },
  writable: true,
  configurable: true,
});
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, writable: true, configurable: true });
globalThis.BroadcastChannel = class MockBC { postMessage() {} close() {} };
globalThis.CustomEvent = class MockCustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } };
globalThis.Event = class MockEvent { constructor(type) { this.type = type; } };
globalThis.MutationObserver = class MockMO { observe() {} disconnect() {} };
globalThis.getComputedStyle = () => ({ fontSize: '14px' });
const _origSetTimeout = globalThis.setTimeout;
const _origSetInterval = globalThis.setInterval;
globalThis.setTimeout = (fn, delay = 0, ...args) => {
  const h = _origSetTimeout(fn, delay, ...args);
  h?.unref?.();
  return h;
};
globalThis.setInterval = (fn, delay = 0, ...args) => {
  const h = _origSetInterval(fn, delay, ...args);
  h?.unref?.();
  return h;
};
globalThis.requestAnimationFrame = (fn) => globalThis.setTimeout(fn, 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

const remoteFolderNotes = new Map();
globalThis.supabase = {
  createClient() {
    return {
      from(table) {
        const desc = { table, op: 'select', payload: null, eqs: [] };
        const builder = {
          select() { return builder; },
          upsert(p) { desc.op = 'upsert'; desc.payload = p; return builder; },
          update(p) { desc.op = 'update'; desc.payload = p; return builder; },
          insert(p) { desc.op = 'insert'; desc.payload = p; return builder; },
          delete() { desc.op = 'delete'; return builder; },
          eq(k, v) { desc.eqs.push([k, v]); return builder; },
          in() { return builder; },
          order() { return builder; },
          single() { return builder; },
          maybeSingle() { return builder; },
          then(onFulfilled) {
            if (table === 'folders' && desc.op === 'select') {
              const idEq = desc.eqs.find(([k]) => k === 'id')?.[1];
              if (idEq && remoteFolderNotes.has(idEq)) {
                return Promise.resolve({ data: { notes: remoteFolderNotes.get(idEq) }, error: null }).then(onFulfilled);
              }
            }
            return Promise.resolve({ data: desc.payload || [], error: null }).then(onFulfilled);
          },
        };
        return builder;
      },
      channel() { return { on() { return this; }, subscribe() { return this; } }; },
      removeChannel() {},
    };
  },
};

function makeMockPdfPage(pageNum, lines, { width = 612, height = 792 } = {}) {
  const items = [];
  let curY = 740;
  for (const line of lines) {
    const str = String(line || '');
    items.push({
      str,
      transform: [12, 0, 0, 12, 50, curY],
      width: Math.max(10, str.length * 6),
      height: 12,
      fontName: 'Times-Roman',
    });
    curY -= 18;
  }
  return {
    pageNum,
    getViewport({ scale = 1.0 } = {}) {
      return { width: width * scale, height: height * scale, transform: [scale, 0, 0, -scale, 0, height * scale] };
    },
    async getTextContent() { return { items }; },
  };
}

function makeMockPdfDoc(pageDefs, onGetPage = null) {
  const map = new Map();
  for (const def of pageDefs) map.set(def.pageNum, def);
  return {
    numPages: pageDefs.length,
    async getPage(pageNum) {
      onGetPage?.(pageNum);
      const pg = map.get(pageNum);
      if (!pg) throw new Error(`Mock page ${pageNum} not found`);
      return pg;
    },
  };
}

const { S } = await import('../src/state.js');
const { setSubjectDefaultRefPdf } = await import('../src/codal-ref.js');
const {
  getFolderSyncStatus,
  getUndoHistory,
  getCachedBulkPageTokens,
  computeOcrSignature,
} = await import('../src/bulk-annotate-store.js');
const { getOcrPageData } = await import('../src/ocr.js');
const {
  openBulkAnnotateModal,
  openBulkAnnotateForFolder,
  openBulkAnnotateForFolderTree,
  _resetBulkAnnotateStateForTest,
} = await import('../src/bulk-annotate.js');

// ═══════════════════════════════════════════════════════════════════════════
// V3 UI INTEGRATION TESTS
// ═══════════════════════════════════════════════════════════════════════════

describe('Bulk Annotate v3 Controller & Store Integration', () => {
  const civilPdf = { id: 'pdf_civil', name: 'Civil Code.pdf', drive_file_id: 'drv_civil' };
  const laborPdf = { id: 'pdf_labor', name: 'Labor Code.pdf', drive_file_id: 'drv_labor' };

  const civilPages = [
    makeMockPdfPage(1, [
      'Art. 2199. Except as provided by law or by stipulation, one is entitled to an adequate compensation only for such pecuniary loss suffered by him as he has duly proved.',
    ]),
    makeMockPdfPage(2, [
      'Art. 2205. Damages may be recovered:',
      '(1) For loss or impairment of earning capacity in cases of temporary or permanent personal injury;',
      "(2) For injury to the plaintiff's business standing or commercial credit.",
    ]),
  ];

  const laborPages = [
    makeMockPdfPage(1, [
      'Art. 294. Security of tenure. In cases of regular employment, the employer shall not terminate the services of an employee except for a just cause or when authorized by this Title.',
    ]),
  ];

  beforeEach(async () => {
    resetModalDom();
    _resetBulkAnnotateStateForTest();
    localStorage.clear();
    for (const st of mockIDB.stores.values()) st.data.clear();
    remoteFolderNotes.clear();
    clipboardState.readImpl = null;
    clipboardState.readTextImpl = null;
    clipboardState.writes.length = 0;

    S.subjects = [{ id: 'subj_law', name: 'Bar Review' }];
    S.pdfs = [civilPdf, laborPdf];
    S.folders = [];
    S.curPDF = null;
    S.pdfDoc = null;
    S.annotations = [];
    S.annCounts = { pdf_civil: 0, pdf_labor: 0 };
    S.pages = {};
    S.selAnn = null;
    S.mode = 'pan';
    S.activeColor = '#c9a84c';
    S.colorCats = [{ id: 'c1', name: 'Gold', hex_color: '#c9a84c' }];
    S.bulkPickCallback = null;

    await setSubjectDefaultRefPdf('subj_law', civilPdf);
  });

  it('persists PDF page-token cache to IDB across simulated reloads and skips re-extraction', async () => {
    let extractCalls1 = 0;
    const doc1 = makeMockPdfDoc(civilPages, () => { extractCalls1++; });

    const fold = {
      id: 'fold_cache',
      subject_id: 'subj_law',
      parent_folder_id: null,
      name: 'Pecuniary Loss',
      notes: '<h3>Art. 2199</h3><p>Adequate compensation for proved loss.</p>',
    };
    S.folders = [fold];

    await openBulkAnnotateForFolder(fold, { targetPdfDoc: doc1, targetAnnotations: [] });
    assert.equal(extractCalls1, 2, 'first run extracts all 2 pages');

    // Allow microtask/IDB write to settle
    await new Promise(r => setTimeout(r, 25));
    const sig = computeOcrSignature('pdf_civil', 2, getOcrPageData);
    const cachedMap = await getCachedBulkPageTokens('pdf_civil', 2, sig);
    assert.ok(cachedMap instanceof Map, 'page tokens persisted in IDB');
    assert.equal(cachedMap.size, 2);

    // Simulate page reload: reset WeakMap/module state and create fresh pdfDoc
    _resetBulkAnnotateStateForTest();
    resetModalDom();
    let extractCalls2 = 0;
    const doc2 = makeMockPdfDoc(civilPages, () => { extractCalls2++; });

    await openBulkAnnotateForFolder(fold, { targetPdfDoc: doc2, targetAnnotations: [] });
    assert.equal(extractCalls2, 0, 'second run hydrates from IDB cache with 0 pdf.getPage calls');
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (1)');
  });

  it('runs Whole-Folder + Subfolders tree scan using 1 cached PDF stream, handles 0-header fallback, inserts grouped batches, and records 1 multi-batch undo entry', async () => {
    let civilPageReads = 0;
    const sharedCivilDoc = makeMockPdfDoc(civilPages, () => { civilPageReads++; });

    const rootFold = {
      id: 'fold_root',
      subject_id: 'subj_law',
      parent_folder_id: null,
      sort_order: 0,
      name: 'Damages',
      notes: '<h3>Art. 2199</h3><p>Actual or compensatory damages.</p>',
    };
    const childUnloaded = {
      id: 'fold_child_a',
      subject_id: 'subj_law',
      parent_folder_id: 'fold_root',
      sort_order: 1,
      name: 'Earning Capacity',
      notes: undefined, // must load via dbLoadFolderNotes
    };
    remoteFolderNotes.set('fold_child_a', '<h3>Art. 2205</h3><p>Loss of earning capacity.</p>');

    const childEmpty = {
      id: 'fold_child_empty',
      subject_id: 'subj_law',
      parent_folder_id: 'fold_root',
      sort_order: 2,
      name: 'Empty Subfolder',
      notes: '<p>   </p>',
    };
    const childNoHeader = {
      id: 'fold_child_nohdr',
      subject_id: 'subj_law',
      parent_folder_id: 'fold_root',
      sort_order: 3,
      name: 'Commercial Credit',
      notes: '<p>Compare Art. 2205(2) for business standing.</p>',
    };

    S.folders = [rootFold, childUnloaded, childEmpty, childNoHeader];
    const targetAnns = [];

    await openBulkAnnotateForFolderTree(rootFold, {
      targetPdfDoc: sharedCivilDoc,
      targetAnnotations: targetAnns,
    });

    assert.equal(civilPageReads, 2, 'PDF pages read only once across entire folder tree');
    const previewHtml = document.getElementById('ba-preview-list').innerHTML;
    assert.ok(previewHtml.includes('Damages › Earning Capacity'), 'renders child folder topic tag');
    assert.ok(!previewHtml.includes('Empty Subfolder'), 'skips totally empty subfolder');
    assert.ok(previewHtml.includes('ba-fallback-inline-note'), 'renders inline fallback notice for 0-header subfolder');
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (2)');

    // Use inline fallback on no-header subfolder
    document.getElementById('ba-tree-fb-input-fold_child_nohdr').value = 'Art. 2205(2)';
    const applyFbBtn = makeSyntheticTarget({ dataset: { baAct: 'apply-tree-fallback', treeGroupId: 'fold_child_nohdr' } });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: applyFbBtn });
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (3)');

    // Insert all 3 across the 3 folders
    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });

    assert.equal(targetAnns.length, 3, 'inserted 3 highlights onto non-open Civil Code');
    assert.ok(targetAnns[0].tags.includes('Damages'));
    assert.ok(targetAnns[1].tags.includes('Damages › Earning Capacity'));
    assert.ok(targetAnns[2].tags.includes('Damages › Commercial Credit'));

    // Sync registry updated for all 3 synced folders
    assert.equal(getFolderSyncStatus('fold_root', rootFold.notes).state, 'synced');
    assert.equal(getFolderSyncStatus('fold_child_a', remoteFolderNotes.get('fold_child_a')).state, 'synced');
    assert.equal(getFolderSyncStatus('fold_child_nohdr', childNoHeader.notes).state, 'synced');

    // ONE multi-batch entry recorded in persistent undo history
    const history = getUndoHistory();
    assert.equal(history.length, 1);
    assert.equal(history[0].batches.length, 3, 'recorded 3 grouped batches inside 1 undo run');
  });

  it('auto-enables Smart Re-Sync when folder notes are stale, skips >=90% identical notes, replaces changed notes preserving case notes, and renders similarity pills', async () => {
    const doc = makeMockPdfDoc(civilPages);
    const fold = {
      id: 'fold_sync',
      subject_id: 'subj_law',
      parent_folder_id: null,
      name: 'Smart Sync Topic',
      notes: '<h3>Art. 2199</h3><p>Compensation only for pecuniary loss duly proved in court.</p><h3>Art. 2205</h3><p>Original earning capacity explanation.</p>',
    };
    S.folders = [fold];
    const targetAnns = [];

    // First sync
    await openBulkAnnotateForFolder(fold, { targetPdfDoc: doc, targetAnnotations: targetAnns });
    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });
    assert.equal(targetAnns.length, 2);
    assert.equal(getFolderSyncStatus('fold_sync', fold.notes).state, 'synced');

    // Add a Case note onto Art. 2205 to verify it is preserved on replace
    targetAnns[1].notes.push({
      id: 'case_keep_1',
      annotation_id: targetAnns[1].id,
      note_html: '<div data-note-type="case"><p>People v. Case Doctrine (must survive).</p></div>',
      order_index: 1,
    });

    // Edit ONLY Art. 2205 commentary; keep Art. 2199 identical
    fold.notes = '<h3>Art. 2199</h3><p>Compensation only for pecuniary loss duly proved in court.</p><h3>Art. 2205</h3><p>Completely rewritten net earning capacity formula and commercial goodwill rules.</p>';
    assert.equal(getFolderSyncStatus('fold_sync', fold.notes).state, 'stale');

    await openBulkAnnotateForFolder(fold, { targetPdfDoc: doc, targetAnnotations: targetAnns });
    const previewHtml = document.getElementById('ba-preview-list').innerHTML;

    // Identical Art. 2199 auto-skipped (100% Same Text), changed Art. 2205 auto-selected for replace!
    assert.ok(previewHtml.includes('100% Same Text'), 'renders identical similarity pill');
    assert.ok(previewHtml.includes('ba-pill--sim-new') || previewHtml.includes('ba-pill--sim-mid'), 'renders changed similarity pill');
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (1)', 'auto-skips identical note and selects changed note');

    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });
    assert.ok(targetAnns[1].notes.some(n => n.note_html.includes('People v. Case Doctrine')), 'case note preserved');
    assert.ok(targetAnns[1].notes.some(n => n.note_html.includes('Completely rewritten net earning capacity')), 'updated folder note inserted');
    assert.equal(getFolderSyncStatus('fold_sync', fold.notes).state, 'synced');
  });

  it('separates Clear vs Clear & Paste (HTML clipboard, plain fallback, and permission denied handling)', async () => {
    const doc = makeMockPdfDoc(civilPages);
    await openBulkAnnotateModal({ targetPdf: civilPdf, targetPdfDoc: doc, targetAnnotations: [], autoAnalyze: false });

    document.getElementById('ba-input').value = 'Old stale text';
    await document.getElementById('ba-btn-clear').dispatchEvent({ type: 'click' });
    assert.equal(document.getElementById('ba-input').value, '', 'Clear empties input');
    assert.equal(document.getElementById('ba-preview-list').innerHTML, '');

    // 1. Rich HTML via navigator.clipboard.read()
    clipboardState.readImpl = async () => [{
      types: ['text/html'],
      async getType() {
        return { async text() { return '<h3>Article 2199</h3><p>Pasted rich HTML commentary.</p>'; } };
      },
    }];
    await document.getElementById('ba-btn-clear-paste').dispatchEvent({ type: 'click' });
    assert.ok(document.getElementById('ba-input').value.includes('Article 2199'));
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (1)', 'Clear & Paste auto-analyzed against target PDF');

    // 2. Permission denied error -> honest plain-English toast & error progress
    clipboardState.readImpl = async () => {
      const err = new Error('Denied');
      err.name = 'NotAllowedError';
      throw err;
    };
    clipboardState.readTextImpl = async () => {
      const err = new Error('Denied');
      err.name = 'NotAllowedError';
      throw err;
    };
    await document.getElementById('ba-btn-clear-paste').dispatchEvent({ type: 'click' });
    assert.ok(document.getElementById('ba-progress').textContent.toLowerCase().includes('permission denied'));
  });

  it('renders Other Law rows unchecked by default and routes checked items to secondary suggested PDF cleanly', async () => {
    const civilDoc = makeMockPdfDoc(civilPages);
    const laborDoc = makeMockPdfDoc(laborPages);
    const civilAnns = [];
    const laborAnns = [];

    const mixedMd = `## Civil Code
### Article 2199
> Art. 2199. Except as provided by law or by stipulation, one is entitled to an adequate compensation only for such pecuniary loss suffered by him as he has duly proved.
Civil Code damages rule.

## Labor Code
### Article 294
> Art. 294. Security of tenure.
Labor Code security of tenure rule.
`;

    await openBulkAnnotateModal({
      targetPdf: civilPdf,
      targetPdfDoc: civilDoc,
      targetAnnotations: civilAnns,
      targetPdfDocsById: { pdf_civil: civilDoc, pdf_labor: laborDoc },
      targetAnnotationsById: { pdf_civil: civilAnns, pdf_labor: laborAnns },
      prefillMarkdown: mixedMd,
      autoAnalyze: true,
    });

    const previewHtml = document.getElementById('ba-preview-list').innerHTML;
    assert.ok(previewHtml.includes('Other Law · Labor Code'), 'renders Other Law · Labor Code pill');
    assert.ok(previewHtml.includes('Send to Labor Code.pdf'), 'renders opt-in Send to Labor Code.pdf toggle');
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (1)', 'Other Law unchecked by default');

    // Check "Send to Labor Code.pdf"
    const routeCb = makeSyntheticTarget({
      tag: 'INPUT',
      cls: 'ba-route-cb',
      dataset: { baAct: 'route-other-statute', baKey: 'sec-1:header' },
      checked: true,
    });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'change', target: routeCb });
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (2)');

    // Insert both: Civil Code gets Art. 2199, non-open Labor Code gets Art. 294 without touching S.annotations!
    const foreignAnn = { id: 'open_foreign', pdf_file_id: 'pdf_other', page: 1, rects: [], notes: [] };
    S.annotations = [foreignAnn];
    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });

    assert.equal(civilAnns.length, 1);
    assert.equal(laborAnns.length, 1, 'routed item inserted into secondary Labor Code PDF');
    assert.ok(laborAnns[0].highlighted_text.includes('Art. 294'));
    assert.deepEqual(S.annotations, [foreignAnn], 'S.annotations untouched for non-open routed PDFs');
  });

  it('supports interactive Pick on PDF anchoring with Cancel/Escape restore and n: 1 rect normalization', async () => {
    const civilDoc = makeMockPdfDoc(civilPages);
    S.curPDF = civilPdf;
    S.pdfDoc = civilDoc;
    S.annotations = [];
    S.mode = 'draw';

    const md = `### Article 2205
> Art. 2205. Damages may be recovered.

#### Phrases
1. "completely nonexistent phrase requiring manual PDF pick"
Manual pick phrase note.
`;

    await openBulkAnnotateModal({
      targetPdf: civilPdf,
      targetPdfDoc: civilDoc,
      targetAnnotations: S.annotations,
      prefillMarkdown: md,
      autoAnalyze: true,
    });

    const previewHtml = document.getElementById('ba-preview-list').innerHTML;
    assert.ok(previewHtml.includes('data-ba-act="pick-on-pdf"'), 'renders Pick on PDF button on Not Found row');
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (1)');

    // Start Pick on PDF on phrase-1
    const pickBtn = makeSyntheticTarget({ dataset: { baAct: 'pick-on-pdf', baKey: 'sec-0:phrase-1' } });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: pickBtn });

    assert.equal(document.getElementById('mo-bulk-annotate').classList.contains('open'), false, 'modal hidden during pick');
    assert.equal(document.getElementById('ba-pick-banner').hidden, false, 'pick banner visible');
    assert.equal(S.mode, 'text', 'switched S.mode to text');
    assert.equal(typeof S.bulkPickCallback, 'function', 'S.bulkPickCallback registered');

    // Cancel via #ba-pick-cancel-btn preserves state & re-opens modal
    await document.getElementById('ba-pick-cancel-btn').dispatchEvent({ type: 'click' });
    assert.equal(document.getElementById('ba-pick-banner').hidden, true);
    assert.equal(S.bulkPickCallback, null);
    assert.equal(document.getElementById('mo-bulk-annotate').classList.contains('open'), true);
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (1)');

    // Pick again and complete via S.bulkPickCallback (without n: 1 to test normalization)
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: pickBtn });
    assert.equal(typeof S.bulkPickCallback, 'function');
    await S.bulkPickCallback({
      page: 2,
      pages: [2],
      rects: [{ x: 0.1, y: 0.3, w: 0.4, h: 0.02 }],
      text: 'Manually picked phrase on page 2',
    });

    assert.equal(document.getElementById('ba-pick-banner').hidden, true);
    assert.equal(document.getElementById('mo-bulk-annotate').classList.contains('open'), true);
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (2)', 'picked item became selectable & checked');
    assert.ok(document.getElementById('ba-preview-list').innerHTML.includes('Page 2 • Picked'));

    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });
    assert.equal(S.annotations.length, 2);
    assert.equal(S.annotations[1].rects[0].n, 1, 'normalized n: 1 preserved on picked rect');
  });

  it('persists Undo History across simulated page reload and undoes multi-PDF runs via Undo History panel and #ba-btn-undo', async () => {
    const civilDoc = makeMockPdfDoc(civilPages);
    const laborDoc = makeMockPdfDoc(laborPages);
    const civilAnns = [];
    const laborAnns = [];

    const rootFold = {
      id: 'fold_hist_root',
      subject_id: 'subj_law',
      parent_folder_id: null,
      sort_order: 0,
      name: 'Civil Root',
      notes: '<h3>Art. 2199</h3><p>Civil rule.</p>',
    };
    const laborSub = {
      id: 'fold_hist_labor',
      subject_id: 'subj_law',
      parent_folder_id: 'fold_hist_root',
      sort_order: 1,
      name: 'Labor Sub',
      notes: '<h3>Art. 294</h3><p>Labor rule.</p>',
    };
    S.folders = [rootFold, laborSub];
    const { setFolderDefaultRefPdf } = await import('../src/codal-ref.js');
    await setFolderDefaultRefPdf('fold_hist_labor', laborPdf);

    await openBulkAnnotateForFolderTree(rootFold, {
      targetPdfDocsById: { pdf_civil: civilDoc, pdf_labor: laborDoc },
      targetAnnotationsById: { pdf_civil: civilAnns, pdf_labor: laborAnns },
    });
    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });

    assert.equal(civilAnns.length, 1);
    assert.equal(laborAnns.length, 1);
    assert.equal(getUndoHistory().length, 1);
    const runId = getUndoHistory()[0].runId;

    // Simulate full page reload (clear memory caches, keep localStorage)
    _resetBulkAnnotateStateForTest();
    resetModalDom();

    await openBulkAnnotateModal({ targetPdf: civilPdf, autoAnalyze: false });
    assert.equal(document.getElementById('ba-btn-undo').classList.contains('ba-hidden'), false, '#ba-btn-undo visible after reload');
    assert.equal(document.getElementById('ba-btn-undo-history').classList.contains('ba-hidden'), false, '#ba-btn-undo-history visible after reload');

    // Toggle Undo History panel
    await document.getElementById('ba-btn-undo-history').dispatchEvent({ type: 'click' });
    const histPanel = document.getElementById('ba-undo-history-panel');
    assert.equal(histPanel.hidden, false);
    assert.ok(histPanel.innerHTML.includes('Undo Run'));

    // Click Undo Run
    const undoRunBtn = makeSyntheticTarget({ dataset: { baHistoryUndo: runId } });
    await histPanel.dispatchEvent({ type: 'click', target: undoRunBtn });

    assert.equal(getUndoHistory().length, 0, 'history entry removed after Undo Run');
    assert.equal(JSON.parse(localStorage.getItem('local_anns_pdf_civil') || '[]').length, 0, 'Civil Code annotations undone');
    assert.equal(JSON.parse(localStorage.getItem('local_anns_pdf_labor') || '[]').length, 0, 'Labor Code annotations undone');
    assert.equal(document.getElementById('ba-btn-undo').classList.contains('ba-hidden'), true);
    assert.equal(document.getElementById('ba-btn-undo-history').classList.contains('ba-hidden'), true);
  });

  it('isolates _lastBatchByPdfId per run across consecutive multi-bucket tree runs and preserves primary synced PDF over secondary routed items', async () => {
    const civilDoc = makeMockPdfDoc(civilPages);
    const laborDoc = makeMockPdfDoc(laborPages);
    const civilAnns = [];
    const laborAnns = [];

    const root1 = {
      id: 'fold_r1',
      subject_id: 'subj_law',
      parent_folder_id: null,
      sort_order: 0,
      name: 'Run1 Root',
      notes: '<h3>Art. 2199</h3><p>Run 1 root note.</p>',
    };
    const sub1 = {
      id: 'fold_r1_sub',
      subject_id: 'subj_law',
      parent_folder_id: 'fold_r1',
      sort_order: 1,
      name: 'Run1 Sub',
      notes: '<h3>Art. 2205</h3><p>Run 1 sub note.</p>',
    };
    S.folders = [root1, sub1];

    // Tree Run #1 (2 buckets on pdf_civil)
    await openBulkAnnotateForFolderTree(root1, {
      targetPdfDoc: civilDoc,
      targetAnnotations: civilAnns,
    });
    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });
    assert.equal(civilAnns.length, 2, 'Run #1 created 2 highlights');
    assert.equal(getUndoHistory().length, 1);

    // Tree Run #2 (2 more buckets on pdf_civil via prefilled mixed/second tree)
    const root2 = {
      id: 'fold_r2',
      subject_id: 'subj_law',
      parent_folder_id: null,
      sort_order: 2,
      name: 'Run2 Root',
      notes: '<h3>Art. 2199</h3><p>Run 2 distinct root note.</p>',
    };
    const sub2 = {
      id: 'fold_r2_sub',
      subject_id: 'subj_law',
      parent_folder_id: 'fold_r2',
      sort_order: 3,
      name: 'Run2 Sub',
      notes: '<h3>Art. 2205</h3><p>Run 2 distinct sub note.</p>',
    };
    S.folders = [root1, sub1, root2, sub2];
    await openBulkAnnotateForFolderTree(root2, {
      targetPdfDoc: civilDoc,
      targetAnnotations: civilAnns,
    });
    // Force create separate on duplicate items so Run #2 creates/appends its own changes cleanly
    for (const key of ['fold_r2::sec-0:header', 'fold_r2_sub::sec-0:header']) {
      const sel = makeSyntheticTarget({ tag: 'SELECT', cls: 'ba-dup-select', dataset: { baKey: key }, value: 'create' });
      await document.getElementById('ba-preview-list').dispatchEvent({ type: 'change', target: sel });
    }
    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });
    assert.equal(civilAnns.length, 4, 'Run #2 added 2 highlights');
    assert.equal(getUndoHistory().length, 2, '2 separate runs in history');

    // Clicking #ba-btn-undo must undo ONLY Run #2 (leaving Run #1's 2 highlights intact)
    await document.getElementById('ba-btn-undo').dispatchEvent({ type: 'click' });
    assert.equal(civilAnns.length, 2, 'Undo Last Insert reverted only Run #2, not Run #1');
    assert.equal(getUndoHistory().length, 1, 'Run #1 remains in Undo History');

    // Verify primary synced PDF is preserved when a folder also routes an Other Law item to a secondary PDF
    const mixedFold = {
      id: 'fold_mixed_sync',
      subject_id: 'subj_law',
      parent_folder_id: null,
      name: 'Mixed Sync Folder',
      notes: '<h2>Civil Code</h2><h3>Art. 2199</h3><p>Primary civil rule.</p><h2>Labor Code</h2><h3>Art. 294</h3><p>Secondary labor rule.</p>',
    };
    S.folders = [mixedFold];
    await openBulkAnnotateForFolder(mixedFold, {
      targetPdf: civilPdf,
      targetPdfDoc: civilDoc,
      targetAnnotations: civilAnns,
      targetPdfDocsById: { pdf_civil: civilDoc, pdf_labor: laborDoc },
      targetAnnotationsById: { pdf_civil: civilAnns, pdf_labor: laborAnns },
    });
    const routeCb = makeSyntheticTarget({
      tag: 'INPUT',
      cls: 'ba-route-cb',
      dataset: { baAct: 'route-other-statute', baKey: 'sec-1:header' },
      checked: true,
    });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'change', target: routeCb });
    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });
    assert.equal(getFolderSyncStatus('fold_mixed_sync').record.pdfId, 'pdf_civil', 'primary synced PDF preserved over secondary route');
  });

  it('re-renders row checkbox on .ba-route-cb uncheck and aborts stale Pick on PDF when reopening modal', async () => {
    const civilDoc = makeMockPdfDoc(civilPages);
    const laborDoc = makeMockPdfDoc(laborPages);
    S.curPDF = civilPdf;
    S.pdfDoc = civilDoc;
    S.annotations = [];

    const md = `## Labor Code
### Article 294
> Art. 294. Security of tenure.
Labor rule.

## Civil Code
### Article 2205
> Art. 2205. Damages may be recovered.
#### Phrases
1. "missing phrase for pick abort test"
Note.
`;

    await openBulkAnnotateModal({
      targetPdf: civilPdf,
      targetPdfDoc: civilDoc,
      targetAnnotations: S.annotations,
      targetPdfDocsById: { pdf_civil: civilDoc, pdf_labor: laborDoc },
      targetAnnotationsById: { pdf_civil: S.annotations, pdf_labor: [] },
      prefillMarkdown: md,
      autoAnalyze: true,
    });

    // Check and then uncheck .ba-route-cb -> row checkbox must sync disabled & unchecked!
    const routeCbCheck = makeSyntheticTarget({
      tag: 'INPUT',
      cls: 'ba-route-cb',
      dataset: { baAct: 'route-other-statute', baKey: 'sec-0:header' },
      checked: true,
    });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'change', target: routeCbCheck });
    assert.ok(!document.getElementById('ba-preview-list').innerHTML.includes('data-ba-key="sec-0:header" checked disabled'));

    const routeCbUncheck = makeSyntheticTarget({
      tag: 'INPUT',
      cls: 'ba-route-cb',
      dataset: { baAct: 'route-other-statute', baKey: 'sec-0:header' },
      checked: false,
    });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'change', target: routeCbUncheck });
    const rowAfterUncheck = document.getElementById('ba-preview-list').innerHTML;
    assert.match(rowAfterUncheck, /class="ba-item-check" data-ba-key="sec-0:header"\s+disabled/, 'item checkbox re-disabled and unchecked after route-cb uncheck');

    // Start Pick on PDF, then reopen modal without completing or cancelling pick -> stale pick cleared cleanly
    const pickBtn = makeSyntheticTarget({ dataset: { baAct: 'pick-on-pdf', baKey: 'sec-1:phrase-1' } });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: pickBtn });
    assert.equal(document.getElementById('ba-pick-banner').hidden, false);
    assert.equal(typeof S.bulkPickCallback, 'function');

    await openBulkAnnotateModal({ targetPdf: civilPdf, autoAnalyze: false });
    assert.equal(document.getElementById('ba-pick-banner').hidden, true, 'stale pick banner hidden on modal reopen');
    assert.equal(S.bulkPickCallback, null, 'stale S.bulkPickCallback cleared on modal reopen');
  });
});

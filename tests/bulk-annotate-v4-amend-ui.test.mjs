import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

// ═══════════════════════════════════════════════════════════════════════════
// Interactive DOM, IndexedDB, Supabase & Browser Global Harness for v4 Amend UI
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

const remoteAmendments = new Map();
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
            if (table === 'codal_amendments') {
              if (desc.op === 'select') {
                const pdfEq = desc.eqs.find(([k]) => k === 'pdf_file_id')?.[1];
                const rows = Array.from(remoteAmendments.values()).filter(r => !pdfEq || r.pdf_file_id === pdfEq);
                return Promise.resolve({ data: structuredClone(rows), error: null }).then(onFulfilled);
              }
              if (desc.op === 'upsert' && desc.payload) {
                const list = Array.isArray(desc.payload) ? desc.payload : [desc.payload];
                for (const row of list) {
                  if (row?.id) remoteAmendments.set(row.id, structuredClone(row));
                }
                return Promise.resolve({ data: desc.payload, error: null }).then(onFulfilled);
              }
              if (desc.op === 'delete') {
                const idEq = desc.eqs.find(([k]) => k === 'id')?.[1];
                if (idEq) remoteAmendments.delete(idEq);
                return Promise.resolve({ data: [], error: null }).then(onFulfilled);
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
const { parseNoteSourceMeta } = await import('../src/codal-ref-engine.js');
const { getFolderSyncStatus, getUndoHistory } = await import('../src/bulk-annotate-store.js');
const {
  getCachedAmendmentsForPdfSync,
  _resetCodalAmendmentsForTest,
} = await import('../src/codal-amendments.js');
const {
  openBulkAnnotateModal,
  openBulkAnnotateForFolder,
  _resetBulkAnnotateStateForTest,
} = await import('../src/bulk-annotate.js');

// ═══════════════════════════════════════════════════════════════════════════
// V4 AMENDED CODAL OVERLAY & FAST CLEAR+PASTE INTEGRATION TESTS
// ═══════════════════════════════════════════════════════════════════════════

describe('Bulk Annotate v4 Amended Codal Overlay & Fast Clear+Paste UI', () => {
  const crimPdf = { id: 'pdf_crimpro', name: 'Rules of Criminal Procedure (2000).pdf', drive_file_id: 'drv_crimpro' };
  const civilPdf = { id: 'pdf_civil', name: 'Civil Code.pdf', drive_file_id: 'drv_civil' };

  // Old 2000 Rules of Criminal Procedure PDF:
  // Page 1 has Rule 110 Section 6 (distractor!) and Section 1
  // Page 2 has Rule 112 Section 6 (old topic) and Section 7 (old text using "prosecutor")
  const crimPages = [
    makeMockPdfPage(1, [
      'RULE 110 - PROSECUTION OF OFFENSES',
      'Section 6. Sufficiency of complaint or information. - A complaint or information is sufficient if it states the name of the accused and the designation of the offense.',
    ]),
    makeMockPdfPage(2, [
      'RULE 112 - PRELIMINARY INVESTIGATION',
      'Section 1. Preliminary investigation defined; when required. - Preliminary investigation is an inquiry or proceeding to determine whether there is sufficient ground to engender a well-founded belief that a crime has been committed.',
      'Section 6. When warrant of arrest may issue. - Within ten (10) days from the filing of the complaint or information, the judge shall personally evaluate the resolution of the prosecutor.',
      'Section 7. When accused lawfully arrested without warrant. - When a person is lawfully arrested without a warrant involving an offense which requires a preliminary investigation, the complaint or information may be filed by a prosecutor without need of such investigation provided an inquest has been conducted in accordance with existing rules.',
    ]),
  ];

  const civilPages = [
    makeMockPdfPage(1, [
      'Art. 2199. Except as provided by law or by stipulation, one is entitled to an adequate compensation only for such pecuniary loss suffered by him as he has duly proved.',
    ]),
  ];

  beforeEach(async () => {
    resetModalDom();
    _resetBulkAnnotateStateForTest();
    _resetCodalAmendmentsForTest();
    localStorage.clear();
    for (const st of mockIDB.stores.values()) st.data.clear();
    remoteAmendments.clear();
    remoteFolderNotes.clear();
    clipboardState.readImpl = null;
    clipboardState.readTextImpl = null;
    clipboardState.writes.length = 0;

    S.subjects = [{ id: 'subj_rem', name: 'Remedial Law' }];
    S.pdfs = [crimPdf, civilPdf];
    S.folders = [];
    S.curPDF = null;
    S.pdfDoc = null;
    S.annotations = [];
    S.annCounts = { pdf_crimpro: 0, pdf_civil: 0 };
    S.pages = {};
    S.selAnn = null;
    S.mode = 'pan';
    S.activeColor = '#c9a84c';
    S.colorCats = [
      { id: 'c1', name: 'Gold', hex_color: '#c9a84c' },
      { id: 'c2', name: 'Amber', hex_color: '#e07a5f' },
    ];
    S.bulkPickCallback = null;

    await setSubjectDefaultRefPdf('subj_rem', crimPdf);
  });

  it('fast _clearAndPaste shows immediate progress, prefers text/plain Markdown without touching text/html, paints input before analysis, and races slow clip.read() at 1200ms', async () => {
    const doc = makeMockPdfDoc(civilPages);
    await openBulkAnnotateModal({ targetPdf: civilPdf, targetPdfDoc: doc, targetAnnotations: [], autoAnalyze: false });

    // 1. When text/plain already looks like Markdown, never invoke slow getType('text/html')
    let htmlBlobReadCalled = false;
    let progressObservedAtRead = '';
    const mdPlain = `### Art. 2199\n> Adequate compensation only for proved pecuniary loss.\nDirect Markdown commentary.`;

    clipboardState.readImpl = async () => {
      progressObservedAtRead = document.getElementById('ba-progress').textContent;
      return [{
        types: ['text/html', 'text/plain'],
        async getType(mime) {
          if (mime === 'text/html') {
            htmlBlobReadCalled = true;
            return { async text() { return '<h1>Giant Slow HTML</h1>'; } };
          }
          if (mime === 'text/plain') {
            return { async text() { return mdPlain; } };
          }
          throw new Error('Unexpected mime');
        },
      }];
    };

    await document.getElementById('ba-btn-clear-paste').dispatchEvent({ type: 'click' });
    assert.equal(progressObservedAtRead, 'Reading clipboard…', 'sets immediate progress before reading clipboard');
    assert.equal(htmlBlobReadCalled, false, 'skips slow HTML DOM conversion when text/plain is already Markdown');
    assert.equal(document.getElementById('ba-input').value, mdPlain);
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (1)');

    // 2. When clip.read() stalls forever, 1200ms Promise.race times out cleanly and falls back to clip.readText()
    clipboardState.readImpl = () => new Promise(() => {}); // never resolves
    clipboardState.readTextImpl = async () => '### Art. 2199\nFallback readText after timeout.';

    const t0 = Date.now();
    await document.getElementById('ba-btn-clear-paste').dispatchEvent({ type: 'click' });
    const elapsed = Date.now() - t0;

    assert.ok(elapsed >= 1100 && elapsed < 2500, `timed out near 1200ms (actual: ${elapsed}ms)`);
    assert.ok(document.getElementById('ba-input').value.includes('Fallback readText after timeout'));
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (1)');
  });

  it('renders subtle Amended Overlay button when all match, prominent CTA when phrases miss, and supports toggle + live rematch + toggle off restore', async () => {
    const crimDoc = makeMockPdfDoc(crimPages);

    // Part A: All matched -> subtle "Amended Overlay" button, NO amber .ba-amend-cta
    const allMatchedMd = `## Rule 112 — Preliminary Investigation
### Section 1. Preliminary investigation defined
> Preliminary investigation is an inquiry or proceeding to determine whether there is sufficient ground to engender a well-founded belief that a crime has been committed.
Overview note on Section 1.
#### Phrases
1. "inquiry or proceeding to determine whether there is sufficient ground"
Phrase note.`;

    await openBulkAnnotateModal({
      targetPdf: crimPdf,
      targetPdfDoc: crimDoc,
      targetAnnotations: [],
      prefillMarkdown: allMatchedMd,
      autoAnalyze: true,
    });

    let html = document.getElementById('ba-preview-list').innerHTML;
    assert.ok(html.includes('data-ba-act="toggle-amend-overlay"'), 'renders toggle-amend-overlay button');
    assert.ok(!html.includes('class="ba-amend-cta"'), 'does not show prominent amber CTA when all matched');
    assert.ok(html.includes('>Amended Overlay</button>'), 'shows subtle Amended Overlay button');

    // Part B: Unmatched phrase + codalQuote -> prominent .ba-amend-cta
    const amendedMd = `## Rule 112 — Preliminary Investigation
### Section 6 (formerly Section 7). When Accused Lawfully Arrested Without Warrant
> When a person is lawfully arrested without a warrant involving an offense which requires a preliminary investigation as defined in Section 1 hereof, the complaint or information may be filed by a prosecution office without need of a preliminary investigation provided an inquest has been conducted in accordance with existing rules.
#### Overview
Updated 2024 DOJ-NPS wording replacing "prosecutor" with "prosecution office".
#### Phrases
1. "filed by a prosecution office without need of a preliminary investigation"
Explains the 2024 A.M. No. 24-02-09-SC terminology shift.`;

    await openBulkAnnotateModal({
      targetPdf: crimPdf,
      targetPdfDoc: crimDoc,
      targetAnnotations: [],
      prefillMarkdown: amendedMd,
      autoAnalyze: true,
    });

    html = document.getElementById('ba-preview-list').innerHTML;
    assert.ok(html.includes('class="ba-amend-cta"'), 'renders prominent amber CTA when >=1 phrase misses');
    assert.ok(html.includes('Use Updated Codal Overlay'), 'CTA text matches contract');
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (1)', 'only header matched on old PDF initially');

    // Click "Use Updated Codal Overlay" -> opens inline box, pre-fills codalQuote, matches phrase on overlay!
    const toggleBtn = makeSyntheticTarget({ dataset: { baAct: 'toggle-amend-overlay', baSecKey: 'sec-0' } });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: toggleBtn });

    html = document.getElementById('ba-preview-list').innerHTML;
    assert.ok(html.includes('class="ba-amend-textarea"'), 'renders editable amended text textarea');
    assert.ok(html.includes('class="ba-amend-source-inp"'), 'renders amendment source input');
    assert.ok(html.includes('data-ba-act="rematch-amend-overlay"'), 'renders Re-Match Overlay button');
    assert.ok(html.includes('On Amended Overlay'), 'renders On Amended Overlay badge on matched items');
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (2)', 'header + phrase now eligible and checked');

    // Edit overlay text to break phrase match, click Re-Match Overlay -> phrase becomes Not Found in Overlay
    const taTarget = makeSyntheticTarget({
      tag: 'TEXTAREA',
      cls: 'ba-amend-textarea',
      dataset: { baSecKey: 'sec-0' },
      value: 'Completely unrelated placeholder text without the phrase.',
    });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'input', target: taTarget });
    const rematchBtn = makeSyntheticTarget({ dataset: { baAct: 'rematch-amend-overlay', baSecKey: 'sec-0' } });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: rematchBtn });
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (1)', 'unmatched overlay phrase unchecked');

    // Restore valid amended text + set amendment source, Re-Match -> 2 selected again
    const taRestore = makeSyntheticTarget({
      tag: 'TEXTAREA',
      cls: 'ba-amend-textarea',
      dataset: { baSecKey: 'sec-0' },
      value: 'When a person is lawfully arrested without a warrant, the complaint or information may be filed by a prosecution office without need of a preliminary investigation provided an inquest has been conducted.',
    });
    const srcInput = makeSyntheticTarget({
      tag: 'INPUT',
      cls: 'ba-amend-source-inp',
      dataset: { baSecKey: 'sec-0' },
      value: 'A.M. No. 24-02-09-SC',
    });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'input', target: taRestore });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'input', target: srcInput });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: rematchBtn });
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (2)', 'phrase re-matched on edited overlay');

    // Toggle overlay OFF -> restores raw PDF match state (1 selected: header only)
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: toggleBtn });
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (1)', 'toggling off restores raw PDF selection count');
    assert.ok(!document.getElementById('ba-preview-list').innerHTML.includes('On Amended Overlay'));
  });

  it('completes Rule 112 Sec. 6 (formerly Sec. 7) end-to-end insert with non-open PDF safety, auto-reuses saved amendment on re-analysis, and supports Undo/rollback', async () => {
    const crimDoc = makeMockPdfDoc(crimPages);
    const crimAnns = [];

    // Keep a DIFFERENT PDF open in viewer to assert non-open PDF invariants
    const openCivilAnn = { id: 'open_civil_ann', pdf_file_id: 'pdf_civil', page: 1, rects: [], notes: [] };
    S.curPDF = civilPdf;
    S.pdfDoc = makeMockPdfDoc(civilPages);
    S.annotations = [openCivilAnn];

    const fold = {
      id: 'fold_inquest',
      subject_id: 'subj_rem',
      parent_folder_id: null,
      name: 'Inquest & Warrantless Arrest',
      notes: `<h2>Rule 112 — Preliminary Investigation</h2>
<h3>Section 1. Preliminary Investigation</h3>
<p>Standard section that matches old PDF directly.</p>
<h3>Section 6 (formerly Section 7). When Accused Lawfully Arrested Without Warrant</h3>
<blockquote>When a person is lawfully arrested without a warrant involving an offense which requires a preliminary investigation as defined in Section 1 hereof, the complaint or information may be filed by a prosecution office without need of a preliminary investigation provided an inquest has been conducted.</blockquote>
<h4>Overview</h4>
<p>Replaces "prosecutor" with "prosecution office" under 2024 Rules.</p>
<h4>Phrases</h4>
<ol>
  <li>"filed by a prosecution office without need of a preliminary investigation"<br>Key 2024 DOJ-NPS amendment.</li>
</ol>`,
    };
    S.folders = [fold];

    await openBulkAnnotateForFolder(fold, {
      targetPdf: crimPdf,
      targetPdfDoc: crimDoc,
      targetAnnotations: crimAnns,
    });

    // Sec. 1 matched normally (1), Sec. 6 header matched Sec. 7 on Page 2 (1), Sec. 6 phrase missed -> Insert Selected (2)
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (2)');

    // Enable Amended Overlay on Sec. 6 (sec-1) & set amendment source
    const toggleBtn = makeSyntheticTarget({ dataset: { baAct: 'toggle-amend-overlay', baSecKey: 'sec-1' } });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: toggleBtn });
    const srcInp = makeSyntheticTarget({
      tag: 'INPUT',
      cls: 'ba-amend-source-inp',
      dataset: { baSecKey: 'sec-1' },
      value: 'A.M. No. 24-02-09-SC',
    });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'input', target: srcInp });

    // Now Sec. 1 header + Sec. 6 header + Sec. 6 phrase = 3 selected
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (3)');

    // Select custom color dot (#e07a5f) via #ba-colors child dot button
    const colorDot = document.getElementById('ba-colors').children[1];
    assert.ok(colorDot, 'second color dot rendered');
    await colorDot.dispatchEvent({ type: 'click' });

    // Click Insert Selected!
    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });

    // 1. Normal section (Sec. 1) went to crimAnns (non-open PDF) without touching open S.annotations!
    assert.equal(crimAnns.length, 1, 'only normal Sec. 1 created a PDF highlight on crimAnns');
    assert.ok(crimAnns[0].highlighted_text.includes('Section 1'));
    assert.deepEqual(S.annotations, [openCivilAnn], 'S.annotations untouched for non-open target PDF');

    // 2. Overlay section (Rule 112 Sec. 6) saved to codal_amendments anchored to Page 2 (from old Sec. 7!)
    const savedList = getCachedAmendmentsForPdfSync('pdf_crimpro');
    assert.equal(savedList.length, 1, 'saved 1 amended provision record');
    const saved = savedList[0];
    assert.equal(saved.provision_key, 'rule:112|section:6');
    assert.ok(saved.alt_keys.includes('rule:112|section:7'), 'includes formerly Sec. 7 alt_key');
    assert.equal(saved.rule_context, 'Rule 112');
    assert.equal(saved.amendment_source, 'A.M. No. 24-02-09-SC');
    assert.equal(saved.page, 2, 'anchored to Page 2 where old Section 7 was matched');
    assert.ok(saved.anchor_rects.length > 0 && saved.anchor_rects[0].n === 1, 'anchor_rects normalized with n: 1');

    // Overview note wrapped with topicTag & folderId
    assert.equal(saved.overview_notes.length, 1);
    const ovMeta = parseNoteSourceMeta(saved.overview_notes[0].note_html);
    assert.equal(ovMeta.topic, 'Inquest & Warrantless Arrest');
    assert.equal(ovMeta.folderId, 'fold_inquest');

    // Phrase saved with exact offsets, color, topic tag, and wrapped note
    assert.equal(saved.phrases.length, 1);
    assert.equal(saved.phrases[0].quote, 'filed by a prosecution office without need of a preliminary investigation');
    assert.ok(saved.phrases[0].startOffset > 0 && saved.phrases[0].endOffset > saved.phrases[0].startOffset);
    assert.equal(saved.phrases[0].hex_color, '#e07a5f');
    assert.ok(saved.phrases[0].tags.includes('Inquest & Warrantless Arrest'));
    assert.equal(saved.phrases[0].notes.length, 1);
    assert.equal(parseNoteSourceMeta(saved.phrases[0].notes[0].note_html).topic, 'Inquest & Warrantless Arrest');

    // Folder marked synced + Undo History recorded
    assert.equal(getFolderSyncStatus('fold_inquest', fold.notes).state, 'synced');
    assert.equal(getUndoHistory().length, 1);

    // 3. Auto-Reuse on Re-Analysis after full modal reset (new note on Rule 112 Sec. 6 without repeating codalQuote!)
    _resetBulkAnnotateStateForTest();
    resetModalDom();

    const followUpMd = `## Rule 112 — Preliminary Investigation
### Section 6 (formerly Section 7). When Accused Lawfully Arrested Without Warrant
#### Phrases
1. "provided an inquest has been conducted"
Follow-up bar doctrine note on inquest requirement.`;

    await openBulkAnnotateModal({
      targetPdf: crimPdf,
      targetPdfDoc: crimDoc,
      targetAnnotations: crimAnns,
      prefillMarkdown: followUpMd,
      autoAnalyze: true,
    });

    const reuseHtml = document.getElementById('ba-preview-list').innerHTML;
    assert.ok(reuseHtml.includes('Matched on Saved Amended Overlay'), 'auto-reuses saved amendment on re-analysis');
    assert.ok(reuseHtml.includes('On Amended Overlay'), 'matches follow-up phrase against saved amended text');
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (2)');

    // Insert follow-up phrase -> merges into existing amendment without duplicating existing phrase, then Undo restores previousRecord!
    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });
    const afterUpdate = getCachedAmendmentsForPdfSync('pdf_crimpro');
    assert.equal(afterUpdate.length, 1);
    assert.equal(afterUpdate[0].phrases.length, 2, 'merged follow-up phrase alongside initial phrase');

    // Undo Run #2 -> reverts ONLY the follow-up update, restoring initial 1-phrase amendment!
    await document.getElementById('ba-btn-undo').dispatchEvent({ type: 'click' });
    const afterUndo2 = getCachedAmendmentsForPdfSync('pdf_crimpro');
    assert.equal(afterUndo2.length, 1, 'amendment still exists after undoing update');
    assert.equal(afterUndo2[0].phrases.length, 1, 'restored exact previous 1-phrase snapshot');
    assert.equal(afterUndo2[0].phrases[0].quote, 'filed by a prosecution office without need of a preliminary investigation');

    // Undo Run #1 via Undo History panel -> deletes the initial amendment AND removes normal Sec. 1 highlight!
    assert.equal(getUndoHistory().length, 1);
    const run1Id = getUndoHistory()[0].runId;
    await document.getElementById('ba-btn-undo-history').dispatchEvent({ type: 'click' });
    const undoRun1Btn = makeSyntheticTarget({ dataset: { baHistoryUndo: run1Id } });
    await document.getElementById('ba-undo-history-panel').dispatchEvent({ type: 'click', target: undoRun1Btn });

    assert.equal(getCachedAmendmentsForPdfSync('pdf_crimpro').length, 0, 'newly created amendment deleted on Undo');
    assert.equal(JSON.parse(localStorage.getItem('local_anns_pdf_crimpro') || '[]').length, 0, 'normal PDF highlight also undone');
    assert.equal(getUndoHistory().length, 0);
  });

  it('supports single-item Undo in Run Results for an amended overlay without reverting sibling normal highlights', async () => {
    const crimDoc = makeMockPdfDoc(crimPages);
    const crimAnns = [];

    const mixedMd = `## Rule 112 — Preliminary Investigation
### Section 1. Preliminary Investigation
> Preliminary investigation is an inquiry or proceeding to determine whether there is sufficient ground to engender a well-founded belief that a crime has been committed.
Normal section note.

### Section 6 (formerly Section 7). When Accused Lawfully Arrested Without Warrant
> When a person is lawfully arrested without a warrant, the complaint or information may be filed by a prosecution office without need of a preliminary investigation.
#### Phrases
1. "filed by a prosecution office without need of a preliminary investigation"
Amended phrase note.`;

    await openBulkAnnotateModal({
      targetPdf: crimPdf,
      targetPdfDoc: crimDoc,
      targetAnnotations: crimAnns,
      prefillMarkdown: mixedMd,
      autoAnalyze: true,
    });

    const toggleBtn = makeSyntheticTarget({ dataset: { baAct: 'toggle-amend-overlay', baSecKey: 'sec-1' } });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: toggleBtn });
    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });

    assert.equal(crimAnns.length, 1);
    assert.equal(getCachedAmendmentsForPdfSync('pdf_crimpro').length, 1);

    const runResultsHtml = document.getElementById('ba-run-results').innerHTML;
    assert.ok(runResultsHtml.includes('Amended Overlay'), 'Run Results lists the Amended Overlay row');

    // Undo only the Amended Overlay item (index 1, after Sec. 1 highlight at index 0)
    const undoAmendBtn = makeSyntheticTarget({ dataset: { baRun: 'undo-item', runIdx: '1' } });
    await document.getElementById('ba-run-results').dispatchEvent({ type: 'click', target: undoAmendBtn });

    assert.equal(getCachedAmendmentsForPdfSync('pdf_crimpro').length, 0, 'single-item undo deleted amendment');
    assert.equal(crimAnns.length, 1, 'sibling normal highlight preserved');
    assert.equal(getUndoHistory().length, 1, 'remaining normal highlight kept in undo history');
  });

  it('converts paragraphHits on Amended Overlay and persists selected paragraphs via upsertCodalAmendment', async () => {
    const crimDoc = makeMockPdfDoc(crimPages);
    const parMd = `## Rule 112 — Preliminary Investigation
### Section 6 (formerly Section 7). When Accused Lawfully Arrested Without Warrant
> (1) First new inquest paragraph requiring electronic docketing.
> (2) Second new inquest paragraph requiring five-day resolution.

#### Par. (1)
Note on electronic docketing requirement.

#### Par. (2)
Note on five-day resolution deadline.`;

    await openBulkAnnotateModal({
      targetPdf: crimPdf,
      targetPdfDoc: crimDoc,
      targetAnnotations: [],
      prefillMarkdown: parMd,
      autoAnalyze: true,
    });

    const toggleBtn = makeSyntheticTarget({ dataset: { baAct: 'toggle-amend-overlay', baSecKey: 'sec-0' } });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: toggleBtn });

    const html = document.getElementById('ba-preview-list').innerHTML;
    assert.ok(html.includes('On Amended Overlay'), 'paragraphs receive On Amended Overlay badge');
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (2)', '2 paragraphs selected when empty header is omitted');

    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });
    const saved = getCachedAmendmentsForPdfSync('pdf_crimpro');
    assert.equal(saved.length, 1);
    assert.equal(saved[0].page, 1, 'falls back to page 1 when section omits empty header');
    assert.equal(saved[0].phrases.length, 2, 'both matched overlay paragraphs persisted as phrases');
    assert.ok(saved[0].phrases.some(p => p.quote.includes('electronic docketing')));
    assert.ok(saved[0].phrases.some(p => p.quote.includes('five-day resolution')));
  });

  it('preserves amended overlay in Undo History when single-item undoing a sibling normal highlight and blocks empty amended overlay inserts', async () => {
    const crimDoc = makeMockPdfDoc(crimPages);
    const crimAnns = [];

    const mixedMd = `## Rule 112 — Preliminary Investigation
### Section 1. Preliminary Investigation
> Preliminary investigation is an inquiry or proceeding to determine whether there is sufficient ground to engender a well-founded belief that a crime has been committed.
Normal section note.

### Section 6 (formerly Section 7). When Accused Lawfully Arrested Without Warrant
> When a person is lawfully arrested without a warrant, the complaint or information may be filed by a prosecution office without need of a preliminary investigation.
#### Phrases
1. "filed by a prosecution office without need of a preliminary investigation"
Amended phrase note.`;

    await openBulkAnnotateModal({
      targetPdf: crimPdf,
      targetPdfDoc: crimDoc,
      targetAnnotations: crimAnns,
      prefillMarkdown: mixedMd,
      autoAnalyze: true,
    });

    const toggleBtn = makeSyntheticTarget({ dataset: { baAct: 'toggle-amend-overlay', baSecKey: 'sec-1' } });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: toggleBtn });

    // Verify empty amended overlay text cannot be inserted even when header matched on raw PDF
    const emptyTa = makeSyntheticTarget({
      tag: 'TEXTAREA',
      cls: 'ba-amend-textarea',
      dataset: { baSecKey: 'sec-1' },
      value: '   ',
    });
    const rematchBtn = makeSyntheticTarget({ dataset: { baAct: 'rematch-amend-overlay', baSecKey: 'sec-1' } });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'input', target: emptyTa });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: rematchBtn });
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (1)', 'only normal Sec. 1 selected when overlay text is empty');

    // Restore valid amended text so both Sec. 1 and Sec. 6 insert together
    const validTa = makeSyntheticTarget({
      tag: 'TEXTAREA',
      cls: 'ba-amend-textarea',
      dataset: { baSecKey: 'sec-1' },
      value: 'When a person is lawfully arrested without a warrant, the complaint or information may be filed by a prosecution office without need of a preliminary investigation.',
    });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'input', target: validTa });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: rematchBtn });
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (3)');

    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });
    assert.equal(crimAnns.length, 1);
    assert.equal(getCachedAmendmentsForPdfSync('pdf_crimpro').length, 1);
    assert.equal(getUndoHistory().length, 1);

    // Single-item Undo on the NORMAL highlight (index 0) must keep the amended overlay in Undo History!
    const undoNormalBtn = makeSyntheticTarget({ dataset: { baRun: 'undo-item', runIdx: '0' } });
    await document.getElementById('ba-run-results').dispatchEvent({ type: 'click', target: undoNormalBtn });

    assert.equal(crimAnns.length, 0, 'normal highlight removed');
    assert.equal(getCachedAmendmentsForPdfSync('pdf_crimpro').length, 1, 'amended overlay still present');
    const histAfterNormalUndo = getUndoHistory();
    assert.equal(histAfterNormalUndo.length, 1, 'amended overlay batch preserved in Undo History');
    assert.equal(histAfterNormalUndo[0].batches.length, 1);
    assert.equal(histAfterNormalUndo[0].batches[0].batchResult.amendmentChanges.length, 1);

    // Roll back the preserved amended overlay via Undo History panel!
    const runId = histAfterNormalUndo[0].runId;
    await document.getElementById('ba-btn-undo-history').dispatchEvent({ type: 'click' });
    const undoRunBtn = makeSyntheticTarget({ dataset: { baHistoryUndo: runId } });
    await document.getElementById('ba-undo-history-panel').dispatchEvent({ type: 'click', target: undoRunBtn });

    assert.equal(getCachedAmendmentsForPdfSync('pdf_crimpro').length, 0, 'amended overlay rolled back via Undo History');
    assert.equal(getUndoHistory().length, 0);
  });
});

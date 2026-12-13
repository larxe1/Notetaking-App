import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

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

function createMockElement(id = '') {
  const classes = new Set();
  const listeners = new Map();
  const attrs = new Map();
  const styleProps = new Map();
  let _innerHTML = '';

  const el = {
    id,
    tagName: 'DIV',
    get innerHTML() { return _innerHTML; },
    set innerHTML(v) { _innerHTML = String(v ?? ''); },
    outerHTML: `<div id="${id}"></div>`,
    textContent: '',
    value: '',
    disabled: false,
    hidden: false,
    title: '',
    scrollTop: 0,
    scrollHeight: 800,
    clientHeight: 600,
    offsetTop: 0,
    offsetHeight: 0,
    offsetWidth: 220,
    dataset: {},
    children: [],
    childNodes: [],
    firstChild: null,
    parentNode: null,
    parentElement: null,
    nextSibling: null,
    style: {
      display: '',
      left: '',
      top: '',
      setProperty(k, v) { styleProps.set(k, String(v)); },
      getPropertyValue(k) { return styleProps.get(k) || ''; },
      removeProperty(k) { styleProps.delete(k); },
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
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, capture: !!(opts === true || opts?.capture) });
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.findIndex(item => item.fn === fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    async dispatchEvent(ev) {
      const eventObj = {
        type: ev?.type || 'click',
        preventDefault() {},
        stopPropagation() {},
        ...ev,
      };
      const list = [...(listeners.get(eventObj.type) || [])];
      for (const item of list) await item.fn(eventObj);
      return true;
    },
    scrollTo(arg) {
      if (arg && typeof arg === 'object' && typeof arg.top === 'number') el.scrollTop = arg.top;
    },
    focus() { mockDocument.activeElement = el; },
    blur() { if (mockDocument.activeElement === el) mockDocument.activeElement = null; },
    remove() {},
    appendChild(child) {
      if (el.children.length) el.children[el.children.length - 1].nextSibling = child;
      el.children.push(child);
      child.parentElement = el;
      child.parentNode = el;
      if (child.id) domElements.set(child.id, child);
      return child;
    },
    prepend(child) {
      el.children.unshift(child);
      child.parentElement = el;
      child.parentNode = el;
      if (child.id) domElements.set(child.id, child);
      return child;
    },
    insertBefore(node, ref) {
      const idx = ref ? el.children.indexOf(ref) : -1;
      if (idx >= 0) el.children.splice(idx, 0, node);
      else el.children.push(node);
      for (let i = 0; i < el.children.length; i++) {
        el.children[i].nextSibling = el.children[i + 1] || null;
      }
      node.parentElement = el;
      node.parentNode = el;
      if (node.id) domElements.set(node.id, node);
      return node;
    },
    removeChild(child) { return child; },
    replaceWith() {},
    scrollIntoView() {},
    getBoundingClientRect() { return { left: 0, top: 0, right: 100, bottom: 20, width: 100, height: 20 }; },
    querySelector(sel) { return el._queryMap?.get(sel) || null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    contains(other) { return other === el || el.children.includes(other); },
    _listeners: listeners,
    _styleProps: styleProps,
    _queryMap: new Map(),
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
  getElementById(id) { return domElements.has(id) ? domElements.get(id) : null; },
  createElement(tag) {
    const el = createMockElement('');
    el.tagName = String(tag || 'DIV').toUpperCase();
    return el;
  },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener(type, fn, opts) {
    if (!docListeners.has(type)) docListeners.set(type, []);
    docListeners.get(type).push({ fn, capture: !!(opts === true || opts?.capture) });
  },
  removeEventListener(type, fn) {
    const list = docListeners.get(type);
    if (!list) return;
    const idx = list.findIndex(item => item.fn === fn);
    if (idx >= 0) list.splice(idx, 1);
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
    const idx = list.findIndex(item => item.fn === fn || item === fn);
    if (idx >= 0) list.splice(idx, 1);
  },
  async dispatchEvent() { return true; },
  getSelection() {
    return { isCollapsed: true, toString: () => '', removeAllRanges() {}, addRange() {} };
  },
};
globalThis.window = mockWindow;
globalThis.location = mockWindow.location;

Object.defineProperty(globalThis, 'navigator', {
  value: { onLine: true, userAgent: 'node-test' },
  writable: true,
  configurable: true,
});
Object.defineProperty(globalThis, 'crypto', {
  value: webcrypto,
  writable: true,
  configurable: true,
});

globalThis.BroadcastChannel = class MockBroadcastChannel {
  constructor(name) { this.name = name; }
  postMessage() {}
  close() {}
};
globalThis.fetch = async () => ({ ok: true, status: 204, async json() { return {}; } });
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

const origSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, delay = 0, ...args) => {
  const h = origSetTimeout(fn, delay, ...args);
  h?.unref?.();
  return h;
};
const origSetInterval = globalThis.setInterval;
globalThis.setInterval = (fn, delay = 0, ...args) => {
  const h = origSetInterval(fn, delay, ...args);
  h?.unref?.();
  return h;
};

function createSupabaseClientMock() {
  return {
    from() {
      const builder = {
        select() { return builder; },
        upsert() { return builder; },
        update() { return builder; },
        insert() { return builder; },
        delete() { return builder; },
        eq() { return builder; },
        neq() { return builder; },
        in() { return builder; },
        order() { return builder; },
        range() { return builder; },
        limit() { return builder; },
        maybeSingle() { return builder; },
        single() { return builder; },
        then(onFulfilled, onRejected) {
          return Promise.resolve({ data: [], error: null }).then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
    async rpc() { return { data: null, error: null }; },
    channel() {
      const ch = { on() { return ch; }, subscribe() { return ch; } };
      return ch;
    },
  };
}
globalThis.supabase = { createClient: () => createSupabaseClientMock() };
mockWindow.supabase = globalThis.supabase;

// Seed static DOM elements needed by viewer, library, and tags modules
function seedBaseDom() {
  domElements.clear();
  [
    'viewer-wrap', 'content-area', 'folder-doc-viewer', 'folder-doc-toolbar',
    'folder-doc-editor', 'folder-doc-title', 'folder-doc-save-lbl',
    'folder-doc-ref-pill', 'folder-doc-auto-annotate-btn',
    'folder-doc-zoom-ctrl', 'btn-folder-zout', 'folder-zoom-lbl', 'btn-folder-zin',
    'casebar-info', 'casebar-title', 'casebar-meta', 'toast',
    'lib-ctx-menu', 'lib-ctx-open', 'lib-ctx-reference', 'lib-ctx-set-page',
    'lib-ctx-link', 'lib-ctx-offline', 'lib-ctx-download', 'lib-ctx-syllabus',
    'lib-ctx-export-pdf', 'lib-ctx-export-tables-pdf', 'lib-ctx-open-print-studio',
    'lib-ctx-force-sync', 'lib-ctx-gdrive', 'subj-ctx-menu', 'tags-panel',
  ].forEach(id => getOrCreateEl(id));
}

seedBaseDom();

const { S } = await import('../src/state.js');
const libraryMod = await import('../src/library.js');
const viewerMod = await import('../src/viewer.js');
const tagsMod = await import('../src/tags.js');

describe('Task R2-3: Triggers, Modal DOM, CSS & Wiring', () => {
  beforeEach(() => {
    mockLocalStorage.clear();
    seedBaseDom();
    S.curPDF = null;
    S.folders = [];
    S.subjects = [];
    S.pdfs = [];
    S.annotations = [];
    S.selectedIds = new Set();
    S.activeFolderId = null;
    S.codalDefaultPdfs = { updatedAt: 0, subjects: {}, folders: {} };
  });

  it('index.html adds #folder-doc-auto-annotate-btn beside #folder-doc-ref-pill and upgrades #mo-bulk-annotate while keeping all existing IDs', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

    const refPillIdx = html.indexOf('id="folder-doc-ref-pill"');
    const autoBtnIdx = html.indexOf('id="folder-doc-auto-annotate-btn"');
    const zoomCtrlIdx = html.indexOf('id="folder-doc-zoom-ctrl"');
    assert.ok(refPillIdx > 0 && autoBtnIdx > refPillIdx && zoomCtrlIdx > autoBtnIdx,
      '#folder-doc-auto-annotate-btn must appear right beside #folder-doc-ref-pill inside #folder-doc-viewer header');
    assert.match(html, /id="folder-doc-auto-annotate-btn"[^>]*>Auto-Annotate<\/button>/);

    // Preserve all existing #mo-bulk-annotate IDs
    const existingIds = [
      'mo-bulk-annotate', 'ba-modal-title', 'ba-modal-sub',
      'ba-input', 'ba-colors', 'ba-scope', 'ba-custom-range',
      'ba-page-from', 'ba-page-to', 'ba-combine-notes',
      'ba-apply-tag-wrap', 'ba-apply-tag', 'ba-apply-tag-name',
      'ba-btn-analyze', 'ba-btn-clear', 'ba-btn-undo',
      'ba-progress', 'ba-summary', 'ba-preview-list', 'ba-btn-insert',
    ];
    for (const id of existingIds) {
      assert.ok(html.includes(`id="${id}"`), `Missing existing ID #${id} in index.html`);
    }

    // Verify all new Release 2 IDs inside #mo-bulk-annotate
    const newIds = [
      'ba-tab-annotate', 'ba-tab-duplicates',
      'ba-annotate-view', 'ba-duplicates-view',
      'ba-target-pdf-bar', 'ba-target-pdf-select', 'ba-source-folder-badge',
      'ba-tag-input', 'ba-fallback-picker', 'ba-run-results',
      'ba-dup-scan-btn', 'ba-dup-summary', 'ba-dup-list',
    ];
    const modalStart = html.indexOf('id="mo-bulk-annotate"');
    const modalEnd = html.indexOf('id="mo-diagram-lightbox"');
    const modalHtml = html.slice(modalStart, modalEnd);
    for (const id of newIds) {
      assert.ok(modalHtml.includes(`id="${id}"`), `Missing new R2 ID #${id} inside #mo-bulk-annotate`);
    }

    // #ba-tag-input sits inside #ba-apply-tag-wrap alongside #ba-apply-tag
    const tagWrapStart = modalHtml.indexOf('id="ba-apply-tag-wrap"');
    const actionBarStart = modalHtml.indexOf('class="ba-action-bar"');
    const tagWrapHtml = modalHtml.slice(tagWrapStart, actionBarStart);
    assert.ok(tagWrapHtml.includes('id="ba-apply-tag"'), '#ba-apply-tag must be inside #ba-apply-tag-wrap');
    assert.ok(tagWrapHtml.includes('id="ba-tag-input"'), '#ba-tag-input must be inside #ba-apply-tag-wrap');

    // #ba-duplicates-view, #ba-fallback-picker, #ba-run-results, #ba-source-folder-badge start hidden
    assert.match(modalHtml, /id="ba-duplicates-view"[^>]*\bhidden\b/);
    assert.match(modalHtml, /id="ba-fallback-picker"[^>]*\bhidden\b/);
    assert.match(modalHtml, /id="ba-run-results"[^>]*\bhidden\b/);
    assert.match(modalHtml, /id="ba-source-folder-badge"[^>]*\bhidden\b/);
  });

  it('src/style.css defines Day Folio and Night Casebook styles for all Release 2 UI tokens', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src', 'style.css'), 'utf8');
    const requiredSelectors = [
      '#folder-doc-auto-annotate-btn',
      '#ba-tab-annotate',
      '#ba-tab-duplicates',
      '#ba-target-pdf-bar',
      '#ba-tag-input',
      '#ba-fallback-picker',
      '.ba-diag-reason',
      '.ba-compare-grid',
      '.ba-run-results',
      '.ba-dup-card',
      '#tp-btn-find-dups',
    ];
    for (const sel of requiredSelectors) {
      assert.ok(css.includes(sel), `Missing CSS rule for ${sel}`);
    }
    // Night Casebook skin overrides exist
    assert.match(css, /\[data-skin="casebook"\]\s+#folder-doc-auto-annotate-btn/);
    assert.match(css, /\[data-skin="casebook"\]\s+#ba-target-pdf-bar/);
    assert.match(css, /\[data-skin="casebook"\]\s+\.ba-dup-card/);
    assert.match(css, /\[data-skin="casebook"\]\s+#tp-btn-find-dups/);
  });

  it('library.js showLibCtxMenu creates #lib-ctx-auto-annotate, displays it only for single folder, and sets dynamic Ref PDF label', () => {
    const subj = { id: 'subj_1', name: 'Civil Law' };
    const fold = { id: 'fold_1', name: 'Obligations', subject_id: 'subj_1' };
    const fold2 = { id: 'fold_2', name: 'Contracts', subject_id: 'subj_1' };
    const pdf = { id: 'pdf_codal', name: 'Civil Code (2024).pdf', subject_id: 'subj_1' };

    S.subjects = [subj];
    S.folders = [fold, fold2];
    S.pdfs = [pdf];

    // Without default ref PDF -> fallback ellipsis label
    libraryMod.showLibCtxMenu(fold, 40, 40, true);
    const btn = getOrCreateEl('lib-ctx-auto-annotate');
    assert.equal(btn.style.display, 'flex');
    assert.match(btn.innerHTML, /Auto-Annotate Folder Notes…/);

    // With resolved default ref PDF -> arrow label with PDF name
    S.codalDefaultPdfs = { updatedAt: 10, subjects: { subj_1: 'pdf_codal' }, folders: {} };
    libraryMod.showLibCtxMenu(fold, 40, 40, true);
    assert.equal(btn.style.display, 'flex');
    assert.match(btn.innerHTML, /Auto-Annotate Folder Notes → Civil Code \(2024\)\.pdf/);

    // Multi-folder selection hides #lib-ctx-auto-annotate
    S.selectedIds = new Set(['fold_1', 'fold_2']);
    libraryMod.showLibCtxMenu(fold, 40, 40, true);
    assert.equal(btn.style.display, 'none');

    // Single PDF hides #lib-ctx-auto-annotate
    S.selectedIds = new Set();
    libraryMod.showLibCtxMenu(pdf, 40, 40, false);
    assert.equal(btn.style.display, 'none');
  });

  it('tags.js renderTagsPanel renders #tp-btn-find-dups beside #tp-close-btn and binds click & close handlers', async () => {
    const panel = getOrCreateEl('tags-panel');
    const hd = createMockElement('');
    const findDupsBtn = createMockElement('tp-btn-find-dups');
    const closeBtn = createMockElement('tp-close-btn');

    hd._queryMap.set('#tp-btn-find-dups', findDupsBtn);
    hd._queryMap.set('#tp-close-btn', closeBtn);
    panel._queryMap.set('.tp-hd', hd);

    tagsMod.renderTagsPanel();

    assert.match(hd.innerHTML, /id="tp-btn-find-dups"/);
    assert.match(hd.innerHTML, /class="tp-find-dups-btn"/);
    assert.match(hd.innerHTML, />Duplicates<\/button>/);
    assert.ok(hd.innerHTML.indexOf('id="tp-btn-find-dups"') < hd.innerHTML.indexOf('id="tp-close-btn"'),
      '#tp-btn-find-dups must appear next to #tp-close-btn');

    // Click handler wired on #tp-btn-find-dups
    assert.ok((findDupsBtn._listeners.get('click') || []).length >= 1,
      '#tp-btn-find-dups must have a click listener wired');

    // Close button still closes panel
    panel.classList.add('open');
    await closeBtn.dispatchEvent({ type: 'click' });
    assert.equal(panel.classList.contains('open'), false);
  });

  it('viewer.js openFolderDoc wires #folder-doc-auto-annotate-btn click once and flushes notes on click', async () => {
    const fold = { id: 'fold_v1', name: 'Damages', subject_id: 'subj_1', notes: '<p>Art. 2205</p>' };
    S.folders = [fold];
    S.subjects = [{ id: 'subj_1', name: 'Torts' }];

    await viewerMod.openFolderDoc(fold);
    await viewerMod.openFolderDoc(fold);

    const btn = getOrCreateEl('folder-doc-auto-annotate-btn');
    assert.equal(btn.dataset.autoAnnotateBound, 'true');
    assert.equal((btn._listeners.get('click') || []).length, 1,
      '#folder-doc-auto-annotate-btn click listener must be attached only once');

    // Dispatch click safely (awaits flushFolderDoc and lazily imports bulk-annotate.js)
    await btn.dispatchEvent({ type: 'click' });
    assert.equal(S.activeFolderId, 'fold_v1');
  });
});

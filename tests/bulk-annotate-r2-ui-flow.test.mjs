import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

// ═══════════════════════════════════════════════════════════════════════════
// Minimal Interactive DOM & Browser Global Harness for bulk-annotate.js flows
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

/** Create a synthetic click/change target element with data-* attributes and class */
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

const clipboardWrites = [];
globalThis.localStorage = createMockLocalStorage();
const elementsById = new Map();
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
  registerEl('ba-apply-tag', 'INPUT');
  registerEl('ba-apply-tag-name', 'STRONG');
  registerEl('ba-tag-input', 'INPUT');
  registerEl('ba-btn-analyze', 'BUTTON');
  registerEl('ba-btn-clear', 'BUTTON');
  registerEl('ba-btn-undo', 'BUTTON');
  registerEl('ba-btn-insert', 'BUTTON');
  registerEl('ba-progress', 'DIV');
  registerEl('ba-summary', 'DIV');
  const fb = registerEl('ba-fallback-picker', 'DIV');
  fb.hidden = true;
  registerEl('ba-fallback-manual-input', 'INPUT');
  registerEl('ba-preview-list', 'DIV');
  const rr = registerEl('ba-run-results', 'DIV');
  rr.hidden = true;
  registerEl('ba-dup-scan-btn', 'BUTTON');
  registerEl('ba-dup-summary', 'DIV');
  registerEl('ba-dup-list', 'DIV');
  registerEl('toast-container', 'DIV');
}

resetModalDom();

globalThis.document = {
  visibilityState: 'visible',
  activeElement: null,
  documentElement: mockHtml,
  body: mockBody,
  getElementById(id) {
    if (!elementsById.has(id)) {
      return registerEl(id, 'DIV');
    }
    return elementsById.get(id);
  },
  createElement(tag) { return createMockElement(tag, ''); },
  createDocumentFragment() { return createMockElement('FRAGMENT', ''); },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
  removeEventListener() {},
};

const winListeners = new Map();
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
  getSelection() { return { isCollapsed: true, rangeCount: 0, toString: () => '' }; },
};
globalThis.location = globalThis.window.location;
Object.defineProperty(globalThis, 'navigator', {
  value: {
    onLine: true,
    userAgent: 'node-test',
    clipboard: {
      async writeText(text) {
        clipboardWrites.push(String(text));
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

const supabaseOps = [];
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
            supabaseOps.push(desc);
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

function makeMockPdfDoc(pageDefs) {
  const map = new Map();
  for (const def of pageDefs) map.set(def.pageNum, def);
  return {
    numPages: pageDefs.length,
    async getPage(pageNum) {
      const pg = map.get(pageNum);
      if (!pg) throw new Error(`Mock page ${pageNum} not found`);
      return pg;
    },
  };
}

const { S } = await import('../src/state.js');
const { setSubjectDefaultRefPdf } = await import('../src/codal-ref.js');
const {
  openBulkAnnotateModal,
  openBulkAnnotateForFolder,
  openDuplicateCleanerModal,
  _resetBulkAnnotateStateForTest,
} = await import('../src/bulk-annotate.js');

// ═══════════════════════════════════════════════════════════════════════════
// TEST SUITES
// ═══════════════════════════════════════════════════════════════════════════

describe('Release 2 Task R2-4: Smart Auto-Annotate UI Controller Flows', () => {
  const civilCodePdf = { id: 'pdf_civil', name: 'Civil Code.pdf', drive_file_id: 'drv_civil' };
  const civilCodePdfDoc = makeMockPdfDoc([
    makeMockPdfPage(1, [
      'Art. 2199. Except as provided by law or by stipulation, one is entitled to an adequate compensation only for such pecuniary loss suffered by him as he has duly proved.',
    ]),
    makeMockPdfPage(2, [
      'Art. 2205. Damages may be recovered:',
      '(1) For loss or impairment of earning capacity in cases of temporary or permanent personal injury;',
      "(2) For injury to the plaintiff's business standing or commercial credit.",
      "Art. 2208. In the absence of stipulation, attorney's fees and expenses of litigation, other than judicial costs, cannot be recovered, except:",
      '(1) When exemplary damages are awarded;',
      '(4) In case of a clearly unfounded civil action or proceeding against the plaintiff;',
    ]),
  ]);

  beforeEach(async () => {
    resetModalDom();
    _resetBulkAnnotateStateForTest();
    localStorage.clear();
    clipboardWrites.length = 0;
    supabaseOps.length = 0;

    S.subjects = [{ id: 'subj_torts', name: 'Torts and Damages' }];
    S.pdfs = [civilCodePdf];
    S.folders = [
      {
        id: 'fold_actual',
        subject_id: 'subj_torts',
        parent_folder_id: null,
        name: 'Actual or Compensatory',
        notes: '<p>See Art. 2199 for pecuniary loss.</p>',
      },
      {
        id: 'fold_earn',
        subject_id: 'subj_torts',
        parent_folder_id: 'fold_actual',
        name: 'Earning capacity, business standing',
        notes: `<h3>Article 2205</h3>
          <blockquote>Art. 2205. Damages may be recovered:<br>(1) For loss or impairment of earning capacity in cases of temporary or permanent personal injury;<br>(2) For injury to the plaintiff's business standing or commercial credit.</blockquote>
          <h4>1. Loss or Impairment of Earning Capacity (Article 2205[1])</h4>
          <ul><li><b>Formula:</b> Net Earning Capacity = Life Expectancy x (Gross - Living Expenses).</li></ul>
          <h4>2. Injury to Business Standing (Art. 2205(2))</h4>
          <ul><li>Protects commercial reputation and goodwill.</li></ul>`,
      },
      {
        id: 'fold_biz_sub',
        subject_id: 'subj_torts',
        parent_folder_id: 'fold_earn',
        name: 'Injury to business standing or commercial credit',
        notes: '<p>Under Art. 2205(2), corporations may recover for commercial credit injury. Compare Art. 2199.</p>',
      },
    ];
    S.curPDF = null;
    S.pdfDoc = null;
    S.annotations = [];
    S.annCounts = { pdf_civil: 0 };
    S.pages = {};
    S.selAnn = null;
    S.activeColor = '#c9a84c';
    S.colorCats = [{ id: 'c1', name: 'Gold', hex_color: '#c9a84c' }];

    await setSubjectDefaultRefPdf('subj_torts', civilCodePdf);
  });

  it('launches Folder Auto-Annotate on a NON-OPEN Reference PDF, computes Parent > Folder tag, inserts paragraph items without mutating S.curPDF/S.annotations, and supports Run Results single-item undo', async () => {
    // Keep foreign annotations in S.annotations to prove they are NEVER touched or overwritten
    const foreignAnn = { id: 'ann_foreign_other_pdf', pdf_file_id: 'pdf_other', page: 1, rects: [], notes: [] };
    S.annotations = [foreignAnn];
    const targetAnns = [];

    await openBulkAnnotateForFolder(S.folders[1], {
      targetPdfDoc: civilCodePdfDoc,
      targetAnnotations: targetAnns,
    });

    // Modal & Folder header checks
    assert.equal(document.getElementById('ba-target-pdf-select').value, 'pdf_civil');
    assert.equal(document.getElementById('ba-source-folder-badge').hidden, false);
    assert.ok(document.getElementById('ba-source-folder-badge').textContent.includes('Actual or Compensatory'));
    assert.equal(document.getElementById('ba-tag-input').value, 'Actual or Compensatory › Earning capacity, business standing');
    assert.equal(document.getElementById('ba-apply-tag').checked, true);

    // Preview must contain both paragraph items (Art. 2205(1) & Art. 2205(2)) and omit empty header
    const previewHtml = document.getElementById('ba-preview-list').innerHTML;
    assert.ok(previewHtml.includes('Art. 2205(1)'), 'renders paragraph 1 badge');
    assert.ok(previewHtml.includes('Art. 2205(2)'), 'renders paragraph 2 badge');
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (2)');

    // Click Insert Selected
    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });

    // Non-open target PDF received 2 annotations; S.curPDF & S.annotations are untouched!
    assert.equal(S.curPDF, null, 'S.curPDF remains null');
    assert.deepEqual(S.annotations, [foreignAnn], 'S.annotations untouched for non-open target PDF');
    assert.equal(targetAnns.length, 2, '2 paragraph highlights added to targetAnnotations');
    assert.equal(S.annCounts.pdf_civil, 2, 'S.annCounts updated for targetPdfId');
    assert.ok(targetAnns[0].notes[0].note_html.includes('data-source-folder-id="fold_earn"'), 'note wrapped with source folder metadata');
    assert.ok(targetAnns[0].notes[0].note_html.includes('data-source-topic="Actual or Compensatory'), 'note wrapped with source topic metadata');

    // Persisted locally under local_anns_pdf_civil (NOT foreign!)
    const savedLocal = JSON.parse(localStorage.getItem('local_anns_pdf_civil') || '[]');
    assert.equal(savedLocal.length, 2);

    // Run Results panel is shown instead of closing immediately
    const runEl = document.getElementById('ba-run-results');
    assert.equal(runEl.hidden, false, '#ba-run-results visible after insert');
    assert.ok(runEl.innerHTML.includes('Created'));
    assert.ok(runEl.innerHTML.includes('Open PDF'));
    assert.ok(runEl.innerHTML.includes('Done'));

    // Single-item Undo on row 0 removes ONLY the first highlight
    const undoBtn = makeSyntheticTarget({ dataset: { baRun: 'undo-item', runIdx: '0' } });
    await runEl.dispatchEvent({ type: 'click', target: undoBtn });

    assert.equal(targetAnns.length, 1, 'single-item undo removed 1 highlight');
    assert.equal(S.annCounts.pdf_civil, 1);
    assert.ok(runEl.innerHTML.includes('Undone'), 'undone row marked Undone');
  });

  it('shows No-Header Subfolder Fallback Picker with folder mentions + ancestor folder provisions and matches selected targets', async () => {
    const targetAnns = [];
    await openBulkAnnotateForFolder(S.folders[2], {
      targetPdfDoc: civilCodePdfDoc,
      targetAnnotations: targetAnns,
    });

    const fbEl = document.getElementById('ba-fallback-picker');
    assert.equal(fbEl.hidden, false, '#ba-fallback-picker visible for no-header subfolder');
    assert.ok(fbEl.innerHTML.includes('Mentioned in this folder'), 'Group 1 rendered');
    assert.ok(fbEl.innerHTML.includes('Art. 2205(2)'), 'inline folder mention listed');
    assert.ok(fbEl.innerHTML.includes('From "Earning capacity, business standing"'), 'parent ancestor group listed');
    assert.ok(fbEl.innerHTML.includes('Art. 2205(1)'), 'ancestor codal-quoted paragraph listed');

    // Select `Art. 2205(2)` checkbox and enter `Art. 2199` manually
    const cb = makeSyntheticTarget({
      tag: 'INPUT',
      cls: 'ba-fallback-cb',
      dataset: { fbUid: 'folder:article:2205|2' },
      checked: true,
    });
    await fbEl.dispatchEvent({ type: 'change', target: cb });
    document.getElementById('ba-fallback-manual-input').value = 'Art. 2199';

    const applyBtn = makeSyntheticTarget({ dataset: { baFb: 'apply' } });
    await fbEl.dispatchEvent({ type: 'click', target: applyBtn });

    const previewHtml = document.getElementById('ba-preview-list').innerHTML;
    assert.ok(previewHtml.includes('Art. 2205(2)'), 'selected paragraph fallback target matched');
    assert.ok(previewHtml.includes('Art. 2199'), 'manual fallback target matched');
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (2)');
  });

  it('renders diagnostic reasons on Fuzzy & Not Found rows and copies structured debug text via Copy Debug & Copy All Issues', async () => {
    const rawMd = `### Article 2208
> Art. 2208. In the absence of stipulation, attorney's fees cannot be recovered.

#### Phrases
1. "In case of a clearly unfound civil action or proceedings against plaintiff"
Slight wording diff -> fuzzy.

2. "In case of malicious criminal prosecution with punitive damages"
Missing phrase inside Art. 2208.
`;

    await openBulkAnnotateModal({
      targetPdf: civilCodePdf,
      targetPdfDoc: civilCodePdfDoc,
      targetAnnotations: [],
      prefillMarkdown: rawMd,
      autoAnalyze: true,
    });

    const previewHtml = document.getElementById('ba-preview-list').innerHTML;
    assert.ok(previewHtml.includes('ba-diag-reason'), 'renders diagnostic reason block');
    assert.ok(previewHtml.includes('FUZZY_TOKEN_DIFF'), 'fuzzy row carries diagnostic code');
    assert.ok(previewHtml.includes('HEADER_FOUND_PHRASE_MISSING'), 'missing phrase carries diagnostic code');
    assert.ok(document.getElementById('ba-summary').innerHTML.includes('Copy All Issues (2)'));

    // Click Copy Debug on phrase 2
    const copyOneBtn = makeSyntheticTarget({ dataset: { baAct: 'copy-debug', baKey: 'sec-0:phrase-2' } });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: copyOneBtn });
    assert.equal(clipboardWrites.length, 1);
    assert.ok(clipboardWrites[0].includes('[HEADER_FOUND_PHRASE_MISSING]'));
    assert.ok(clipboardWrites[0].includes('Civil Code.pdf'));

    // Click Copy All Issues in summary
    const copyAllBtn = makeSyntheticTarget({ dataset: { baAct: 'copy-all-issues' } });
    await document.getElementById('ba-summary').dispatchEvent({ type: 'click', target: copyAllBtn });
    assert.equal(clipboardWrites.length, 2);
    assert.ok(clipboardWrites[1].includes('[FUZZY_TOKEN_DIFF]'));
    assert.ok(clipboardWrites[1].includes('[HEADER_FOUND_PHRASE_MISSING]'));
  });

  it('supports Before-Insert Side-by-Side Compare, inline × Delete Existing Note, and Replace This Folder Notes preserving case notes', async () => {
    const existingArt2205 = {
      id: 'ann_existing_2205',
      pdf_file_id: 'pdf_civil',
      page: 2,
      rects: [{ x: 0.08, y: 0.05, w: 0.35, h: 0.02, n: 1 }],
      highlighted_text: 'Art. 2205.',
      tags: ['Old Tag'],
      notes: [
        {
          id: 'note_same_folder',
          annotation_id: 'ann_existing_2205',
          note_html: '<div data-note-type="general" data-source-folder-id="fold_earn" data-source-topic="Actual or Compensatory › Earning capacity"><p>Outdated folder note.</p></div>',
          order_index: 0,
        },
        {
          id: 'note_case_keep',
          annotation_id: 'ann_existing_2205',
          note_html: '<div data-note-type="case"><p>Villa Rey Transit v. CA doctrine.</p></div>',
          order_index: 1,
        },
        {
          id: 'note_obsolete',
          annotation_id: 'ann_existing_2205',
          note_html: '<div data-note-type="general"><p>Obsolete stray note to delete in Compare.</p></div>',
          order_index: 2,
        },
      ],
    };
    const targetAnns = [existingArt2205];

    await openBulkAnnotateForFolder(S.folders[1], {
      prefillHtml: '<h3>Article 2205</h3><p>Updated overview of Article 2205 earning capacity rules.</p>',
      targetPdfDoc: civilCodePdfDoc,
      targetAnnotations: targetAnns,
    });

    let previewHtml = document.getElementById('ba-preview-list').innerHTML;
    assert.ok(previewHtml.includes("Replace This Folder&#39;s Notes"), 'uses scoped Replace label when same-folder note exists');
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (0)', 'same-folder duplicate defaults to Skip');

    // Expand Side-by-Side Compare
    const cmpBtn = makeSyntheticTarget({ dataset: { baAct: 'toggle-compare', baKey: 'sec-0:header' } });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: cmpBtn });
    previewHtml = document.getElementById('ba-preview-list').innerHTML;
    assert.ok(previewHtml.includes('ba-compare-grid'), 'renders 2-column compare grid');
    assert.ok(previewHtml.includes('Outdated folder note.'), 'shows existing note on left');
    assert.ok(previewHtml.includes('Updated overview of Article 2205'), 'shows incoming note on right');

    // Inline × delete the obsolete note right inside Compare
    const delBtn = makeSyntheticTarget({
      dataset: { baAct: 'del-existing-note', baKey: 'sec-0:header', annId: 'ann_existing_2205', noteId: 'note_obsolete' },
    });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'click', target: delBtn });
    assert.equal(existingArt2205.notes.some(n => n.id === 'note_obsolete'), false, 'deleted obsolete note via Compare ×');

    // Switch action to `replace` and Insert Selected
    const dupSel = makeSyntheticTarget({
      tag: 'SELECT',
      cls: 'ba-dup-select',
      dataset: { baKey: 'sec-0:header' },
      value: 'replace',
    });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'change', target: dupSel });
    assert.equal(document.getElementById('ba-btn-insert').textContent, 'Insert Selected (1)');

    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });

    // Same-folder general note replaced; case note preserved; new note inserted with topic tag!
    assert.equal(existingArt2205.notes.some(n => n.id === 'note_same_folder'), false, 'old same-folder note removed');
    assert.equal(existingArt2205.notes.some(n => n.id === 'note_case_keep'), true, 'case note preserved');
    assert.ok(existingArt2205.notes.some(n => n.note_html.includes('Updated overview of Article 2205')), 'new note inserted');
    assert.ok(existingArt2205.tags.includes('Actual or Compensatory › Earning capacity, business standing'), 'topic tag applied on replace');
  });

  it('opens Duplicate Cleaner tab, merges overlapping duplicate highlights, and deletes intra-highlight duplicate notes', async () => {
    const dupAnns = [
      {
        id: 'ann_1262_left',
        pdf_file_id: 'pdf_civil',
        page: 40,
        rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02, n: 1 }],
        highlighted_text: 'Article 1262.',
        tags: ['Obligations'],
        notes: [
          { id: 'n_left_1', annotation_id: 'ann_1262_left', note_html: '<div data-note-type="general"><p>Loss of determinate thing extinguishes obligation.</p></div>', order_index: 0 },
          { id: 'n_left_dup', annotation_id: 'ann_1262_left', note_html: '<p>Loss of determinate thing extinguishes obligation</p>', order_index: 1 },
        ],
      },
      {
        id: 'ann_1262_right',
        pdf_file_id: 'pdf_civil',
        page: 40,
        rects: [{ x: 0.11, y: 0.2, w: 0.29, h: 0.02, n: 1 }],
        highlighted_text: 'Art. 1262.',
        tags: ['Extinguishment'],
        notes: [
          { id: 'n_right_unique', annotation_id: 'ann_1262_right', note_html: '<div data-note-type="general"><p>Exception when debtor is in delay (mora).</p></div>', order_index: 0 },
        ],
      },
    ];

    await openDuplicateCleanerModal(civilCodePdf, { targetAnnotations: dupAnns });

    assert.equal(document.getElementById('ba-duplicates-view').hidden, false, 'Duplicates view visible');
    assert.equal(document.getElementById('ba-annotate-view').hidden, true, 'Annotate view hidden');
    assert.ok(document.getElementById('ba-dup-summary').textContent.includes('1 overlapping/duplicate highlight group'));
    assert.ok(document.getElementById('ba-dup-summary').textContent.includes('1 duplicate note group'));
    assert.ok(document.getElementById('ba-dup-list').innerHTML.includes('Merge into One Highlight'));

    // Click Merge into One Highlight
    const mergeBtn = makeSyntheticTarget({
      dataset: { baDup: 'merge', leftId: 'ann_1262_left', rightId: 'ann_1262_right' },
    });
    await document.getElementById('ba-dup-list').dispatchEvent({ type: 'click', target: mergeBtn });

    assert.equal(dupAnns.length, 1, 'right duplicate highlight removed after merge');
    assert.equal(dupAnns[0].id, 'ann_1262_left');
    assert.ok(dupAnns[0].notes.some(n => n.note_html.includes('debtor is in delay')), 'unique note moved onto kept highlight');
    assert.ok(dupAnns[0].tags.includes('Extinguishment'), 'tags merged onto kept highlight');
    assert.ok(document.getElementById('ba-dup-summary').textContent.includes('0 overlapping/duplicate highlight groups'));

    // Click × Delete on the intra-highlight duplicate note
    const delNoteBtn = makeSyntheticTarget({
      dataset: { baDup: 'del-note', annId: 'ann_1262_left', noteId: 'n_left_dup' },
    });
    await document.getElementById('ba-dup-list').dispatchEvent({ type: 'click', target: delNoteBtn });

    assert.equal(dupAnns[0].notes.some(n => n.id === 'n_left_dup'), false, 'duplicate note deleted');
    assert.ok(document.getElementById('ba-dup-summary').textContent.includes('No duplicates found'), 'summary updates to clean state');

    // Also verify Keep Left (× Delete Right) deletes the right duplicate highlight cleanly
    const pairAnns = [
      { id: 'ann_keep', pdf_file_id: 'pdf_civil', page: 41, rects: [{ x: 0.1, y: 0.1, w: 0.3, h: 0.02, n: 1 }], highlighted_text: 'Art. 1263.', notes: [], tags: [] },
      { id: 'ann_drop', pdf_file_id: 'pdf_civil', page: 41, rects: [{ x: 0.1, y: 0.1, w: 0.3, h: 0.02, n: 1 }], highlighted_text: 'Article 1263.', notes: [], tags: [] },
    ];
    await openDuplicateCleanerModal(civilCodePdf, { targetAnnotations: pairAnns });
    const keepLeftBtn = makeSyntheticTarget({
      dataset: { baDup: 'keep-left', leftId: 'ann_keep', rightId: 'ann_drop' },
    });
    await document.getElementById('ba-dup-list').dispatchEvent({ type: 'click', target: keepLeftBtn });
    assert.equal(pairAnns.length, 1);
    assert.equal(pairAnns[0].id, 'ann_keep');
  });

  it('prefers canonical PDF over linked shortcuts, prioritizes S.curPDF in openDuplicateCleanerModal, prunes _lastBatchByPdfId on single-item undo, and resets stale preview when switching sourceFolder/prefill on same PDF', async () => {
    // 1. Canonical PDF preferred over shortcut even when shortcut appears first in S.pdfs
    const shortcutPdf = { id: 'pdf_civil_shortcut', name: 'Civil Code (Torts Shortcut)', linked_pdf_id: 'pdf_civil' };
    const otherOpenPdf = { id: 'pdf_rpc', name: 'Revised Penal Code.pdf', drive_file_id: 'drv_rpc' };
    S.pdfs = [shortcutPdf, civilCodePdf, otherOpenPdf];

    await openBulkAnnotateForFolder(S.folders[1], {
      targetPdfDoc: civilCodePdfDoc,
      targetAnnotations: [],
    });
    const selectHtml = document.getElementById('ba-target-pdf-select').innerHTML;
    assert.ok(selectHtml.includes('Civil Code.pdf'), 'canonical PDF name selected over shortcut');
    assert.ok(!selectHtml.includes('Torts Shortcut'), 'shortcut deduplicated in favor of canonical PDF');

    // 2. openDuplicateCleanerModal prioritizes currently open S.curPDF over stale _targetPdf from earlier Folder launch
    S.curPDF = otherOpenPdf;
    S.annotations = [
      { id: 'rpc_a', pdf_file_id: 'pdf_rpc', page: 5, rects: [{ x: 0.1, y: 0.1, w: 0.3, h: 0.02, n: 1 }], highlighted_text: 'Art. 11.', notes: [] },
      { id: 'rpc_b', pdf_file_id: 'pdf_rpc', page: 5, rects: [{ x: 0.1, y: 0.1, w: 0.3, h: 0.02, n: 1 }], highlighted_text: 'Article 11.', notes: [] },
    ];
    await openDuplicateCleanerModal();
    assert.ok(document.getElementById('ba-dup-summary').textContent.includes('Revised Penal Code.pdf'), 'targets currently open S.curPDF, not stale Civil Code');
    assert.ok(document.getElementById('ba-dup-summary').textContent.includes('1 overlapping/duplicate highlight group'));

    // 3. Single-item undo prunes _lastBatchByPdfId so Undo Last Insert does not re-restore replacedNotes
    S.curPDF = null;
    S.annotations = [];
    const existing2205 = {
      id: 'ann_rep_1',
      pdf_file_id: 'pdf_civil',
      page: 2,
      rects: [{ x: 0.08, y: 0.05, w: 0.35, h: 0.02, n: 1 }],
      highlighted_text: 'Art. 2205.',
      tags: [],
      notes: [
        {
          id: 'orig_n1',
          annotation_id: 'ann_rep_1',
          note_html: '<div data-note-type="general" data-source-folder-id="fold_earn"><p>Original note before replace.</p></div>',
          order_index: 0,
        },
      ],
    };
    const repAnns = [existing2205];
    await openBulkAnnotateForFolder(S.folders[1], {
      prefillHtml: '<h3>Article 2205</h3><p>Fresh replacement note.</p>',
      targetPdfDoc: civilCodePdfDoc,
      targetAnnotations: repAnns,
    });
    const dupSel = makeSyntheticTarget({
      tag: 'SELECT',
      cls: 'ba-dup-select',
      dataset: { baKey: 'sec-0:header' },
      value: 'replace',
    });
    await document.getElementById('ba-preview-list').dispatchEvent({ type: 'change', target: dupSel });
    await document.getElementById('ba-btn-insert').dispatchEvent({ type: 'click' });
    assert.equal(document.getElementById('ba-btn-undo').classList.contains('ba-hidden'), false);

    // Undo that single replaced item via Run Results × Undo
    const undoBtn = makeSyntheticTarget({ dataset: { baRun: 'undo-item', runIdx: '0' } });
    await document.getElementById('ba-run-results').dispatchEvent({ type: 'click', target: undoBtn });
    assert.equal(existing2205.notes.length, 1, 'restored original note once');
    assert.ok(existing2205.notes[0].note_html.includes('Original note before replace.'));
    assert.equal(document.getElementById('ba-btn-undo').classList.contains('ba-hidden'), true, 'Undo Last Insert hidden after all items individually undone');

    // Clicking #ba-btn-undo afterwards must be a complete no-op (no duplicate restored notes!)
    await document.getElementById('ba-btn-undo').dispatchEvent({ type: 'click' });
    assert.equal(existing2205.notes.length, 1, 'no duplicate restored notes on subsequent Undo Last Insert');

    // 4. Switching sourceFolder / passing prefill on the SAME target PDF clears stale preview rows
    assert.ok(document.getElementById('ba-preview-list').innerHTML.includes('Art. 2205'));
    await openBulkAnnotateModal({
      targetPdf: civilCodePdf,
      sourceFolder: S.folders[0],
      prefillMarkdown: 'Fresh text with autoAnalyze false',
      autoAnalyze: false,
    });
    assert.equal(document.getElementById('ba-preview-list').innerHTML, '', 'stale preview rows cleared when switching sourceFolder/prefill on same PDF');
  });
});

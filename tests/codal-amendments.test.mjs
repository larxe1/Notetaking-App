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
  if (t && typeof t.unref === 'function' && (Number(ms) || 0) >= 400) t.unref();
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

let _dbHandler = null;
const _dbCalls = [];

function makeFakeQuery(table = '') {
  const ctx = { table, op: 'select', eq: {}, payload: null };
  const chain = {
    select() { return chain; },
    eq(col, val) { ctx.eq[col] = val; return chain; },
    order() { return chain; },
    upsert(payload, opts) {
      ctx.op = 'upsert';
      ctx.payload = payload;
      ctx.opts = opts;
      _dbCalls.push({ ...ctx });
      return _dbHandler
        ? Promise.resolve(_dbHandler(ctx))
        : Promise.resolve({ data: [payload], error: null });
    },
    delete() {
      ctx.op = 'delete';
      return chain;
    },
    then(resolve, reject) {
      _dbCalls.push({ ...ctx });
      const p = _dbHandler
        ? Promise.resolve(_dbHandler(ctx))
        : Promise.resolve({ data: [], error: null });
      return p.then(resolve, reject);
    },
  };
  return chain;
}

globalThis.supabase = {
  createClient() {
    return { from: (table) => makeFakeQuery(table) };
  },
};

function makeMockNode({ nodeType = 1, tagName = 'DIV', id = '', className = '' } = {}) {
  const attrs = new Map();
  let _innerHTML = '';
  let _textContent = '';
  const listeners = new Map();
  const node = {
    nodeType,
    tagName: nodeType === 1 ? tagName.toUpperCase() : undefined,
    id,
    className,
    hidden: false,
    checked: false,
    value: '',
    offsetHeight: 340,
    style: {},
    dataset: {},
    parentNode: null,
    parentElement: null,
    childNodes: [],
    get textContent() { return _textContent; },
    set textContent(v) {
      _textContent = String(v ?? '');
      if (_textContent === '') node.childNodes = [];
    },
    get innerHTML() { return _innerHTML; },
    set innerHTML(v) {
      _innerHTML = String(v ?? '');
      if (_innerHTML === '') node.childNodes = [];
    },
    classList: {
      _s: new Set(String(className || '').split(/\s+/).filter(Boolean)),
      add(...cs) { cs.forEach(c => this._s.add(c)); node.className = [...this._s].join(' '); },
      remove(...cs) { cs.forEach(c => this._s.delete(c)); node.className = [...this._s].join(' '); },
      contains(c) { return this._s.has(c); },
      toggle(c, force) {
        const next = force === undefined ? !this._s.has(c) : Boolean(force);
        if (next) this._s.add(c);
        else this._s.delete(c);
        node.className = [...this._s].join(' ');
        return next;
      },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    appendChild(child) {
      child.parentNode = node;
      child.parentElement = node.nodeType === 1 ? node : null;
      node.childNodes.push(child);
      return child;
    },
    removeChild(child) {
      const idx = node.childNodes.indexOf(child);
      if (idx >= 0) node.childNodes.splice(idx, 1);
      child.parentNode = null;
      child.parentElement = null;
      return child;
    },
    remove() {
      node.parentNode?.removeChild?.(node);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchClick() {
      for (const fn of (listeners.get('click') || [])) {
        fn({ stopPropagation() {}, target: node });
      }
    },
    getBoundingClientRect() {
      return { left: 100, top: 120, right: 420, bottom: 160, width: 320, height: 40 };
    },
    querySelectorAll(sel) {
      const cls = sel.startsWith('.') ? sel.slice(1) : '';
      const out = [];
      const visit = (n) => {
        for (const c of (n.childNodes || [])) {
          const classes = String(c.className || '').split(/\s+/).filter(Boolean);
          if (cls && (classes.includes(cls) || c.classList?.contains?.(cls))) {
            out.push(c);
          }
          visit(c);
        }
      };
      visit(node);
      return out;
    },
    querySelector(sel) {
      return node.querySelectorAll(sel)[0] || null;
    },
  };
  return node;
}

const mockDomById = new Map();
const _windowListeners = new Map();
const _dispatchedEvents = [];

globalThis.document = {
  getElementById(id) { return mockDomById.get(id) || null; },
  createElement(tag) { return makeMockNode({ nodeType: 1, tagName: tag }); },
  querySelectorAll() { return []; },
  addEventListener() {},
  removeEventListener() {},
  body: makeMockNode({ nodeType: 1, tagName: 'BODY', id: 'body' }),
};

globalThis.window = {
  APP_CONFIG: {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_KEY: 'anon-key',
    GOOGLE_CLIENT_ID: 'client-id',
  },
  supabase: globalThis.supabase,
  innerWidth: 1280,
  innerHeight: 800,
  addEventListener(type, fn) {
    if (!_windowListeners.has(type)) _windowListeners.set(type, new Set());
    _windowListeners.get(type).add(fn);
  },
  removeEventListener(type, fn) {
    _windowListeners.get(type)?.delete(fn);
  },
  dispatchEvent(ev) {
    _dispatchedEvents.push(ev);
    const fns = _windowListeners.get(ev?.type);
    if (fns) {
      for (const fn of Array.from(fns)) fn(ev);
    }
    return true;
  },
};

after(() => {
  for (const t of _activeIntervals) clearInterval(t);
  for (const t of _activeTimeouts) clearTimeout(t);
});

const { S } = await import('../src/state.js');
const {
  getCachedAmendmentsForPdfSync,
  loadAmendmentsForPdf,
  findAmendmentForCitationSync,
  upsertCodalAmendment,
  deleteCodalAmendment,
  updateAmendmentPhrase,
  deleteAmendmentPhrase,
  drawPageAmendments,
  openAmendmentCard,
  closeAmendmentCard,
  _resetCodalAmendmentsForTest,
} = await import('../src/codal-amendments.js');

function setupCardDom() {
  const ids = [
    'codal-amend-card',
    'codal-amend-card-hd',
    'codal-amend-card-title',
    'codal-amend-card-meta',
    'codal-amend-lock-btn',
    'codal-amend-dim-btn',
    'codal-amend-edit-btn',
    'codal-amend-delete-btn',
    'codal-amend-close-btn',
    'codal-amend-sel-bar',
    'codal-amend-sel-hint',
    'codal-amend-hl-btn',
    'codal-amend-card-body',
    'codal-amend-card-overview',
    'mo-codal-amend',
    'ca-modal-title',
    'ca-provision-label',
    'ca-amendment-source',
    'ca-amended-text',
    'ca-dim-old-text',
    'ca-save-btn',
    'ca-delete-btn',
    'toast',
  ];
  for (const id of ids) {
    const el = makeMockNode({ id });
    if (id === 'codal-amend-card' || id === 'codal-amend-sel-bar' || id === 'codal-amend-card-overview') {
      el.hidden = true;
    }
    mockDomById.set(id, el);
  }
}

describe('src/codal-amendments.js', () => {
  beforeEach(() => {
    globalThis.localStorage.clear();
    mockDomById.clear();
    _dbCalls.length = 0;
    _dbHandler = null;
    _dispatchedEvents.length = 0;
    _resetCodalAmendmentsForTest();

    S.curPDF = { id: 'pdf-roc', name: 'Rules of Court.pdf' };
    S.pdfs = [
      { id: 'pdf-roc', name: 'Rules of Court.pdf', linked_pdf_id: null },
      { id: 'pdf-roc-alias', name: 'ROC Link', linked_pdf_id: 'pdf-roc' },
    ];
    S.pages = {};
    S.annotations = [];
    S.activeColor = '#c9a84c';
  });

  it('getCachedAmendmentsForPdfSync reads localStorage at 0ms and resolves linked PDF IDs', () => {
    const seeded = [{
      id: 'am-1',
      pdf_file_id: 'pdf-roc',
      provision_key: 'rule:112|section:6',
      alt_keys: ['section:6', 'rule:112|section:7', 'section:7'],
      provision_label: 'Rule 112, Sec. 6',
      rule_context: 'Rule 112',
      page: 14,
      anchor_rects: [{ x: 0.1, y: 0.2, w: 0.7, h: 0.08, n: 1 }],
      amended_text: 'Section 6. When accused lawfully arrested without warrant.',
      amendment_source: 'DOJ DC No. 15, s. 2024',
      overview_notes: [],
      phrases: [],
      dim_old_text: false,
    }];
    globalThis.localStorage.setItem('local_amendments_pdf-roc', JSON.stringify(seeded));

    const res = getCachedAmendmentsForPdfSync('pdf-roc-alias');
    assert.equal(res.length, 1);
    assert.equal(res[0].id, 'am-1');
    assert.equal(res[0].provision_key, 'rule:112|section:6');
    assert.equal(_dbCalls.length, 0, 'Must never touch network in sync read');
  });

  it('loadAmendmentsForPdf syncs cloud rows to localStorage and falls back gracefully offline', async () => {
    _dbHandler = () => ({
      data: [{
        id: 'am-cloud-1',
        pdf_file_id: 'pdf-roc',
        provision_key: 'rule:112|section:7',
        alt_keys: ['section:7', 'rule:112|section:8', 'section:8'],
        provision_label: 'Rule 112, Sec. 7',
        rule_context: 'Rule 112',
        page: 16,
        anchor_rects: [{ x: 0.1, y: 0.3, w: 0.6, h: 0.05, n: 1 }],
        amended_text: 'Section 7. Records.',
        amendment_source: 'A.M. No. 24-02-09-SC',
        overview_notes: [],
        phrases: [],
        dim_old_text: true,
      }],
      error: null,
    });

    const loaded = await loadAmendmentsForPdf('pdf-roc');
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].id, 'am-cloud-1');
    const stored = JSON.parse(globalThis.localStorage.getItem('local_amendments_pdf-roc'));
    assert.equal(stored.length, 1);

    // Offline / DB failure fallback keeps cached data without throwing
    _resetCodalAmendmentsForTest();
    _dbHandler = () => { throw new Error('Failed to fetch'); };
    const offlineLoaded = await loadAmendmentsForPdf('pdf-roc');
    assert.equal(offlineLoaded.length, 1);
    assert.equal(offlineLoaded[0].id, 'am-cloud-1');
  });

  it('findAmendmentForCitationSync matches exact, formerly alt_keys, suffix keys, and isolates Rule contexts', async () => {
    await upsertCodalAmendment({
      id: 'am-r110-s6',
      pdf_file_id: 'pdf-roc',
      provision_key: 'rule:110|section:6',
      alt_keys: ['section:6'],
      provision_label: 'Rule 110, Sec. 6',
      rule_context: 'Rule 110',
      page: 4,
      amended_text: 'Sufficiency of complaint or information.',
    });
    await upsertCodalAmendment({
      id: 'am-r112-s6',
      pdf_file_id: 'pdf-roc',
      provision_key: 'rule:112|section:6',
      alt_keys: ['section:6', 'rule:112|section:7', 'section:7'],
      provision_label: 'Rule 112, Sec. 6',
      rule_context: 'Rule 112',
      page: 14,
      amended_text: 'When accused lawfully arrested without warrant.',
    });

    // Exact ruleContext isolation
    const r112Hit = findAmendmentForCitationSync(
      'pdf-roc',
      { kind: 'section', num: '6', key: 'section:6' },
      { ruleContext: 'Rule 112' }
    );
    assert.equal(r112Hit?.id, 'am-r112-s6');

    const r110Hit = findAmendmentForCitationSync(
      'pdf-roc',
      { kind: 'section', num: '6', key: 'section:6' },
      { ruleContext: 'Rule 110' }
    );
    assert.equal(r110Hit?.id, 'am-r110-s6');

    // Non-matching ruleContext must NEVER collide with Rule 110 or Rule 112
    const r115Miss = findAmendmentForCitationSync(
      'pdf-roc',
      { kind: 'section', num: '6', key: 'section:6' },
      { ruleContext: 'Rule 115' }
    );
    assert.equal(r115Miss, null);

    // Formerly Sec. 7 match via alt_keys
    const formerlyHit = findAmendmentForCitationSync(
      'pdf-roc',
      { kind: 'section', num: '7', key: 'section:7' },
      { ruleContext: 'Rule 112' }
    );
    assert.equal(formerlyHit?.id, 'am-r112-s6');

    // Suffix match without ruleContext
    const suffixHit = findAmendmentForCitationSync('pdf-roc', { kind: 'section', num: '7', key: 'section:7' });
    assert.equal(suffixHit?.id, 'am-r112-s6');
  });

  it('upsertCodalAmendment normalizes anchor_rects (n:1), dedups phrases/notes, saves locally offline, and fires event', async () => {
    _dbHandler = () => ({ data: null, error: { message: 'offline' } });

    const first = await upsertCodalAmendment({
      pdf_file_id: 'pdf-roc',
      provision_key: 'rule:112|section:6',
      alt_keys: ['section:6'],
      provision_label: 'Rule 112, Sec. 6',
      rule_context: 'Rule 112',
      page: 14,
      anchor_rects: [{ x: 0.12, y: 0.25, w: 0.75, h: 0.05 }], // missing n:1
      amended_text: 'An inquest prosecutor shall conduct an inquest immediately.',
      overview_notes: [
        { note_html: '<div data-note-type="general" data-source-folder-id="f-1"><p>Overview note</p></div>' },
      ],
      phrases: [
        {
          quote: 'conduct an inquest immediately',
          startOffset: 29,
          endOffset: 59,
          hex_color: '#f2df8d',
          tags: ['Criminal Procedure'],
          notes: [
            { note_html: '<div data-note-type="general" data-source-folder-id="f-1"><p>Must be immediate</p></div>' },
          ],
        },
      ],
    });

    assert.equal(first.anchor_rects[0].n, 1);
    assert.equal(first.phrases.length, 1);

    // Second upsert with same quote + duplicate note (same folderId+text) + one new note
    const merged = await upsertCodalAmendment({
      pdf_file_id: 'pdf-roc',
      provision_key: 'rule:112|section:6',
      provision_label: 'Rule 112, Sec. 6',
      rule_context: 'Rule 112',
      amended_text: 'An inquest prosecutor shall conduct an inquest immediately.',
      overview_notes: [
        { note_html: '<div data-note-type="general" data-source-folder-id="f-1"><p>Overview note</p></div>' },
        { note_html: '<div data-note-type="general" data-source-folder-id="f-2"><p>Overview note</p></div>' },
      ],
      phrases: [
        {
          quote: '  conduct an inquest immediately ',
          startOffset: 29,
          endOffset: 59,
          hex_color: '#c6e2ca',
          tags: ['Criminal Procedure', 'Rule 112'],
          notes: [
            { note_html: '<div data-note-type="general" data-source-folder-id="f-1"><p>Must be immediate</p></div>' },
            { note_html: '<div data-note-type="general" data-source-folder-id="f-2"><p>Distinct folder note</p></div>' },
          ],
        },
      ],
    });

    assert.equal(merged.id, first.id);
    assert.equal(merged.phrases.length, 1);
    assert.deepEqual(merged.phrases[0].tags, ['Criminal Procedure', 'Rule 112']);
    assert.equal(merged.phrases[0].notes.length, 2, 'Duplicate folderId+text note deduped; distinct folder kept');
    assert.equal(merged.overview_notes.length, 2);

    const cached = getCachedAmendmentsForPdfSync('pdf-roc');
    assert.equal(cached.length, 1);
    assert.ok(_dispatchedEvents.some(ev => ev.type === 'la:amendments-changed' && ev.detail?.pdfId === 'pdf-roc'));
  });

  it('updateAmendmentPhrase and deleteAmendmentPhrase mutate phrases without touching S.annotations', async () => {
    const saved = await upsertCodalAmendment({
      id: 'am-p1',
      pdf_file_id: 'pdf-roc',
      provision_key: 'rule:112|section:6',
      provision_label: 'Rule 112, Sec. 6',
      amended_text: 'Preliminary investigation is required.',
      phrases: [
        { id: 'ph-1', quote: 'Preliminary investigation', startOffset: 0, endOffset: 25, hex_color: '#c9a84c', tags: [], notes: [] },
      ],
    });

    const updated = await updateAmendmentPhrase('pdf-roc', saved.id, 'ph-1', (ph) => ({
      ...ph,
      hex_color: '#5ca473',
      tags: ['Remedial'],
      notes: [{ id: 'n-1', note_html: '<p>Added via panel</p>', order_index: 0, created_at: '2026-12-15T00:00:00Z' }],
    }));

    assert.equal(updated.phrases[0].hex_color, '#5ca473');
    assert.deepEqual(updated.phrases[0].tags, ['Remedial']);
    assert.equal(updated.phrases[0].notes.length, 1);
    assert.equal(S.annotations.length, 0);
    assert.equal(globalThis.localStorage.getItem('local_anns_pdf-roc'), null);

    const afterDel = await deleteAmendmentPhrase('pdf-roc', saved.id, 'ph-1');
    assert.equal(afterDel.phrases.length, 0);
  });

  it('drawPageAmendments, openAmendmentCard, closeAmendmentCard, and deleteCodalAmendment render and clean up', async () => {
    setupCardDom();
    const annOv = makeMockNode({ className: 'ann-ov' });
    S.pages[14] = { rendered: true, annOv };

    const saved = await upsertCodalAmendment({
      id: 'am-ui-1',
      pdf_file_id: 'pdf-roc',
      provision_key: 'rule:112|section:6',
      provision_label: 'Rule 112, Sec. 6',
      amendment_source: 'DOJ DC No. 15, s. 2024',
      page: 14,
      anchor_rects: [{ x: 0.1, y: 0.2, w: 0.8, h: 0.1, n: 1 }],
      amended_text: 'Updated text with highlighted phrase here.',
      phrases: [{ id: 'ph-a', quote: 'highlighted phrase', startOffset: 18, endOffset: 36, hex_color: '#f2df8d', tags: [], notes: [] }],
      overview_notes: [{ id: 'ov-1', note_html: '<div data-note-type="general" data-source-topic="CrimPro"><p>Summary note</p></div>' }],
      dim_old_text: true,
    });

    drawPageAmendments(14);
    const layers = annOv.querySelectorAll('.amend-layer');
    assert.equal(layers.length, 1);
    const badges = layers[0].querySelectorAll('.amend-badge');
    const veils = layers[0].querySelectorAll('.amend-dim-veil');
    assert.equal(badges.length, 1);
    assert.equal(badges[0].textContent, 'AMENDED · Rule 112, Sec. 6');
    assert.equal(veils.length, 1);
    assert.equal(veils[0].style.pointerEvents, 'none');

    // Opening card via badge click populates card DOM
    badges[0].dispatchClick();
    const card = mockDomById.get('codal-amend-card');
    const title = mockDomById.get('codal-amend-card-title');
    const body = mockDomById.get('codal-amend-card-body');
    const overview = mockDomById.get('codal-amend-card-overview');
    assert.equal(card.hidden, false);
    assert.ok(card.classList.contains('open'));
    assert.equal(title.textContent, 'Rule 112, Sec. 6');
    assert.ok(body.innerHTML.includes('class="amend-hl"'));
    assert.ok(body.innerHTML.includes('data-phrase-id="ph-a"'));
    assert.equal(overview.hidden, false);

    // Deleting the open amendment closes the floating card and removes badge
    const removed = await deleteCodalAmendment('pdf-roc', saved.id);
    assert.equal(removed, true);
    assert.equal(card.hidden, true);
    assert.equal(annOv.querySelectorAll('.amend-layer').length, 0);

    // Re-opening & explicit closeAmendmentCard
    openAmendmentCard(saved);
    assert.equal(card.hidden, false);
    closeAmendmentCard();
    assert.equal(card.hidden, true);
  });
});

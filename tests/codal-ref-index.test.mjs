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

function makeFakeQuery() {
  const chain = {
    select() { return chain; },
    eq() { return chain; },
    upsert() { return Promise.resolve({ data: null, error: null }); },
    update() { return chain; },
    maybeSingle() { return Promise.resolve({ data: null, error: null }); },
    then(resolve) { return Promise.resolve({ data: [], error: null }).then(resolve); },
  };
  return chain;
}

const mockDomById = new Map();
function makeMockEl(id) {
  const classes = new Set();
  const attrs = new Map();
  const el = {
    id,
    textContent: '',
    innerHTML: '',
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    title: '',
    style: {},
    children: [],
    classList: {
      add(...cs) { cs.forEach(c => classes.add(c)); },
      remove(...cs) { cs.forEach(c => classes.delete(c)); },
      contains(c) { return classes.has(c); },
      toggle(c, f) { if (f === undefined ? !classes.has(c) : f) { classes.add(c); return true; } classes.delete(c); return false; },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    addEventListener() {},
    removeEventListener() {},
    querySelector(sel) {
      if (sel === '.folder-doc-ref-pill__label') return el._labelEl || null;
      return null;
    },
    appendChild(c) { el.children.push(c); return c; },
  };
  return el;
}

const pillEl = makeMockEl('folder-doc-ref-pill');
pillEl._labelEl = makeMockEl('folder-doc-ref-pill-label');
mockDomById.set('folder-doc-ref-pill', pillEl);

globalThis.document = {
  getElementById(id) { return mockDomById.get(id) || null; },
  createElement(tag) { return makeMockEl(tag); },
  addEventListener() {},
  removeEventListener() {},
  body: makeMockEl('body'),
};

globalThis.supabase = {
  createClient() {
    return { from: () => makeFakeQuery() };
  },
};

globalThis.window = {
  APP_CONFIG: {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_KEY: 'anon-key',
    GOOGLE_CLIENT_ID: 'client-id',
  },
  supabase: globalThis.supabase,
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

after(() => {
  for (const t of _activeIntervals) clearInterval(t);
  for (const t of _activeTimeouts) clearTimeout(t);
});

const { S } = await import('../src/state.js');
const {
  resolveDefaultRefPdfForFolder,
  setSubjectDefaultRefPdf,
  setFolderDefaultRefPdf,
  clearFolderDefaultRefPdf,
  updateFolderDocRefPill,
  ensurePdfProvisionIndex,
  ensurePdfBacklinksIndex,
  updateFolderBacklinksForFolder,
  getBacklinksForHighlight,
  getCachedProvisionTextPages,
  _resetCodalRefMemForTest,
} = await import('../src/codal-ref.js');

describe('Task 4: src/codal-ref.js — Default Reference PDF & Backlink Indexer', () => {
  beforeEach(() => {
    globalThis.localStorage.clear();
    dispatchedEvents.length = 0;
    if (typeof _resetCodalRefMemForTest === 'function') _resetCodalRefMemForTest();

    S.subjects = [
      { id: 'subj_torts', name: 'Torts' },
      { id: 'subj_sales', name: 'Sales' },
      { id: 'subj_arch', name: 'Archived Old Subject' },
    ];
    S.archivedSubjects = new Set(['subj_arch']);
    S.pdfs = [
      { id: 'pdf_1786177138060', name: 'Civil Code', subject_id: 'subj_torts', folder_id: 'fold_damages', linked_pdf_id: null },
      { id: 'pdf_sales_cc_link', name: 'Civil Code', subject_id: 'subj_sales', folder_id: 'fold_sales_root', linked_pdf_id: 'pdf_1786177138060' },
      { id: 'pdf_rtl', name: 'Special Law', subject_id: 'subj_torts', folder_id: 'fold_damages', linked_pdf_id: null },
    ];
    S.folders = [
      { id: 'fold_damages', name: 'Damages', subject_id: 'subj_torts', parent_folder_id: null },
      { id: 'fold_actual', name: 'Actual or Compensatory', subject_id: 'subj_torts', parent_folder_id: 'fold_damages' },
      { id: 'fold_earning', name: 'Earning capacity', subject_id: 'subj_torts', parent_folder_id: 'fold_actual' },
      { id: 'fold_sales_root', name: 'Perfection', subject_id: 'subj_sales', parent_folder_id: null },
      { id: 'fold_arch_1', name: 'Old Notes', subject_id: 'subj_arch', parent_folder_id: null },
    ];
    S.folderNotesMap = {
      fold_earning: true,
      fold_actual: true,
      fold_arch_1: true,
    };
    S.codalDefaultPdfs = { updatedAt: 0, subjects: {}, folders: {} };
    S.activeFolderId = null;
    S.activeFolderDoc = null;
    S.curPDF = null;
  });

  it('1. setSubjectDefaultRefPdf canonicalizes a linked PDF shortcut (linked_pdf_id) before saving', async () => {
    await setSubjectDefaultRefPdf('subj_sales', S.pdfs[1]); // pdf_sales_cc_link -> pdf_1786177138060
    assert.equal(S.codalDefaultPdfs.subjects.subj_sales, 'pdf_1786177138060');

    const resolved = resolveDefaultRefPdfForFolder('fold_sales_root');
    assert.ok(resolved);
    assert.equal(resolved.truePdfId, 'pdf_1786177138060');
    assert.equal(resolved.pdf.id, 'pdf_1786177138060');
    assert.equal(resolved.source, 'subject');
  });

  it('2. resolveDefaultRefPdfForFolder inherits Subject default, honors Folder override, and reverts on clearFolderDefaultRefPdf', async () => {
    await setSubjectDefaultRefPdf('subj_torts', 'pdf_1786177138060');

    // Inherit from Subject
    let res = resolveDefaultRefPdfForFolder('fold_earning');
    assert.equal(res.truePdfId, 'pdf_1786177138060');
    assert.equal(res.source, 'subject');

    // Override on parent folder with S.activeFolderId active -> pill auto-refreshes without explicit arg
    S.activeFolderId = 'fold_earning';
    await setFolderDefaultRefPdf('fold_actual', 'pdf_rtl');
    res = resolveDefaultRefPdfForFolder('fold_earning');
    assert.equal(res.truePdfId, 'pdf_rtl');
    assert.equal(res.source, 'folder');
    assert.equal(res.sourceId, 'fold_actual');

    assert.equal(pillEl._labelEl.textContent, 'Ref: Special Law');
    assert.equal(pillEl.classList.contains('has-ref'), true);

    // Clear override -> reverts to Subject default and auto-refreshes pill via S.activeFolderId
    await clearFolderDefaultRefPdf('fold_actual');
    res = resolveDefaultRefPdfForFolder('fold_earning');
    assert.equal(res.truePdfId, 'pdf_1786177138060');
    assert.equal(res.source, 'subject');
    assert.equal(pillEl._labelEl.textContent, 'Ref: Civil Code');
  });

  it('3. updateFolderBacklinksForFolder parses mentions, removes stale ones on edit, and getBacklinksForHighlight sorts exactPar first while rejecting prose', async () => {
    await setSubjectDefaultRefPdf('subj_torts', 'pdf_1786177138060');

    // Seed provision text pages via ensurePdfProvisionIndex with mocked text index
    const fakePages = [
      'Art. 2205. Damages may be recovered:\n(1) For loss or impairment of earning capacity in cases of temporary or permanent personal injury;\n(2) For injury to business standing or commercial credit.',
    ];
    const cacheStore = new Map();
    const deps = {
      getCodalRefCache: async (k) => cacheStore.get(k) || null,
      setCodalRefCache: async (rec) => { cacheStore.set(rec.key, rec); return true; },
      getCachedPdfTextIndex: async () => ({
        pdf_id: 'pdf_1786177138060',
        total_pages: 1,
        pages: fakePages,
        updated_at: 1000,
      }),
    };

    const provIdx = await ensurePdfProvisionIndex('pdf_1786177138060', { deps });
    assert.ok(provIdx.provisions['article:2205']);
    assert.deepEqual(getCachedProvisionTextPages('pdf_1786177138060'), fakePages);

    // Add general mention in fold_actual and exact paragraph (1) mention in fold_earning
    await updateFolderBacklinksForFolder(
      'fold_actual',
      '<p>Overview of Art. 2205 damages and Art. 2219 moral damages.</p>',
      { deps },
    );
    await updateFolderBacklinksForFolder(
      'fold_earning',
      '<ul><li>Under Art. 2205(1), net earning capacity is recoverable.</li></ul>',
      { deps },
    );

    // Hovering paragraph (1) anchor must put fold_earning (exactPar: true) BEFORE fold_actual (exactPar: false)
    const parBl = getBacklinksForHighlight(
      { highlighted_text: '(1) For loss or impairment of earning capacity', page: 1 },
      'pdf_1786177138060',
    );
    assert.ok(parBl);
    assert.equal(parBl.provisionKey, 'article:2205');
    assert.equal(parBl.par, '1');
    assert.equal(parBl.mentions.length, 2);
    assert.equal(parBl.mentions[0].folderId, 'fold_earning');
    assert.equal(parBl.mentions[0].exactPar, true);
    assert.equal(parBl.mentions[1].folderId, 'fold_actual');
    assert.equal(parBl.mentions[1].exactPar, false);

    // Arbitrary prose highlight strictly returns null
    const proseBl = getBacklinksForHighlight(
      { highlighted_text: 'the plaintiff must prove bad faith', page: 1 },
      'pdf_1786177138060',
    );
    assert.equal(proseBl, null);

    // Delete Art. 2219 citation from fold_actual -> stale mention must be removed
    let art2219Bl = getBacklinksForHighlight(
      { highlighted_text: 'Art. 2219.', page: 1 },
      'pdf_1786177138060',
    );
    assert.ok(art2219Bl);
    assert.equal(art2219Bl.mentions.length, 1);

    await updateFolderBacklinksForFolder(
      'fold_actual',
      '<p>Overview of Art. 2205 damages only.</p>',
      { deps },
    );
    art2219Bl = getBacklinksForHighlight(
      { highlighted_text: 'Art. 2219.', page: 1 },
      'pdf_1786177138060',
    );
    assert.equal(art2219Bl, null);
  });

  it('4. ensurePdfBacklinksIndex skips archived subjects by default and includes them only when includeArchived: true', async () => {
    await setSubjectDefaultRefPdf('subj_torts', 'pdf_1786177138060');
    await setSubjectDefaultRefPdf('subj_arch', 'pdf_1786177138060');

    const loadedFolderIds = [];
    const cacheStore = new Map();
    const deps = {
      getCodalRefCache: async (k) => cacheStore.get(k) || null,
      setCodalRefCache: async (rec) => { cacheStore.set(rec.key, rec); return true; },
      getCachedPdfTextIndex: async () => null,
      loadFolderNotes: async (fid) => {
        loadedFolderIds.push(fid);
        if (fid === 'fold_earning') return '<p>Active mention of Art. 2205.</p>';
        if (fid === 'fold_actual') return '<p>No article mentioned here.</p>';
        if (fid === 'fold_arch_1') return '<p>Archived mention of Art. 2205.</p>';
        return '';
      },
    };

    // Default scan: must NOT load archived folder fold_arch_1
    const resActive = await ensurePdfBacklinksIndex('pdf_1786177138060', { deps });
    assert.ok(loadedFolderIds.includes('fold_earning'));
    assert.ok(!loadedFolderIds.includes('fold_arch_1'), 'archived subject folder must be skipped by default');
    assert.equal(resActive.mentionsByKey['article:2205'].length, 1);
    assert.equal(resActive.mentionsByKey['article:2205'][0].folderId, 'fold_earning');

    // Explicit includeArchived: true -> loads archived folder and includes its mention
    const resAll = await ensurePdfBacklinksIndex('pdf_1786177138060', { includeArchived: true, deps });
    assert.ok(loadedFolderIds.includes('fold_arch_1'));
    assert.equal(resAll.mentionsByKey['article:2205'].length, 2);
  });
});

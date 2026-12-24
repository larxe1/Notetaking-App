import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

// ═══════════════════════════════════════════════════════════════════════════
// Minimal Browser + DOM Harness (installed BEFORE importing app modules)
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

function matchesSingle(el, sel) {
  if (!el || el.nodeType !== 1 || !sel) return false;
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
  return el.tagName.toLowerCase() === sel.toLowerCase();
}

function createMockElement(tagName = 'DIV', id = '') {
  const classes = new Set();
  const attrs = new Map();
  const listeners = new Map();
  const el = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    id,
    hidden: false,
    disabled: false,
    checked: false,
    type: '',
    title: '',
    textContent: '',
    _innerHTML: '',
    get innerHTML() {
      return el._innerHTML;
    },
    set innerHTML(v) {
      el._innerHTML = String(v ?? '');
      if (el._innerHTML === '') el.children = [];
    },
    style: { cssText: '' },
    dataset: {},
    children: [],
    parentElement: null,
    classList: {
      add(...cs) { cs.forEach(c => classes.add(c)); },
      remove(...cs) { cs.forEach(c => classes.delete(c)); },
      contains(c) { return classes.has(c); },
      toggle(c, f) {
        const next = f === undefined ? !classes.has(c) : Boolean(f);
        if (next) classes.add(c);
        else classes.delete(c);
        return next;
      },
    },
    set className(val) {
      classes.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    },
    get className() {
      return Array.from(classes).join(' ');
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    appendChild(child) {
      if (child) {
        child.parentElement = el;
        el.children.push(child);
      }
      return child;
    },
    prepend(...nodes) {
      for (const child of nodes.reverse()) {
        if (child) {
          child.parentElement = el;
          el.children.unshift(child);
        }
      }
    },
    remove() {
      if (el.parentElement) {
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
        el.parentElement = null;
      }
    },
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
    dispatchEvent(evt) {
      const list = listeners.get(evt?.type) || [];
      for (const fn of [...list]) fn(evt);
    },
    click() {
      el.dispatchEvent({ type: 'click', target: el, stopPropagation() {} });
    },
    querySelector(sel) {
      for (const ch of el.children) {
        if (matchesSingle(ch, sel)) return ch;
        const found = ch.querySelector?.(sel);
        if (found) return found;
      }
      if (el.id === 'ap-tags-container' && (sel === '#ap-tag-input' || sel === '#ap-btn-add-tag' || sel === '#ap-quick-tag-select')) {
        return createMockElement('INPUT', sel.slice(1));
      }
      if (el.classList.contains('note-card')) {
        if (sel === '.note-topic-chip' && el._innerHTML.includes('class="note-topic-chip"')) {
          return createMockElement('BUTTON');
        }
        if (sel === '.note-act-btn.edit-btn' || sel === '.note-act-btn.del') {
          return createMockElement('BUTTON');
        }
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      for (const ch of el.children) {
        if (matchesSingle(ch, sel)) out.push(ch);
        if (ch.querySelectorAll) out.push(...ch.querySelectorAll(sel));
      }
      return out;
    },
  };
  return el;
}

const domById = new Map();
const windowListeners = new Map();

globalThis.window = {
  APP_CONFIG: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_KEY: 'anon' },
  addEventListener(type, fn) {
    if (!windowListeners.has(type)) windowListeners.set(type, []);
    windowListeners.get(type).push(fn);
  },
  removeEventListener(type, fn) {
    const list = windowListeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  },
  dispatchEvent(evt) {
    const list = windowListeners.get(evt?.type) || [];
    for (const fn of [...list]) fn(evt);
  },
  innerWidth: 1280,
};

globalThis.document = {
  getElementById(id) { return domById.get(id) || null; },
  createElement(tag) { return createMockElement(tag); },
  querySelectorAll() { return []; },
  addEventListener() {},
  removeEventListener() {},
  body: createMockElement('BODY', 'body'),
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

globalThis.supabase = {
  createClient() {
    return { from: () => makeFakeQuery() };
  },
};

const { S } = await import('../src/state.js');
const {
  _resetCodalRefMemForTest,
  ensurePdfProvisionIndex,
  ensurePdfBacklinksIndex,
  updateFolderBacklinksForFolder,
} = await import('../src/codal-ref.js');
const {
  wrapNoteWithSourceMeta,
  parseNoteSourceMeta,
} = await import('../src/codal-ref-engine.js');
const {
  getNoteBody,
  buildAnnTooltipHtmlForTest,
  openAnnPanel,
  renderAnnPanelBacklinks,
} = await import('../src/annotate.js');

after(() => {
  for (const t of _activeIntervals) clearInterval(t);
  for (const t of _activeTimeouts) clearTimeout(t);
});

describe('Task 6: PDF Highlight Backlinks & Topic Chip Rendering', () => {
  const memRefCache = new Map();
  const memTextIndex = new Map();

  function makeDeps(pageTexts) {
    memTextIndex.set('pdf_civil', {
      id: 'pdf_civil',
      pages: pageTexts,
    });
    return {
      getCodalRefCache: async (k) => memRefCache.get(k) || null,
      setCodalRefCache: async (rec) => { memRefCache.set(rec.key, rec); return true; },
      getCachedPdfTextIndex: async (id) => memTextIndex.get(id) || null,
      setCachedPdfTextIndex: async (id, pages) => { memTextIndex.set(id, { id, pages }); },
      loadFolderNotes: async () => '',
    };
  }

  beforeEach(() => {
    localStorage.clear();
    memRefCache.clear();
    memTextIndex.clear();
    domById.clear();
    _resetCodalRefMemForTest();

    domById.set('ann-panel', createMockElement('DIV', 'ann-panel'));
    domById.set('ap-ex', createMockElement('DIV', 'ap-ex'));
    domById.set('ap-nav-label', createMockElement('SPAN', 'ap-nav-label'));
    domById.set('ap-colors', createMockElement('DIV', 'ap-colors'));
    domById.set('ann-backlinks-section', createMockElement('DIV', 'ann-backlinks-section'));
    domById.set('ann-notes', createMockElement('DIV', 'ann-notes'));
    domById.set('note-editor', createMockElement('DIV', 'note-editor'));
    domById.set('badge-general', createMockElement('SPAN', 'badge-general'));
    domById.set('badge-case', createMockElement('SPAN', 'badge-case'));
    domById.set('btn-add-note', createMockElement('BUTTON', 'btn-add-note'));

    S.pdfs = [{ id: 'pdf_civil', name: 'Civil Code.pdf', drive_id: 'drv_1' }];
    S.curPDF = S.pdfs[0];
    S.subjects = [{ id: 'subj_damages', name: 'Torts & Damages' }];
    S.folders = [
      { id: 'fold_parent', subject_id: 'subj_damages', parent_folder_id: null, name: 'Actual or Compensatory' },
      {
        id: 'fold_1',
        subject_id: 'subj_damages',
        parent_folder_id: 'fold_parent',
        name: 'Earning capacity',
        notes: '<p>Under Art. 2205(1), loss or impairment of earning capacity is recoverable.</p>',
      },
      {
        id: 'fold_2',
        subject_id: 'subj_damages',
        parent_folder_id: 'fold_parent',
        name: 'Business standing',
        notes: '<p>Art. 2205 also covers injury to business standing or commercial credit.</p>',
      },
    ];
    S.codalDefaultPdfs = {
      subjects: { subj_damages: 'pdf_civil' },
      folders: {},
    };
    S.archivedSubjects = new Set();
    S.semesters = { updatedAt: 0, activeTermId: null, terms: [], coreCodalSubjectIds: [] };
    S.annotations = [];
    S.selAnn = null;
  });

  it('shows "Mentioned in Folder Notes (2)" in tooltip for eligible provision highlight with 0 own notes', async () => {
    const deps = makeDeps([
      'Art. 2205. Damages may be recovered:\n(1) For loss or impairment of earning capacity in cases of temporary or permanent personal injury;\n(2) For injury to the plaintiff\'s business standing or commercial credit.',
    ]);
    await ensurePdfProvisionIndex('pdf_civil', { deps });
    await ensurePdfBacklinksIndex('pdf_civil', { deps });

    const ann = {
      id: 'ann_art2205',
      pdf_file_id: 'pdf_civil',
      page: 1,
      highlighted_text: 'Art. 2205.',
      notes: [],
      hex_color: '#c9a84c',
    };

    const html = buildAnnTooltipHtmlForTest(ann);
    assert.ok(html.length > 0, 'tooltip HTML must not be empty when backlinks exist');
    assert.ok(html.includes('Mentioned in Folder Notes (2)'), `expected Mentioned in Folder Notes (2) in: ${html}`);
    assert.ok(html.includes('Actual or Compensatory › Earning capacity'));
    assert.ok(html.includes('Actual or Compensatory › Business standing'));
    assert.ok(html.includes('loss or impairment of earning capacity'));
  });

  it('returns empty tooltip HTML "" for arbitrary prose highlight with 0 own notes (zero backlink leakage)', async () => {
    const deps = makeDeps([
      'Art. 2205. Damages may be recovered when the defendant acted in bad faith.',
    ]);
    await ensurePdfProvisionIndex('pdf_civil', { deps });
    await ensurePdfBacklinksIndex('pdf_civil', { deps });

    const proseAnn = {
      id: 'ann_prose',
      pdf_file_id: 'pdf_civil',
      page: 1,
      highlighted_text: 'the defendant acted in bad faith',
      notes: [],
      hex_color: '#c9a84c',
    };

    const html = buildAnnTooltipHtmlForTest(proseAnn);
    assert.equal(html, '');
  });

  it('resolves paragraph anchor "(1)" via preceding page text and truncates tooltip after top 3 mentions', async () => {
    S.folders.push(
      {
        id: 'fold_3',
        subject_id: 'subj_damages',
        parent_folder_id: 'fold_parent',
        name: 'Personal injury',
        notes: '<p>Compare Art. 2205(1) with permanent disability tables.</p>',
      },
      {
        id: 'fold_4',
        subject_id: 'subj_damages',
        parent_folder_id: 'fold_parent',
        name: 'Computation formula',
        notes: '<p>Life expectancy under Art. 2205(1) uses 2/3 x (80 - age).</p>',
      },
    );

    const deps = makeDeps([
      'Art. 2205. Damages may be recovered:\n(1) For loss or impairment of earning capacity in cases of temporary or permanent personal injury;\n(2) For injury to business standing.',
    ]);
    await ensurePdfProvisionIndex('pdf_civil', { deps });
    await ensurePdfBacklinksIndex('pdf_civil', { deps });

    const parAnn = {
      id: 'ann_par1',
      pdf_file_id: 'pdf_civil',
      page: 1,
      highlighted_text: '(1) For loss or impairment of earning capacity',
      rects: [{ page: 1, x: 0.1, y: 0.35, w: 0.6, h: 0.04 }],
      notes: [],
      hex_color: '#c9a84c',
    };

    const html = buildAnnTooltipHtmlForTest(parAnn);
    assert.ok(html.includes('Mentioned in Folder Notes (4)'));
    assert.ok(html.includes('+ 1 more (click highlight to view'));
  });

  it('invalidates tooltip cache when la:codal-backlinks-updated is dispatched', async () => {
    const deps = makeDeps([
      'Art. 2206. The amount of damages for death caused by a crime shall be at least three thousand pesos.',
    ]);
    await ensurePdfProvisionIndex('pdf_civil', { deps });
    await ensurePdfBacklinksIndex('pdf_civil', { deps });

    const ann = {
      id: 'ann_art2206',
      pdf_file_id: 'pdf_civil',
      page: 1,
      highlighted_text: 'Art. 2206.',
      notes: [],
      hex_color: '#c9a84c',
    };

    assert.equal(buildAnnTooltipHtmlForTest(ann), '');

    await updateFolderBacklinksForFolder(
      'fold_1',
      '<p>Art. 2206 governs civil indemnity for death.</p>',
      { deps },
    );

    const updatedHtml = buildAnnTooltipHtmlForTest(ann);
    assert.ok(updatedHtml.includes('Mentioned in Folder Notes (1)'));
    assert.ok(updatedHtml.includes('civil indemnity for death'));
  });

  it('renders #ann-backlinks-section in openAnnPanel for eligible highlight and hides for prose highlight', async () => {
    const deps = makeDeps([
      'Art. 2205. Damages may be recovered:\n(1) For loss or impairment of earning capacity.',
    ]);
    await ensurePdfProvisionIndex('pdf_civil', { deps });
    await ensurePdfBacklinksIndex('pdf_civil', { deps });

    const provAnn = {
      id: 'ann_panel_prov',
      pdf_file_id: 'pdf_civil',
      page: 1,
      highlighted_text: 'Art. 2205.',
      notes: [],
      hex_color: '#c9a84c',
    };
    S.annotations = [provAnn];

    openAnnPanel(provAnn);
    const sec = domById.get('ann-backlinks-section');
    assert.equal(sec.hidden, false);
    const items = sec.querySelectorAll('.ann-backlink-item');
    assert.equal(items.length, 2);

    const toggleBtn = sec.querySelector('.ann-backlinks__toggle');
    const listEl = sec.querySelector('.ann-backlinks__list');
    assert.ok(toggleBtn && listEl);
    assert.equal(listEl.hidden, false);
    toggleBtn.click();
    assert.equal(listEl.hidden, true);

    const proseAnn = {
      id: 'ann_panel_prose',
      pdf_file_id: 'pdf_civil',
      page: 1,
      highlighted_text: 'the defendant acted in bad faith',
      notes: [],
      hex_color: '#c9a84c',
    };
    S.annotations.push(proseAnn);
    renderAnnPanelBacklinks(proseAnn);
    assert.equal(sec.hidden, true);
  });

  it('round-trips wrapNoteWithSourceMeta -> getNoteBody -> parseNoteSourceMeta cleanly', () => {
    const rawBody = '<ul><li>Art. 2205(1) applies to permanent disability.</li></ul>';
    const wrapped = wrapNoteWithSourceMeta(rawBody, {
      folderId: 'fold_1',
      topic: 'Actual or Compensatory › Earning capacity',
      type: 'general',
    });

    const cleanBody = getNoteBody({ note_html: wrapped });
    assert.equal(cleanBody, rawBody);
    assert.ok(!cleanBody.includes('data-note-type'));
    assert.ok(!cleanBody.includes('data-source-folder-id'));

    const meta = parseNoteSourceMeta(wrapped);
    assert.deepEqual(meta, {
      folderId: 'fold_1',
      topic: 'Actual or Compensatory › Earning capacity',
    });
  });

  it('renders clickable .note-topic-chip badge in renderNotes when note has source metadata', () => {
    const wrapped = wrapNoteWithSourceMeta('<p>Under Art. 2205(1), earning capacity is recoverable.</p>', {
      folderId: 'fold_1',
      topic: 'Actual or Compensatory › Earning capacity',
      type: 'general',
    });
    const ann = {
      id: 'ann_chip',
      pdf_file_id: 'pdf_civil',
      page: 1,
      highlighted_text: 'Art. 2205.',
      notes: [{ id: 'n_1', note_html: wrapped }],
      hex_color: '#c9a84c',
    };
    S.annotations = [ann];

    openAnnPanel(ann);
    const notesEl = domById.get('ann-notes');
    const noteCard = notesEl.children.find(c => c.classList?.contains('note-card'));
    assert.ok(noteCard, 'note card must be rendered in #ann-notes');
    assert.ok(noteCard.innerHTML.includes('class="note-topic-chip"'), 'note card must render .note-topic-chip');
    assert.ok(noteCard.innerHTML.includes('Actual or Compensatory › Earning capacity'));
    assert.ok(noteCard.innerHTML.includes('data-source-folder-id="fold_1"'));
  });

  it('renders Current Semester vs collapsible Past Semesters grouping and "+ N mentions from past semesters" tooltip note', async () => {
    S.subjects.push({ id: 'subj_past', name: 'Obligations & Contracts' });
    S.archivedSubjects = new Set(['subj_past']);
    S.semesters = {
      updatedAt: 999,
      activeTermId: 'term_now',
      terms: [
        { id: 'term_now', name: '2Y Sem 2', archived: false, createdAt: 500, archivedAt: null, subjectIds: ['subj_damages'] },
        { id: 'term_old', name: '1Y Sem 2', archived: true, createdAt: 100, archivedAt: 200, subjectIds: ['subj_past'] },
      ],
      coreCodalSubjectIds: [],
    };
    S.codalDefaultPdfs.subjects.subj_past = 'pdf_civil';
    S.folders.push({
      id: 'fold_past_1',
      subject_id: 'subj_past',
      parent_folder_id: null,
      name: 'Remedies',
      notes: '<p>Compare Art. 2205 with Art. 1170 damages.</p>',
    });

    const deps = makeDeps([
      'Art. 2205. Damages may be recovered.',
    ]);
    await ensurePdfProvisionIndex('pdf_civil', { deps });
    await ensurePdfBacklinksIndex('pdf_civil', { includeArchived: true, deps });

    const ann = {
      id: 'ann_cross_sem',
      pdf_file_id: 'pdf_civil',
      page: 1,
      highlighted_text: 'Art. 2205.',
      notes: [],
      hex_color: '#c9a84c',
    };

    // Tooltip shows active mentions + muted past semesters note
    const tipHtml = buildAnnTooltipHtmlForTest(ann);
    assert.ok(tipHtml.includes('Mentioned in Folder Notes (2)'), `expected active count 2 in: ${tipHtml}`);
    assert.ok(tipHtml.includes('class="ann-tip-past-note"'), `expected .ann-tip-past-note in: ${tipHtml}`);
    assert.ok(tipHtml.includes('+ 1 mention from past semesters'), `expected singular past mention note in: ${tipHtml}`);

    // Tooltip cache invalidates when S.semesters.updatedAt / archivedSubjects changes
    S.archivedSubjects = new Set(['subj_past', 'subj_damages']);
    S.semesters = { ...S.semesters, updatedAt: 1001 };
    const tipAfterMove = buildAnnTooltipHtmlForTest(ann);
    assert.ok(tipAfterMove.includes('+ 3 mentions from past semesters'), `expected plural 3 past mentions in: ${tipAfterMove}`);
    assert.ok(!tipAfterMove.includes('Mentioned in Folder Notes (2)'), 'active header must disappear when all mentions are archived');

    // Restore active state for side panel check
    S.archivedSubjects = new Set(['subj_past']);
    S.semesters = { ...S.semesters, updatedAt: 1002 };

    openAnnPanel(ann);
    const sec = domById.get('ann-backlinks-section');
    assert.equal(sec.hidden, false);

    const currentGroup = sec.querySelector('.ann-backlinks__group--current');
    assert.ok(currentGroup, 'expected Current Semester group');
    assert.equal(currentGroup.querySelector('.backlinks-group-hdr')?.textContent, 'Current Semester (2)');
    assert.equal(currentGroup.querySelectorAll('.ann-backlink-item').length, 2);

    const pastDetails = sec.querySelector('.backlinks-past-details');
    assert.ok(pastDetails, 'expected collapsible .backlinks-past-details');
    assert.equal(pastDetails.open, false, 'Past Semesters must default collapsed');
    assert.equal(pastDetails.querySelector('.backlinks-past-summary')?.textContent, 'Past Semesters (1)');
    assert.equal(pastDetails.querySelector('.backlinks-term-subhdr')?.textContent, '1Y Sem 2 (1)');
    const archivedItems = pastDetails.querySelectorAll('.ann-backlink-item');
    assert.equal(archivedItems.length, 1);
    assert.ok(archivedItems[0].querySelector('.ann-backlink-folder')?.textContent.includes('Obligations & Contracts · Remedies'));

    // Expanding Past Semesters then collapsing/expanding outer toggle must keep live count (3)
    const toggleBtn = sec.querySelector('.ann-backlinks__toggle');
    assert.ok(toggleBtn.textContent.includes('(2)'));
    pastDetails.open = true;
    pastDetails.dispatchEvent({ type: 'toggle' });
    assert.ok(toggleBtn.textContent.includes('(3)'), `expected live count (3) after expanding Past Semesters, got: ${toggleBtn.textContent}`);
    toggleBtn.click(); // collapse
    assert.ok(toggleBtn.textContent.includes('(3)'), `expected live count (3) after collapsing outer toggle, got: ${toggleBtn.textContent}`);
    toggleBtn.click(); // expand
    assert.ok(toggleBtn.textContent.includes('(3)'), `expected live count (3) after re-expanding outer toggle, got: ${toggleBtn.textContent}`);
  });
});

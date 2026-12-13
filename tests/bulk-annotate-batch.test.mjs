import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

// ═══════════════════════════════════════════════════════════════════════════
// Minimal Browser + DOM + Supabase Mock Harness (installed BEFORE app imports)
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
    textContent: '',
    _innerHTML: '',
    get innerHTML() { return el._innerHTML; },
    set innerHTML(v) {
      el._innerHTML = String(v ?? '');
      if (el._innerHTML === '') el.children = [];
    },
    style: { cssText: '', setProperty() {} },
    dataset: {},
    children: [],
    firstChild: null,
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
    get className() { return Array.from(classes).join(' '); },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    appendChild(child) {
      if (child) {
        child.parentElement = el;
        el.children.push(child);
        if (!el.firstChild) el.firstChild = child;
      }
      return child;
    },
    insertBefore(child, ref) {
      if (child) {
        child.parentElement = el;
        if (ref) {
          const idx = el.children.indexOf(ref);
          if (idx >= 0) el.children.splice(idx, 0, child);
          else el.children.push(child);
        } else {
          el.children.push(child);
        }
        el.firstChild = el.children[0] || null;
      }
      return child;
    },
    remove() {},
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener() {},
    dispatchEvent(evt) {
      const list = listeners.get(evt?.type) || [];
      for (const fn of [...list]) fn(evt);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  return el;
}

const domById = new Map();
const windowListeners = new Map();
const dispatchedEvents = [];

globalThis.window = {
  APP_CONFIG: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_KEY: 'anon' },
  addEventListener(type, fn) {
    if (!windowListeners.has(type)) windowListeners.set(type, []);
    windowListeners.get(type).push(fn);
  },
  removeEventListener() {},
  dispatchEvent(evt) {
    dispatchedEvents.push(evt);
    const list = windowListeners.get(evt?.type) || [];
    for (const fn of [...list]) fn(evt);
  },
  innerWidth: 1280,
};

globalThis.document = {
  getElementById(id) { return domById.get(id) || null; },
  createElement(tag) { return createMockElement(tag); },
  createDocumentFragment() { return createMockElement('FRAGMENT'); },
  querySelectorAll() { return []; },
  addEventListener() {},
  removeEventListener() {},
  body: createMockElement('BODY', 'body'),
};

const dbOps = [];
function makeFakeQuery(table) {
  const state = { table, op: null, payload: null, filters: [] };
  const chain = {
    select() { return chain; },
    eq(col, val) { state.filters.push([col, val]); return chain; },
    upsert(data) {
      dbOps.push({ table, op: 'upsert', data });
      return Promise.resolve({ data: null, error: null });
    },
    update(data) {
      state.op = 'update';
      state.payload = data;
      return chain;
    },
    delete() {
      state.op = 'delete';
      return chain;
    },
    maybeSingle() {
      return Promise.resolve({ data: null, error: null });
    },
    then(resolve, reject) {
      if (state.op === 'delete' || state.op === 'update') {
        dbOps.push({ table, op: state.op, data: state.payload, filters: [...state.filters] });
      }
      return Promise.resolve({ data: [], error: null }).then(resolve, reject);
    },
  };
  return chain;
}

globalThis.supabase = {
  createClient() {
    return { from: (table) => makeFakeQuery(table) };
  },
};

const { S } = await import('../src/state.js');
const { flushDebouncedStorageWrites } = await import('../src/storage.js');
const { parseNoteSourceMeta } = await import('../src/codal-ref-engine.js');
const {
  createAnnotationBatch,
  undoAnnotationBatch,
  undoSingleBatchItem,
  mergeDuplicateHighlights,
  deleteSingleNoteFromAnn,
} = await import('../src/annotate.js');

after(() => {
  for (const t of _activeIntervals) clearInterval(t);
  for (const t of _activeTimeouts) clearTimeout(t);
});

describe('Task R2-2: Batch Create, Replace, Undo, Single-Item Undo & Duplicate Merge', () => {
  beforeEach(() => {
    localStorage.clear();
    domById.clear();
    dbOps.length = 0;
    dispatchedEvents.length = 0;

    S.pdfs = [
      { id: 'pdf_open', name: 'Open Case.pdf' },
      { id: 'pdf_ref_true', name: 'Civil Code.pdf' },
      { id: 'pdf_ref_shortcut', name: 'Civil Code (Shortcut)', linked_pdf_id: 'pdf_ref_true' },
    ];
    S.curPDF = S.pdfs[0];
    S.currentPdfId = 'pdf_open';
    S.annotations = [
      {
        id: 'open_ann_1',
        pdf_file_id: 'pdf_open',
        page: 1,
        rects: [{ page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.02 }],
        highlighted_text: 'Open PDF highlight',
        hex_color: '#c9a84c',
        notes: [],
      },
    ];
    const annOv = createMockElement('DIV', 'ann-ov-1');
    S.pages = {
      1: {
        rendered: true,
        viewport: { width: 800, height: 1000 },
        annOv,
      },
    };
    S.selAnn = null;
    S.annCounts = { pdf_open: 1 };
    S.activeColor = '#c9a84c';
  });

  it('inserts and undoes batch onto a non-open linked PDF without overwriting S.annotations or touching open PDF DOM', async () => {
    const targetAnns = [];
    let drawCalled = false;
    S.pages[1].annOv.querySelector = () => {
      drawCalled = true;
      return null;
    };
    S.pages[1].annOv.insertBefore = () => {
      drawCalled = true;
    };

    const result = await createAnnotationBatch([
      {
        key: 'art_2205',
        label: 'Article 2205',
        action: 'create',
        page: 1,
        rects: [{ page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.02 }],
        highlighted_text: 'Article 2205. Damages may be recovered...',
        notes: ['<p>Covers loss of earning capacity and injury to business.</p>'],
      },
    ], {
      targetPdfId: 'pdf_ref_shortcut',
      targetAnnotations: targetAnns,
      sourceFolderId: 'folder_damages',
      sourceTopic: 'Torts > Actual Damages',
      tag: 'Torts > Actual Damages',
      color: '#4ea8de',
    });

    assert.equal(result.targetPdfId, 'pdf_ref_true');
    assert.equal(result.createdAnnIds.length, 1);
    assert.equal(result.totalNotesCreated, 1);
    assert.equal(result.itemResults.length, 1);
    assert.equal(result.itemResults[0].action, 'create');
    assert.equal(result.itemResults[0].tagApplied, 'Torts > Actual Damages');

    // Open PDF state and DOM were NOT touched
    assert.equal(S.annotations.length, 1);
    assert.equal(S.annotations[0].id, 'open_ann_1');
    assert.equal(drawCalled, false);

    // Non-open targetAnnotations & local_anns_pdf_ref_true updated directly
    assert.equal(targetAnns.length, 1);
    assert.equal(targetAnns[0].pdf_file_id, 'pdf_ref_true');
    assert.deepEqual(targetAnns[0].tags, ['Torts > Actual Damages']);
    const meta = parseNoteSourceMeta(targetAnns[0].notes[0].note_html);
    assert.equal(meta.folderId, 'folder_damages');
    assert.equal(meta.topic, 'Torts > Actual Damages');

    // Flush any pending debounced storage writes (including dbCreateAnnotation's timer)
    // and ensure local_anns_pdf_ref_true is NOT overwritten by S.annotations!
    flushDebouncedStorageWrites();
    const cached = JSON.parse(localStorage.getItem('local_anns_pdf_ref_true'));
    assert.equal(cached.length, 1);
    assert.equal(cached[0].id, result.createdAnnIds[0]);

    const changedEvt = dispatchedEvents.find(e => e.type === 'la:annotations-changed');
    assert.equal(changedEvt?.detail?.pdfId, 'pdf_ref_true');
    assert.equal(S.annCounts.pdf_ref_true, 1);

    // Now undo for the non-open PDF
    const undoRes = await undoAnnotationBatch(result, { targetAnnotations: targetAnns });
    assert.equal(undoRes.removedAnns, 1);
    assert.equal(targetAnns.length, 0);
    assert.equal(S.annotations.length, 1);
    assert.equal(S.annotations[0].id, 'open_ann_1');
    assert.equal(S.annCounts.pdf_ref_true, 0);
    assert.deepEqual(JSON.parse(localStorage.getItem('local_anns_pdf_ref_true')), []);
  });

  it('applies opts.tag on append and replace, and avoids double-wrapping notes with data-note-type', async () => {
    const targetAnns = [
      {
        id: 'ann_append',
        pdf_file_id: 'pdf_ref_true',
        page: 2,
        rects: [{ page: 2, x: 0.1, y: 0.1, w: 0.2, h: 0.02 }],
        highlighted_text: 'Article 2199',
        notes: [{ id: 'n_old', annotation_id: 'ann_append', note_html: '<div data-note-type="general" data-source-folder-id="f_other">Other folder</div>', order_index: 0 }],
        tags: [],
      },
      {
        id: 'ann_replace',
        pdf_file_id: 'pdf_ref_true',
        page: 3,
        rects: [{ page: 3, x: 0.1, y: 0.3, w: 0.2, h: 0.02 }],
        highlighted_text: 'Article 2200',
        notes: [{ id: 'n_same', annotation_id: 'ann_replace', note_html: '<div data-note-type="general" data-source-folder-id="f_cur">Old same folder</div>', order_index: 0 }],
        tags: [],
      },
    ];

    const res = await createAnnotationBatch([
      {
        key: 'k_append',
        action: 'append',
        existingAnnId: 'ann_append',
        notes: ['<div data-note-type="case"><p>Case digest already wrapped</p></div>'],
      },
      {
        key: 'k_replace',
        action: 'replace',
        existingAnnId: 'ann_replace',
        notes: ['<p>Fresh folder note</p>'],
      },
    ], {
      targetPdfId: 'pdf_ref_true',
      targetAnnotations: targetAnns,
      sourceFolderId: 'f_cur',
      sourceTopic: 'Damages',
      tag: 'Damages',
    });

    assert.deepEqual(targetAnns[0].tags, ['Damages']);
    assert.deepEqual(targetAnns[1].tags, ['Damages']);
    assert.equal(res.itemResults[0].tagApplied, 'Damages');
    assert.equal(res.itemResults[1].tagApplied, 'Damages');

    // Existing case-wrapped note was NOT overwritten/double-wrapped
    assert.equal(targetAnns[0].notes.length, 2);
    assert.equal(targetAnns[0].notes[1].note_html, '<div data-note-type="case"><p>Case digest already wrapped</p></div>');

    // Fresh general note WAS wrapped
    const wrappedMeta = parseNoteSourceMeta(targetAnns[1].notes[0].note_html);
    assert.equal(wrappedMeta.folderId, 'f_cur');
    assert.equal(wrappedMeta.topic, 'Damages');
  });

  it('replace deletes ONLY same-folder general notes when present (preserving case & other-folder notes), else deletes all general notes keeping case notes, and undo restores them', async () => {
    const targetAnns = [
      {
        id: 'ann_mixed',
        pdf_file_id: 'pdf_ref_true',
        page: 4,
        rects: [{ page: 4, x: 0.1, y: 0.1, w: 0.2, h: 0.02 }],
        highlighted_text: 'Article 2206',
        notes: [
          { id: 'n_case', annotation_id: 'ann_mixed', note_html: '<div data-note-type="case">SC Ruling</div>', order_index: 0 },
          { id: 'n_f1', annotation_id: 'ann_mixed', note_html: '<div data-note-type="general" data-source-folder-id="f1">Old F1</div>', order_index: 1 },
          { id: 'n_f2', annotation_id: 'ann_mixed', note_html: '<div data-note-type="general" data-source-folder-id="f2">Keep F2</div>', order_index: 2 },
        ],
        tags: [],
      },
      {
        id: 'ann_legacy',
        pdf_file_id: 'pdf_ref_true',
        page: 5,
        rects: [{ page: 5, x: 0.1, y: 0.2, w: 0.2, h: 0.02 }],
        highlighted_text: 'Article 2208',
        notes: [
          { id: 'n_leg_case', annotation_id: 'ann_legacy', note_html: '<div data-note-type="case">Keep Case</div>', order_index: 0 },
          { id: 'n_leg_gen', annotation_id: 'ann_legacy', note_html: '<p>Legacy general note</p>', order_index: 1 },
        ],
        tags: [],
      },
    ];

    const res = await createAnnotationBatch([
      { key: 'mixed', action: 'replace', existingAnnId: 'ann_mixed', notes: ['<p>New F1</p>'] },
      { key: 'legacy', action: 'replace', existingAnnId: 'ann_legacy', notes: ['<p>New F1 on legacy</p>'] },
    ], {
      targetPdfId: 'pdf_ref_true',
      targetAnnotations: targetAnns,
      sourceFolderId: 'f1',
      sourceTopic: 'Death Indemnity',
    });

    // ann_mixed kept case + f2, replaced only f1
    assert.equal(targetAnns[0].notes.length, 3);
    assert.ok(targetAnns[0].notes.some(n => n.id === 'n_case'));
    assert.ok(targetAnns[0].notes.some(n => n.id === 'n_f2'));
    assert.ok(!targetAnns[0].notes.some(n => n.id === 'n_f1'));

    // ann_legacy kept case, replaced legacy general note
    assert.equal(targetAnns[1].notes.length, 2);
    assert.ok(targetAnns[1].notes.some(n => n.id === 'n_leg_case'));
    assert.ok(!targetAnns[1].notes.some(n => n.id === 'n_leg_gen'));

    assert.equal(res.replacedNotes.length, 2);

    // Undo restores both deleted notes and removes the 2 new notes
    const undoRes = await undoAnnotationBatch(res, { targetAnnotations: targetAnns });
    assert.equal(undoRes.removedNotes, 2);
    assert.equal(undoRes.restoredNotes, 2);
    assert.equal(targetAnns[0].notes.length, 3);
    assert.ok(targetAnns[0].notes.some(n => n.note_html.includes('Old F1')));
    assert.equal(targetAnns[1].notes.length, 2);
    assert.ok(targetAnns[1].notes.some(n => n.note_html === '<p>Legacy general note</p>'));
  });

  it('undoSingleBatchItem reverts only the chosen item without disturbing sibling batch items', async () => {
    const targetAnns = [
      {
        id: 'ann_existing',
        pdf_file_id: 'pdf_ref_true',
        page: 2,
        rects: [{ page: 2, x: 0.1, y: 0.1, w: 0.2, h: 0.02 }],
        highlighted_text: 'Article 2219',
        notes: [
          { id: 'n_prev', annotation_id: 'ann_existing', note_html: '<div data-note-type="general" data-source-folder-id="f1">Prev Moral</div>', order_index: 0 },
        ],
        tags: [],
      },
    ];

    const res = await createAnnotationBatch([
      {
        key: 'create_1',
        action: 'create',
        page: 1,
        rects: [{ page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.02 }],
        highlighted_text: 'Article 2217',
        notes: ['<p>Moral damages</p>'],
      },
      {
        key: 'replace_2',
        action: 'replace',
        existingAnnId: 'ann_existing',
        notes: ['<p>Updated Moral</p>'],
      },
    ], {
      targetPdfId: 'pdf_ref_true',
      targetAnnotations: targetAnns,
      sourceFolderId: 'f1',
      sourceTopic: 'Moral Damages',
    });

    assert.equal(targetAnns.length, 2);
    assert.ok(targetAnns[0].notes[0].note_html.includes('Updated Moral'));

    // Undo ONLY the replace item
    await undoSingleBatchItem(res.itemResults[1], { targetPdfId: 'pdf_ref_true', targetAnnotations: targetAnns });
    assert.equal(targetAnns.length, 2);
    assert.equal(targetAnns[0].notes.length, 1);
    assert.ok(targetAnns[0].notes[0].note_html.includes('Prev Moral'));

    // Undo ONLY the create item
    await undoSingleBatchItem(res.itemResults[0], { targetPdfId: 'pdf_ref_true', targetAnnotations: targetAnns });
    assert.equal(targetAnns.length, 1);
    assert.equal(targetAnns[0].id, 'ann_existing');
  });

  it('mergeDuplicateHighlights copies unique notes (<80% similarity), merges tags, deletes removeAnn, and updates cache', async () => {
    const keepAnn = {
      id: 'ann_keep',
      pdf_file_id: 'pdf_ref_true',
      page: 6,
      rects: [{ page: 6, x: 0.1, y: 0.2, w: 0.3, h: 0.02 }],
      highlighted_text: 'Article 2224',
      notes: [
        { id: 'nk_1', annotation_id: 'ann_keep', note_html: '<p>Temperate damages apply when pecuniary loss cannot be proved with certainty.</p>', order_index: 0 },
      ],
      tags: ['Tag A'],
    };
    const removeAnn = {
      id: 'ann_remove',
      pdf_file_id: 'pdf_ref_true',
      page: 6,
      rects: [{ page: 6, x: 0.1, y: 0.2, w: 0.3, h: 0.02 }],
      highlighted_text: 'Article 2224',
      notes: [
        { id: 'nr_dup', annotation_id: 'ann_remove', note_html: '<div data-note-type="general">Temperate damages apply when pecuniary loss cannot be proved with certainty!</div>', order_index: 0 },
        { id: 'nr_uniq', annotation_id: 'ann_remove', note_html: '<div data-note-type="general" data-source-folder-id="f_cases">People v. Jugueta sets fixed amounts in criminal cases.</div>', order_index: 1 },
      ],
      tags: ['Tag A', 'Tag B'],
    };
    const targetAnns = [keepAnn, removeAnn];
    S.annCounts.pdf_ref_true = 2;

    const merged = await mergeDuplicateHighlights(keepAnn, removeAnn, {
      targetPdfId: 'pdf_ref_true',
      targetAnnotations: targetAnns,
    });

    assert.equal(merged.movedNotes, 1);
    assert.deepEqual(merged.mergedTags, ['Tag B']);
    assert.equal(merged.removedAnnId, 'ann_remove');

    assert.equal(targetAnns.length, 1);
    assert.equal(keepAnn.notes.length, 2);
    assert.ok(keepAnn.notes[1].note_html.includes('People v. Jugueta'));
    assert.deepEqual(keepAnn.tags, ['Tag A', 'Tag B']);
    assert.equal(S.annCounts.pdf_ref_true, 1);

    const cached = JSON.parse(localStorage.getItem('local_anns_pdf_ref_true'));
    assert.equal(cached.length, 1);
    assert.equal(cached[0].id, 'ann_keep');

    // deleteSingleNoteFromAnn removes a single note cleanly on non-open PDF
    const delRes = await deleteSingleNoteFromAnn(keepAnn, keepAnn.notes[1].id, {
      targetPdfId: 'pdf_ref_true',
      targetAnnotations: targetAnns,
    });
    assert.equal(delRes.deleted, true);
    assert.equal(keepAnn.notes.length, 1);
    assert.equal(JSON.parse(localStorage.getItem('local_anns_pdf_ref_true'))[0].notes.length, 1);
  });

  it('replace with no same-folder notes preserves other-folder notes alongside case notes', async () => {
    const targetAnns = [
      {
        id: 'ann_other_folder',
        pdf_file_id: 'pdf_ref_true',
        page: 7,
        rects: [{ page: 7, x: 0.1, y: 0.1, w: 0.2, h: 0.02 }],
        highlighted_text: 'Article 2226',
        notes: [
          { id: 'n_case_1', annotation_id: 'ann_other_folder', note_html: '<div data-note-type="case">SC Case</div>', order_index: 0 },
          { id: 'n_other_f2', annotation_id: 'ann_other_folder', note_html: '<div data-note-type="general" data-source-folder-id="f_other">Other folder note</div>', order_index: 1 },
          { id: 'n_legacy_untagged', annotation_id: 'ann_other_folder', note_html: '<p>Legacy untagged note</p>', order_index: 2 },
        ],
        tags: [],
      },
    ];

    const res = await createAnnotationBatch([
      {
        key: 'k_other',
        action: 'replace',
        existingAnnId: 'ann_other_folder',
        notes: ['<p>New F1 note</p>'],
      },
    ], {
      targetPdfId: 'pdf_ref_true',
      targetAnnotations: targetAnns,
      sourceFolderId: 'f1',
      sourceTopic: 'Exemplary Damages',
    });

    // Case note AND other-folder note are BOTH preserved; only legacy untagged general note was replaced
    assert.equal(targetAnns[0].notes.length, 3);
    assert.ok(targetAnns[0].notes.some(n => n.id === 'n_case_1'));
    assert.ok(targetAnns[0].notes.some(n => n.id === 'n_other_f2'));
    assert.ok(!targetAnns[0].notes.some(n => n.id === 'n_legacy_untagged'));
    assert.equal(res.replacedNotes.length, 1);
    assert.equal(res.replacedNotes[0].id, 'n_legacy_untagged');
  });

  it('persists non-open targetAnnotations immediately and in finally guard on mid-batch error (never overwritten by S.annotations)', async () => {
    const targetAnns = [];
    await assert.rejects(
      () => createAnnotationBatch([
        {
          key: 'item_1',
          action: 'create',
          page: 1,
          rects: [{ page: 1, x: 0.1, y: 0.2, w: 0.2, h: 0.02 }],
          highlighted_text: 'Article 2201',
          notes: ['<p>First note</p>'],
        },
        {
          key: 'item_2',
          action: 'create',
          page: 2,
          rects: [{ page: 2, x: 0.1, y: 0.2, w: 0.2, h: 0.02 }],
          highlighted_text: 'Article 2202',
          notes: ['<p>Second note</p>'],
        },
      ], {
        targetPdfId: 'pdf_ref_true',
        targetAnnotations: targetAnns,
        onProgress: (done) => {
          if (done === 1) throw new Error('Simulated mid-batch failure');
        },
      }),
      /Simulated mid-batch failure/,
    );

    // Flushing debounced storage writes must NOT overwrite local_anns_pdf_ref_true with S.annotations
    flushDebouncedStorageWrites();
    const cached = JSON.parse(localStorage.getItem('local_anns_pdf_ref_true'));
    assert.equal(cached.length, 1);
    assert.equal(cached[0].highlighted_text, 'Article 2201');
    assert.equal(S.annotations.length, 1);
    assert.equal(S.annotations[0].id, 'open_ann_1');
  });

  it('cleans up local_pdf_tags_v1_<trueId> when S.curPDF is null and merges stored tags on non-open PDFs without consulting foreign open PDF tag cache', async () => {
    // Seed local tag cache for non-open pdf_ref_true
    localStorage.setItem('local_pdf_tags_v1_pdf_ref_true', JSON.stringify({
      updatedAt: 1000,
      annTags: {
        ann_keep_t: ['Stored Keep Tag'],
        ann_rem_t: ['Stored Remove Tag'],
        ann_undo_t: ['Undo Tag'],
      },
      topics: {
        'Stored Keep Tag': { name: 'Stored Keep Tag' },
        'Stored Remove Tag': { name: 'Stored Remove Tag' },
        'Undo Tag': { name: 'Undo Tag' },
      },
    }));

    // Case A: S.curPDF is null (Folder Notes view), undo removes ann_undo_t from local_pdf_tags_v1_pdf_ref_true
    S.curPDF = null;
    S.currentPdfId = null;
    const undoList = [{ id: 'ann_undo_t', pdf_file_id: 'pdf_ref_true', page: 1, rects: [], notes: [] }];
    await undoAnnotationBatch(
      { targetPdfId: 'pdf_ref_true', createdAnnIds: ['ann_undo_t'], appendedNotes: [], replacedNotes: [] },
      { targetPdfId: 'pdf_ref_true', targetAnnotations: undoList },
    );
    const afterUndoTags = JSON.parse(localStorage.getItem('local_pdf_tags_v1_pdf_ref_true'));
    assert.equal(afterUndoTags.annTags.ann_undo_t, undefined);

    // Case B: S.curPDF is pdf_open (different open PDF!), mergeDuplicateHighlights merges 'Stored Remove Tag'
    // from local_pdf_tags_v1_pdf_ref_true even when keepAnn/removeAnn carry another tag in .tags
    S.curPDF = S.pdfs[0];
    S.currentPdfId = 'pdf_open';
    const keepAnn = {
      id: 'ann_keep_t',
      pdf_file_id: 'pdf_ref_true',
      page: 2,
      rects: [],
      notes: [],
      tags: ['Explicit Keep Tag'],
    };
    const removeAnn = {
      id: 'ann_rem_t',
      pdf_file_id: 'pdf_ref_true',
      page: 2,
      rects: [],
      notes: [],
      tags: ['Explicit Remove Tag'],
    };
    const merged = await mergeDuplicateHighlights(keepAnn, removeAnn, {
      targetPdfId: 'pdf_ref_true',
      targetAnnotations: [keepAnn, removeAnn],
    });
    assert.deepEqual(merged.mergedTags.sort(), ['Explicit Remove Tag', 'Stored Remove Tag'].sort());
    const afterMergeTags = JSON.parse(localStorage.getItem('local_pdf_tags_v1_pdf_ref_true'));
    assert.equal(afterMergeTags.annTags.ann_rem_t, undefined);
    assert.ok(afterMergeTags.annTags.ann_keep_t.includes('Stored Remove Tag'));
    assert.ok(afterMergeTags.annTags.ann_keep_t.includes('Explicit Remove Tag'));
  });

  it('handles open PDF batch create, replace, and undo updating S.annotations and drawing pages', async () => {
    let drawLayerCalls = 0;
    const hiLayer = createMockElement('DIV');
    S.pages[1].annOv.querySelector = (sel) => (sel === '.ann-hi-layer' ? hiLayer : null);
    hiLayer.appendChild = () => { drawLayerCalls++; };

    const res = await createAnnotationBatch([
      {
        key: 'open_create',
        action: 'create',
        page: 1,
        rects: [{ page: 1, x: 0.2, y: 0.3, w: 0.2, h: 0.02 }],
        highlighted_text: 'Open batch highlight',
        notes: ['<p>Open note</p>'],
      },
    ], {
      targetPdfId: 'pdf_open',
      tag: 'Open Tag',
    });

    assert.equal(res.targetPdfId, 'pdf_open');
    assert.equal(S.annotations.length, 2);
    assert.ok(drawLayerCalls >= 1);
    assert.equal(S.annCounts.pdf_open, 2);

    const undoRes = await undoAnnotationBatch(res);
    assert.equal(undoRes.removedAnns, 1);
    assert.equal(S.annotations.length, 1);
    assert.equal(S.annotations[0].id, 'open_ann_1');
    assert.equal(S.annCounts.pdf_open, 1);
  });
});

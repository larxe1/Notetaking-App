import test, { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

// ═══════════════════════════════════════════════════════════════════════════
// Minimal Browser Global Harness (for Suite 5 annotate.js integration tests)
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
    left: '',
    top: '',
    width: '',
    height: '',
    transform: '',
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
    disabled: false,
    hidden: false,
    title: '',
    offsetWidth: 600,
    offsetHeight: 800,
    clientWidth: 600,
    clientHeight: 800,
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
      if (child._isFragment) {
        const items = [...child.childNodes];
        child.childNodes.length = 0;
        child.children.length = 0;
        for (const item of items) el.appendChild(item);
        return child;
      }
      child.parentNode = el;
      child.parentElement = el;
      if (!el.childNodes.includes(child)) el.childNodes.push(child);
      if (child.nodeType === 1 && !el.children.includes(child)) el.children.push(child);
      return child;
    },
    insertBefore(node) { return el.appendChild(node); },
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
    closest() { return null; },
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
    dispatchEvent(ev) {
      const list = [...(listeners.get(ev?.type) || [])];
      for (const fn of list) fn(ev);
      return true;
    },
    focus() {},
    blur() {},
    scrollIntoView() {},
    getBoundingClientRect() { return { left: 0, top: 0, right: 600, bottom: 800, width: 600, height: 800 }; },
  };
  return el;
}

globalThis.localStorage = createMockLocalStorage();
const registeredById = new Map();
const mockBody = createMockElement('BODY', 'body');
const mockHtml = createMockElement('HTML', 'html');
mockHtml.appendChild(mockBody);

globalThis.document = {
  visibilityState: 'visible',
  activeElement: null,
  documentElement: mockHtml,
  body: mockBody,
  getElementById(id) {
    if (!registeredById.has(id)) {
      const el = createMockElement('DIV', id);
      mockBody.appendChild(el);
      registeredById.set(id, el);
    }
    return registeredById.get(id);
  },
  createElement(tag) { return createMockElement(tag, ''); },
  createDocumentFragment() {
    const frag = createMockElement('FRAGMENT', '');
    frag._isFragment = true;
    return frag;
  },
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
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, userAgent: 'node-test' }, writable: true, configurable: true });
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

// Import Slice A engine directly
const {
  convertPastedHtmlToMarkdown,
  parseCodalAnnotations,
  renderCodalMarkdownToHtml,
  buildSectionNotePayloads,
  extractNormalizedPageTokens,
  buildDocumentTextStream,
  matchCodalSectionsToPdf,
  rematchSingleTarget,
  createCanvasTextRatioMeasurer,
} = await import('../src/bulk-annotate-engine.js');

// ═══════════════════════════════════════════════════════════════════════════
// Helpers for Mock PDFs
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Build a mock PDF page where each line is placed sequentially top-to-bottom.
 * Each line can be a string (1 token) or array of `{ str, x?, w?, fontName? }`.
 */
function makeMockPdfPage(pageNum, lines, { width = 612, height = 792 } = {}) {
  const items = [];
  let curY = 740; // PDF bottom-up baseline coordinate
  const lineStep = 18;
  const fontSize = 12;

  for (const line of lines) {
    if (typeof line === 'string') {
      const w = Math.max(10, line.length * 6);
      items.push({
        str: line,
        transform: [fontSize, 0, 0, fontSize, 50, curY],
        width: w,
        height: fontSize,
        fontName: 'Times-Roman',
      });
    } else if (Array.isArray(line)) {
      let curX = 50;
      for (const seg of line) {
        const x = typeof seg.x === 'number' ? seg.x : curX;
        const w = typeof seg.w === 'number' ? seg.w : Math.max(6, seg.str.length * 6);
        items.push({
          str: seg.str,
          transform: [fontSize, 0, 0, fontSize, x, curY],
          width: w,
          height: fontSize,
          fontName: seg.fontName || 'Times-Roman',
        });
        curX = x + w + (typeof seg.gap === 'number' ? seg.gap : 4);
      }
    }
    curY -= lineStep;
  }

  return {
    pageNum,
    getViewport({ scale = 1.0 } = {}) {
      return {
        width: width * scale,
        height: height * scale,
        transform: [scale, 0, 0, -scale, 0, height * scale],
      };
    },
    async getTextContent() {
      return { items };
    },
  };
}

function makeMockPdfDoc(pageDefs) {
  const map = new Map();
  for (const def of pageDefs) {
    map.set(def.pageNum, def);
  }
  return {
    numPages: pageDefs.length,
    async getPage(pageNum) {
      const pg = map.get(pageNum);
      if (!pg) throw new Error(`Mock page ${pageNum} not found`);
      return pg;
    },
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// SUITE 1: Rule 122 Sec. 7 & Sec. 8 Sample (Parsing + HTML Rendering)
// ═══════════════════════════════════════════════════════════════════════════

const RULE_122_SAMPLE = `### Rule 122 — Appeal

### Section 7. Transcribing and filing notes of stenographic reporter upon appeal.
> **Sec. 7. Transcribing and filing notes of stenographic reporter upon appeal.**—When notice of appeal is filed by the accused, the trial court shall direct the stenographic reporter to transcribe his notes of the proceedings. When filed by the People of the Philippines, the trial court shall direct the stenographic reporter to transcribe such portion of his notes of the proceedings as the court, upon motion, shall specify in writing.

#### Overarching Concept & Procedural Mechanics
This section governs the mandatory transcription of stenographic notes once an appeal is perfected. Notably, **counsel *de oficio* must** be furnished copies free of charge under indigent protections. Use \`Rule 122, Sec. 7\` when tracking transcript deadlines.

| Appellant | Scope of Transcript | Deadline |
| --- | --- | --- |
| Accused | Entire proceedings | Within 30 days |
| People | Specified portions upon motion | Within 30 days |

#### Phrase-by-Phrase Annotation

##### 1. "When notice of appeal is filed by the accused"
- **Mandatory Trigger:** Filing by the accused automatically triggers full transcription.
- **No Motion Required:** Unlike an appeal by the People, no written specification motion is needed.

##### 2. "the trial court shall direct the stenographic reporter to transcribe his notes of the proceedings"
- **Ministerial Duty:** The word \`shall\` imposes a mandatory duty on the trial judge.

#### Permutations & Bar Questions
1. **Q:** *May the appeal of the accused be dismissed if the stenographer fails to file the transcript within 30 days?*
**A:** **No.** The delay of the stenographic reporter is not attributable to the appellant.

2. **Q:** *When the People appeals, must the stenographer transcribe the entire trial record?*
**A:** **No.** Only the portions specified in writing by the court upon motion.

3. **Q:** *What if the accused is represented by counsel de oficio?*
**A:** **Free copies.** Indigent appellants are entitled to transcripts without fee.

4. **Q:** *Does the 30-day period apply to both accused and People appeals?*
**A:** **Yes.** Both follow the statutory 30-day filing timeline unless extended.

5. **Q:** *Can the trial court refuse to issue a directive after a timely notice of appeal?*
**A:** **No.** Once notice is filed, issuing the directive is ministerial.

---

### Section 8. Transmission of papers to appellate court upon appeal.
> **Sec. 8. Transmission of papers to appellate court upon appeal.**—Within five (5) days from the filing of the notice of appeal, the clerk of the court with whom the notice of appeal was filed must transmit to the clerk of court of the appellate court the complete record of the case, together with said notice.

#### General Provision Overview
Establishes the strict five-day transmittal obligation of the trial court clerk upon filing of the notice of appeal.

#### Phrase-by-Phrase Breakdown

##### 1. "Within five (5) days from the filing of the notice of appeal"
- **Statutory Period:** Counted from the date the notice of appeal is filed with the trial court.

##### 2. "the clerk of the court with whom the notice of appeal was filed must transmit to the clerk of court of the appellate court the complete record of the case"
- **Complete Record:** Includes original pleadings, exhibits, transcripts, and the notice of appeal.

#### Bar Permutations
1. **Q:** *If the clerk transmits the record on Day 12 instead of Day 5, is the appeal forfeited?*
**A:** **No.** Failure of the clerk to perform a ministerial duty does not divest the appellate court of jurisdiction.
`;

describe('Suite 1: Rule 122 Sec. 7 & Sec. 8 Sample', () => {
  it('parses ruleHeading, both sections, anchor candidates, quotes, overview, phrases, and permutations accurately', () => {
    const parsed = parseCodalAnnotations(RULE_122_SAMPLE);
    assert.equal(parsed.ruleHeading, 'Rule 122 — Appeal');
    assert.equal(parsed.sections.length, 2);

    const sec7 = parsed.sections[0];
    assert.equal(sec7.sectionNumber.kind, 'section');
    assert.equal(sec7.sectionNumber.num, '7');
    assert.equal(sec7.sectionTitle, 'Transcribing and filing notes of stenographic reporter upon appeal');
    assert.equal(
      sec7.headerAnchorCandidates[0],
      'Sec. 7. Transcribing and filing notes of stenographic reporter upon appeal.'
    );
    assert.ok(sec7.headerAnchorCandidates.some(c => /^Section 7\./i.test(c)));
    assert.ok(sec7.headerAnchorCandidates.includes('Sec. 7.'));
    assert.ok(sec7.codalQuote.includes('When notice of appeal is filed by the accused'));
    assert.equal(sec7.overviewHeading, 'Overarching Concept & Procedural Mechanics');
    assert.ok(sec7.overviewMarkdown.includes('| Appellant | Scope of Transcript | Deadline |'));
    assert.equal(sec7.phrases.length, 2);
    assert.equal(sec7.phrases[0].targetText, 'When notice of appeal is filed by the accused');
    assert.ok(sec7.phrases[0].commentaryMarkdown.includes('Mandatory Trigger'));
    assert.equal(sec7.phrases[1].targetText, 'the trial court shall direct the stenographic reporter to transcribe his notes of the proceedings');
    assert.equal(sec7.permutationsHeading, 'Permutations & Bar Questions');
    assert.ok(sec7.permutationsMarkdown.includes('5. **Q:**'));

    const sec8 = parsed.sections[1];
    assert.equal(sec8.sectionNumber.kind, 'section');
    assert.equal(sec8.sectionNumber.num, '8');
    assert.equal(
      sec8.headerAnchorCandidates[0],
      'Sec. 8. Transmission of papers to appellate court upon appeal.'
    );
    assert.equal(sec8.phrases.length, 2);
    assert.equal(sec8.phrases[0].targetText, 'Within five (5) days from the filing of the notice of appeal');
  });

  it('renders nested bold+italic, pipe tables, code, and continuous 1..5 Permutations <ol> with Q+A inside each <li>', () => {
    const parsed = parseCodalAnnotations(RULE_122_SAMPLE);
    const sec7 = parsed.sections[0];

    const splitNotes = buildSectionNotePayloads(sec7, { combineOverviewAndPermutations: false });
    assert.equal(splitNotes.length, 2);

    // Overview HTML checks
    const overviewHtml = splitNotes[0];
    assert.ok(overviewHtml.includes('<h4'), 'normalized heading');
    assert.ok(overviewHtml.includes('<b>counsel <i>de oficio</i> must</b>'), 'bold wrapping italic');
    assert.ok(overviewHtml.includes('<code>Rule 122, Sec. 7</code>'), 'inline code');
    assert.ok(overviewHtml.includes('<table class="note-table"'), 'note-table class');
    assert.ok(overviewHtml.includes('<th style='), 'table header');
    assert.ok(overviewHtml.includes('Within 30 days'), 'table cell');

    // Permutations HTML checks: single continuous <ol> with 5 <li> items, each containing both Q and <br><b>A:</b>
    const permHtml = splitNotes[1];
    const olOpens = (permHtml.match(/<ol\b/g) || []).length;
    const liOpens = (permHtml.match(/<li>/g) || []).length;
    assert.equal(olOpens, 1, 'Permutations must stay in ONE continuous <ol>');
    assert.equal(liOpens, 5, 'Permutations must have 5 <li> items');
    assert.ok(permHtml.includes('<i>May the appeal of the accused be dismissed if the stenographer fails to file the transcript within 30 days?</i><br><b>A:</b> <b>No.</b>'));

    // Combined mode
    const combinedNotes = buildSectionNotePayloads(sec7, { combineOverviewAndPermutations: true });
    assert.equal(combinedNotes.length, 1);
    assert.ok(combinedNotes[0].includes('<hr'));
    assert.ok(combinedNotes[0].includes('Overarching Concept'));
    assert.ok(combinedNotes[0].includes('Permutations &amp; Bar Questions'));
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE 2: Format Variations, Typos, Civil Code, Quotes, Ellipsis & HTML Paste
// ═══════════════════════════════════════════════════════════════════════════

describe('Suite 2: Format Variations, Typos, Untitled Articles & HTML Citation Stripping', () => {
  it('handles misspelled Pharse-by-Phrase, untitled Art. 1156., curly quotes, missing closing quote, trailing parenthetical, ellipsis, and plain-text citation chips', () => {
    const raw = `Art. 1156.
> Art. 1156. An obligation is a juridical necessity to give, to do or not to do. Civil Code.pdf + 2

**General Overview**
Foundation of obligations under the Civil Code. [CIVLAW] Paras (2024) Civil Code + 3

#### Pharse-by-Phrase Analysis
1. “juridical necessity” (Core Concept)
Implies enforceability through judicial action. Civil Code.pdf + 1

2. "to give, to do or not to do
Covers real and personal obligations even when the closing quote is missing.

3. "An obligation ... not to do"
Ellipsis-bridged target covering the full sentence.

#### Hypotheticals
1. **Q:** *Is a natural obligation enforceable by court action?*
**A:** **No.** It relies on equity and natural law.
`;

    const parsed = parseCodalAnnotations(raw);
    assert.equal(parsed.sections.length, 1);
    const sec = parsed.sections[0];
    assert.equal(sec.sectionNumber.kind, 'article');
    assert.equal(sec.sectionNumber.num, '1156');
    assert.equal(sec.sectionTitle, '');
    assert.ok(sec.headerAnchorCandidates.includes('Art. 1156.'));
    assert.ok(sec.headerAnchorCandidates.includes('Article 1156.'));
    assert.ok(!sec.codalQuote.includes('Civil Code.pdf'), 'strips trailing PDF citation chip');
    assert.ok(!sec.overviewMarkdown.includes('[CIVLAW]'), 'strips trailing NotebookLM citation chip');
    assert.equal(sec.phrases.length, 3);
    assert.equal(sec.phrases[0].targetText, 'juridical necessity');
    assert.ok(!sec.phrases[0].commentaryMarkdown.includes('Civil Code.pdf'));
    assert.equal(sec.phrases[1].targetText, 'to give, to do or not to do');
    assert.equal(sec.phrases[2].targetText, 'An obligation ... not to do');
    assert.equal(sec.permutationsHeading, 'Hypotheticals');
  });

  it('supports implicit phrase detection without a Phrases heading and phrase-only pastes without section headers', () => {
    const phraseOnly = `#### 1. "Within five (5) days from the filing of the notice of appeal"
Mandatory period for the clerk.

#### 2. "complete record of the case"
Includes transcripts and exhibits.
`;
    const parsed = parseCodalAnnotations(phraseOnly);
    assert.equal(parsed.sections.length, 1);
    assert.equal(parsed.sections[0].sectionNumber, null);
    assert.equal(parsed.sections[0].phrases.length, 2);
    assert.equal(parsed.sections[0].phrases[0].targetText, 'Within five (5) days from the filing of the notice of appeal');
    assert.equal(parsed.sections[0].phrases[1].targetText, 'complete record of the case');
  });

  it('converts pasted Gemini/NotebookLM HTML to clean Markdown and strips all citation chips', () => {
    const html = `
      <h3>Section 8. Transmission of papers</h3>
      <blockquote><p><strong>Sec. 8. Transmission of papers.</strong>—Within five (5) days<span class="citation-badge">1</span><button>Copy</button><svg><path d="M0 0"/></svg></p></blockquote>
      <p>The clerk must transmit records.<span>Criminal Procedure.pdf + 1</span> <span class="source-chip">[CRIMPRO] Udarbe (2025) + 2</span><a data-citation="true">src</a><span class="grounding-pill">grounded</span></p>
      <table><tr><th>Step</th><th>Actor</th></tr><tr><td>Transmit</td><td><b>Clerk</b> of <i>Court</i></td></tr></table>
      <ul><li>First <code>rule</code></li><li>Second item</li></ul>
      <hr/>
      <style>.x{color:red}</style><script>alert(1)</script>
    `;
    const md = convertPastedHtmlToMarkdown(html);
    assert.ok(md.includes('### Section 8. Transmission of papers'));
    assert.ok(md.includes('> **Sec. 8. Transmission of papers.**—Within five (5) days'));
    assert.ok(!md.includes('Criminal Procedure.pdf'));
    assert.ok(!md.includes('Udarbe (2025)'));
    assert.ok(!md.includes('grounded'));
    assert.ok(!md.includes('alert(1)'));
    assert.ok(!md.includes('Copy'));
    assert.ok(md.includes('| Step | Actor |'));
    assert.ok(md.includes('| --- | --- |'));
    assert.ok(md.includes('| Transmit | **Clerk** of *Court* |'));
    assert.ok(md.includes('* First `rule`'));
    assert.ok(md.includes('---'));
  });

  it('escapes raw HTML tags in renderCodalMarkdownToHtml while preserving inline code contents', () => {
    const html = renderCodalMarkdownToHtml('Check `<script>x</script>` and <b>raw</b> with **bold *italic* inside**.');
    assert.ok(html.includes('<code>&lt;script&gt;x&lt;/script&gt;</code>'));
    assert.ok(html.includes('&lt;b&gt;raw&lt;/b&gt;'));
    assert.ok(html.includes('<b>bold <i>italic</i> inside</b>'));
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE 3: Hierarchical Matcher on Mock Multi-Page PDF (Anti-TOC, Cross-Page,
//          Hyphenation, OCR Typo & OCR Token Extraction)
// ═══════════════════════════════════════════════════════════════════════════

describe('Suite 3: Hierarchical Matcher, Anti-TOC Guard, Cross-Page, Hyphenation & OCR', () => {
  it('skips Page 1 TOC and Page 5 Rule 1 Sec. 8, anchors Page 42 Rule 122 Sec. 7 & 8, handles cross-page phrase, hyphenation, and OCR typo', async () => {
    const page1Toc = makeMockPdfPage(1, [
      'TABLE OF CONTENTS',
      'Rule 1 — General Provisions .......................... 5',
      'Rule 122 — Appeal .................................... 42',
      'Sec. 7. Transcribing and filing notes of stenographic reporter upon appeal. ...... 42',
      'Sec. 8. Transmission of papers to appellate court upon appeal. .................. 42',
      'Sec. 9. Appeal to the Regional Trial Courts. .................................... 43',
    ]);

    const page5Rule1 = makeMockPdfPage(5, [
      'Rule 1 — General Provisions',
      'Sec. 8. Construction of rules.—These Rules shall be liberally construed in order to promote their objective.',
    ]);

    const page42Rule122 = makeMockPdfPage(42, [
      'Rule 122 — Appeal',
      'Sec. 7. Transcribing and filing notes of stenographic reporter upon appeal.—When notice of appeal is filed by the accused,',
      'the trial court shall direct the stenographic reporter to transcribe his notes of the proceedings. When filed by the People',
      'of the Philippines, the trial court shall direct the stenographic reporter to transcribe such portion of his notes.',
      'Sec. 8. Transmission of papers to appellate court upon appeal.—Within five (5) days from the filing of the notice of appeal,',
      'the clerk of the court with whom the notice of appeal was filed must trans-',
      'mit to the clerk of court of the appelate court',
    ]);

    const page43Rule122 = makeMockPdfPage(43, [
      'the complete record of the case, together with said notice. The original and three copies of the transcript of stenographic notes',
      'shall also be transmitted to the appellate court.',
      'Sec. 9. Appeal to the Regional Trial Courts.—Within fifteen (15) days from perfection of the appeal.',
    ]);

    const pdfDoc = makeMockPdfDoc([page1Toc, page5Rule1, page42Rule122, page43Rule122]);
    const pagesData = [];
    for (const p of [1, 5, 42, 43]) {
      pagesData.push(await extractNormalizedPageTokens(pdfDoc, p));
    }
    const stream = buildDocumentTextStream(pagesData);

    const paste = `### Rule 122 — Appeal

### Section 7. Transcribing and filing notes of stenographic reporter upon appeal.
> **Sec. 7. Transcribing and filing notes of stenographic reporter upon appeal.**—When notice of appeal is filed by the accused, the trial court shall direct the stenographic reporter to transcribe his notes of the proceedings.

#### Overview
Governs stenographic transcription.

#### Phrase-by-Phrase
1. "When notice of appeal is filed by the accused"
Mandatory trigger.

### Section 8. Transmission of papers to appellate court upon appeal.
> **Sec. 8. Transmission of papers to appellate court upon appeal.**—Within five (5) days from the filing of the notice of appeal, the clerk of the court with whom the notice of appeal was filed must transmit to the clerk of court of the appellate court the complete record of the case, together with said notice.

#### Overview
Governs transmittal of records.

#### Phrase-by-Phrase
1. "Within five (5) days from the filing of the notice of appeal"
Strict five-day period.

2. "the clerk of the court with whom the notice of appeal was filed must transmit to the clerk of court of the appellate court the complete record of the case"
Crosses Page 42 to Page 43, spans line-break hyphenated trans-mit, and tolerates OCR typo appelate.

3. "Within five (5) days ... together with said notice"
Ellipsis-bridged span.
`;

    const parsed = parseCodalAnnotations(paste);
    const result = matchCodalSectionsToPdf(parsed, stream, { curPage: 1 });

    assert.equal(result.sections.length, 2);

    // Sec. 7 must anchor on Page 42 (NOT Page 1 TOC) and trim trailing `—When`
    const s7 = result.sections[0];
    assert.equal(s7.headerMatch.page, 42);
    assert.equal(s7.headerMatch.status, 'exact');
    assert.ok(!s7.headerMatch.matchedText.includes('—'), 'header span trimmed before em-dash');
    assert.ok(!s7.headerMatch.matchedText.includes('When'), 'header span stops before body text');
    assert.equal(s7.phraseMatches[0].page, 42);
    assert.equal(s7.phraseMatches[0].status, 'exact');

    // Sec. 8 must anchor on Page 42 (NOT Page 1 TOC, NOT Page 5 Rule 1 Sec. 8)
    const s8 = result.sections[1];
    assert.equal(s8.headerMatch.page, 42);
    assert.equal(s8.headerMatch.status, 'exact');
    assert.ok(!s8.headerMatch.matchedText.includes('Within'), 'Sec. 8 header trims before —Within');

    // Phrase 1: exact on Page 42
    assert.equal(s8.phraseMatches[0].page, 42);
    assert.equal(s8.phraseMatches[0].status, 'exact');

    // Phrase 2: cross-page Page 42 -> Page 43 + hyphenated `trans-\nmit` + OCR typo `appelate`
    const crossPhrase = s8.phraseMatches[1];
    assert.equal(crossPhrase.status, 'fuzzy', 'fuzzy match handles OCR typo appelate');
    assert.ok(crossPhrase.confidence >= 0.8, `expected high fuzzy confidence, got ${crossPhrase.confidence}`);
    assert.equal(crossPhrase.page, 42);
    assert.deepEqual(crossPhrase.pages, [42, 43]);
    assert.ok(crossPhrase.rects.some(r => r.p === 42 && r.n === 1), 'has Page 42 normalized rect');
    assert.ok(crossPhrase.rects.some(r => r.p === 43 && r.n === 1), 'has Page 43 normalized rect');

    // Phrase 3: ellipsis-bridged match spanning Page 42 -> 43
    const ellipsisPhrase = s8.phraseMatches[2];
    assert.equal(ellipsisPhrase.status, 'fuzzy');
    assert.equal(ellipsisPhrase.confidence, 0.9);
    assert.deepEqual(ellipsisPhrase.pages, [42, 43]);

    // Verify stats consistency
    assert.equal(result.stats.total, 6);
    assert.equal(result.stats.matched, 6);
    assert.equal(result.stats.unmatched, 0);
    assert.equal(result.stats.fuzzy, 2);
  });

  it('prefers OCR normalized word boxes when native PDF items are sparser than OCR lines and dehyphenates trans-\\nmission', async () => {
    const scannedPage = {
      pageNum: 10,
      getViewport({ scale = 1.0 } = {}) {
        return { width: 600 * scale, height: 800 * scale, transform: [scale, 0, 0, -scale, 0, 800 * scale] };
      },
      async getTextContent() {
        return { items: [] }; // Scanned PDF with no native text layer
      },
    };
    const pdfDoc = makeMockPdfDoc([scannedPage]);
    const ocrData = {
      lines: [
        {
          str: 'The clerk must handle trans-',
          rx: 0.1, ry: 0.2, rw: 0.8, rh: 0.02,
          words: [
            { str: 'The', rx: 0.1, ry: 0.2, rw: 0.08, rh: 0.02 },
            { str: 'clerk', rx: 0.2, ry: 0.2, rw: 0.1, rh: 0.02 },
            { str: 'must', rx: 0.32, ry: 0.2, rw: 0.1, rh: 0.02 },
            { str: 'handle', rx: 0.44, ry: 0.2, rw: 0.14, rh: 0.02 },
            { str: 'trans-', rx: 0.6, ry: 0.2, rw: 0.15, rh: 0.02 },
          ],
        },
        {
          str: 'mission of papers promptly.',
          rx: 0.1, ry: 0.24, rw: 0.7, rh: 0.02,
          words: [
            { str: 'mission', rx: 0.1, ry: 0.24, rw: 0.16, rh: 0.02 },
            { str: 'of', rx: 0.28, ry: 0.24, rw: 0.05, rh: 0.02 },
            { str: 'papers', rx: 0.35, ry: 0.24, rw: 0.14, rh: 0.02 },
            { str: 'promptly.', rx: 0.51, ry: 0.24, rw: 0.18, rh: 0.02 },
          ],
        },
      ],
    };

    const pageData = await extractNormalizedPageTokens(pdfDoc, 10, { ocrData });
    assert.ok(pageData.tokens.length >= 9);
    assert.equal(pageData.tokens[0].isOcr, true);

    const stream = buildDocumentTextStream([pageData]);
    const hit = rematchSingleTarget('handle transmission of papers', stream);
    assert.equal(hit.status, 'exact');
    assert.equal(hit.page, 10);
    assert.equal(hit.rects.length, 2, 'covers both line 1 (handle trans-) and line 2 (mission of papers)');
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE 4: Duplicate Detection, rematchSingleTarget & Ratio Measurer
// ═══════════════════════════════════════════════════════════════════════════

describe('Suite 4: Duplicate Detection & rematchSingleTarget', () => {
  it('flags duplicates by >=35% rect overlap or >=80% same-page text similarity and supports rematchSingleTarget', async () => {
    const page1 = makeMockPdfPage(1, [
      'Sec. 8. Transmission of papers to appellate court upon appeal.—Within five (5) days from the filing of the notice of appeal,',
      'the clerk of court must transmit the complete record of the case.',
    ]);
    const pdfDoc = makeMockPdfDoc([page1]);
    const pagesData = [await extractNormalizedPageTokens(pdfDoc, 1)];
    const stream = buildDocumentTextStream(pagesData);

    // First run with no existing annotations to capture exact geometry
    const parsed = parseCodalAnnotations(`### Section 8. Transmission of papers to appellate court upon appeal.
> **Sec. 8. Transmission of papers to appellate court upon appeal.**—Within five (5) days from the filing of the notice of appeal, the clerk of court must transmit the complete record of the case.

#### Phrases
1. "Within five (5) days from the filing of the notice of appeal"
Five-day deadline.

2. "the clerk of court must transmit the complete record of the case"
Complete record requirement.
`);

    const initial = matchCodalSectionsToPdf(parsed, stream);
    const hdrRect = initial.sections[0].headerMatch.rects[0];
    assert.ok(hdrRect, 'header matched');

    // Existing annotation #1: overlaps >=50% of header rect
    // Existing annotation #2: same-page text >=85% similar to Phrase 1 (different rect)
    // Existing annotation #3: different page (page 2) -> must NOT flag as duplicate
    const existingAnnotations = [
      {
        id: 'ann_existing_hdr',
        page: 1,
        rects: [{ x: hdrRect.x, y: hdrRect.y, w: hdrRect.w * 0.6, h: hdrRect.h, n: 1 }],
        highlighted_text: 'Different text but overlapping box',
      },
      {
        id: 'ann_existing_p1',
        page: 1,
        rects: [{ x: 0.01, y: 0.9, w: 0.1, h: 0.02, n: 1 }],
        highlighted_text: 'Within five (5) days from the filing of notice of appeal',
      },
      {
        id: 'ann_other_page',
        page: 2,
        rects: [{ x: 0.1, y: 0.1, w: 0.5, h: 0.02, n: 1 }],
        highlighted_text: 'the clerk of court must transmit the complete record of the case',
      },
    ];

    const withDups = matchCodalSectionsToPdf(parsed, stream, { existingAnnotations });
    const hdr = withDups.sections[0].headerMatch;
    const p1 = withDups.sections[0].phraseMatches[0];
    const p2 = withDups.sections[0].phraseMatches[1];

    assert.equal(hdr.isDuplicate, true);
    assert.equal(hdr.existingAnnId, 'ann_existing_hdr');
    assert.equal(hdr.duplicateAction, 'skip');

    assert.equal(p1.isDuplicate, true);
    assert.equal(p1.existingAnnId, 'ann_existing_p1');
    assert.equal(p1.duplicateAction, 'skip');

    assert.equal(p2.isDuplicate, false, 'same text on page 2 is not a duplicate of page 1');
    assert.equal(p2.existingAnnId, null);
    assert.equal(p2.duplicateAction, 'create');
    assert.equal(withDups.stats.duplicate, 2);

    // rematchSingleTarget: exact hit, fallback, unmatched, and duplicate detection
    const rematchHit = rematchSingleTarget('complete record of the case', stream, {
      windowStart: p2.windowStart,
      windowEnd: p2.windowEnd,
      existingAnnotations,
    });
    assert.equal(rematchHit.status, 'exact');
    assert.equal(rematchHit.page, 1);
    assert.equal(rematchHit.rects.length, 1);
    assert.equal(rematchHit.isDuplicate, false);

    const rematchMiss = rematchSingleTarget('completely nonexistent statutory clause xyzzy', stream);
    assert.equal(rematchMiss.status, 'unmatched');
    assert.equal(rematchMiss.page, null);
    assert.deepEqual(rematchMiss.rects, []);

    // createCanvasTextRatioMeasurer graceful linear fallback in Node
    const measurer = createCanvasTextRatioMeasurer();
    const ratio = measurer('abcdefghij', 2, 7);
    assert.equal(ratio.startRatio, 0.2);
    assert.equal(ratio.endRatio, 0.7);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE 5: Integration Test — createAnnotationBatch & undoAnnotationBatch
// ═══════════════════════════════════════════════════════════════════════════

describe('Suite 5: createAnnotationBatch & undoAnnotationBatch integration', () => {
  let S;
  let createAnnotationBatch;
  let undoAnnotationBatch;

  beforeEach(async () => {
    const stateMod = await import('../src/state.js');
    const annMod = await import('../src/annotate.js');
    S = stateMod.S;
    createAnnotationBatch = annMod.createAnnotationBatch;
    undoAnnotationBatch = annMod.undoAnnotationBatch;

    supabaseOps.length = 0;
    S.curPDF = { id: 'pdf_test_1', name: 'Rule122.pdf' };
    S.annotations = [];
    S.annCounts = { pdf_test_1: 0 };
    S.pages = {};
    S.selAnn = null;
    S.activeColor = '#c9a84c';
  });

  it('creates multi-note & cross-page annotations, appends notes to existing annotations with unique IDs, and cleanly undoes the entire batch', async () => {
    assert.equal(typeof createAnnotationBatch, 'function', 'createAnnotationBatch must be exported from src/annotate.js');
    assert.equal(typeof undoAnnotationBatch, 'function', 'undoAnnotationBatch must be exported from src/annotate.js');

    // Pre-existing annotation to test 'append' action
    const preExisting = {
      id: 'ann_pre_1',
      pdf_file_id: 'pdf_test_1',
      page: 42,
      rects: [{ x: 0.1, y: 0.2, w: 0.5, h: 0.02, n: 1 }],
      highlighted_text: 'Sec. 7. Transcribing notes.',
      hex_color: '#c9a84c',
      highlight_mode: 'text',
      notes: [{ id: 'note_pre_1', annotation_id: 'ann_pre_1', note_html: '<p>Original note</p>', order_index: 0 }],
      tags: [],
    };
    S.annotations.push(preExisting);
    S.annCounts.pdf_test_1 = 1;

    const progressEvents = [];
    const batchRes = await createAnnotationBatch(
      [
        {
          action: 'append',
          existingAnnId: 'ann_pre_1',
          page: 42,
          rects: preExisting.rects,
          highlighted_text: preExisting.highlighted_text,
          notes: ['<h4>Overview</h4><p>Appended overview</p>', '<h4>Permutations</h4><ol><li>Q1</li></ol>'],
        },
        {
          action: 'create',
          page: 42,
          rects: [{ x: 0.1, y: 0.4, w: 0.6, h: 0.02, n: 1 }],
          highlighted_text: 'Sec. 8. Transmission of papers.',
          notes: ['<h4>Overview</h4><p>Sec 8 overview</p>', '<h4>Permutations</h4><ol><li>Q1</li></ol>'],
        },
        {
          action: 'create',
          page: 42,
          rects: [
            { x: 0.1, y: 0.85, w: 0.7, h: 0.02, n: 1, p: 42 },
            { x: 0.1, y: 0.1, w: 0.4, h: 0.02, n: 1, p: 43 },
          ],
          highlighted_text: 'must transmit to the clerk of court of the appellate court the complete record',
          notes: ['<p>Cross-page phrase note</p>'],
        },
      ],
      {
        color: '#3b82f6',
        onProgress: (done, total) => progressEvents.push([done, total]),
      }
    );

    assert.equal(batchRes.createdAnnIds.length, 2);
    assert.notEqual(batchRes.createdAnnIds[0], batchRes.createdAnnIds[1], 'collision-free annotation IDs');
    assert.equal(batchRes.appendedNotes.length, 2);
    assert.notEqual(batchRes.appendedNotes[0].noteId, batchRes.appendedNotes[1].noteId, 'collision-free note IDs');
    assert.equal(batchRes.totalNotesCreated, 5);
    assert.deepEqual(batchRes.touchedPages.slice().sort((a, b) => a - b), [42, 43]);
    assert.deepEqual(progressEvents, [[1, 3], [2, 3], [3, 3]]);

    assert.equal(S.annotations.length, 3);
    assert.equal(S.annCounts.pdf_test_1, 3);
    assert.equal(preExisting.notes.length, 3, 'pre-existing annotation now has original + 2 appended notes');

    // Undo the entire batch
    const undoRes = await undoAnnotationBatch(batchRes);
    assert.equal(undoRes.removedAnns, 2);
    assert.equal(undoRes.removedNotes, 2);
    assert.equal(S.annotations.length, 1);
    assert.equal(S.annotations[0].id, 'ann_pre_1');
    assert.equal(S.annotations[0].notes.length, 1);
    assert.equal(S.annotations[0].notes[0].id, 'note_pre_1');
    assert.equal(S.annCounts.pdf_test_1, 1);
  });
});

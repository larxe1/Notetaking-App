import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  convertPastedHtmlToMarkdown,
  parseCodalAnnotations,
  buildSectionNotePayloads,
  extractNormalizedPageTokens,
  buildDocumentTextStream,
  matchCodalSectionsToPdf,
  rematchSingleTarget,
  collectFallbackProvisionTargets,
  buildParsedFromSelectedTargets,
  formatDiagnosticDebugText,
  _detectDuplicate,
  findDuplicateGroupsInAnnotations,
} from '../src/bulk-annotate-engine.js';

function makeMockPdfPage(pageNum, lines, { width = 612, height = 792 } = {}) {
  const items = [];
  let curY = 740;
  const lineStep = 18;
  const fontSize = 12;

  for (const line of lines) {
    const str = String(line || '');
    const w = Math.max(10, str.length * 6);
    items.push({
      str,
      transform: [fontSize, 0, 0, fontSize, 50, curY],
      width: w,
      height: fontSize,
      fontName: 'Times-Roman',
    });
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

async function buildStreamFromPages(pageDefs, ocrByPage = {}) {
  const doc = makeMockPdfDoc(pageDefs);
  const pagesData = [];
  for (const def of pageDefs) {
    pagesData.push(
      await extractNormalizedPageTokens(doc, def.pageNum, {
        ocrData: ocrByPage[def.pageNum] || null,
      })
    );
  }
  return buildDocumentTextStream(pagesData);
}

// ═══════════════════════════════════════════════════════════════════════════
// SUITE R2-1.1: Paragraph-Focused Parsing & PDF Window Anchoring
// ═══════════════════════════════════════════════════════════════════════════

describe('R2-1.1: Paragraph-Focused Subheadings & Anchoring', () => {
  const CIVIL_CODE_PAGES = [
    makeMockPdfPage(161, [
      'Art. 2205. Damages may be recovered:',
      '(1) For loss or impairment of earning capacity in cases of',
      'temporary or permanent personal injury;',
      "(2) For injury to the plaintiff's business standing or commercial credit.",
      'Art. 2206. The amount of damages for death caused by a crime or quasi-delict shall be at least three thousand pesos.',
      '(1) The defendant shall be liable for the loss of the earning capacity of the deceased.',
    ]),
    makeMockPdfPage(162, [
      "Art. 2208. In the absence of stipulation, attorney's fees and expenses of litigation, other than judicial costs, cannot be recovered, except:",
      '(1) When exemplary damages are awarded;',
      "(2) When the defendant's act or omission has compelled the plaintiff to litigate with third persons or to incur expenses to protect his interest;",
      '(4) In case of a clearly unfounded civil action or proceeding against the plaintiff;',
      '(11) In any other case where the court deems it just and equitable that attorney\'s fees and expenses of litigation should be recovered.',
      'Art. 2219. Moral damages may be recovered in the following and analogous cases:',
      '(1) A criminal offense resulting in physical injuries;',
    ]),
  ];

  it('parses paragraph subheadings under Art. 2205, omits empty header, and anchors (1) & (2) inside Art. 2205 PDF window', async () => {
    const raw = `### Article 2205
> Art. 2205. Damages may be recovered:
> (1) For loss or impairment of earning capacity in cases of temporary or permanent personal injury;
> (2) For injury to the plaintiff's business standing or commercial credit.

#### 1. Loss or Impairment of Earning Capacity (Article 2205[1])
* **Formula:** Net Earning Capacity = Life Expectancy x (Gross Annual Income - Necessary Living Expenses).
* **Villa Rey Transit:** Standard computation for earning capacity loss.

#### 2. Injury to Business Standing or Commercial Credit (Art. 2205(2))
* Protects commercial reputation and goodwill even without immediate contract cancellation.
`;

    const parsed = parseCodalAnnotations(raw);
    assert.equal(parsed.sections.length, 1);
    const sec = parsed.sections[0];
    assert.equal(sec.omitEmptyHeader, true, 'omits empty header when no commentary sits outside paragraphs');
    assert.equal(sec.paragraphs.length, 2);

    assert.equal(sec.paragraphs[0].index, 1);
    assert.deepEqual(sec.paragraphs[0].parentProvision, { kind: 'article', num: '2205' });
    assert.equal(sec.paragraphs[0].paragraphKey, '1');
    assert.equal(sec.paragraphs[0].label, 'Art. 2205(1)');
    assert.ok(sec.paragraphs[0].targetText.startsWith('(1) For loss or impairment of earning capacity'));
    assert.ok(sec.paragraphs[0].commentaryMarkdown.includes('Net Earning Capacity'));

    assert.equal(sec.paragraphs[1].index, 2);
    assert.deepEqual(sec.paragraphs[1].parentProvision, { kind: 'article', num: '2205' });
    assert.equal(sec.paragraphs[1].paragraphKey, '2');
    assert.equal(sec.paragraphs[1].label, 'Art. 2205(2)');
    assert.ok(sec.paragraphs[1].targetText.startsWith("(2) For injury to the plaintiff's business standing"));

    const stream = await buildStreamFromPages(CIVIL_CODE_PAGES);
    const matched = matchCodalSectionsToPdf(parsed, stream);
    assert.equal(matched.sections.length, 1);
    assert.equal(matched.sections[0].headerMatch, null, 'empty header omitted from match results');
    assert.equal(matched.sections[0].paragraphMatches.length, 2);
    assert.equal(matched.stats.total, 2);
    assert.equal(matched.stats.matched, 2);
    assert.equal(matched.stats.unmatched, 0);

    const p1 = matched.sections[0].paragraphMatches[0];
    const p2 = matched.sections[0].paragraphMatches[1];
    assert.equal(p1.kind, 'paragraph');
    assert.equal(p1.label, 'Art. 2205(1)');
    assert.equal(p1.page, 161);
    assert.equal(p1.status, 'exact');
    assert.equal(p1.diagnostic.code, 'EXACT');
    assert.ok(p1.matchedText.includes('earning capacity'));
    assert.ok(!p1.matchedText.includes('deceased'), 'must not spill into Art. 2206(1)');

    assert.equal(p2.kind, 'paragraph');
    assert.equal(p2.label, 'Art. 2205(2)');
    assert.equal(p2.page, 161);
    assert.equal(p2.status, 'exact');
    assert.ok(p2.matchedText.includes('business standing'));
  });

  it('supports Paragraph (1), Par. 2, plain numbered subheadings, and keeps header when overview commentary exists', async () => {
    const raw = `### Article 2205
General rule: Article 2205 recognizes two distinct heads of actual damages.

#### Paragraph (1)
Covers temporary or permanent disability reducing future income.

#### Par. 2
Covers loss of commercial credit and goodwill.
`;

    const parsed = parseCodalAnnotations(raw);
    const sec = parsed.sections[0];
    assert.equal(sec.omitEmptyHeader, false, 'keeps header because overview commentary sits outside paragraphs');
    assert.ok(sec.overviewMarkdown.includes('two distinct heads'));
    assert.equal(sec.paragraphs.length, 2);
    assert.equal(sec.paragraphs[0].label, 'Art. 2205(1)');
    assert.equal(sec.paragraphs[0].targetText, '(1)');
    assert.equal(sec.paragraphs[1].label, 'Art. 2205(2)');
    assert.equal(sec.paragraphs[1].targetText, '(2)');

    const stream = await buildStreamFromPages(CIVIL_CODE_PAGES);
    const matched = matchCodalSectionsToPdf(parsed, stream);
    assert.ok(matched.sections[0].headerMatch, 'headerMatch retained');
    assert.equal(matched.sections[0].headerMatch.status, 'exact');
    assert.equal(matched.sections[0].paragraphMatches.length, 2);
    assert.equal(matched.stats.total, 3);
    assert.equal(matched.stats.matched, 3);
    assert.ok(matched.sections[0].paragraphMatches[0].matchedText.includes('For loss or impairment of earning capacity'));
    assert.ok(matched.sections[0].paragraphMatches[1].matchedText.includes("For injury to the plaintiff's business standing"));
  });

  it('handles top-level paragraph subheadings without a preceding Article header (and HTML folder note conversion)', async () => {
    const html = `
      <h3>1. Loss or Impairment of Earning Capacity (Article 2205[1])</h3>
      <ul><li><b>Net Earning Capacity:</b> Life expectancy formula.</li></ul>
      <h3>Article 2205(2) — Business Standing</h3>
      <p>Protects goodwill and commercial credit.</p>
    `;
    const md = convertPastedHtmlToMarkdown(html);
    const parsed = parseCodalAnnotations(md);

    assert.equal(parsed.ruleHeading, null, 'must not swallow top-level paragraph subheading as ruleHeading');
    assert.equal(parsed.sections.length, 1);
    assert.equal(parsed.sections[0].paragraphs.length, 2);
    assert.equal(parsed.sections[0].paragraphs[0].label, 'Art. 2205(1)');
    assert.equal(parsed.sections[0].paragraphs[1].label, 'Art. 2205(2)');

    const stream = await buildStreamFromPages(CIVIL_CODE_PAGES);
    const matched = matchCodalSectionsToPdf(parsed, stream);
    assert.equal(matched.sections[0].headerMatch, null);
    assert.equal(matched.stats.total, 2);
    assert.equal(matched.stats.matched, 2);
    assert.equal(matched.sections[0].paragraphMatches[0].page, 161);
    assert.ok(matched.sections[0].paragraphMatches[0].matchedText.includes('earning capacity'));
    assert.equal(matched.sections[0].paragraphMatches[1].page, 161);
    assert.ok(matched.sections[0].paragraphMatches[1].matchedText.includes('business standing'));
  });

  it('recognizes plain unformatted numbered paragraph subheadings like `1. Loss or Impairment of Earning Capacity (Article 2205[1])`', () => {
    const raw = `Article 2205

1. Loss or Impairment of Earning Capacity (Article 2205[1])
* Uses net earning capacity formula.

2. Injury to Business Standing (Article 2205[2])
* Protects commercial credit.
`;
    const parsed = parseCodalAnnotations(raw);
    assert.equal(parsed.sections.length, 1);
    assert.equal(parsed.sections[0].omitEmptyHeader, true);
    assert.equal(parsed.sections[0].paragraphs.length, 2);
    assert.equal(parsed.sections[0].paragraphs[0].label, 'Art. 2205(1)');
    assert.equal(parsed.sections[0].paragraphs[1].label, 'Art. 2205(2)');
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE R2-1.2: Post-Phrase Unquoted Doctrinal Bullets & Tables (Art. 2208)
// ═══════════════════════════════════════════════════════════════════════════

describe('R2-1.2: Post-Phrase Unquoted Bullets & Tables Routing (Art. 2208 fix)', () => {
  it('flushes active phrase and routes post-phrase unquoted doctrinal bullets & comparison table to parent overviewMarkdown', () => {
    const art2208 = `### Article 2208
> Art. 2208. In the absence of stipulation, attorney's fees and expenses of litigation, other than judicial costs, cannot be recovered, except:
> (1) When exemplary damages are awarded;
> (11) In any other case where the court deems it just and equitable that attorney's fees and expenses of litigation should be recovered.

#### Phrase-by-Phrase Breakdown
* **"(1) When exemplary damages are awarded":** Requires a valid award of exemplary damages first.
  * **Nested detail:** Cannot stand alone without moral, temperate, liquidated, or compensatory damages.
* **"(11) In any other case where the court deems it just and equitable":** Catch-all equitable ground requiring explicit factual justification.
* **Mandatory Justification in the Body of the Decision (*Not Mere Dispositive Portion*):** Even when an exception under Art. 2208 applies, the trial court must state the factual, legal, and equitable basis in the text of the decision.

**Ordinary vs. Extraordinary Attorney's Fees**

| Feature | Ordinary Concept | Extraordinary Concept |
| --- | --- | --- |
| Nature | Reasonable compensation paid by client to counsel | Indemnity for damages ordered against losing party |
| Governing Rule | Contract / Quantum Meruit | Article 2208 |
`;

    const parsed = parseCodalAnnotations(art2208);
    assert.equal(parsed.sections.length, 1);
    const sec = parsed.sections[0];

    assert.equal(sec.phrases.length, 2, 'only the 2 quoted codal phrases are emitted');
    assert.equal(sec.phrases[0].targetText, '(1) When exemplary damages are awarded');
    assert.ok(sec.phrases[0].commentaryMarkdown.includes('Nested detail'), 'indented sub-bullet stays attached to phrase 1');

    assert.equal(sec.phrases[1].targetText, '(11) In any other case where the court deems it just and equitable');
    assert.ok(!sec.phrases[1].commentaryMarkdown.includes('Mandatory Justification'), 'doctrinal bullet must NOT pollute phrase 2');
    assert.ok(!sec.phrases[1].commentaryMarkdown.includes('| Feature |'), 'comparison table must NOT pollute phrase 2');

    assert.ok(sec.overviewMarkdown.includes('Mandatory Justification in the Body of the Decision'), 'doctrinal bullet routed to overviewMarkdown');
    assert.ok(sec.overviewMarkdown.includes("Ordinary vs. Extraordinary Attorney's Fees"), 'table heading routed to overviewMarkdown');
    assert.ok(sec.overviewMarkdown.includes('| Feature | Ordinary Concept | Extraordinary Concept |'), 'Markdown table routed to overviewMarkdown');

    const headerPayloads = buildSectionNotePayloads(sec);
    assert.equal(headerPayloads.length, 1);
    assert.ok(headerPayloads[0].includes('<table class="note-table"'), 'header note renders the comparison table');
  });

  it('routes standalone bold heading + Markdown table after heading-based phrases back to parent overviewMarkdown', () => {
    const raw = `### Article 2208
> Art. 2208. In the absence of stipulation, attorney's fees cannot be recovered, except:

#### Phrase-by-Phrase Annotation
##### 1. "In the absence of stipulation"
- General rule: contractual stipulation governs first.

**Comparison of Concepts**
| Feature | Ordinary | Extraordinary |
| --- | --- | --- |
| Payee | Lawyer | Litigant |
`;
    const parsed = parseCodalAnnotations(raw);
    const sec = parsed.sections[0];
    assert.equal(sec.phrases.length, 1);
    assert.ok(!sec.phrases[0].commentaryMarkdown.includes('Comparison of Concepts'));
    assert.ok(!sec.phrases[0].commentaryMarkdown.includes('| Feature |'));
    assert.ok(sec.overviewMarkdown.includes('Comparison of Concepts'));
    assert.ok(sec.overviewMarkdown.includes('| Payee | Lawyer | Litigant |'));
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE R2-1.3: Match Diagnostics (All 8 Codes) & Debug Formatter
// ═══════════════════════════════════════════════════════════════════════════

describe('R2-1.3: Diagnostic Codes on Every Item & formatDiagnosticDebugText', () => {
  it('emits EXACT, FUZZY_TOKEN_DIFF, FUZZY_OCR_BREAK, HEADER_FOUND_PHRASE_MISSING, NOT_IN_PAGE_SCOPE, PROVISION_NOT_FOUND, NO_TEXT_LAYER, and REJECTED_TOC_ONLY', async () => {
    // 1. TOC-only PDF vs full PDF
    const tocOnlyStream = await buildStreamFromPages([
      makeMockPdfPage(1, [
        'TABLE OF CONTENTS',
        'Art. 2208. Attorney fees ............................... 162',
        'Art. 2209. Interest .................................... 163',
      ]),
    ]);
    const parsedArt2208 = parseCodalAnnotations(`### Article 2208
> Art. 2208. In the absence of stipulation, attorney's fees cannot be recovered.

#### Phrases
1. "In the absence of stipulation"
General rule.
`);
    const tocRes = matchCodalSectionsToPdf(parsedArt2208, tocOnlyStream);
    assert.equal(tocRes.sections[0].headerMatch.status, 'unmatched');
    assert.equal(tocRes.sections[0].headerMatch.diagnostic.code, 'REJECTED_TOC_ONLY');
    assert.equal(tocRes.sections[0].headerMatch.diagnostic.closestPage, 1);

    // 2. NO_TEXT_LAYER (empty stream)
    const emptyRes = matchCodalSectionsToPdf(parsedArt2208, null);
    assert.equal(emptyRes.sections[0].headerMatch.diagnostic.code, 'NO_TEXT_LAYER');
    assert.equal(emptyRes.sections[0].phraseMatches[0].diagnostic.code, 'NO_TEXT_LAYER');
    const rematchNoText = rematchSingleTarget('attorney fees', null);
    assert.equal(rematchNoText.diagnostic.code, 'NO_TEXT_LAYER');

    // 3. Multi-page PDF with EXACT, FUZZY_TOKEN_DIFF, HEADER_FOUND_PHRASE_MISSING, PROVISION_NOT_FOUND, NOT_IN_PAGE_SCOPE
    const multiStream = await buildStreamFromPages([
      makeMockPdfPage(1, ['Chapter 1. General Provisions on Obligations.']),
      makeMockPdfPage(162, [
        "Art. 2208. In the absence of stipulation, attorney's fees and expenses of litigation, other than judicial costs, cannot be recovered, except:",
        '(1) When exemplary damages are awarded;',
        '(4) In case of a clearly unfounded civil action or proceeding against the plaintiff;',
      ]),
    ]);

    const parsedDiag = parseCodalAnnotations(`### Article 2208
> Art. 2208. In the absence of stipulation, attorney's fees cannot be recovered.

#### Phrases
1. "When exemplary damages are awarded"
Exact match phrase.

2. "In case of a clearly unfound civil action or proceedings against plaintiff"
Slight wording diff -> fuzzy token diff.

3. "(4) In case of malicious criminal prosecution involving punitive restitution"
Missing phrase inside found Art. 2208.

### Article 9999
> Art. 9999. Nonexistent statutory provision text.

#### Overview
Not in the Civil Code.
`);

    const fullRes = matchCodalSectionsToPdf(parsedDiag, multiStream);
    const s2208 = fullRes.sections[0];
    assert.equal(s2208.headerMatch.diagnostic.code, 'EXACT');
    assert.equal(s2208.headerMatch.diagnostic.closestPage, 162);

    assert.equal(s2208.phraseMatches[0].diagnostic.code, 'EXACT');
    assert.equal(s2208.phraseMatches[1].status, 'fuzzy');
    assert.equal(s2208.phraseMatches[1].diagnostic.code, 'FUZZY_TOKEN_DIFF');

    assert.equal(s2208.phraseMatches[2].status, 'unmatched');
    assert.equal(s2208.phraseMatches[2].diagnostic.code, 'HEADER_FOUND_PHRASE_MISSING');
    assert.ok(s2208.phraseMatches[2].diagnostic.reason.includes('162'));
    assert.ok(s2208.phraseMatches[2].diagnostic.closestScore > 0);

    const s9999 = fullRes.sections[1];
    assert.equal(s9999.headerMatch.status, 'unmatched');
    assert.equal(s9999.headerMatch.diagnostic.code, 'PROVISION_NOT_FOUND');

    // NOT_IN_PAGE_SCOPE when scoped to page 1 only
    const scopedRes = matchCodalSectionsToPdf(parsedArt2208, multiStream, { pageFrom: 1, pageTo: 1 });
    assert.equal(scopedRes.sections[0].headerMatch.status, 'unmatched');
    assert.equal(scopedRes.sections[0].headerMatch.diagnostic.code, 'NOT_IN_PAGE_SCOPE');
    assert.equal(scopedRes.sections[0].headerMatch.diagnostic.closestPage, 162);
    assert.deepEqual(scopedRes.sections[0].headerMatch.diagnostic.scopePages, [1, 1]);

    // 4. FUZZY_OCR_BREAK on OCR page
    const scannedPage = {
      pageNum: 50,
      getViewport({ scale = 1.0 } = {}) {
        return { width: 600 * scale, height: 800 * scale, transform: [scale, 0, 0, -scale, 0, 800 * scale] };
      },
      async getTextContent() { return { items: [] }; },
    };
    const ocrStream = await buildStreamFromPages([scannedPage], {
      50: {
        lines: [
          {
            str: 'The obligor shall pay exemplary damges promptly',
            rx: 0.1, ry: 0.2, rw: 0.8, rh: 0.02,
            words: [
              { str: 'The', rx: 0.1, ry: 0.2, rw: 0.08, rh: 0.02 },
              { str: 'obligor', rx: 0.2, ry: 0.2, rw: 0.12, rh: 0.02 },
              { str: 'shall', rx: 0.34, ry: 0.2, rw: 0.1, rh: 0.02 },
              { str: 'pay', rx: 0.46, ry: 0.2, rw: 0.08, rh: 0.02 },
              { str: 'exemplary', rx: 0.56, ry: 0.2, rw: 0.16, rh: 0.02 },
              { str: 'damges', rx: 0.74, ry: 0.2, rw: 0.12, rh: 0.02 },
              { str: 'promptly', rx: 0.88, ry: 0.2, rw: 0.1, rh: 0.02 },
            ],
          },
        ],
      },
    });
    const ocrRematch = rematchSingleTarget('The obligor shall pay exemplary damages promptly', ocrStream);
    assert.equal(ocrRematch.status, 'fuzzy');
    assert.equal(ocrRematch.diagnostic.code, 'FUZZY_OCR_BREAK');
    assert.equal(ocrRematch.diagnostic.hadOcrPages, 1);

    // 5. rematchSingleTarget supports manual paragraph citation e.g. `Art. 2208(4)`
    const parRematch = rematchSingleTarget('Art. 2208(4)', multiStream);
    assert.equal(parRematch.status, 'exact');
    assert.equal(parRematch.page, 162);
    assert.ok(parRematch.matchedText.includes('clearly unfounded civil action'));
    assert.equal(parRematch.diagnostic.code, 'EXACT');

    // 6. formatDiagnosticDebugText
    const debugText = formatDiagnosticDebugText(
      [s2208.phraseMatches[1], s2208.phraseMatches[2], s9999.headerMatch],
      { pdfName: 'Civil Code.pdf', sourceFolderName: 'Attorney Fees' }
    );
    assert.ok(debugText.includes('PDF: Civil Code.pdf'));
    assert.ok(debugText.includes('Source Folder: Attorney Fees'));
    assert.ok(debugText.includes('[FUZZY_TOKEN_DIFF]'));
    assert.ok(debugText.includes('[HEADER_FOUND_PHRASE_MISSING]'));
    assert.ok(debugText.includes('[PROVISION_NOT_FOUND]'));
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE R2-1.4: No-Header Subfolder Fallback Collector & Builder
// ═══════════════════════════════════════════════════════════════════════════

describe('R2-1.4: No-Header Subfolder Fallback Targets', () => {
  it('collects inline folder mentions and ancestor folder provisions (including codal-quoted paragraphs) and builds matchable parsed output', async () => {
    const { folderMentions, ancestorGroups } = collectFallbackProvisionTargets({
      folderName: 'Injury to business standing or commercial credit',
      folderHtml: '<p>Under Art. 2205(2), commercial credit is protected. Compare Arts. 2199, 2216, and 2224.</p>',
      ancestors: [
        {
          id: 'fold_parent',
          name: 'Earning capacity, business standing',
          html: `<h3>Article 2205</h3>
            <blockquote>Art. 2205. Damages may be recovered:<br>(1) For loss of earning capacity;<br>(2) For injury to business standing.</blockquote>`,
        },
        {
          id: 'fold_grandparent',
          name: 'Actual or Compensatory',
          html: '<p>See Art. 2199 for general actual damages.</p>',
        },
      ],
    });

    assert.deepEqual(
      folderMentions.map(m => m.label),
      ['Art. 2205(2)', 'Art. 2199', 'Art. 2216', 'Art. 2224']
    );
    assert.equal(ancestorGroups.length, 2);
    assert.equal(ancestorGroups[0].folderId, 'fold_parent');
    assert.ok(ancestorGroups[0].mentions.some(m => m.label === 'Art. 2205'));
    assert.ok(ancestorGroups[0].mentions.some(m => m.label === 'Art. 2205(1)'));
    assert.ok(ancestorGroups[0].mentions.some(m => m.label === 'Art. 2205(2)'));
    assert.equal(ancestorGroups[1].mentions[0].label, 'Art. 2199');

    // Build parsed structure from selected paragraph + header + manual string targets
    const noteMd = '* Protects commercial credit and business reputation even for juridical persons.';
    const built = buildParsedFromSelectedTargets(noteMd, [
      folderMentions[0], // Art. 2205(2)
      'Art. 2199',
    ]);
    assert.equal(built.ruleHeading, null);
    assert.equal(built.sections.length, 2);
    assert.equal(built.sections[0].omitEmptyHeader, true);
    assert.equal(built.sections[0].paragraphs.length, 1);
    assert.equal(built.sections[0].paragraphs[0].label, 'Art. 2205(2)');
    assert.equal(built.sections[1].sectionNumber.num, '2199');
    assert.equal(built.sections[1].overviewMarkdown, noteMd);

    // Match built output against PDF
    const stream = await buildStreamFromPages([
      makeMockPdfPage(160, [
        'Art. 2199. Except as provided by law or by stipulation, one is entitled to an adequate compensation only for such pecuniary loss suffered by him as he has duly proved.',
      ]),
      makeMockPdfPage(161, [
        'Art. 2205. Damages may be recovered:',
        '(1) For loss or impairment of earning capacity;',
        "(2) For injury to the plaintiff's business standing or commercial credit.",
      ]),
    ]);

    const res = matchCodalSectionsToPdf(built, stream);
    assert.equal(res.stats.total, 2);
    assert.equal(res.stats.matched, 2);
    assert.equal(res.sections[0].headerMatch, null);
    assert.equal(res.sections[0].paragraphMatches[0].kind, 'paragraph');
    assert.equal(res.sections[0].paragraphMatches[0].page, 161);
    assert.ok(res.sections[0].paragraphMatches[0].matchedText.includes('business standing'));
    assert.equal(res.sections[1].headerMatch.page, 160);
    assert.equal(res.sections[1].headerMatch.status, 'exact');
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE R2-1.5: Smart Duplicate Defaults (_detectDuplicate)
// ═══════════════════════════════════════════════════════════════════════════

describe('R2-1.5: Smart Duplicate Defaults (Cross-Folder Append vs Same-Folder/Similar Skip)', () => {
  const existingAnn = {
    id: 'ann_2205',
    page: 161,
    rects: [{ x: 0.1, y: 0.2, w: 0.4, h: 0.02, n: 1 }],
    highlighted_text: 'Art. 2205.',
    notes: [
      {
        id: 'n1',
        note_html: '<div data-note-type="general" data-source-folder-id="fold_A" data-source-topic="Damages › Earning Capacity"><p>Net earning capacity uses life expectancy formula.</p></div>',
      },
    ],
  };

  it('defaults to append for cross-folder sourceFolderId when no same-folder or similar note exists', () => {
    const res = _detectDuplicate(
      [{ x: 0.1, y: 0.2, w: 0.4, h: 0.02, n: 1 }],
      [161],
      'Art. 2205.',
      [existingAnn],
      {
        sourceFolderId: 'fold_B',
        incomingNotesPlain: 'Commercial credit covers goodwill of corporations.',
      }
    );
    assert.equal(res.isDuplicate, true);
    assert.equal(res.existingAnnId, 'ann_2205');
    assert.equal(res.duplicateReason, 'cross_folder');
    assert.equal(res.duplicateAction, 'append');
    assert.equal(res.sameFolderNoteCount, 0);
  });

  it('defaults to skip when existing highlight already has a note from the same sourceFolderId', () => {
    const res = _detectDuplicate(
      [{ x: 0.1, y: 0.2, w: 0.4, h: 0.02, n: 1 }],
      [161],
      'Art. 2205.',
      [existingAnn],
      {
        sourceFolderId: 'fold_A',
        incomingNotesPlain: 'Updated earning capacity notes.',
      }
    );
    assert.equal(res.isDuplicate, true);
    assert.equal(res.duplicateReason, 'same_folder');
    assert.equal(res.duplicateAction, 'skip');
    assert.equal(res.sameFolderNoteCount, 1);
  });

  it('defaults to skip with similar_note when a different folder has >=80% similar note text', () => {
    const res = _detectDuplicate(
      [{ x: 0.1, y: 0.2, w: 0.4, h: 0.02, n: 1 }],
      [161],
      'Art. 2205.',
      [existingAnn],
      {
        sourceFolderId: 'fold_B',
        incomingNotesPlain: 'Net earning capacity uses life expectancy formula!',
      }
    );
    assert.equal(res.isDuplicate, true);
    assert.equal(res.duplicateReason, 'similar_note');
    assert.equal(res.duplicateAction, 'skip');
    assert.equal(res.sameFolderNoteCount, 0);
  });

  it('keeps default skip for classic paste when sourceFolderId is omitted', () => {
    const res = _detectDuplicate(
      [{ x: 0.1, y: 0.2, w: 0.4, h: 0.02, n: 1 }],
      [161],
      'Art. 2205.',
      [existingAnn]
    );
    assert.equal(res.isDuplicate, true);
    assert.equal(res.duplicateAction, 'skip');
    assert.equal(res.sameFolderNoteCount, 0);
  });

  it('propagates sourceFolderId smart duplicate defaults through matchCodalSectionsToPdf', async () => {
    const stream = await buildStreamFromPages([
      makeMockPdfPage(161, [
        'Art. 2205. Damages may be recovered:',
        '(1) For loss or impairment of earning capacity;',
      ]),
    ]);
    const parsed = parseCodalAnnotations(`### Article 2205\nDistinct doctrinal commentary from another folder.`);
    const resCross = matchCodalSectionsToPdf(parsed, stream, {
      existingAnnotations: [existingAnn],
      sourceFolderId: 'fold_B',
    });
    assert.equal(resCross.sections[0].headerMatch.isDuplicate, true);
    assert.equal(resCross.sections[0].headerMatch.duplicateReason, 'cross_folder');
    assert.equal(resCross.sections[0].headerMatch.duplicateAction, 'append');

    const resSame = matchCodalSectionsToPdf(parsed, stream, {
      existingAnnotations: [existingAnn],
      sourceFolderId: 'fold_A',
    });
    assert.equal(resSame.sections[0].headerMatch.isDuplicate, true);
    assert.equal(resSame.sections[0].headerMatch.duplicateReason, 'same_folder');
    assert.equal(resSame.sections[0].headerMatch.duplicateAction, 'skip');
    assert.equal(resSame.sections[0].headerMatch.sameFolderNoteCount, 1);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE R2-1.6: Duplicate Cleaner Scanner (findDuplicateGroupsInAnnotations)
// ═══════════════════════════════════════════════════════════════════════════

describe('R2-1.6: Duplicate Cleaner Scanner (findDuplicateGroupsInAnnotations)', () => {
  it('detects overlapping highlights, text-similar same-page highlights, transitive clusters, and intra-highlight duplicate notes', () => {
    const annotations = [
      // Group 1 (p. 40): 3-way Art. 1262 duplicate (rect overlap + text similarity)
      {
        id: 'ann_1262_a',
        page: 40,
        rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02, n: 1 }],
        highlighted_text: 'Article 1262.',
        notes: [
          { id: 'n_a1', note_html: '<div data-note-type="general"><p>Loss of determinate thing extinguishes obligation.</p></div>' },
          { id: 'n_a2', note_html: '<p>Loss of determinate thing extinguishes obligation</p>' },
          { id: 'n_a3', note_html: '<p>Completely distinct exception for generic things.</p>' },
        ],
      },
      {
        id: 'ann_1262_b',
        page: 40,
        rects: [{ x: 0.12, y: 0.2, w: 0.28, h: 0.02, n: 1 }],
        highlighted_text: 'Art. 1262.',
        notes: [],
      },
      {
        id: 'ann_1262_c',
        page: 40,
        rects: [{ x: 0.6, y: 0.8, w: 0.2, h: 0.02, n: 1 }],
        highlighted_text: 'Article 1262',
        notes: [],
      },
      // Different page (p. 99): same text, must NOT be grouped with p. 40
      {
        id: 'ann_1262_other_page',
        page: 99,
        rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02, n: 1 }],
        highlighted_text: 'Article 1262.',
        notes: [],
      },
      // Group 2 (p. 41): same-page text similarity >= 80% without overlapping rects
      {
        id: 'ann_1263_a',
        page: 41,
        rects: [{ x: 0.1, y: 0.1, w: 0.25, h: 0.02, n: 1 }],
        highlighted_text: 'Art. 1263. In an obligation to deliver a generic thing',
        notes: [],
      },
      {
        id: 'ann_1263_b',
        page: 41,
        rects: [{ x: 0.1, y: 0.5, w: 0.25, h: 0.02, n: 1 }],
        highlighted_text: 'Article 1263. In an obligation to deliver a generic thing',
        notes: [],
      },
      // Unique highlight: must not appear in any group
      {
        id: 'ann_unique',
        page: 41,
        rects: [{ x: 0.1, y: 0.8, w: 0.3, h: 0.02, n: 1 }],
        highlighted_text: 'Art. 1264. Partial loss.',
        notes: [{ id: 'n_u1', note_html: '<p>Partial loss rule.</p>' }],
      },
    ];

    const { highlightGroups, noteGroups } = findDuplicateGroupsInAnnotations(annotations);

    assert.equal(highlightGroups.length, 2);
    assert.equal(highlightGroups[0].page, 40);
    assert.equal(highlightGroups[0].anns.length, 3, 'transitive 3-way cluster merged into 1 group');
    assert.equal(highlightGroups[0].reason, 'both');

    assert.equal(highlightGroups[1].page, 41);
    assert.equal(highlightGroups[1].anns.length, 2);
    assert.equal(highlightGroups[1].reason, 'text_similarity');

    assert.equal(noteGroups.length, 1);
    assert.equal(noteGroups[0].annId, 'ann_1262_a');
    assert.equal(noteGroups[0].page, 40);
    assert.equal(noteGroups[0].notes.length, 2);
    assert.deepEqual(
      noteGroups[0].notes.map(n => n.id).sort(),
      ['n_a1', 'n_a2']
    );
  });
});

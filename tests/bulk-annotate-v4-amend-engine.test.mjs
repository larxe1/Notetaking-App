import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  parseCodalAnnotations,
  extractNormalizedPageTokens,
  buildDocumentTextStream,
  matchCodalSectionsToPdf,
  rematchSingleTarget,
  buildAmendmentProvisionKey,
  findMatchingAmendment,
  matchPhrasesAgainstAmendedText,
  buildAmendedTextHtmlWithHighlights,
} from '../src/bulk-annotate-engine.js';

function makeMockPdfPage(pageNum, lines, { width = 612, height = 792 } = {}) {
  const items = [];
  let curY = 740;
  const lineStep = 16;
  const fontSize = 11;

  for (const line of lines) {
    const isObj = line && typeof line === 'object';
    const str = String(isObj ? (line.str || '') : (line || ''));
    const yPos = isObj && typeof line.y === 'number' ? line.y : curY;
    const w = Math.max(10, str.length * 5.5);
    items.push({
      str,
      transform: [fontSize, 0, 0, fontSize, 50, yPos],
      width: w,
      height: fontSize,
      fontName: 'Times-Roman',
    });
    if (!isObj || typeof line.y !== 'number') {
      curY -= lineStep;
    }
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

async function buildStreamFromPages(pageDefs) {
  const map = new Map();
  for (const def of pageDefs) map.set(def.pageNum, def);
  const doc = {
    numPages: pageDefs.length,
    async getPage(pageNum) {
      const pg = map.get(pageNum);
      if (!pg) throw new Error(`Mock page ${pageNum} not found`);
      return pg;
    },
  };
  const pagesData = [];
  for (const def of pageDefs) {
    pagesData.push(await extractNormalizedPageTokens(doc, def.pageNum));
  }
  return buildDocumentTextStream(pagesData);
}

function buildLargeSyntheticStream(targetChars = 25000, tailInsert = '') {
  const sentences = [
    'The presiding officer shall examine the record and verify whether all formal pleadings were timely submitted to the registry.',
    'Whenever a party requests an extension for good cause, the clerk shall log the motion and notify counsel of record.',
    'No administrative sanction shall be imposed unless written notice and an opportunity to present documentary proof are provided.',
    'Every certified transcript must carry the docket number, filing timestamp, and signature of the authorized deputy clerk.',
    'Upon receipt of the verified manifest, the reviewing board shall calendar the conference within fifteen working days.',
    'Failure to attach the required verification shall be treated as a curable defect unless the tribunal directs otherwise.',
    'All interim directives remain effective pending final resolution of the consolidated administrative proceeding.',
    'Where two districts assert concurrent venue, the docket first entered in good faith shall govern subsequent filings.',
  ];

  const pages = [];
  let totalChars = 0;
  let pageNum = 1;
  let idx = 0;

  while (totalChars < targetChars) {
    const lines = [];
    if (pageNum === 1) {
      lines.push('RULE 112');
      lines.push('Section 1. General Procedural Registry.');
    }
    for (let li = 0; li < 24 && totalChars < targetChars; li++) {
      const s = `Clause ${idx + 1}: ${sentences[idx % sentences.length]}`;
      lines.push(s);
      totalChars += s.length + 1;
      idx++;
    }
    pages.push(makeMockPdfPage(pageNum, lines));
    pageNum++;
  }

  if (tailInsert) {
    pages.push(makeMockPdfPage(pageNum, [tailInsert]));
  }
  return buildStreamFromPages(pages);
}

// ═══════════════════════════════════════════════════════════════════════════
// SUITE V4-1: Performance Invariant (No CPU Freeze in Fuzzy / Partial Match)
// ═══════════════════════════════════════════════════════════════════════════

describe('V4-1: Performance Invariant (_fuzzyMatchInRange & _findClosestPartialMatchInRange)', () => {
  it('completes matching a 60-word unmatched phrase across a 24,000+ char section in < 100ms', async () => {
    const stream = await buildLargeSyntheticStream(25000);
    assert.ok(stream.rawText.length >= 24000, `Expected >=24000 chars, got ${stream.rawText.length}`);

    // 60-word unmatched phrase containing common stop words & legal vocabulary
    const unmatched60Words = [
      'Whenever an investigating magistrate determines that a maritime vessel carrying',
      'perishable agricultural cargo must post a provisional customs bond before leaving',
      'the designated anchorage, the harbor authority shall convene an expedited',
      'valuation committee composed of three neutral appraisers who shall inspect',
      'the manifest, verify insurance certificates, calculate tariff adjustments,',
      'and issue a binding clearance memorandum within seventy-two consecutive',
      'hours from formal dockside registration.',
    ].join(' ');
    assert.ok(unmatched60Words.split(/\s+/).length >= 58);

    const t0 = performance.now();
    const res = rematchSingleTarget(unmatched60Words, stream, {
      windowStart: 0,
      windowEnd: stream.rawText.length,
    });
    const elapsedMs = performance.now() - t0;

    assert.equal(res.status, 'unmatched');
    assert.ok(
      elapsedMs < 100,
      `Expected < 100ms for 60-word unmatched phrase over ${stream.rawText.length} chars, took ${elapsedMs.toFixed(1)}ms`
    );
  });

  it('still accurately fuzzy-matches a 55+ word phrase with OCR typos located at the very end of a 24,000+ char section in < 100ms', async () => {
    const tailText =
      'When a detained claimant executes a written waiver of custodial interrogation in the presence of independent counsel, the inquest officer shall record the exact hour of arrival, verify voluntariness without coercion, preserve every medical certificate attached to the booking sheet, and transmit the complete dossier to the chief prosecutor within thirty-six hours of apprehension.';

    // Introduce minor OCR character typos in the query
    const ocrQuery = tailText
      .replace('voluntariness', 'voluntarinoss')
      .replace('independent', 'independenf')
      .replace('certificate', 'certificale');

    const stream = await buildLargeSyntheticStream(24500, tailText);
    assert.ok(stream.rawText.length >= 24500);

    const t0 = performance.now();
    const res = rematchSingleTarget(ocrQuery, stream, {
      windowStart: 0,
      windowEnd: stream.rawText.length,
    });
    const elapsedMs = performance.now() - t0;

    assert.equal(res.status, 'fuzzy');
    assert.ok(res.confidence >= 0.72, `Expected confidence >= 0.72, got ${res.confidence}`);
    assert.ok(res.matchedText.includes('detained claimant'));
    assert.ok(
      elapsedMs < 100,
      `Expected < 100ms for tail fuzzy match, took ${elapsedMs.toFixed(1)}ms`
    );
  });

  it('preserves fuzzy matching accuracy for short 3-word OCR-typo queries', async () => {
    const stream = await buildStreamFromPages([
      makeMockPdfPage(1, [
        'Section 4. Special Notice.',
        'The tribunal shall issue a written mandate upon lawful petition.',
      ]),
    ]);
    const res = rematchSingleTarget('wriffen mandate upon', stream);
    assert.equal(res.status, 'fuzzy');
    assert.ok(res.matchedText.toLowerCase().includes('written mandate upon'));
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE V4-2: (formerly Section N) Parser, Italic Quotes, Zero-Space & Tags
// ═══════════════════════════════════════════════════════════════════════════

describe('V4-2: (formerly Section N) Parser Upgrade & Text Matching Edge Cases', () => {
  it('parses (formerly Section N), (old Sec. N), (formerly Art. N), and Constitutional formerly clauses cleanly', () => {
    const md = [
      '## Rule 112 — Preliminary Review',
      '',
      '#### Section 6 (formerly Section 7). Warrantless Detention Review',
      '> *"When a person is detained without an arrest order, an inquest review shall follow."*',
      '',
      '##### Overview',
      'Covers warrantless detention procedures.',
      '',
      '#### Section 7 (formerly Section 8). Case Records',
      'Records shall be kept in the docket.',
      '',
      '### Art. 224 (formerly Art. 217). Tribunal Jurisdiction',
      'Exclusive original jurisdiction over labor disputes.',
      '',
      '### Sec. 5 (old Sec. 4). Scope of Application',
      'Applies to all covered proceedings.',
      '',
      '### Art. III, Sec. 12 (previously Sec. 20). Custodial Rights',
      'Guarantees right to competent counsel.',
    ].join('\n');

    const parsed = parseCodalAnnotations(md);
    assert.equal(parsed.sections.length, 5);

    const s0 = parsed.sections[0];
    assert.equal(s0.sectionNumber.kind, 'section');
    assert.equal(s0.sectionNumber.num, '6');
    assert.deepEqual(s0.sectionNumber.altNums, ['7']);
    assert.equal(s0.sectionNumber.formerlyLabel, 'formerly Sec. 7');
    assert.equal(s0.sectionTitle, 'Warrantless Detention Review');
    assert.equal(
      s0.codalQuote,
      'When a person is detained without an arrest order, an inquest review shall follow.'
    );

    const s1 = parsed.sections[1];
    assert.equal(s1.sectionNumber.num, '7');
    assert.deepEqual(s1.sectionNumber.altNums, ['8']);
    assert.equal(s1.sectionNumber.formerlyLabel, 'formerly Sec. 8');
    assert.equal(s1.sectionTitle, 'Case Records');

    const s2 = parsed.sections[2];
    assert.equal(s2.sectionNumber.kind, 'article');
    assert.equal(s2.sectionNumber.num, '224');
    assert.deepEqual(s2.sectionNumber.altNums, ['217']);
    assert.equal(s2.sectionNumber.formerlyLabel, 'formerly Art. 217');
    assert.equal(s2.sectionTitle, 'Tribunal Jurisdiction');

    const s3 = parsed.sections[3];
    assert.equal(s3.sectionNumber.kind, 'section');
    assert.equal(s3.sectionNumber.num, '5');
    assert.deepEqual(s3.sectionNumber.altNums, ['4']);
    assert.equal(s3.sectionNumber.formerlyLabel, 'formerly Sec. 4');
    assert.equal(s3.sectionTitle, 'Scope of Application');

    const s4 = parsed.sections[4];
    assert.equal(s4.sectionNumber.parentArticleRoman, 'III');
    assert.equal(s4.sectionNumber.num, '12');
    assert.deepEqual(s4.sectionNumber.altNums, ['20']);
    assert.equal(s4.sectionNumber.formerlyLabel, 'formerly Sec. 20');
    assert.equal(s4.sectionTitle, 'Custodial Rights');
  });

  it('captures standalone multi-paragraph italicized codal quotes without > prefix', () => {
    const md = [
      '#### Section 6 (formerly Section 7). Warrantless Detention Review',
      '*"First paragraph of the updated codal text describing inquest review.',
      '',
      'Before the information is filed, the respondent may request a full review."*',
      '',
      '##### Overview',
      'Key doctrinal takeaways.',
    ].join('\n');

    const parsed = parseCodalAnnotations(md);
    assert.equal(parsed.sections.length, 1);
    assert.ok(parsed.sections[0].codalQuote.includes('First paragraph of the updated codal text'));
    assert.ok(parsed.sections[0].codalQuote.includes('Before the information is filed'));
    assert.ok(!parsed.sections[0].codalQuote.startsWith('*'));
    assert.ok(!parsed.sections[0].codalQuote.endsWith('*'));
    assert.ok(parsed.sections[0].overviewMarkdown.includes('Key doctrinal takeaways'));
  });

  it('anchors Section 6 (formerly Section 7) to old Section 7 even when old PDF also has a different Section 6', async () => {
    const md = [
      '## Rule 112 — Preliminary Investigation',
      '',
      '#### Section 6 (formerly Section 7). Warrantless Detention Review',
      '> *"When a subject is lawfully detained without a warrant, inquest review applies."*',
      '',
      '##### Phrase-by-Phrase',
      '1. **"inquest review applies"** — Triggers summary fiscal evaluation.',
    ].join('\n');

    const stream = await buildStreamFromPages([
      makeMockPdfPage(1, [
        'RULE 112',
        'Section 6. Issuance of Arrest Orders. — Within ten days from filing, the judge evaluates probable cause.',
        'Section 7. Warrantless Detention Review. — When a subject is lawfully detained without a warrant, inquest review applies.',
      ]),
    ]);

    const parsed = parseCodalAnnotations(md);
    const matched = matchCodalSectionsToPdf(parsed, stream);
    const sec0 = matched.sections[0];
    assert.equal(sec0.headerMatch.status, 'exact');
    assert.equal(sec0.headerMatch.matchedAltNum, '7');
    assert.ok(sec0.headerMatch.matchedText.includes('Section 7'));
    assert.equal(sec0.phraseMatches[0].status, 'exact');
  });

  it('matches across zero-space PDF breaks (person.Before / inception.After) and strips complex historical tags like (7a; sec. 2, R.A. No. 7438)', async () => {
    const stream = await buildStreamFromPages([
      makeMockPdfPage(1, [
        'Section 7. Review of Detention.',
        'The inquiry covers any offense committed by that person.Before the complaint is filed, counsel may appear.',
        'The waiver operates from its inception.After five days from notice, the docket closes.',
      ]),
    ]);

    const hit1 = rematchSingleTarget('committed by that person. Before the complaint is filed', stream);
    assert.equal(hit1.status, 'exact');
    assert.ok(hit1.matchedText.includes('person.Before'));

    const hit2 = rematchSingleTarget('operates from its inception. After five days from notice', stream);
    assert.equal(hit2.status, 'exact');
    assert.ok(hit2.matchedText.includes('inception.After'));

    const hit3 = rematchSingleTarget(
      'After five days from notice, the docket closes. (7a; sec. 2, R.A. No. 7438)',
      stream
    );
    assert.equal(hit3.status, 'exact');
    assert.ok(hit3.matchedText.includes('the docket closes'));
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE V4-3: buildAmendmentProvisionKey & findMatchingAmendment
// ═══════════════════════════════════════════════════════════════════════════

describe('V4-3: buildAmendmentProvisionKey & findMatchingAmendment', () => {
  it('builds canonical keys, altKeys, ruleContext, and provisionLabel across Rule, Roman, and plain provisions', () => {
    const r112 = buildAmendmentProvisionKey(
      { kind: 'section', num: '6', rawLabel: 'Section 6', altNums: ['7'], formerlyLabel: 'formerly Sec. 7' },
      'Rule 112 — Preliminary Investigation'
    );
    assert.equal(r112.provisionKey, 'rule:112|section:6');
    assert.equal(r112.ruleContext, 'Rule 112');
    assert.equal(r112.provisionLabel, 'Rule 112, Sec. 6');
    assert.deepEqual(r112.altKeys, ['section:6', 'rule:112|section:7', 'section:7']);

    const constit = buildAmendmentProvisionKey(
      { kind: 'section', num: '18', parentArticleRoman: 'II' },
      ''
    );
    assert.equal(constit.provisionKey, 'art:ii|section:18');
    assert.equal(constit.ruleContext, 'Art. II');
    assert.equal(constit.provisionLabel, 'Art. II, Sec. 18');
    assert.deepEqual(constit.altKeys, ['section:18']);

    const plainArt = buildAmendmentProvisionKey({ kind: 'article', num: '2205' });
    assert.equal(plainArt.provisionKey, 'article:2205');
    assert.deepEqual(plainArt.altKeys, []);
    assert.equal(plainArt.ruleContext, '');
    assert.equal(plainArt.provisionLabel, 'Art. 2205');

    const titleArt = buildAmendmentProvisionKey({ kind: 'article', num: '1156' }, 'Title IV — Obligations');
    assert.equal(titleArt.provisionKey, 'title:iv|article:1156');
    assert.equal(titleArt.ruleContext, 'Title IV');
    assert.deepEqual(titleArt.altKeys, ['article:1156']);

    const empty = buildAmendmentProvisionKey(null);
    assert.equal(empty.provisionKey, '');
    assert.deepEqual(empty.altKeys, []);
  });

  it('strictly prevents Rule 112 Sec. 6 from colliding with Rule 110 Sec. 6 while supporting altKeys and contextless lookup', () => {
    const amendR110 = {
      id: 'am-110-6',
      provision_key: 'rule:110|section:6',
      alt_keys: ['section:6'],
      rule_context: 'Rule 110',
      amended_text: 'Rule 110 Sec. 6 updated text.',
    };
    const amendR112 = {
      id: 'am-112-6',
      provision_key: 'rule:112|section:6',
      alt_keys: ['section:6', 'rule:112|section:7', 'section:7'],
      rule_context: 'Rule 112',
      amended_text: 'Rule 112 Sec. 6 (formerly Sec. 7) updated text.',
    };
    const amendArtII = {
      id: 'am-art2-18',
      provision_key: 'art:ii|section:18',
      alt_keys: ['section:18'],
      rule_context: 'Art. II',
      amended_text: 'Art. II Sec. 18 updated text.',
    };

    // Never collide when only the other Rule exists
    assert.equal(
      findMatchingAmendment([amendR110], { kind: 'section', num: '6', altNums: ['7'] }, 'Rule 112'),
      null
    );
    assert.equal(
      findMatchingAmendment([amendR112], { kind: 'section', num: '6' }, 'Rule 110'),
      null
    );
    assert.equal(
      findMatchingAmendment([amendR112], { kind: 'section', num: '7' }, 'Rule 110'),
      null
    );

    // Exact match with both present
    assert.equal(
      findMatchingAmendment([amendR110, amendR112], { kind: 'section', num: '6' }, 'Rule 112')?.id,
      'am-112-6'
    );
    assert.equal(
      findMatchingAmendment([amendR110, amendR112], { kind: 'section', num: '6' }, 'Rule 110')?.id,
      'am-110-6'
    );

    // Match old Sec. 7 under Rule 112 via candidate alt_keys
    assert.equal(
      findMatchingAmendment([amendR110, amendR112], { kind: 'section', num: '7' }, 'Rule 112')?.id,
      'am-112-6'
    );

    // Roman Article isolation
    assert.equal(
      findMatchingAmendment([amendArtII], { kind: 'section', num: '18', parentArticleRoman: 'III' }),
      null
    );
    assert.equal(
      findMatchingAmendment([amendArtII], { kind: 'section', num: '18', parentArticleRoman: 'II' })?.id,
      'am-art2-18'
    );

    // Contextless hover citation falls back via alt_keys cleanly
    assert.equal(
      findMatchingAmendment([amendR112], { kind: 'section', num: '7' }, '')?.id,
      'am-112-6'
    );
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE V4-4: matchPhrasesAgainstAmendedText
// ═══════════════════════════════════════════════════════════════════════════

describe('V4-4: matchPhrasesAgainstAmendedText', () => {
  it('matches exact, italicized, ellipsis, slash, historical-tag, fuzzy phrases and paragraphs with exact UTF-16 offsets', () => {
    const amendedText = [
      '(a) When an individual is lawfully detained without a warrant, the prosecutor may file the charge after inquest.',
      '',
      '(b) Before the charge is filed, the respondent may demand a full preliminary review within five days from notice.',
      '',
      'The officer shall preserve every booking record from its inception.After clearance, the file transfers to the clerk.',
    ].join('\n');

    const phrases = [
      { index: 1, targetText: '*"lawfully detained without a warrant"*' },
      { index: 2, targetText: 'prosecutor may file ... after inquest' },
      { index: 3, targetText: 'demand a full preliminary review / five days from notice' },
      { index: 4, targetText: 'five days from notice. (7a; sec. 2, R.A. No. 7438)' },
      { index: 5, targetText: 'from its inception. After clearance' },
      { index: 6, targetText: 'preserve every booklng recrod from' },
      { index: 7, targetText: 'completely nonexistent maritime admiralty clause' },
    ];

    const paragraphs = [
      { paragraphKey: 'a', label: 'Sec. 6(a)', targetText: '(a)' },
      { paragraphKey: 'b', label: 'Sec. 6(b)', targetText: 'Before the charge is filed, the respondent may demand a full preliminary review within five days from notice.' },
      { paragraphKey: 'z', label: 'Sec. 6(z)', targetText: '(z)' },
    ];

    const { phraseHits, paragraphHits } = matchPhrasesAgainstAmendedText(amendedText, phrases, paragraphs);
    assert.equal(phraseHits.length, 7);
    assert.equal(paragraphHits.length, 3);

    // Phrase 1: exact italic quote
    assert.equal(phraseHits[0].status, 'exact');
    assert.equal(
      amendedText.slice(phraseHits[0].startOffset, phraseHits[0].endOffset),
      'lawfully detained without a warrant'
    );

    // Phrase 2: ellipsis match
    assert.equal(phraseHits[1].status, 'fuzzy');
    assert.ok(amendedText.slice(phraseHits[1].startOffset, phraseHits[1].endOffset).startsWith('prosecutor may file'));
    assert.ok(amendedText.slice(phraseHits[1].startOffset, phraseHits[1].endOffset).endsWith('after inquest'));

    // Phrase 3: slash-segmented match
    assert.equal(phraseHits[2].status, 'fuzzy');
    assert.ok(amendedText.slice(phraseHits[2].startOffset, phraseHits[2].endOffset).includes('five days from notice'));

    // Phrase 4: trailing historical tag stripped
    assert.equal(phraseHits[3].status, 'exact');
    assert.ok(amendedText.slice(phraseHits[3].startOffset, phraseHits[3].endOffset).includes('five days from notice'));

    // Phrase 5: zero-space break
    assert.equal(phraseHits[4].status, 'exact');
    assert.equal(
      amendedText.slice(phraseHits[4].startOffset, phraseHits[4].endOffset),
      'from its inception.After clearance'
    );

    // Phrase 6: fuzzy OCR typo
    assert.equal(phraseHits[5].status, 'fuzzy');
    assert.ok(amendedText.slice(phraseHits[5].startOffset, phraseHits[5].endOffset).includes('booking record'));

    // Phrase 7: unmatched
    assert.equal(phraseHits[6].status, 'unmatched');
    assert.equal(phraseHits[6].startOffset, -1);
    assert.equal(phraseHits[6].endOffset, -1);

    // Paragraph (a) by key
    assert.equal(paragraphHits[0].status, 'exact');
    assert.ok(amendedText.slice(paragraphHits[0].startOffset, paragraphHits[0].endOffset).startsWith('(a)'));

    // Paragraph (b) by targetText
    assert.equal(paragraphHits[1].status, 'exact');
    assert.ok(amendedText.slice(paragraphHits[1].startOffset, paragraphHits[1].endOffset).includes('Before the charge is filed'));

    // Paragraph (z) missing
    assert.equal(paragraphHits[2].status, 'unmatched');
    assert.equal(paragraphHits[2].startOffset, -1);
  });

  it('supports prose paragraph indexing when amended text has unnumbered paragraphs', () => {
    const prose = 'First unnumbered paragraph about filing.\n\nSecond unnumbered paragraph about notice.';
    const { paragraphHits } = matchPhrasesAgainstAmendedText(prose, [], [
      { paragraphKey: '2', label: 'Sec. 6(2)', targetText: '(2)' },
    ]);
    assert.equal(paragraphHits[0].status, 'exact');
    assert.equal(
      prose.slice(paragraphHits[0].startOffset, paragraphHits[0].endOffset),
      'Second unnumbered paragraph about notice.'
    );
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE V4-5: buildAmendedTextHtmlWithHighlights
// ═══════════════════════════════════════════════════════════════════════════

describe('V4-5: buildAmendedTextHtmlWithHighlights', () => {
  it('escapes HTML & sanitizes colors (no XSS), renders <mark>, <p>, and <br>', () => {
    const amendedText = 'Check <script>alert(1)</script> & rules.\nLine two here.\n\nSecond paragraph text.';
    const phrases = [
      {
        id: 'p1" onclick="evil()',
        quote: '<script>alert(1)</script>',
        startOffset: 6,
        endOffset: 31,
        hex_color: 'red; background:url(javascript:alert(1))',
      },
      {
        id: 'p2',
        quote: 'Second paragraph',
        startOffset: amendedText.indexOf('Second paragraph'),
        endOffset: amendedText.indexOf('Second paragraph') + 'Second paragraph'.length,
        hex_color: '#34d399',
      },
    ];

    const html = buildAmendedTextHtmlWithHighlights(amendedText, phrases);

    // Zero unescaped script tags or injected attributes
    assert.ok(!html.includes('<script>'));
    assert.ok(!html.includes('javascript:'));
    assert.ok(!html.includes('onclick="evil'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(html.includes('&amp; rules.<br>Line two here.'));
    assert.ok(html.includes('style="--amend-hl-color:#c9a84c"'));
    assert.ok(html.includes('data-phrase-id="p2" style="--amend-hl-color:#34d399">Second paragraph</mark>'));
    assert.equal((html.match(/<p>/g) || []).length, 2);
  });

  it('resolves overlapping spans by earliest start then longest span, and recovers drifted offsets via fallback', () => {
    const amendedText = 'The prosecutor shall review the record promptly and file the charge.';
    const phrases = [
      // Shorter span at same start as longer span -> longer span should win
      { id: 'short', quote: 'prosecutor', startOffset: 4, endOffset: 14, hex_color: '#f59e0b' },
      { id: 'long', quote: 'prosecutor shall review', startOffset: 4, endOffset: 27, hex_color: '#60a5fa' },
      // Overlapping middle span -> dropped because covered by `long`
      { id: 'overlap', quote: 'review the record', startOffset: 21, endOffset: 38, hex_color: '#f43f5e' },
      // Drifted offset (wrong numbers) -> recovered via indexOf fallback on `quote`
      { id: 'drifted', quote: 'file the charge', startOffset: 0, endOffset: 3, hex_color: '#a78bfa' },
    ];

    const html = buildAmendedTextHtmlWithHighlights(amendedText, phrases);
    assert.ok(html.includes('data-phrase-id="long"'));
    assert.ok(!html.includes('data-phrase-id="short"'));
    assert.ok(!html.includes('data-phrase-id="overlap"'));
    assert.ok(html.includes('data-phrase-id="drifted" style="--amend-hl-color:#a78bfa">file the charge</mark>'));
  });

  it('splits a highlight spanning across a blank-line paragraph break cleanly without invalid nested tags', () => {
    const amendedText = 'First line end.\n\nSecond line start.';
    const phrases = [
      { id: 'cross', quote: amendedText.slice(6, 28), startOffset: 6, endOffset: 28, hex_color: '#c9a84c' },
    ];
    const html = buildAmendedTextHtmlWithHighlights(amendedText, phrases);
    assert.equal(
      html,
      '<p>First <mark class="amend-hl" data-phrase-id="cross" style="--amend-hl-color:#c9a84c">line end.</mark></p>' +
        '<p><mark class="amend-hl" data-phrase-id="cross" style="--amend-hl-color:#c9a84c">Second line</mark> start.</p>'
    );
  });
});

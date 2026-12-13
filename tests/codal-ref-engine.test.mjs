import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  canonicalPdfId,
  resolveDefaultRefPdf,
  computeFolderTopicTag,
  parseCitationsInText,
  parseProvisionsFromPages,
  extractMentionsFromFolderHtml,
  resolveHighlightProvisionKey,
  wrapNoteWithSourceMeta,
  parseNoteSourceMeta,
} from '../src/codal-ref-engine.js';

describe('canonicalPdfId (Review Focus #5)', () => {
  const pdfs = [
    { id: 'pdf_1786177138060', name: 'Civil Code', subject_id: 'subj_torts', linked_pdf_id: null },
    { id: 'pdf_sales_cc_link', name: 'Civil Code', subject_id: 'subj_sales', linked_pdf_id: 'pdf_1786177138060' },
    { id: 'pdf_prop_cc_link', name: 'Civil Code', subject_id: 'subj_prop', linked_pdf_id: 'pdf_1786177138060' },
    { id: 'pdf_chained_link', name: 'Civil Code (chained)', subject_id: 'subj_other', linked_pdf_id: 'pdf_sales_cc_link' },
    { id: 'pdf_cycle_a', name: 'Cycle A', linked_pdf_id: 'pdf_cycle_b' },
    { id: 'pdf_cycle_b', name: 'Cycle B', linked_pdf_id: 'pdf_cycle_a' },
  ];

  it('canonicalizes a linked Civil Code shortcut object in Sales to truePdfId', () => {
    assert.equal(canonicalPdfId(pdfs[1], pdfs), 'pdf_1786177138060');
    assert.equal(canonicalPdfId(pdfs[2], pdfs), 'pdf_1786177138060');
    assert.equal(canonicalPdfId(pdfs[0], pdfs), 'pdf_1786177138060');
  });

  it('canonicalizes a string linked PDF ID by looking it up in pdfs', () => {
    assert.equal(canonicalPdfId('pdf_sales_cc_link', pdfs), 'pdf_1786177138060');
    assert.equal(canonicalPdfId('pdf_chained_link', pdfs), 'pdf_1786177138060');
    assert.equal(canonicalPdfId('pdf_unknown_id', pdfs), 'pdf_unknown_id');
  });

  it('handles null/empty inputs and cycles safely without infinite loops', () => {
    assert.equal(canonicalPdfId(null, pdfs), '');
    assert.equal(canonicalPdfId(undefined, pdfs), '');
    assert.equal(canonicalPdfId('', pdfs), '');
    const cycleRes = canonicalPdfId('pdf_cycle_a', pdfs);
    assert.ok(cycleRes === 'pdf_cycle_a' || cycleRes === 'pdf_cycle_b');
  });
});

describe('resolveDefaultRefPdf (inheritance, override, canonicalization, cycles)', () => {
  const subjects = [
    { id: 'subj_torts', name: 'Torts' },
    { id: 'subj_sales', name: 'Sales' },
    { id: 'subj_empty', name: 'Empty Subject' },
  ];
  const pdfs = [
    { id: 'pdf_1786177138060', name: 'Civil Code', subject_id: 'subj_torts', linked_pdf_id: null },
    { id: 'pdf_sales_cc_link', name: 'Civil Code', subject_id: 'subj_sales', linked_pdf_id: 'pdf_1786177138060' },
    { id: 'pdf_rtl', name: 'Rice Tariffication Law', subject_id: 'subj_torts', linked_pdf_id: null },
  ];
  const folders = [
    { id: 'fold_damages', name: 'Damages', subject_id: 'subj_torts', parent_folder_id: null },
    { id: 'fold_actual', name: 'Actual or Compensatory', subject_id: 'subj_torts', parent_folder_id: 'fold_damages' },
    { id: 'fold_earning', name: 'Earning capacity', subject_id: 'subj_torts', parent_folder_id: 'fold_actual' },
    { id: 'fold_sales_root', name: 'Perfection', subject_id: 'subj_sales', parent_folder_id: null },
    { id: 'fold_cyc_1', name: 'Cycle 1', subject_id: 'subj_torts', parent_folder_id: 'fold_cyc_2' },
    { id: 'fold_cyc_2', name: 'Cycle 2', subject_id: 'subj_torts', parent_folder_id: 'fold_cyc_1' },
    { id: 'fold_unmapped', name: 'No Ref', subject_id: 'subj_empty', parent_folder_id: null },
  ];

  it('inherits Subject default PDF down nested folders', () => {
    const defaultMap = {
      updatedAt: 100,
      subjects: { subj_torts: 'pdf_1786177138060' },
      folders: {},
    };
    const res = resolveDefaultRefPdf('fold_earning', { folders, subjects, pdfs, defaultMap });
    assert.ok(res);
    assert.equal(res.truePdfId, 'pdf_1786177138060');
    assert.equal(res.pdf.id, 'pdf_1786177138060');
    assert.equal(res.source, 'subject');
    assert.equal(res.sourceId, 'subj_torts');
    assert.equal(res.sourceName, 'Torts');
  });

  it('honors closer Folder override over ancestor Folder override and Subject default', () => {
    const defaultMap = {
      updatedAt: 200,
      subjects: { subj_torts: 'pdf_1786177138060' },
      folders: { fold_actual: 'pdf_rtl' },
    };
    const res = resolveDefaultRefPdf('fold_earning', { folders, subjects, pdfs, defaultMap });
    assert.ok(res);
    assert.equal(res.truePdfId, 'pdf_rtl');
    assert.equal(res.pdf.id, 'pdf_rtl');
    assert.equal(res.source, 'folder');
    assert.equal(res.sourceId, 'fold_actual');
    assert.equal(res.sourceName, 'Actual or Compensatory');
  });

  it('canonicalizes a linked shortcut PDF set on Sales subject to the canonical Civil Code', () => {
    const defaultMap = {
      updatedAt: 300,
      subjects: { subj_sales: 'pdf_sales_cc_link' },
      folders: {},
    };
    const res = resolveDefaultRefPdf('fold_sales_root', { folders, subjects, pdfs, defaultMap });
    assert.ok(res);
    assert.equal(res.truePdfId, 'pdf_1786177138060');
    assert.equal(res.pdf.id, 'pdf_1786177138060');
    assert.equal(res.source, 'subject');
    assert.equal(res.sourceName, 'Sales');
  });

  it('guards against parent_folder_id cycles and falls back cleanly to subject', () => {
    const defaultMap = {
      updatedAt: 400,
      subjects: { subj_torts: 'pdf_1786177138060' },
      folders: {},
    };
    const res = resolveDefaultRefPdf('fold_cyc_1', { folders, subjects, pdfs, defaultMap });
    assert.ok(res);
    assert.equal(res.truePdfId, 'pdf_1786177138060');
    assert.equal(res.source, 'subject');
  });

  it('returns null when no default is configured or folder does not exist', () => {
    const defaultMap = { updatedAt: 1, subjects: {}, folders: {} };
    assert.equal(resolveDefaultRefPdf('fold_unmapped', { folders, subjects, pdfs, defaultMap }), null);
    assert.equal(resolveDefaultRefPdf('fold_missing', { folders, subjects, pdfs, defaultMap }), null);
  });
});

describe('computeFolderTopicTag', () => {
  const folders = [
    { id: 'f1', name: 'Damages', parent_folder_id: null },
    { id: 'f2', name: '  Moral   Damages  ', parent_folder_id: 'f1' },
    { id: 'f3', name: 'Purpose', parent_folder_id: 'f2' },
    { id: 'f4', name: '  Actual or Compensatory ', parent_folder_id: null },
    { id: 'f5', name: 'Earning capacity, business standing', parent_folder_id: 'f4' },
  ];

  it('produces "Parent › Folder" when parent exists and "Folder" for top-level', () => {
    assert.equal(computeFolderTopicTag('f3', folders), 'Moral Damages › Purpose');
    assert.equal(computeFolderTopicTag('f1', folders), 'Damages');
    assert.equal(computeFolderTopicTag('f5', folders), 'Actual or Compensatory › Earning capacity, business standing');
    assert.equal(computeFolderTopicTag('missing', folders), '');
  });
});

describe('parseCitationsInText (Review Focus #2)', () => {
  it('parses single Article, Section, Rule, and § variants accurately', () => {
    const text = 'See Article 2219, Art. 2219, Art 2219, ART. 2219, Section 49, Sec. 49, § 49, and Rule 110.';
    const hits = parseCitationsInText(text);
    assert.equal(hits.length, 8);
    assert.deepEqual(
      hits.map(h => ({ kind: h.kind, num: h.num, par: h.par, key: h.key, raw: text.slice(h.start, h.end) })),
      [
        { kind: 'article', num: '2219', par: null, key: 'article:2219', raw: 'Article 2219' },
        { kind: 'article', num: '2219', par: null, key: 'article:2219', raw: 'Art. 2219' },
        { kind: 'article', num: '2219', par: null, key: 'article:2219', raw: 'Art 2219' },
        { kind: 'article', num: '2219', par: null, key: 'article:2219', raw: 'ART. 2219' },
        { kind: 'section', num: '49', par: null, key: 'section:49', raw: 'Section 49' },
        { kind: 'section', num: '49', par: null, key: 'section:49', raw: 'Sec. 49' },
        { kind: 'section', num: '49', par: null, key: 'section:49', raw: '§ 49' },
        { kind: 'rule', num: '110', par: null, key: 'rule:110', raw: 'Rule 110' },
      ],
    );
    for (const h of hits) {
      assert.equal(h.rawText, text.slice(h.start, h.end));
    }
  });

  it('parses paragraph suffixes: (1), [1], par. (2), paragraph 1, Sec. 3(a)', () => {
    const text = 'Under Article 2205(1), Article 2205[1], Art. 2205, par. (2), Art. 2205, paragraph 1, and Sec. 3(a).';
    const hits = parseCitationsInText(text);
    assert.equal(hits.length, 5);
    assert.deepEqual(
      hits.map(h => ({ key: h.key, par: h.par, rawText: h.rawText })),
      [
        { key: 'article:2205', par: '1', rawText: 'Article 2205(1)' },
        { key: 'article:2205', par: '1', rawText: 'Article 2205[1]' },
        { key: 'article:2205', par: '2', rawText: 'Art. 2205, par. (2)' },
        { key: 'article:2205', par: '1', rawText: 'Art. 2205, paragraph 1' },
        { key: 'section:3', par: 'a', rawText: 'Sec. 3(a)' },
      ],
    );
    for (const h of hits) {
      assert.equal(text.slice(h.start, h.end), h.rawText);
    }
  });

  it('parses compound paragraph citations like Art. 2208(1) and (4) into separate entries', () => {
    const text = 'Attorney fees under Art. 2208(1) and (4) are recoverable.';
    const hits = parseCitationsInText(text);
    assert.equal(hits.length, 2);
    assert.equal(hits[0].key, 'article:2208');
    assert.equal(hits[0].par, '1');
    assert.equal(hits[0].rawText, 'Art. 2208(1)');
    assert.equal(text.slice(hits[0].start, hits[0].end), 'Art. 2208(1)');

    assert.equal(hits[1].key, 'article:2208');
    assert.equal(hits[1].par, '4');
    assert.equal(hits[1].rawText, '(4)');
    assert.equal(text.slice(hits[1].start, hits[1].end), '(4)');
  });

  it('parses plural lists into separate spans with accurate offsets', () => {
    const text = 'Compare Articles 2199, 2216, and 2224 with Arts. 1459, 1505, 1434, 559.';
    const hits = parseCitationsInText(text);
    assert.equal(hits.length, 7);
    assert.deepEqual(
      hits.map(h => ({ key: h.key, par: h.par, raw: text.slice(h.start, h.end) })),
      [
        { key: 'article:2199', par: null, raw: 'Articles 2199' },
        { key: 'article:2216', par: null, raw: '2216' },
        { key: 'article:2224', par: null, raw: '2224' },
        { key: 'article:1459', par: null, raw: 'Arts. 1459' },
        { key: 'article:1505', par: null, raw: '1505' },
        { key: 'article:1434', par: null, raw: '1434' },
        { key: 'article:559', par: null, raw: '559' },
      ],
    );
  });

  it('rejects non-citations like G.R. numbers, dates, page numbers, and partial words', () => {
    const text = 'In People v. Reyes, G.R. No. 172122, June 22, 2007, see page 2205, Part 2, Start 10, and 2007 ruling.';
    const hits = parseCitationsInText(text);
    assert.deepEqual(hits, []);
  });

  it('does not treat a 4-digit year in parentheses after an article as a paragraph', () => {
    const text = 'Article 2205 (2007) commentary on G.R. No. 172122.';
    const hits = parseCitationsInText(text);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].key, 'article:2205');
    assert.equal(hits[0].par, null);
    assert.equal(hits[0].rawText, 'Article 2205');
  });
});

describe('parseProvisionsFromPages (Anti-TOC, cross-page body, paragraphs)', () => {
  const tocPage = [
    'TABLE OF CONTENTS',
    'Title XVIII - DAMAGES',
    'Art. 2205 ...... 161',
    'Art. 2206 ...... 162',
    'Art. 2207 ...... 162',
    'Art. 2208 ...... 163',
  ].join('\n');

  const compactTocPage = [
    'Art. 2205 Loss of earning capacity',
    'Art. 2206 Death caused by crime',
    'Art. 2207 Insurance subrogation',
  ].join('\n');

  const page3 = [
    'TITLE XVIII. - DAMAGES',
    'Art. 2205. Damages may be recovered:',
    '(1) For loss or impairment of earning capacity in cases of temporary or permanent personal injury; this includes both manual and intellectual labor.',
  ].join('\n');

  const page4 = [
    '(2) For injury to the plaintiff\'s business standing or commercial credit, provided proof of actual loss is established in accordance with Art. 2199 of this Code.',
    'Art. 2206. The amount of damages for death caused by a crime or quasi-delict shall be at least three thousand pesos, even though there may have been mitigating circumstances. In addition:',
    '(1) The defendant shall be liable for the loss of the earning capacity of the deceased, and the indemnity shall be paid to the heirs of the latter.',
    '(a) If the deceased was obliged to give support according to the provisions of Article 291, the recipient who is not an heir may demand support.',
  ].join('\n');

  it('skips dotted-leader TOC and dense consecutive TOC lines, captures real Art. 2205 across page break, and extracts paragraphs with accurate pages', () => {
    const result = parseProvisionsFromPages([tocPage, compactTocPage, page3, page4]);
    assert.ok(result && result.provisions);

    const art2205 = result.provisions['article:2205'];
    assert.ok(art2205, 'article:2205 should be parsed');
    assert.equal(art2205.page, 3);
    assert.equal(art2205.endPage, 4);
    assert.match(art2205.bodyText, /Damages may be recovered/);
    assert.match(art2205.bodyText, /business standing or commercial credit/);
    assert.ok(!art2205.bodyText.includes('three thousand pesos'), 'should stop before Art. 2206');

    assert.ok(art2205.paragraphs['1'], 'paragraph (1) should be extracted');
    assert.equal(art2205.paragraphs['1'].page, 3);
    assert.match(art2205.paragraphs['1'].text, /earning capacity/);

    assert.ok(art2205.paragraphs['2'], 'paragraph (2) should be extracted');
    assert.equal(art2205.paragraphs['2'].page, 4);
    assert.match(art2205.paragraphs['2'].text, /commercial credit/);

    // Inline cross-references ("Art. 2199 of this Code", "Article 291") must NOT become provisions
    assert.equal(result.provisions['article:2199'], undefined);
    assert.equal(result.provisions['article:291'], undefined);

    // TOC-only Art. 2207 and Art. 2208 must NOT be captured
    assert.equal(result.provisions['article:2207'], undefined);
    assert.equal(result.provisions['article:2208'], undefined);

    const art2206 = result.provisions['article:2206'];
    assert.ok(art2206);
    assert.equal(art2206.page, 4);
    assert.ok(art2206.paragraphs['1']);
    assert.ok(art2206.paragraphs['a']);
    assert.equal(art2206.paragraphs['a'].page, 4);
  });

  it('caps very long provision bodyText around 8000 characters', () => {
    const longBody = 'Art. 100. ' + 'A'.repeat(12000);
    const { provisions } = parseProvisionsFromPages([longBody]);
    assert.ok(provisions['article:100']);
    assert.ok(provisions['article:100'].bodyText.length <= 8000);
  });
});

describe('extractMentionsFromFolderHtml', () => {
  it('parses block-level HTML chunks without DOM, deduplicates per block, and produces clean ~180-char snippets', () => {
    const html = [
      '<h3>1. Loss or Impairment of Earning Capacity (Article 2205[1])</h3>',
      '<ul>',
      '  <li>Under <b>Art. 2205(1)</b>, damages cover loss of earning capacity; repeat mention of Art. 2205(1) in same bullet should dedupe.',
      '    <ul>',
      '      <li>Attorney&rsquo;s fees are governed by <i>Art. 2208(1) and (4)</i> &amp; jurisprudence.</li>',
      '    </ul>',
      '  </li>',
      '  <li>General rule: see Articles 2199, 2216, and 2224 for actual vs temperate damages.</li>',
      '</ul>',
      '<p>No citation in this paragraph, only G.R. No. 172122 decided June 22, 2007.</p>',
    ].join('');

    const mentions = extractMentionsFromFolderHtml(html, {
      folderId: 'fold_earning',
      folderName: 'Earning capacity',
      parentName: 'Actual or Compensatory',
    });

    assert.ok(mentions.length >= 6);
    // Block 0: heading -> article:2205 par 1
    assert.equal(mentions[0].key, 'article:2205');
    assert.equal(mentions[0].par, '1');
    assert.equal(mentions[0].folderId, 'fold_earning');
    assert.equal(mentions[0].folderName, 'Earning capacity');
    assert.equal(mentions[0].parentName, 'Actual or Compensatory');
    assert.equal(mentions[0].blockIndex, 0);

    // Block 1: outer li -> deduplicated to 1 mention of article:2205 par 1
    const block1Mentions = mentions.filter(m => m.blockIndex === 1);
    assert.equal(block1Mentions.length, 1);
    assert.equal(block1Mentions[0].key, 'article:2205');
    assert.equal(block1Mentions[0].par, '1');
    assert.ok(!block1Mentions[0].snippet.includes('<b>'));

    // Block 2: nested li -> Art. 2208(1) and (4)
    const block2Mentions = mentions.filter(m => m.blockIndex === 2);
    assert.deepEqual(
      block2Mentions.map(m => ({ key: m.key, par: m.par })),
      [
        { key: 'article:2208', par: '1' },
        { key: 'article:2208', par: '4' },
      ],
    );
    assert.ok(block2Mentions[0].snippet.includes('&'));

    // Block 3: plural Articles 2199, 2216, 2224
    const block3Keys = mentions.filter(m => m.blockIndex === 3).map(m => m.key);
    assert.deepEqual(block3Keys, ['article:2199', 'article:2216', 'article:2224']);

    // All snippets clean and bounded (~180 chars)
    for (const m of mentions) {
      assert.ok(m.snippet.length > 0 && m.snippet.length <= 190);
      assert.ok(!/<[a-z/]/i.test(m.snippet));
    }
  });

  it('handles inline formatting tags splitting a citation prefix and caps long block snippets around the citation', () => {
    const longPrefix = 'Doctrinal explanation of damages in Philippine civil law jurisprudence '.repeat(5);
    const html = `<p>${longPrefix}under <b>Art</b>. 2205(1) and <i>Sec. 3(A)</i> when earning capacity is impaired by tortious conduct.</p>`;
    const mentions = extractMentionsFromFolderHtml(html, {
      folderId: 'f_long',
      folderName: 'Long Bullet',
      parentName: 'Damages',
    });
    assert.deepEqual(
      mentions.map(m => ({ key: m.key, par: m.par })),
      [
        { key: 'article:2205', par: '1' },
        { key: 'section:3', par: 'a' },
      ],
    );
    assert.ok(mentions[0].snippet.includes('Art. 2205(1)'));
    assert.ok(mentions[0].snippet.length <= 190);
  });
});

describe('resolveHighlightProvisionKey (Review Focus #4)', () => {
  const pageTexts = [
    'Art. 2205. Damages may be recovered:\n(1) For loss or impairment of earning capacity in cases of temporary or permanent personal injury;',
    '(2) For injury to the plaintiff\'s business standing or commercial credit.\nArt. 2219. Moral damages may be recovered in the following and analogous cases:\n(10) Acts and actions referred to in Articles 21, 26, 27, 28, 29, 30, 32, 34, and 35.\n(11) Other analogous cases.',
  ];

  it('resolves direct provision header highlights', () => {
    assert.deepEqual(
      resolveHighlightProvisionKey({ highlighted_text: 'Art. 2205.', page: 1 }, pageTexts),
      { key: 'article:2205', kind: 'article', num: '2205', par: null },
    );
    assert.deepEqual(
      resolveHighlightProvisionKey({ highlighted_text: 'Section 49. Effect of judgment', page: 1 }, pageTexts),
      { key: 'section:49', kind: 'section', num: '49', par: null },
    );
    assert.deepEqual(
      resolveHighlightProvisionKey({ highlighted_text: 'Rule 110', page: 1 }, pageTexts),
      { key: 'rule:110', kind: 'rule', num: '110', par: null },
    );
    assert.deepEqual(
      resolveHighlightProvisionKey({ highlighted_text: 'Art. 2205(1)', page: 1 }, pageTexts),
      { key: 'article:2205', kind: 'article', num: '2205', par: '1' },
    );
  });

  it('resolves numbered/lettered paragraph anchors via preceding page text and previous page tail', () => {
    assert.deepEqual(
      resolveHighlightProvisionKey(
        { highlighted_text: '(1) For loss or impairment of earning capacity', page: 1 },
        pageTexts,
      ),
      { key: 'article:2205', kind: 'article', num: '2205', par: '1' },
    );

    // Paragraph (2) at top of page 2 resolves to Art. 2205 from tail of page 1
    assert.deepEqual(
      resolveHighlightProvisionKey(
        { highlighted_text: '(2) For injury to the plaintiff\'s business standing', page: 2 },
        pageTexts,
      ),
      { key: 'article:2205', kind: 'article', num: '2205', par: '2' },
    );

    // Paragraph (11) after inline "Articles 21, 26..." still resolves to Art. 2219
    assert.deepEqual(
      resolveHighlightProvisionKey(
        { highlighted_text: '(11) Other analogous cases.', page: 2 },
        pageTexts,
      ),
      { key: 'article:2219', kind: 'article', num: '2219', par: '11' },
    );
  });

  it('strictly returns null for arbitrary prose highlights (even if citing an article mid-sentence)', () => {
    assert.equal(
      resolveHighlightProvisionKey({ highlighted_text: 'the plaintiff must prove bad faith', page: 1 }, pageTexts),
      null,
    );
    assert.equal(
      resolveHighlightProvisionKey({ highlighted_text: 'Damages under Article 2205 require proof', page: 1 }, pageTexts),
      null,
    );
    assert.equal(
      resolveHighlightProvisionKey({ highlighted_text: '(2007) Supreme Court ruling', page: 1 }, pageTexts),
      null,
    );
  });
});

describe('wrapNoteWithSourceMeta & parseNoteSourceMeta', () => {
  const GET_NOTE_BODY_RE = /^<div\s+data-note-type=["'](?:case|general)["'][^>]*>([\s\S]*)<\/div>$/i;

  it('round-trips folderId and topic attributes with escaping and remains compatible with getNoteBody regex', () => {
    const inner = '<p>Earning capacity requires <b>net income</b> proof.</p>';
    const wrapped = wrapNoteWithSourceMeta(inner, {
      folderId: 'fold_123',
      topic: 'Actual or Compensatory › "Earning" <capacity> & credit',
    });

    const match = wrapped.match(GET_NOTE_BODY_RE);
    assert.ok(match, 'wrapped note must match annotate.js getNoteBody() regex');
    assert.equal(match[1], inner);

    const parsed = parseNoteSourceMeta(wrapped);
    assert.deepEqual(parsed, {
      folderId: 'fold_123',
      topic: 'Actual or Compensatory › "Earning" <capacity> & credit',
    });
  });

  it('does not double-wrap already wrapped notes and returns nulls when metadata is absent', () => {
    const first = wrapNoteWithSourceMeta('<p>Note</p>', { folderId: 'f1', topic: 'T1' });
    const second = wrapNoteWithSourceMeta(first, { folderId: 'f2', topic: 'T2' });
    const match = second.match(GET_NOTE_BODY_RE);
    assert.ok(match);
    assert.equal(match[1], '<p>Note</p>');
    assert.deepEqual(parseNoteSourceMeta(second), { folderId: 'f2', topic: 'T2' });

    assert.deepEqual(parseNoteSourceMeta('<p>Plain legacy note</p>'), { folderId: null, topic: null });
    assert.deepEqual(parseNoteSourceMeta('<div data-note-type="case"><p>Case</p></div>'), { folderId: null, topic: null });
  });
});

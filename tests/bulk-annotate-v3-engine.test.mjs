import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  computeFolderNotesHash,
  detectStatuteFromPdfName,
  detectStatuteTag,
  computeNoteSimilarity,
  _detectDuplicate,
  parseCodalAnnotations,
  collectFallbackProvisionTargets,
  extractNormalizedPageTokens,
  buildDocumentTextStream,
  matchCodalSectionsToPdf,
  rematchSingleTarget,
} from '../src/bulk-annotate-engine.js';

import { parseCitationsInText, wrapNoteWithSourceMeta } from '../src/codal-ref-engine.js';

function makeMockPdfPage(pageNum, lines, { width = 612, height = 792 } = {}) {
  const items = [];
  let curY = 740;
  const lineStep = 18;
  const fontSize = 12;

  for (const line of lines) {
    const isObj = line && typeof line === 'object';
    const str = String(isObj ? (line.str || '') : (line || ''));
    const yPos = isObj && typeof line.y === 'number' ? line.y : curY;
    const w = Math.max(10, str.length * 6);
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

async function buildStreamFromPages(pageDefs) {
  const doc = makeMockPdfDoc(pageDefs);
  const pagesData = [];
  for (const def of pageDefs) {
    pagesData.push(await extractNormalizedPageTokens(doc, def.pageNum));
  }
  return buildDocumentTextStream(pagesData);
}

// ═══════════════════════════════════════════════════════════════════════════
// SUITE V3-1: computeFolderNotesHash
// ═══════════════════════════════════════════════════════════════════════════

describe('V3-1: computeFolderNotesHash', () => {
  it('returns empty string for empty, whitespace, or tag-only HTML', () => {
    assert.equal(computeFolderNotesHash(''), '');
    assert.equal(computeFolderNotesHash(null), '');
    assert.equal(computeFolderNotesHash(undefined), '');
    assert.equal(computeFolderNotesHash('   \n\t  '), '');
    assert.equal(computeFolderNotesHash('<p><br></p><div>&nbsp;</div>'), '');
  });

  it('produces deterministic 8-char hex FNV-1a hash ignoring .folder-ref-flash, comments, and extra whitespace', () => {
    const clean = '<p>Under Art. 2205, damages cover earning capacity &amp; credit.</p>';
    const withFlash = '<p class="folder-ref-flash">Under  Art. 2205,   damages cover earning capacity &amp; credit.</p>';
    const withSpanFlash = '<p>Under <span class="note-ref folder-ref-flash">Art. 2205</span>, damages cover earning capacity & credit.<!-- meta --></p>';
    const withInlineSpan = '<p>Under <span class="note-ref">Art. 2205</span>, damages cover earning capacity &amp; credit.</p>';

    const hClean = computeFolderNotesHash(clean);
    assert.match(hClean, /^[0-9a-f]{8}$/);
    assert.equal(computeFolderNotesHash(withFlash), hClean);
    assert.equal(computeFolderNotesHash(withSpanFlash), computeFolderNotesHash(withInlineSpan));

    const edited = '<p>Under Art. 2205, damages cover earning capacity, credit, and goodwill.</p>';
    assert.notEqual(computeFolderNotesHash(edited), hClean);
  });

  it('matches bulk-annotate-store.js FNV-1a reference calculation exactly', () => {
    const plain = 'Art. 224 [217] Labor Arbiter jurisdiction';
    let expected = 2166136261 >>> 0;
    for (let i = 0; i < plain.length; i++) {
      expected ^= plain.charCodeAt(i);
      expected = Math.imul(expected, 16777619) >>> 0;
    }
    const expectedHex = expected.toString(16).padStart(8, '0');
    assert.equal(computeFolderNotesHash(`<div><p>${plain}</p></div>`), expectedHex);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE V3-2: detectStatuteFromPdfName & detectStatuteTag
// ═══════════════════════════════════════════════════════════════════════════

describe('V3-2: Statute Detection (PDF Name & Text Tags)', () => {
  it('identifies all 10 canonical statutes from PDF filenames', () => {
    assert.deepEqual(detectStatuteFromPdfName('New Civil Code of the Philippines.pdf'), { id: 'civil_code', label: 'Civil Code' });
    assert.deepEqual(detectStatuteFromPdfName('Civil Code (RA 386).pdf'), { id: 'civil_code', label: 'Civil Code' });
    assert.deepEqual(detectStatuteFromPdfName('Labor Code (Renumbered 2024).pdf'), { id: 'labor_code', label: 'Labor Code' });
    assert.deepEqual(detectStatuteFromPdfName('PD 442.pdf'), { id: 'labor_code', label: 'Labor Code' });
    assert.deepEqual(detectStatuteFromPdfName('Amended Insurance Code (RA 10607).pdf'), { id: 'insurance_code', label: 'Insurance Code' });
    assert.deepEqual(detectStatuteFromPdfName('1987 Philippine Constitution.pdf'), { id: 'constitution', label: '1987 Constitution' });
    assert.deepEqual(detectStatuteFromPdfName('Rules of Court - Criminal Procedure.pdf'), { id: 'rules_of_court', label: 'Rules of Court' });
    assert.deepEqual(detectStatuteFromPdfName('Revised Penal Code (Act 3815).pdf'), { id: 'rpc', label: 'Revised Penal Code' });
    assert.deepEqual(detectStatuteFromPdfName('Family Code (EO 209).pdf'), { id: 'family_code', label: 'Family Code' });
    assert.deepEqual(detectStatuteFromPdfName('Revised Corporation Code (RA 11232).pdf'), { id: 'corporation_code', label: 'Revised Corporation Code' });
    assert.deepEqual(detectStatuteFromPdfName('DO 174-17 Contracting Guidelines.pdf'), { id: 'dole_issuance', label: 'DOLE Issuance' });
    assert.deepEqual(detectStatuteFromPdfName('RA 8042 Migrant Workers Act.pdf'), { id: 'special_law', label: 'Special Law' });
    assert.equal(detectStatuteFromPdfName('Personal Study Outline.pdf'), null);
  });

  it('recognizes statute tags and abbreviations in headings and codal text', () => {
    assert.equal(detectStatuteTag('Art. 1305, NCC').id, 'civil_code');
    assert.equal(detectStatuteTag('Art. 1305 (CC)').id, 'civil_code');
    assert.equal(detectStatuteTag('Art. 224 [217], LC').id, 'labor_code');
    assert.equal(detectStatuteTag('PD 442 — Labor Standards').id, 'labor_code');
    assert.equal(detectStatuteTag('Contract of Insurance — Section 2').id, 'insurance_code');
    assert.equal(detectStatuteTag('PD 612, Sec. 2').id, 'insurance_code');
    assert.equal(detectStatuteTag('Art. II, Sec. 9 (1987 Const.)').id, 'constitution');
    assert.equal(detectStatuteTag('Art. XIII, Sec. 3').id, 'constitution');
    assert.equal(detectStatuteTag('Rule 110 — Prosecution of Offenses').id, 'rules_of_court');
    assert.equal(detectStatuteTag('Rule 127 — Provisional Remedies').id, 'rules_of_court');
    assert.equal(detectStatuteTag('Art. 248, RPC').id, 'rpc');
    assert.equal(detectStatuteTag('Art. 36, Family Code').id, 'family_code');
    assert.equal(detectStatuteTag('Sec. 22, RCC').id, 'corporation_code');
    assert.equal(detectStatuteTag('DO No. 174-17 (Implementing Labor Code)').id, 'dole_issuance');
    assert.equal(detectStatuteTag('Labor Advisory No. 06-20').id, 'dole_issuance');
    assert.equal(detectStatuteTag('DMW R&R 2023').id, 'dole_issuance');
    assert.equal(detectStatuteTag('POEA-SEC, Sec. 20(A)').id, 'dole_issuance');
    assert.equal(detectStatuteTag('BP Blg. 22 — Bouncing Checks Law').id, 'special_law');
    assert.equal(detectStatuteTag('General Overview of Damages'), null);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE V3-3: computeNoteSimilarity & Smart Re-Sync in _detectDuplicate
// ═══════════════════════════════════════════════════════════════════════════

describe('V3-3: computeNoteSimilarity & _detectDuplicate Smart Re-Sync', () => {
  it('classifies identical (>=0.85), partial (0.45..0.84), and new (<0.45) after stripping wrappers and HTML', () => {
    const existingNotes = [
      {
        id: 'note_1',
        note_html: wrapNoteWithSourceMeta(
          '<!-- meta --><p><b>Jurisdiction:</b> Labor Arbiters exercise original and exclusive jurisdiction over illegal dismissal and money claims arising from employer-employee relations.</p>',
          { folderId: 'fold_la', topic: 'Labor Relations › Jurisdiction' }
        ),
      },
      {
        id: 'note_2',
        note_html: '<div data-note-type="case"><p>Case digest: Pepsi-Cola v. NLRC on termination disputes.</p></div>',
      },
    ];

    const identical = computeNoteSimilarity(
      'Jurisdiction: Labor Arbiters exercise original and exclusive jurisdiction over illegal dismissal and money claims arising from employer-employee relations.',
      existingNotes
    );
    assert.ok(identical.maxScore >= 0.85, `expected >=0.85, got ${identical.maxScore}`);
    assert.equal(identical.label, 'identical');
    assert.equal(identical.bestNoteId, 'note_1');

    const partial = computeNoteSimilarity(
      'Jurisdiction: Labor Arbiters exercise original and exclusive jurisdiction over illegal dismissal, plus damages claims, unfair labor practices, and strike legality petitions filed before the NLRC regional arbitration branch under recent jurisprudence.',
      existingNotes
    );
    assert.ok(partial.maxScore >= 0.45 && partial.maxScore < 0.85, `expected partial 0.45..0.84, got ${partial.maxScore}`);
    assert.equal(partial.label, 'partial');
    assert.equal(partial.bestNoteId, 'note_1');

    const fresh = computeNoteSimilarity(
      'Maritime insurance requires an insurable interest at the time of loss under marine policies.',
      existingNotes
    );
    assert.ok(fresh.maxScore < 0.45, `expected <0.45, got ${fresh.maxScore}`);
    assert.equal(fresh.label, 'new');
  });

  it('preserves default _detectDuplicate behavior when smartResync is falsy, and switches to replace/skip when smartResync is true', () => {
    const existingAnn = {
      id: 'ann_224',
      page: 80,
      rects: [{ x: 0.1, y: 0.2, w: 0.4, h: 0.02, n: 1 }],
      highlighted_text: 'Art. 224.',
      notes: [
        {
          id: 'n_folder_a',
          note_html: wrapNoteWithSourceMeta(
            '<p>Labor Arbiters have original and exclusive jurisdiction over illegal dismissal disputes.</p>',
            { folderId: 'fold_A', topic: 'Jurisdiction' }
          ),
        },
        {
          id: 'n_folder_b',
          note_html: wrapNoteWithSourceMeta(
            '<p>Updated commentary adding wage distortion, reinstatement pending appeal, and attorney fees computation rules in full detail.</p>',
            { folderId: 'fold_B', topic: 'Remedies' }
          ),
        },
      ],
    };

    const updatedText =
      'Updated commentary adding wage distortion, reinstatement pending appeal, and attorney fees computation rules in full detail.';

    // 1. Default mode (smartResync falsy): same_folder ALWAYS defaults to 'skip'
    const defRes = _detectDuplicate(
      [{ x: 0.1, y: 0.2, w: 0.4, h: 0.02, n: 1 }],
      [80],
      'Art. 224.',
      [existingAnn],
      { sourceFolderId: 'fold_A', incomingNotesPlain: updatedText }
    );
    assert.equal(defRes.isDuplicate, true);
    assert.equal(defRes.duplicateReason, 'same_folder');
    assert.equal(defRes.duplicateAction, 'skip');
    assert.equal(defRes.sameFolderNoteCount, 1);
    assert.equal(typeof defRes.similarityScore, 'number');
    assert.ok(defRes.similarityScore < 0.9, 'compared against fold_A note only, not fold_B');

    // 2. Smart Re-Sync mode: same_folder with changed text (<0.90) -> 'replace'
    //    Even though fold_B has identical text, smartResync compares ONLY against fold_A notes!
    const resyncReplace = _detectDuplicate(
      [{ x: 0.1, y: 0.2, w: 0.4, h: 0.02, n: 1 }],
      [80],
      'Art. 224.',
      [existingAnn],
      { sourceFolderId: 'fold_A', incomingNotesPlain: updatedText, smartResync: true }
    );
    assert.equal(resyncReplace.duplicateReason, 'same_folder');
    assert.equal(resyncReplace.duplicateAction, 'replace');
    assert.ok(resyncReplace.similarityScore < 0.9);

    // 3. Smart Re-Sync mode: same_folder with unchanged text (>=0.90) -> 'skip'
    const resyncSkip = _detectDuplicate(
      [{ x: 0.1, y: 0.2, w: 0.4, h: 0.02, n: 1 }],
      [80],
      'Art. 224.',
      [existingAnn],
      {
        sourceFolderId: 'fold_A',
        incomingNotesPlain: 'Labor Arbiters have original and exclusive jurisdiction over illegal dismissal disputes.',
        smartResync: true,
      }
    );
    assert.equal(resyncSkip.duplicateReason, 'same_folder');
    assert.equal(resyncSkip.duplicateAction, 'skip');
    assert.ok(resyncSkip.similarityScore >= 0.9);
    assert.equal(resyncSkip.similarityLabel, 'identical');
    assert.equal(resyncSkip.mostSimilarNoteId, 'n_folder_a');
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE V3-4: parseCodalAnnotations Upgrades (5a - 5g)
// ═══════════════════════════════════════════════════════════════════════════

describe('V3-4: parseCodalAnnotations Upgrades', () => {
  it('5a & 5b: strips leading conversational AI intro and trailing ready-to-copy / continue outros, while never wiping no-header folder notes', () => {
    const withIntroAndOutro = `Sure! Here is a comprehensive codal breakdown of Rule 122 for your Bar review.

I have organized the provisions with verbatim quotes and bar permutations.

---

### Rule 122 — Appeal

### Section 7. Transcribing and filing notes of stenographic reporter upon appeal.
> **Sec. 7. Transcribing and filing notes of stenographic reporter upon appeal.**—When notice of appeal is filed by the accused, the trial court shall direct transcription.

#### Overview
Mandatory transcription upon appeal.

---

Here is a ready-to-copy prompt if you would like to continue with the next batch of sections:

> Continue with Sections 8 to 12 of Rule 122 with full phrase-by-phrase analysis.
`;

    const parsed = parseCodalAnnotations(withIntroAndOutro);
    assert.equal(parsed.ruleHeading, 'Rule 122 — Appeal');
    assert.equal(parsed.sections.length, 1);
    assert.equal(parsed.sections[0].sectionNumber.num, '7');
    assert.deepEqual(parsed.sections[0].statute, { id: 'rules_of_court', label: 'Rules of Court' });
    assert.ok(parsed.sections[0].overviewMarkdown.includes('Mandatory transcription'));
    assert.ok(!parsed.sections[0].overviewMarkdown.includes('ready-to-copy'));
    assert.ok(!parsed.sections[0].overviewMarkdown.includes('Continue with Sections 8'));

    // Never wipe no-header folder notes
    const noHeaderNote = `Here is my personal summary of actual damages.
- Actual damages require competent proof.
- See Art. 2199 and Art. 2205.`;
    const parsedNoHdr = parseCodalAnnotations(noHeaderNote);
    assert.equal(parsedNoHdr.sections.length, 1);
    assert.ok(parsedNoHdr.sections[0].overviewMarkdown.includes('Actual damages require competent proof'));
  });

  it('5c: parses renumbered provisions into sectionNumber.altNums without confusing paragraph numbers or years', () => {
    const raw = `## Labor Code (PD 442)

### ART. 224. [217] Jurisdiction of Labor Arbiters
Original and exclusive jurisdiction.

### Art. 297 [282] — Termination by Employer
Just causes for dismissal.

### Art. 219 (212) Definitions
Key statutory definitions.

### Art. 97 [92] Wage Definitions
Covers facilities and supplements.
`;
    const parsed = parseCodalAnnotations(raw);
    assert.equal(parsed.sections.length, 4);
    assert.equal(parsed.sections[0].sectionNumber.num, '224');
    assert.deepEqual(parsed.sections[0].sectionNumber.altNums, ['217']);
    assert.equal(parsed.sections[0].sectionTitle, 'Jurisdiction of Labor Arbiters');
    assert.deepEqual(parsed.sections[0].statute, { id: 'labor_code', label: 'Labor Code' });

    assert.equal(parsed.sections[1].sectionNumber.num, '297');
    assert.deepEqual(parsed.sections[1].sectionNumber.altNums, ['282']);
    assert.equal(parsed.sections[1].sectionTitle, 'Termination by Employer');

    assert.equal(parsed.sections[2].sectionNumber.num, '219');
    assert.deepEqual(parsed.sections[2].sectionNumber.altNums, ['212']);

    assert.equal(parsed.sections[3].sectionNumber.num, '97');
    assert.deepEqual(parsed.sections[3].sectionNumber.altNums, ['92']);

    // Guard: Article 2205(1) and Article 2208(11) remain paragraph subheadings, NOT altNums
    const parRaw = `### Article 2205
#### Article 2205(1)
Earning capacity loss.

#### Article 2205[2]
Commercial credit.
`;
    const parsedPar = parseCodalAnnotations(parRaw);
    assert.equal(parsedPar.sections.length, 1);
    assert.equal(parsedPar.sections[0].sectionNumber.altNums, undefined);
    assert.equal(parsedPar.sections[0].paragraphs.length, 2);
  });

  it('5d: expands bounded ranges (max 15) in parseCodalAnnotations & collectFallbackProvisionTargets while guarding DO/RA/letter suffixes', () => {
    const raw = `## Civil Code

### Art. 1305-1306 — Contract Definition and Autonomy
Contracts are a meeting of minds with autonomy of will.

### Articles 2199–2201 — Actual Damages
General rules on actual or compensatory damages.

### Secs. 10-12
Procedural section batch.

### Art. 266-A. Rape
Single suffixed article, never a range.
`;
    const parsed = parseCodalAnnotations(raw);
    const nums = parsed.sections.map(s => `${s.sectionNumber.kind}:${s.sectionNumber.num}`);
    assert.deepEqual(nums, [
      'article:1305',
      'article:1306',
      'article:2199',
      'article:2200',
      'article:2201',
      'section:10',
      'section:11',
      'section:12',
      'article:266-A',
    ]);
    assert.ok(parsed.sections[0].overviewMarkdown.includes('meeting of minds'));
    assert.ok(parsed.sections[1].overviewMarkdown.includes('meeting of minds'));
    assert.ok(parsed.sections[4].overviewMarkdown.includes('actual or compensatory damages'));

    // Oversized range (>15) must NOT expand into 100 sections
    const huge = parseCodalAnnotations('### Articles 1156-1304\nWhole obligations title.');
    assert.ok(huge.sections.length <= 1);

    // Fallback collector expands bounded ranges while strictly ignoring DO 174-17, RA 8042, DO 18-A-11, Art. 266-A
    const { folderMentions } = collectFallbackProvisionTargets({
      folderName: 'Contracting Rules',
      folderHtml: '<p>Compare Art. 1305–1306 and Secs. 10-12 under DO 174-17, DO 18-A-11, RA 8042, and Art. 266-A.</p>',
    });
    const keys = folderMentions.map(m => m.key);
    assert.ok(keys.includes('article:1305'));
    assert.ok(keys.includes('article:1306'));
    assert.ok(keys.includes('section:10'));
    assert.ok(keys.includes('section:11'));
    assert.ok(keys.includes('section:12'));
    assert.ok(keys.includes('article:266-a'));
    assert.ok(!keys.some(k => k.includes('174') || k.includes('8042') || k.includes('18-a')));
  });

  it('5e: parses compound Constitutional headers with parentArticleRoman, multi-sections, and multi-paragraphs', () => {
    const raw = `### Art. II, Sec. 9 — Social Justice
The State shall promote a just and dynamic social order.

### Art. II, Secs. 18 & 20
Labor as primary social economic force and private sector role.

### Art. XIII, Sec. 3, pars. 3 & 4
Shared responsibility and preferential use of voluntary modes of settling disputes.
`;
    const parsed = parseCodalAnnotations(raw);
    assert.equal(parsed.sections.length, 4);

    assert.equal(parsed.sections[0].sectionNumber.parentArticleRoman, 'II');
    assert.equal(parsed.sections[0].sectionNumber.num, '9');
    assert.deepEqual(parsed.sections[0].statute, { id: 'constitution', label: '1987 Constitution' });

    assert.equal(parsed.sections[1].sectionNumber.parentArticleRoman, 'II');
    assert.equal(parsed.sections[1].sectionNumber.num, '18');
    assert.equal(parsed.sections[2].sectionNumber.parentArticleRoman, 'II');
    assert.equal(parsed.sections[2].sectionNumber.num, '20');
    assert.ok(parsed.sections[2].overviewMarkdown.includes('private sector role'));

    const art13 = parsed.sections[3];
    assert.equal(art13.sectionNumber.parentArticleRoman, 'XIII');
    assert.equal(art13.sectionNumber.num, '3');
    assert.equal(art13.omitEmptyHeader, true);
    assert.equal(art13.paragraphs.length, 2);
    assert.equal(art13.paragraphs[0].paragraphKey, '3');
    assert.equal(art13.paragraphs[0].parentProvision.parentArticleRoman, 'XIII');
    assert.equal(art13.paragraphs[1].paragraphKey, '4');
    assert.equal(art13.paragraphs[1].parentProvision.parentArticleRoman, 'XIII');
    assert.ok(art13.paragraphs[0].commentaryMarkdown.includes('Shared responsibility'));
  });

  it('5g: folds unquoted non-citation commentary subheadings in Phrases mode into overviewMarkdown when quoted phrases exist', () => {
    const raw = `### Section 4. Arrest without warrant
> Sec. 4. When the judge is absent, any municipal trial court judge may act.

##### Phrase-by-Phrase Breakdown
###### 1. "when the judge is absent"
Applies to temporary absence or incapacity.

###### 2. "any municipal trial court judge"
Designates nearest available judge.

###### 3. MTC / MCTC Unavailability Rule (Retained Under OCA Circular No. 39-2002)
- Under OCA Circular No. 39-2002, an executive judge may designate an acting judge.
`;
    const parsed = parseCodalAnnotations(raw);
    assert.equal(parsed.sections.length, 1);
    const sec = parsed.sections[0];
    assert.equal(sec.phrases.length, 2, 'must NOT emit bogus 3rd phrase for commentary subheading');
    assert.equal(sec.phrases[0].targetText, 'when the judge is absent');
    assert.equal(sec.phrases[1].targetText, 'any municipal trial court judge');
    assert.ok(sec.overviewMarkdown.includes('MTC / MCTC Unavailability Rule'));
    assert.ok(sec.overviewMarkdown.includes('OCA Circular No. 39-2002'));

    // Unquoted `Sec. 3(a): ...` headers remain valid phrases when citation prefix is present
    const unquotedCitePhrases = `### Section 3. Definitions
##### Phrase-by-Phrase Breakdown
###### 1. "for purposes of this Rule"
Scope limitation.

###### 2. Sec. 3(a): Biological sample means any organic material
Covers blood and tissues.
`;
    const parsedCite = parseCodalAnnotations(unquotedCitePhrases);
    assert.equal(parsedCite.sections[0].phrases.length, 2);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE V3-5: matchCodalSectionsToPdf Upgrades (altNums, Roman Scope, `/` &
//             Ellipsis up to 2500 chars, Foreign Statute Detection)
// ═══════════════════════════════════════════════════════════════════════════

describe('V3-5: matchCodalSectionsToPdf Upgrades', () => {
  it('matches renumbered Labor Code provisions via altNums when PDF uses old numbering and sets item.matchedAltNum', async () => {
    const stream = await buildStreamFromPages([
      makeMockPdfPage(45, [
        'Art. 217. Jurisdiction of Labor Arbiters and the Commission.—Except as otherwise provided under this Code,',
        'the Labor Arbiters shall have original and exclusive jurisdiction to hear and decide termination disputes.',
      ]),
    ]);

    const parsed = parseCodalAnnotations(`## Labor Code
### ART. 224. [217] Jurisdiction of Labor Arbiters
> ART. 224. [217] Jurisdiction of Labor Arbiters and the Commission.—The Labor Arbiters shall have original and exclusive jurisdiction.

#### Overview
Labor Arbiters handle termination disputes.
`);

    const res = matchCodalSectionsToPdf(parsed, stream, { targetPdfName: 'Labor Code.pdf' });
    assert.equal(res.stats.matched, 1);
    assert.equal(res.stats.unmatched, 0);
    assert.equal(res.stats.otherStatute, 0);
    assert.equal(res.sections[0].headerMatch.status, 'exact');
    assert.equal(res.sections[0].headerMatch.page, 45);
    assert.equal(res.sections[0].headerMatch.matchedAltNum, '217');
  });

  it('scopes parentArticleRoman searches to ARTICLE <ROMAN> region and anchors Constitutional prose paragraphs', async () => {
    const stream = await buildStreamFromPages([
      makeMockPdfPage(2, [
        'ARTICLE II',
        'DECLARATION OF PRINCIPLES AND STATE POLICIES',
        'Section 9. The State shall promote a just and dynamic social order that will ensure the prosperity of the nation.',
        'Section 18. The State affirms labor as a primary social economic force.',
        'Section 20. The State recognizes the indispensable role of the private sector.',
      ]),
      makeMockPdfPage(5, [
        'ARTICLE III',
        'BILL OF RIGHTS',
        'Section 9. Private property shall not be taken for public use without just compensation.',
      ]),
      makeMockPdfPage(20, [
        'ARTICLE XIII',
        'SOCIAL JUSTICE AND HUMAN RIGHTS',
        'Section 3. The State shall afford full protection to labor, local and overseas, organized and unorganized.',
        'It shall guarantee the rights of all workers to self-organization, collective bargaining and negotiations.',
        'The State shall promote the principle of shared responsibility between workers and employers.',
        'The State shall regulate the relations between workers and employers, recognizing the right of labor to its just share.',
      ]),
    ]);

    const parsed = parseCodalAnnotations(`### Art. II, Sec. 9
Social justice policy.

### Art. II, Secs. 18 & 20
Labor and private enterprise.

### Art. XIII, Sec. 3, pars. 3 & 4
Shared responsibility and industrial peace.
`);

    const res = matchCodalSectionsToPdf(parsed, stream, { targetPdfName: '1987 Constitution.pdf' });
    assert.equal(res.stats.unmatched, 0);
    assert.equal(res.stats.otherStatute, 0);

    // Art. II, Sec. 9 MUST land on Page 2 (ARTICLE II), NOT Page 5 (ARTICLE III)!
    assert.equal(res.sections[0].headerMatch.page, 2);
    assert.equal(res.sections[0].headerMatch.status, 'exact');

    // Art. II, Secs. 18 & 20 both match on Page 2
    assert.equal(res.sections[1].headerMatch.page, 2);
    assert.equal(res.sections[2].headerMatch.page, 2);

    // Art. XIII, Sec. 3, pars. 3 & 4 anchor prose paragraphs 3 and 4 on Page 20
    const pars = res.sections[3].paragraphMatches;
    assert.equal(pars.length, 2);
    assert.equal(pars[0].page, 20);
    assert.equal(pars[0].status, 'exact');
    assert.ok(pars[0].matchedText.includes('shared responsibility'));
    assert.equal(pars[1].page, 20);
    assert.equal(pars[1].status, 'exact');
    assert.ok(pars[1].matchedText.includes('regulate the relations'));
  });

  it('matches quoted phrases containing `/` clause joiners and `...` ellipses across up to 2500 chars', async () => {
    const filler = 'The employer shall comply with all statutory labor standards and reporting rules. '.repeat(22); // ~1760 chars
    const stream = await buildStreamFromPages([
      makeMockPdfPage(10, [
        'Section 3. The State shall afford full protection to labor, local and overseas.',
        filler.slice(0, 600),
        filler.slice(600, 1200),
        filler.slice(1200),
        'It shall promote full employment and equality of employment opportunities for all workers.',
        'The State shall also ensure humane conditions of work and a living wage.',
      ]),
    ]);

    const parsed = parseCodalAnnotations(`### Section 3
#### Phrases
1. "afford full protection to labor / promote full employment"
Spanning across >1500 chars (under 2500 char cap) via slash clause joiner.

2. "equality of employment opportunities ... a living wage"
Spanning via ellipsis.
`);

    const res = matchCodalSectionsToPdf(parsed, stream);
    assert.equal(res.stats.unmatched, 0);
    const p1 = res.sections[0].phraseMatches[0];
    const p2 = res.sections[0].phraseMatches[1];
    assert.equal(p1.status, 'fuzzy');
    assert.ok(p1.matchedText.startsWith('afford full protection to labor'));
    assert.ok(p1.matchedText.endsWith('promote full employment'));

    assert.equal(p2.status, 'fuzzy');
    assert.ok(p2.matchedText.startsWith('equality of employment opportunities'));
    assert.ok(p2.matchedText.endsWith('a living wage'));
  });

  it('marks conflicting foreign statutes as status: other_statute with canonical suggestedPdfId, _checked: false, and counts in stats.otherStatute', async () => {
    const stream = await buildStreamFromPages([
      makeMockPdfPage(12, [
        'Art. 224. Jurisdiction of Labor Arbiters.—Original and exclusive jurisdiction.',
        'Art. 1305. Fake overlapping number test in wrong code if not guarded.',
      ]),
    ]);

    const parsed = parseCodalAnnotations(`## Labor Code
### Art. 224. Jurisdiction of Labor Arbiters
Labor Arbiter jurisdiction.

## Civil Code
### Art. 1305. Contract Definition
Meeting of minds between two persons.

## DO 174-17
### Section 8. Permissible Contracting
Substantial capital or investment.
`);

    const libraryPdfs = [
      { id: 'pdf_lc', name: 'Labor Code.pdf', linked_pdf_id: null },
      { id: 'pdf_cc_link', name: 'Civil Code.pdf', linked_pdf_id: 'pdf_cc_canonical' },
      { id: 'pdf_cc_canonical', name: 'New Civil Code.pdf', linked_pdf_id: null },
    ];

    const res = matchCodalSectionsToPdf(parsed, stream, {
      targetPdfName: 'Labor Code.pdf',
      libraryPdfs,
    });

    assert.equal(res.stats.total, 3);
    assert.equal(res.stats.matched, 1);
    assert.equal(res.stats.otherStatute, 2);
    assert.equal(res.stats.unmatched, 0, 'other_statute must NOT count under stats.unmatched');

    // Labor Code section matched
    assert.equal(res.sections[0].headerMatch.status, 'exact');

    // Civil Code section flagged other_statute with canonical suggestedPdfId
    const ccHdr = res.sections[1].headerMatch;
    assert.equal(ccHdr.status, 'other_statute');
    assert.equal(ccHdr._checked, false);
    assert.deepEqual(ccHdr.otherStatute, {
      id: 'civil_code',
      label: 'Civil Code',
      suggestedPdfId: 'pdf_cc_canonical',
      suggestedPdfName: 'New Civil Code.pdf',
    });

    // DOLE Issuance section flagged other_statute with null suggestion (not in library)
    const doHdr = res.sections[2].headerMatch;
    assert.equal(doHdr.status, 'other_statute');
    assert.equal(doHdr._checked, false);
    assert.deepEqual(doHdr.otherStatute, {
      id: 'dole_issuance',
      label: 'DOLE Issuance',
      suggestedPdfId: null,
      suggestedPdfName: null,
    });
  });

  it('does not misclassify codal headers containing amendment or implementing cross-ref clauses as foreign statutes', async () => {
    const stream = await buildStreamFromPages([
      makeMockPdfPage(30, [
        'Art. 106. Contractor or Subcontractor.—Whenever an employer enters into a contract with another person.',
        'Art. 217. Jurisdiction of Labor Arbiters and the Commission.—Original and exclusive jurisdiction.',
      ]),
    ]);

    const parsed = parseCodalAnnotations(`## Labor Code

### ART. 224. [217] Jurisdiction (As amended by R.A. 6715)
Labor Arbiters exercise original and exclusive jurisdiction.

### Art. 106. Contractor or Subcontractor (Implemented by DO 174-17; see also RA 8042)
Solidary liability of principal and contractor.
`);

    assert.deepEqual(parsed.sections[0].statute, { id: 'labor_code', label: 'Labor Code' });
    assert.deepEqual(parsed.sections[1].statute, { id: 'labor_code', label: 'Labor Code' });

    const res = matchCodalSectionsToPdf(parsed, stream, { targetPdfName: 'Labor Code.pdf' });
    assert.equal(res.stats.otherStatute, 0, 'amendment/implementing clauses must NOT trigger other_statute');
    assert.equal(res.stats.matched, 2);
    assert.equal(res.sections[0].headerMatch.status, 'exact');
    assert.equal(res.sections[0].headerMatch.matchedAltNum, '217');
    assert.equal(res.sections[1].headerMatch.status, 'exact');
  });

  it('propagates smartResync and similarity fields through matchCodalSectionsToPdf and rematchSingleTarget', async () => {
    const stream = await buildStreamFromPages([
      makeMockPdfPage(5, ['Art. 2205. Damages may be recovered for loss of earning capacity.']),
    ]);
    const parsed = parseCodalAnnotations(`### Article 2205
Completely revised doctrinal commentary covering Villa Rey Transit formula, life expectancy, and net earning capacity deductions.
`);
    const existingAnnotations = [
      {
        id: 'ann_2205',
        page: 5,
        rects: [{ x: 0.08, y: 0.05, w: 0.3, h: 0.02, n: 1 }],
        highlighted_text: 'Art. 2205.',
        notes: [
          {
            id: 'n_old',
            note_html: wrapNoteWithSourceMeta('<p>Short old stub note.</p>', { folderId: 'fold_dmg' }),
          },
        ],
      },
    ];

    const res = matchCodalSectionsToPdf(parsed, stream, {
      existingAnnotations,
      sourceFolderId: 'fold_dmg',
      smartResync: true,
    });
    const hdr = res.sections[0].headerMatch;
    assert.equal(hdr.isDuplicate, true);
    assert.equal(hdr.duplicateAction, 'replace');
    assert.equal(hdr.similarityLabel, 'new');
    assert.equal(typeof hdr.similarityScore, 'number');

    const rem = rematchSingleTarget('Art. 2205.', stream, {
      existingAnnotations,
      sourceFolderId: 'fold_dmg',
      incomingNotesPlain: 'Short old stub note.',
      smartResync: true,
    });
    assert.equal(rem.duplicateAction, 'skip');
    assert.equal(rem.similarityLabel, 'identical');
    assert.equal(rem.mostSimilarNoteId, 'n_old');
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE V3-6: codal-ref-engine.js parseCitationsInText Upgrades
// ═══════════════════════════════════════════════════════════════════════════

describe('V3-6: codal-ref-engine parseCitationsInText Upgrades', () => {
  it('parses adjacent multi-paragraph chains like Arts. 97 (a)(b)(c)', () => {
    const text = 'Wages are defined under Arts. 97 (a)(b)(c) of the Labor Code.';
    const hits = parseCitationsInText(text);
    assert.equal(hits.length, 3);
    assert.deepEqual(
      hits.map(h => ({ key: h.key, par: h.par, raw: text.slice(h.start, h.end) })),
      [
        { key: 'article:97', par: 'a', raw: 'Arts. 97 (a)' },
        { key: 'article:97', par: 'b', raw: '(b)' },
        { key: 'article:97', par: 'c', raw: '(c)' },
      ]
    );
  });

  it('parses Roman-numeral Constitutional citations including multi-sections and multi-paragraphs', () => {
    const text = 'See Art. II, Sec. 18, Art. II, Secs. 18 & 20, and Art. XIII, Sec. 3, pars. 3 & 4.';
    const hits = parseCitationsInText(text);
    assert.equal(hits.length, 5);
    assert.deepEqual(
      hits.map(h => ({
        key: h.key,
        par: h.par,
        roman: h.parentArticleRoman,
        raw: text.slice(h.start, h.end),
      })),
      [
        { key: 'section:18', par: null, roman: 'II', raw: 'Art. II, Sec. 18' },
        { key: 'section:18', par: null, roman: 'II', raw: 'Art. II, Secs. 18' },
        { key: 'section:20', par: null, roman: 'II', raw: '20' },
        { key: 'section:3', par: '3', roman: 'XIII', raw: 'Art. XIII, Sec. 3, pars. 3' },
        { key: 'section:3', par: '4', roman: 'XIII', raw: '4' },
      ]
    );
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// SUITE V3-7: Rule 111 Page-Break Spillover, Inline Prose Guard & Long Sections
// ═══════════════════════════════════════════════════════════════════════════

describe('V3-7: Rule 111 Page-Break, Inline Prose Guard & Diagnostic Fixes', () => {
  it('1. prevents inline "section 2 of this Rule" from hijacking Section 2 or truncating Section 1 window', async () => {
    const p4Lines = [
      'RULE 111 — PROSECUTION OF CIVIL ACTION',
      'SECTION 1. Institution of criminal and civil actions. — (a) When a criminal action is instituted, the civil action for the recovery of civil liability arising from the offense charged shall be deemed instituted with the criminal action unless the offended party waives the civil action.',
      'The criminal action for violation of Batas Pambansa Blg. 22 shall be deemed to include the corresponding civil action. No reservation to file such civil action separately shall be allowed.',
      'Upon filing of the aforesaid joint criminal and civil actions, the offended party shall pay in full the filing fees based on the amount of the check involved, which shall be considered as the actual damages claimed.',
      'Where the offended party seeks to enforce civil liability against the accused by way of moral, nominal, temperate, or exemplary damages without specifying the amount thereof in the complaint or information, the filing fees therefor shall constitute a first lien on the judgment awarding such damages.',
      'Where the amount of damages, other than actual, is specified in the complaint or information, the corresponding filing fees shall be paid by the offended party upon the filing thereof in court.',
      'Except as otherwise provided in these Rules, no filing fees shall be required for actual damages.',
      'No counterclaim, cross-claim or third-party complaint may be filed by the accused in the criminal case, but any cause of action which could have been the subject thereof may be litigated in a separate civil action. (1a)',
    ];
    const p5Lines = [
      '(b) Where the civil action has been filed separately and trial thereof has not yet commenced, it may be consolidated with the criminal action upon application with the court trying the latter case.',
      'If the application is granted, the trial of both actions shall proceed in accordance with section 2 of this Rule governing consolidation of the civil and criminal actions. (cir. 57-97)',
      'Sec. 2. When separate civil action is suspended. — After the criminal action has been commenced, the separate civil action arising therefrom cannot be instituted until final judgment has been entered in the criminal action.',
    ];
    const stream = await buildStreamFromPages([
      makeMockPdfPage(1, ['Table of Contents']),
      makeMockPdfPage(2, ['RULE 110 — Prosecution of Offenses']),
      makeMockPdfPage(3, ['Sec. 16. Intervention of the offended party in criminal action.']),
      makeMockPdfPage(4, p4Lines),
      makeMockPdfPage(5, p5Lines),
    ]);

    const parsed = parseCodalAnnotations(`### Rule 111 — Prosecution of Civil Action

#### Section 1. Institution of criminal and civil actions

> Sec. 1. Institution of criminal and civil actions.

##### Phrase-by-Phrase Breakdown of Section 1

###### 1. "Where the civil action has been filed separately and trial thereof has not yet commenced, it may be consolidated with the criminal action upon application with the court trying the latter case. If the application is granted, the trial of both actions shall proceed in accordance with section 2 of this Rule governing consolidation of the civil and criminal actions."
Consolidation rule with Section 2.

#### Section 2. When separate civil action is suspended

> Sec. 2. When separate civil action is suspended.
Suspension commentary.
`);

    const res = matchCodalSectionsToPdf(parsed, stream, { targetPdfName: 'Criminal Procedure.pdf' });
    assert.equal(res.sections[0].headerMatch.page, 4);
    assert.equal(res.sections[0].phraseMatches[0].status, 'exact');
    assert.equal(res.sections[0].phraseMatches[0].page, 5);
    assert.equal(res.sections[1].headerMatch.status, 'exact');
    assert.equal(res.sections[1].headerMatch.page, 5);
    assert.ok(res.sections[1].headerMatch.matchedText.includes('Sec. 2'));
    assert.ok(!res.sections[1].headerMatch.matchedText.includes('section 2 of this Rule'));
  });

  it('2. bridges running header and page number across page break (p. 4 -> p. 5) and excludes margin header/footer rects', async () => {
    const stream = await buildStreamFromPages([
      makeMockPdfPage(1, ['Intro']),
      makeMockPdfPage(2, ['Rule 110']),
      makeMockPdfPage(3, ['Rule 110 Sec. 16']),
      makeMockPdfPage(4, [
        { str: 'RULE 111', y: 710 },
        { str: 'SECTION 1. Institution of criminal and civil actions.', y: 690 },
        { str: '(b) Where the civil action has been filed separately and trial thereof has not yet commenced, it may be consolidated with the criminal action upon application with the court trying the latter case. If the', y: 660 },
        { str: '4', y: 24 },
      ]),
      makeMockPdfPage(5, [
        { str: 'REVISED RULES OF CRIMINAL PROCEDURE', y: 776 },
        { str: 'application is granted, the trial of both actions shall proceed in accordance with section 2 of this Rule governing consolidation of the civil and criminal actions. (cir. 57-97)', y: 700 },
        { str: 'Sec. 2. When separate civil action is suspended.', y: 660 },
      ]),
    ]);

    const parsed = parseCodalAnnotations(`#### Section 1. Institution of criminal and civil actions

##### Phrase-by-Phrase Breakdown

###### 1. "Where the civil action has been filed separately and trial thereof has not yet commenced, it may be consolidated with the criminal action upon application with the court trying the latter case. If the application is granted, the trial of both actions shall proceed in accordance with section 2 of this Rule governing consolidation of the civil and criminal actions."
Should bridge page 4 footer and page 5 running header cleanly.
`);

    const res = matchCodalSectionsToPdf(parsed, stream, { targetPdfName: 'Criminal Procedure.pdf' });
    const pm = res.sections[0].phraseMatches[0];
    assert.equal(pm.status, 'exact');
    assert.deepEqual(pm.pages, [4, 5]);
    assert.ok(pm.rects.every(r => r.y >= 0.06 && r.y <= 0.94), 'margin running header/footer rects must be excluded');
  });

  it('3. matches verbatim phrase when query appends trailing (cir. 57-97) omitted in PDF and vice versa', async () => {
    const streamNoTag = await buildStreamFromPages([
      makeMockPdfPage(4, [
        'Sec. 1. Institution of criminal and civil actions.',
        'Where the civil action has been filed separately and trial thereof has not yet commenced, it may be consolidated with the criminal action upon application with the court trying the latter case. If the application is granted, the trial of both actions shall proceed in accordance with section 2 of this Rule governing consolidation of the civil and criminal actions.',
      ]),
    ]);

    const qWithTag = 'Where the civil action has been filed separately and trial thereof has not yet commenced, it may be consolidated with the criminal action upon application with the court trying the latter case. If the application is granted, the trial of both actions shall proceed in accordance with section 2 of this Rule governing consolidation of the civil and criminal actions. (cir. 57-97)';
    const rem1 = rematchSingleTarget(qWithTag, streamNoTag);
    assert.equal(rem1.status, 'exact');

    const streamWithTag = await buildStreamFromPages([
      makeMockPdfPage(4, [
        'Sec. 1. Institution of criminal and civil actions.',
        qWithTag,
      ]),
    ]);
    const qNoTag = 'Where the civil action has been filed separately and trial thereof has not yet commenced, it may be consolidated with the criminal action upon application with the court trying the latter case. If the application is granted, the trial of both actions shall proceed in accordance with section 2 of this Rule governing consolidation of the civil and criminal actions.';
    const rem2 = rematchSingleTarget(qNoTag, streamWithTag);
    assert.equal(rem2.status, 'exact');
  });

  it('4. matches adjacent (1a)(b) paragraph marker without intervening whitespace', async () => {
    const stream = await buildStreamFromPages([
      makeMockPdfPage(4, [
        'Sec. 1. Institution of criminal and civil actions. — (a) General rule text.',
        'No counterclaim may be litigated in a separate civil action. (1a)(b) The criminal action for violation of Batas Pambansa Blg. 22 shall be deemed to include the corresponding civil action.',
      ]),
    ]);

    const parsed = parseCodalAnnotations(`### Section 1. Institution of criminal and civil actions

#### Section 1(b)
Applies specifically to Batas Pambansa Blg. 22 checks.
`);
    const res = matchCodalSectionsToPdf(parsed, stream);
    assert.equal(res.sections[0].paragraphMatches.length, 1);
    const par = res.sections[0].paragraphMatches[0];
    assert.equal(par.status, 'exact');
    assert.ok(par.matchedText.includes('(b) The criminal action for violation of Batas Pambansa Blg. 22'));
  });

  it('5. scans long 9-paragraph sections past paragraphs 1-2 for partial diagnostic matches instead of capping on stop words', async () => {
    const filler = Array.from({ length: 8 }, (_, idx) =>
      `(${String.fromCharCode(97 + idx)}) In this action the plaintiff shall pay and file the claim with the court of justice and the party may pursue the remedy in due course (${idx + 1}).`
    );
    const stream = await buildStreamFromPages([
      makeMockPdfPage(4, [
        'Sec. 1. Institution of criminal and civil actions.',
        ...filler,
      ]),
      makeMockPdfPage(5, [
        'Consolidation of separate civil actions pending before the regional trial tribunal shall be ordered upon motion.',
        'Sec. 2. When separate civil action is suspended.',
      ]),
    ]);

    const parsed = parseCodalAnnotations(`### Section 1. Institution of criminal and civil actions

##### Phrase-by-Phrase Breakdown

###### 1. "Consolidation of pending civil actions may require leave of the appellate tribunal before trial commences"
Unmatched diagnostic check.
`);
    const res = matchCodalSectionsToPdf(parsed, stream);
    const pm = res.sections[0].phraseMatches[0];
    assert.equal(pm.status, 'unmatched');
    assert.equal(pm.diagnostic.closestPage, 5);
    assert.ok(pm.diagnostic.closestScore >= 0.4, `expected p. 5 partial score >= 0.4, got ${pm.diagnostic.closestScore}`);
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseSyllabusToFolderTree,
  flattenSelectedScaffoldNodes,
} from '../src/syllabus-scaffold-engine.js';

test('empty or malformed input returns empty nodes and zero stats', () => {
  for (const input of ['', '   \n\n  ', null, undefined, '---\n===\n***']) {
    const res = parseSyllabusToFolderTree(input);
    assert.deepEqual(res.nodes, []);
    assert.deepEqual(res.stats, {
      totalParsed: 0,
      toCreate: 0,
      existingReused: 0,
      skippedCases: 0,
    });
  }
});

test('Roman numerals including "V. Remedies" are parsed as headings, NOT case citations', () => {
  const text = `
I. General Provisions
II. Capacity to Buy
III. Obligations of the Vendor
IV. Obligations of the Vendee
V. Remedies
VI. Extinguishment of Sale
  `;
  const res = parseSyllabusToFolderTree(text, { maxDepth: 2, skipCases: true, keepPrefix: true });
  assert.equal(res.stats.skippedCases, 0);
  assert.equal(res.stats.toCreate, 6);
  assert.equal(res.nodes[4].name, 'V. Remedies');
  assert.equal(res.nodes[4].kind, 'roman');
  assert.equal(res.nodes[4].status, 'create');
  assert.equal(res.nodes[4].depth, 0);
  assert.equal(res.nodes[4].parentTempKey, null);
});

test('Roman numeral heading with A./B. subtopics builds 2-level hierarchy', () => {
  const text = `
I. General Provisions
  A. Concept of Sales
  B. Essential Elements
II. Capacity to Buy or Sell
  A. Absolute Incapacity
  `;
  const res = parseSyllabusToFolderTree(text, { maxDepth: 2 });
  assert.equal(res.nodes.length, 5);
  assert.equal(res.nodes[0].name, 'I. General Provisions');
  assert.equal(res.nodes[0].depth, 0);
  assert.equal(res.nodes[1].name, 'A. Concept of Sales');
  assert.equal(res.nodes[1].depth, 1);
  assert.equal(res.nodes[1].parentTempKey, res.nodes[0].tempKey);
  assert.equal(res.nodes[2].name, 'B. Essential Elements');
  assert.equal(res.nodes[2].parentTempKey, res.nodes[0].tempKey);
  assert.equal(res.nodes[3].name, 'II. Capacity to Buy or Sell');
  assert.equal(res.nodes[3].depth, 0);
  assert.equal(res.nodes[3].parentTempKey, null);
  assert.equal(res.nodes[4].name, 'A. Absolute Incapacity');
  assert.equal(res.nodes[4].parentTempKey, res.nodes[3].tempKey);
});

test('structural headings (Week, Module, Chapter, Part, Unit, Topic, Lecture, Session) work properly', () => {
  const text = `
Part I: Law on Sales
  Chapter 1: Nature and Form
    Topic 1: Definition
Week 1: Overview
Module 2: Formation
Unit 3: Performance
Lecture 4: Remedies
Session 5: Review
  `;
  const res = parseSyllabusToFolderTree(text, { maxDepth: 3 });
  assert.equal(res.nodes[0].name, 'Part I - Law on Sales');
  assert.equal(res.nodes[0].depth, 0);
  assert.equal(res.nodes[1].name, 'Chapter 1 - Nature and Form');
  assert.equal(res.nodes[1].depth, 1);
  assert.equal(res.nodes[1].parentTempKey, res.nodes[0].tempKey);
  assert.equal(res.nodes[2].name, 'Topic 1 - Definition');
  assert.equal(res.nodes[2].depth, 2);
  assert.equal(res.nodes[2].parentTempKey, res.nodes[1].tempKey);
  assert.equal(res.nodes.filter(n => n.status === 'create').length, 8);
});

test('maxDepth clamps at 1, 2, or 3 levels without flattening subtopics to root', () => {
  const text = `
I. Jurisdiction
  A. Subject Matter Jurisdiction
    1. Original Jurisdiction
      a. Supreme Court
  `;
  const d1 = parseSyllabusToFolderTree(text, { maxDepth: 1 });
  assert.deepEqual(d1.nodes.map(n => n.name), ['I. Jurisdiction']);

  const d2 = parseSyllabusToFolderTree(text, { maxDepth: 2 });
  assert.deepEqual(d2.nodes.map(n => [n.depth, n.name]), [
    [0, 'I. Jurisdiction'],
    [1, 'A. Subject Matter Jurisdiction'],
  ]);

  const d3 = parseSyllabusToFolderTree(text, { maxDepth: 3 });
  assert.deepEqual(d3.nodes.map(n => [n.depth, n.name]), [
    [0, 'I. Jurisdiction'],
    [1, 'A. Subject Matter Jurisdiction'],
    [2, '1. Original Jurisdiction'],
  ]);
});

test('dotted Arabic numbers (1., 1.1, 1.1.1) and bullets nest accurately', () => {
  const text = `
1. Obligations
  1.1 Civil Obligations
    1.1.1 Sources of Obligations
2. Contracts
  - Consensual Contracts
  * Real Contracts
  `;
  const res = parseSyllabusToFolderTree(text, { maxDepth: 3 });
  assert.equal(res.nodes.length, 6);
  assert.equal(res.nodes[0].name, '1. Obligations');
  assert.equal(res.nodes[0].depth, 0);
  assert.equal(res.nodes[1].name, '1.1 Civil Obligations');
  assert.equal(res.nodes[1].depth, 1);
  assert.equal(res.nodes[1].parentTempKey, res.nodes[0].tempKey);
  assert.equal(res.nodes[2].name, '1.1.1 Sources of Obligations');
  assert.equal(res.nodes[2].depth, 2);
  assert.equal(res.nodes[2].parentTempKey, res.nodes[1].tempKey);
  assert.equal(res.nodes[3].name, '2. Contracts');
  assert.equal(res.nodes[3].depth, 0);
  assert.equal(res.nodes[4].name, 'Consensual Contracts');
  assert.equal(res.nodes[4].depth, 1);
  assert.equal(res.nodes[4].parentTempKey, res.nodes[3].tempKey);
  assert.equal(res.nodes[5].name, 'Real Contracts');
  assert.equal(res.nodes[5].parentTempKey, res.nodes[3].tempKey);
});

test('keepPrefix: false strips leading markers cleanly while preserving marker-only headings', () => {
  const text = `
I. Jurisdiction
  A. Concept of Sales
Week 1 - General Provisions
Week 2
  `;
  const res = parseSyllabusToFolderTree(text, { maxDepth: 2, keepPrefix: false });
  assert.deepEqual(res.nodes.map(n => n.name), [
    'Jurisdiction',
    'Concept of Sales',
    'General Provisions',
    'Week 2',
  ]);
});

test('TSV syllabus tables skip header rows and extract topic column cleanly', () => {
  const text = [
    'Week\tTopic\tReadings\tDate',
    'Week 1\tGeneral Provisions\tpp. 1-20\tAug 12',
    'Aug 19\tWeek 2\tCapacity to Buy\tpp. 21-40',
    'Aug 26\tPeople v. Cruz, G.R. No. 123456\tpp. 41-50',
  ].join('\n');

  const res = parseSyllabusToFolderTree(text, { maxDepth: 2, skipCases: true });
  assert.equal(res.stats.toCreate, 2);
  assert.equal(res.stats.skippedCases, 1);
  assert.equal(res.nodes[0].name, 'Week 1 - General Provisions');
  assert.equal(res.nodes[1].name, 'Week 2 - Capacity to Buy');
  assert.equal(res.nodes[2].status, 'skip_case');
  assert.equal(res.nodes[2].checked, false);
});

test('noise stripping removes boilerplate, bare dates, trailing dates, and page hints', () => {
  const text = `
Professor: Atty. Juan Dela Cruz
Email: juan@law.edu.ph
Room: 302
Aug 12
I. Concept of Sales (pp. 12-40)
  A. Essential Elements - Aug 12, 2026
  B. Characteristics, 08/12/2026, pp. 1-15
  C. Perfection of Contract:
pp. 41-60
  `;
  const res = parseSyllabusToFolderTree(text, { maxDepth: 2 });
  assert.deepEqual(res.nodes.map(n => n.name), [
    'I. Concept of Sales',
    'A. Essential Elements',
    'B. Characteristics',
    'C. Perfection of Contract',
  ]);
});

test('case citations are skipped by default and included when skipCases is false', () => {
  const text = `
I. Criminal Procedure
  People v. Cruz
  Republic v. Court of Appeals, G.R. No. 123456
  A.M. No. 02-11-10-SC
  A.C. No. 98765
  Crespo vs. Mogul, L-53373
  A. Prosecution of Offenses
  `;
  const skipped = parseSyllabusToFolderTree(text, { maxDepth: 2, skipCases: true });
  assert.equal(skipped.stats.skippedCases, 5);
  assert.equal(skipped.stats.toCreate, 2);
  assert.equal(skipped.nodes.find(n => n.name === 'A. Prosecution of Offenses')?.status, 'create');

  const included = parseSyllabusToFolderTree(text, { maxDepth: 2, skipCases: false });
  assert.equal(included.stats.skippedCases, 0);
  assert.equal(included.stats.toCreate, 7);
});

test('deduplication reuses existing folder IDs and nests new children under existing parent', () => {
  const existingFolders = [
    { id: 'f_sales_1', subject_id: 'subj_sales', parent_folder_id: null, name: 'I. General Provisions' },
    { id: 'f_sales_1a', subject_id: 'subj_sales', parent_folder_id: 'f_sales_1', name: 'concept of sales' },
    { id: 'f_other_subj', subject_id: 'subj_crim', parent_folder_id: null, name: 'I. General Provisions' },
  ];
  const text = `
I. General Provisions
  A. Concept of Sales
  B. Essential Elements
II. Capacity to Buy
  `;
  const res = parseSyllabusToFolderTree(text, {
    existingFolders,
    subjectId: 'subj_sales',
    parentFolderId: null,
    maxDepth: 2,
  });

  assert.equal(res.stats.existingReused, 2);
  assert.equal(res.stats.toCreate, 2);

  assert.equal(res.nodes[0].status, 'exists');
  assert.equal(res.nodes[0].existingFolderId, 'f_sales_1');
  assert.equal(res.nodes[0].checked, false);

  assert.equal(res.nodes[1].status, 'exists');
  assert.equal(res.nodes[1].existingFolderId, 'f_sales_1a');
  assert.equal(res.nodes[1].checked, false);

  assert.equal(res.nodes[2].status, 'create');
  assert.equal(res.nodes[2].parentTempKey, res.nodes[0].tempKey);
  assert.equal(res.nodes[2].checked, true);

  assert.equal(res.nodes[3].status, 'create');
  assert.equal(res.nodes[3].parentTempKey, null);
});

test('deduplication scopes to target parentFolderId when scaffolding subfolders', () => {
  const existingFolders = [
    { id: 'f_parent', subject_id: 'subj_sales', parent_folder_id: null, name: 'Sales' },
    { id: 'f_child_a', subject_id: 'subj_sales', parent_folder_id: 'f_parent', name: 'A. Elements' },
    { id: 'f_root_b', subject_id: 'subj_sales', parent_folder_id: null, name: 'B. Form' },
  ];
  const text = `
A. Elements
B. Form
  `;
  const res = parseSyllabusToFolderTree(text, {
    existingFolders,
    subjectId: 'subj_sales',
    parentFolderId: 'f_parent',
    maxDepth: 2,
  });
  assert.equal(res.nodes[0].status, 'exists');
  assert.equal(res.nodes[0].existingFolderId, 'f_child_a');
  assert.equal(res.nodes[1].status, 'create');
  assert.equal(res.nodes[1].existingFolderId, null);
});

test('flattenSelectedScaffoldNodes preserves parent-before-child ordering and promotes unchecked parent of checked child', () => {
  const text = `
I. General Provisions
  A. Concept of Sales
  B. Essential Elements
II. Capacity
  `;
  const parsed = parseSyllabusToFolderTree(text, { maxDepth: 2 });
  // Uncheck parent I., uncheck child A., keep child B. checked, uncheck II.
  parsed.nodes[0].checked = false;
  parsed.nodes[1].checked = false;
  parsed.nodes[2].checked = true;
  parsed.nodes[3].checked = false;

  const flat = flattenSelectedScaffoldNodes(parsed.nodes);
  assert.deepEqual(flat.map(n => n.name), [
    'I. General Provisions',
    'B. Essential Elements',
  ]);
  assert.equal(flat[0].checked, true);
  assert.equal(flat[1].parentTempKey, flat[0].tempKey);
  // Original node was not mutated
  assert.equal(parsed.nodes[0].checked, false);
});

test('flattenSelectedScaffoldNodes includes existing reused parent before newly created child', () => {
  const existingFolders = [
    { id: 'f_existing_1', subject_id: 'subj_sales', parent_folder_id: null, name: 'I. General Provisions' },
  ];
  const parsed = parseSyllabusToFolderTree('I. General Provisions\n  A. New Subtopic', {
    existingFolders,
    subjectId: 'subj_sales',
    maxDepth: 2,
  });
  const flat = flattenSelectedScaffoldNodes(parsed.nodes);
  assert.equal(flat.length, 2);
  assert.equal(flat[0].status, 'exists');
  assert.equal(flat[0].existingFolderId, 'f_existing_1');
  assert.equal(flat[1].status, 'create');
  assert.equal(flat[1].parentTempKey, flat[0].tempKey);
});

test('deduplicates identical duplicate lines within the same paste', () => {
  const text = `
I. Sales
  A. Elements
  A. Elements
  `;
  const res = parseSyllabusToFolderTree(text, { maxDepth: 2 });
  assert.deepEqual(res.nodes.map(n => n.name), ['I. Sales', 'A. Elements']);
});

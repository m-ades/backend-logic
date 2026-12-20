import { parseQuestion } from '@logic-app/logic-engine/question.js';

describe('parseQuestion', () => {
  it.each([
    [{ prems: ['A'], conc: 'B' }, { type: 'derivation', premises: ['A'], conclusion: 'B' }],
    [
      { problemType: 'derivation-hurley', premises: ['A'], conclusion: 'B' },
      { type: 'derivation-hurley', premises: ['A'], conclusion: 'B', prems: undefined, conc: undefined },
    ],
    [{ type: 'truth-table', truth_table: { statement: 'A' } }, { kind: 'formula', truthTable: { statement: 'A' } }],
    [{ logic_problem_type: 'partial-truth-table', formula: 'A' }, { statement: 'A' }],
    [{ type: 'evaluate-truth', evaluateTruth: 'A', statement: 'B' }, { statement: 'A' }],
    [{ type: 'single-row-truth-table', evaluateTruth: 'A', statement: 'B' }, { statement: 'B' }],
    [{ type: 'symbolic-translation', translationAnswer: 'A', symbolization_key: ['A: a'] }, { answer: 'A', symbolizationKey: ['A: a'] }],
    [{ symbolizationKey: 'A: a\n\n B: b ' }, { symbolizationKey: ['A: a', 'B: b'] }],
    [{ type: 'multiple-choice', subquestions: [], questions: [{ answerIndex: 1 }] }, { subquestions: [], questions: [{ answerIndex: 1 }] }],
    [{ type: 'nonclassical-truth-table', truth_value_cycle: ['T', 'F'] }, { truthValueToggle: ['T', 'F'] }],
    [{ text: 'Prove it', legend_text: 'A: a' }, { prompt: '', description: 'Prove it', legend: 'A: a' }],
  ])('reads %j', (snapshot, expected) => {
    expect(parseQuestion(snapshot)).toMatchObject(expected);
  });

  it.each([
    [{ type: 'essay' }, 'essay'],
    [{ type: 'truth-table', truthTable: { kind: 'modal' } }, 'modal-truth-table'],
  ])('marks %j as unsupported', (snapshot, storedType) => {
    expect(parseQuestion(snapshot)).toMatchObject({ type: 'unsupported', storedType });
  });

  it.each([null, undefined, 'text', 7, []])('reads %j as an empty derivation', (snapshot) => {
    expect(parseQuestion(snapshot)).toMatchObject({ type: 'derivation', premises: [], conclusion: '' });
  });
});

describe('parseQuestion partial credit', () => {
  it.each([
    [{}, false],
    [{ partial_credit: true }, true],
    [{ partialCredit: false, options: { partialCredit: true } }, false],
    [{ options: { partialCredit: false }, truthTable: { options: { partialCredit: true } } }, false],
    [{ truth_table: { options: { partial_credit: true } } }, true],
    [{ partialCredit: false, options: { partialcredit: true } }, true],
    [{ options: { partialcredit: true }, truthTable: { options: { partialcredit: false } } }, false],
  ])('resolves %j to %s', (snapshot, expected) => {
    expect(parseQuestion(snapshot).partialCredit).toBe(expected);
  });
});

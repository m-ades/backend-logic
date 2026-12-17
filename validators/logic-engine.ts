import { getCompositeSubquestions, getStandaloneAnswerKey } from '@logic-app/logic-engine/multiple-choice-utils.js';
import { checkers } from '@logic-app/logic-engine/checkers.js';
import { getDerivationCheckerForLogicSystem } from '@logic-app/logic-engine/checkers/derivation-by-logic-system.js';
import getFormulaClass from '@logic-app/logic-engine/symbolic/formula.js';
import { libtf } from '@logic-app/logic-engine/symbolic/libsemantics.js';
import { computeTruthTableAnswer, type TruthTableAnswers } from '@logic-app/logic-engine/truthTableAnswer.js';
import { getLogicSystem } from '@logic-app/logic-engine/logicSystems.js';
import { grantsPartialCredit, parseQuestion } from '@logic-app/logic-engine/question.js';
import type {
  ChoiceAnswer,
  EvaluateTruthQuestion,
  MultipleChoiceQuestion,
  Proof,
  Question,
  QuestionOptions,
  SingleRowTruthTableQuestion,
} from '@logic-app/logic-engine/question.js';
import type {
  Checker,
  CheckerResult,
  ChoiceSubmission,
  ComboDerivationSubmission,
  ComboTruthTableSubmission,
  ProofArgumentExtractionSubmission,
  RowSubmission,
  SubmittedTable,
  TruthTableSubmission,
} from '@logic-app/logic-engine/checkerTypes.js';
import { assertValidQuestionSnapshot } from './question-snapshot.js';

declare global {
  namespace NodeJS {
    interface Process {
      appsettings?: { defaultnotation?: string };
    }
  }
}

type Fields = Record<string, unknown>;

const pickDefined = (...values: unknown[]): unknown => values.find((value) => value !== undefined);

function isPlainObject(value: unknown): value is Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const fieldsOf = (value: unknown): Fields => (isPlainObject(value) ? value : {});

const unwrapAns = (submission: unknown): unknown => (
  isPlainObject(submission) && 'ans' in submission ? submission.ans : submission
);

// table rows to bools
function normalizeTruthCell(value: unknown): boolean | -1 {
  if (value === true || value === 'T' || value === 't' || value === 1 || value === '1') {
    return true;
  }
  if (value === false || value === 'F' || value === 'f' || value === 0 || value === '0') {
    return false;
  }
  return -1;
}

function normalizeBool(value: unknown): boolean | null {
  if (value === 'true') return true;
  if (value === 'false') return false;
  const cell = normalizeTruthCell(value);
  return cell === -1 ? null : cell;
}

function normalizeTableData(table: unknown): SubmittedTable | null {
  if (!isPlainObject(table) || !Array.isArray(table.rows) || !table.rows.every(Array.isArray)) return null;
  return {
    rows: table.rows.map((row: unknown[]) => row.map(normalizeTruthCell)),
    colhls: Array.isArray(table.colhls) ? table.colhls : [],
  };
}

// explicit row highlights win over a witness row and an invalid witness row selects nothing
function buildTruthTableSubmission(
  source: Fields, storedTables: unknown[], witnessTable: number
): TruthTableSubmission | null {
  const tables = storedTables.map(normalizeTableData);
  if (!tables.every((table) => table !== null)) return null;
  const { mcans, taut, contra, valid, equiv } = source as Partial<TruthTableSubmission>;
  return {
    lefts: tables.slice(0, -1),
    right: tables[tables.length - 1],
    rowhls: Array.isArray(source.rowhls)
      ? source.rowhls
      : tables[witnessTable].rows.map((_, index) => index === source.witnessRow),
    mcans,
    taut,
    contra,
    valid,
    equiv,
  };
}

function normalizeTruthTablePayload(payload: unknown): TruthTableSubmission | null {
  if (!isPlainObject(payload)) return null;
  const lefts = Array.isArray(payload.lefts) ? payload.lefts : [];
  return buildTruthTableSubmission(payload, [...lefts, payload.right], lefts.length);
}

function normalizeTableState(state: unknown): TruthTableSubmission | null {
  if (!isPlainObject(state) || !Array.isArray(state.tables) || state.tables.length === 0) return null;
  return buildTruthTableSubmission(state, state.tables, 0);
}

function normalizeTruthTableSubmission(submission: unknown): TruthTableSubmission | null {
  const raw = unwrapAns(submission);
  return Array.isArray(fieldsOf(raw).tables) ? normalizeTableState(raw) : normalizeTruthTablePayload(raw);
}

const normalizeArgumentLine = ({ argumentLine, argument }: Fields): string => (
  typeof argumentLine === 'string' ? argumentLine : typeof argument === 'string' ? argument : ''
);

function normalizeProof(proof: unknown): Proof | null {
  if (!isPlainObject(proof)) return null;
  return proof.lines && !proof.parts ? buildDerivationFromLines(proof.lines as ProofLine[]) : proof;
}

function normalizeComboTranslationTruthTable(submission: unknown): ComboTruthTableSubmission | null {
  if (!isPlainObject(submission)) return null;
  const tableAns = normalizeTruthTablePayload(submission.tableAns)
    ?? normalizeTableState(submission.tableState)
    ?? normalizeTableState(submission);
  return { argumentLine: normalizeArgumentLine(submission), tableAns: tableAns ?? undefined };
}

function normalizeComboTranslationDerivation(submission: unknown): ComboDerivationSubmission | null {
  const raw = unwrapAns(submission);
  if (!isPlainObject(raw)) return null;
  const proof = pickDefined(raw.proof, fieldsOf(raw.derivationState).ans, raw.derivationState, raw.ans);
  return {
    argumentLine: normalizeArgumentLine(raw),
    proof: normalizeProof(proof) ?? undefined,
    derivationState: isPlainObject(raw.derivationState) ? raw.derivationState : undefined,
  };
}

function normalizeProofArgumentExtraction(submission: unknown): ProofArgumentExtractionSubmission | null {
  const raw = unwrapAns(submission);
  if (!isPlainObject(raw)) return null;
  const proof = pickDefined(raw.proof, fieldsOf(raw.derivationState).ans, raw.derivationState);
  return {
    argumentLine: normalizeArgumentLine(raw),
    proof: isPlainObject(proof) ? proof : undefined,
    justifications: Array.isArray(raw.justifications) ? raw.justifications : undefined,
    formulas: Array.isArray(raw.formulas) ? raw.formulas : undefined,
  };
}

function normalizeMultipleChoiceSubmission(
  submission: unknown, question: MultipleChoiceQuestion
): ChoiceSubmission | null {
  const { answers, ans, answer } = fieldsOf(submission);
  if (getCompositeSubquestions(question).length > 0) {
    const selections = [answers, ans, submission].find(Array.isArray);
    return selections ? { answers: selections } : null;
  }
  const raw = pickDefined(ans, answer, submission) ?? null;
  return isPlainObject(raw) ? null : raw as ChoiceAnswer | ChoiceAnswer[];
}

function normalizeChoiceTableSubmission(submission: unknown): ChoiceSubmission | null {
  if (isPlainObject(submission)) {
    if (Array.isArray(submission.answers)) return { answers: submission.answers };
    if ('ans' in submission) return { ans: submission.ans as ChoiceAnswer };
  }
  return (submission ?? null) as ChoiceSubmission | null;
}

function normalizeRowSubmission(submission: unknown): RowSubmission | null {
  const raw = unwrapAns(submission);
  if (Array.isArray(raw)) return { row: raw };
  return isPlainObject(raw) && Array.isArray(raw.row) ? { ...raw, row: raw.row } : null;
}

function normalizeBooleanSubmission(submission: unknown): boolean | null {
  const { ans, answer, value } = fieldsOf(submission);
  return normalizeBool(pickDefined(ans, answer, value, submission));
}

function normalizeSymbolicSubmission(submission: unknown): string | null {
  const { ans, answer, value } = fieldsOf(submission);
  const raw = pickDefined(ans, answer, value, submission);
  return typeof raw === 'string' ? raw : null;
}

function normalizeDerivationSubmission(submission: unknown): Proof | null {
  const { proof, ans } = fieldsOf(submission);
  return normalizeProof(pickDefined(proof, ans, submission));
}

interface ProofLine {
  n?: string | number;
  formula?: string;
  rule?: unknown;
  refs?: unknown;
}

function buildDerivationFromLines(lines: ProofLine[]): Proof {
  const parts = lines.map((line) => {
    const refs = Array.isArray(line.refs) ? line.refs : [];
    const rule = line.rule ? String(line.rule).trim() : '';
    const j = rule ? `${rule}${refs.length ? ` ${refs.join(',')}` : ''}` : '';
    return {
      n: line.n,
      s: line.formula,
      j,
    };
  });

  return { parts };
}

function evaluateStatement(
  { statement, interpretation }: EvaluateTruthQuestion | SingleRowTruthTableQuestion, options: QuestionOptions
): { row: boolean[]; tv: boolean } {
  const notation = options.notation || 'hurley';
  const { row, tv } = libtf.evaluate(getFormulaClass(notation).from(statement), interpretation, notation);
  return { row, tv: Boolean(tv) };
}

const invalidSubmission = (): CheckerResult => ({
  successstatus: 'incorrect',
  score: 0,
  message: 'invalid submission data',
});

async function gradeQuestion(
  question: Question, submission: unknown, options: QuestionOptions
): Promise<CheckerResult> {
  const partialcredit = grantsPartialCredit(options);
  const check = async <Asked, Answer, Submission>(
    checker: Checker<Asked, Answer, Submission, unknown>,
    asked: Asked,
    answer: Answer,
    givenans: Submission | null
  ) => (
    givenans === null ? invalidSubmission() : checker(asked, answer, givenans, partialcredit, false, options)
  );

  switch (question.type) {
    case 'derivation':
      return check(
        getDerivationCheckerForLogicSystem(options.logicSystem),
        question, question.answer ?? null, normalizeDerivationSubmission(submission)
      );
    case 'derivation-hurley':
    case 'derivation-calgary':
      return check(
        checkers[question.type], question, question.answer ?? null, normalizeDerivationSubmission(submission)
      );
    case 'truth-table':
      switch (question.kind) {
        case 'formula':
          return check(
            checkers['formula-truth-table'],
            question, computeTruthTableAnswer(question, options), normalizeTruthTableSubmission(submission)
          );
        case 'equivalence':
          return check(
            checkers['equivalence-truth-table'],
            question, computeTruthTableAnswer(question, options), normalizeTruthTableSubmission(submission)
          );
        case 'argument':
          return check(
            checkers['argument-truth-table'],
            question, computeTruthTableAnswer(question, options), normalizeTruthTableSubmission(submission)
          );
        default:
          return question satisfies never;
      }
    case 'formula-truth-table':
      return check(
        checkers[question.type],
        question, question.answer as TruthTableAnswers['formula'], normalizeTruthTableSubmission(submission)
      );
    case 'equivalence-truth-table':
      return check(
        checkers[question.type],
        question, question.answer as TruthTableAnswers['equivalence'], normalizeTruthTableSubmission(submission)
      );
    case 'argument-truth-table':
      return check(
        checkers[question.type],
        question, question.answer as TruthTableAnswers['argument'], normalizeTruthTableSubmission(submission)
      );
    case 'partial-truth-table':
      return check(checkers[question.type], question, null, normalizeRowSubmission(submission));
    case 'single-row-truth-table':
      return check(
        checkers[question.type], question, evaluateStatement(question, options), normalizeRowSubmission(submission)
      );
    case 'evaluate-truth':
      return check(
        checkers[question.type],
        question, evaluateStatement(question, options).tv, normalizeBooleanSubmission(submission)
      );
    case 'indirect-truth-table': {
      const answer = pickDefined(question.answerIndex, question.answerIndices, question.answer) as typeof question.answer;
      return check(checkers[question.type], question, answer, normalizeChoiceTableSubmission(submission));
    }
    case 'nonclassical-truth-table':
      return check(checkers[question.type], question, question.answer, normalizeChoiceTableSubmission(submission));
    case 'multiple-choice':
      return check(
        checkers[question.type],
        question, getStandaloneAnswerKey(question), normalizeMultipleChoiceSubmission(submission, question)
      );
    case 'symbolic-translation':
      return check(checkers[question.type], question, question.answer, normalizeSymbolicSubmission(submission));
    case 'combo-translation-truth-table':
      return check(checkers[question.type], question, question.answer, normalizeComboTranslationTruthTable(submission));
    case 'combo-translation-derivation':
      return check(checkers[question.type], question, question.answer, normalizeComboTranslationDerivation(submission));
    case 'proof-argument-extraction':
      return check(checkers[question.type], question, null, normalizeProofArgumentExtraction(submission));
    case 'unsupported':
      throw new Error(`Unsupported problem type: ${question.storedType}`);
    default:
      return question satisfies never;
  }
}

export interface ValidationResult {
  isCorrect: boolean;
  score: number;
  result: CheckerResult;
}

export async function validateLogicProblem({
  question: snapshot,
  submission,
  options = {},
}: {
  question: unknown;
  submission: unknown;
  options?: QuestionOptions;
}): Promise<ValidationResult> {
  const question = parseQuestion(snapshot);
  const mergedOptions = { ...options, ...question.options };
  if (options.logicSystem) {
    mergedOptions.logicSystem = options.logicSystem;
    if (question.type === 'derivation-hurley') {
      mergedOptions.notation = 'hurley';
    } else if (question.type === 'derivation-calgary') {
      mergedOptions.notation = 'calgary';
    } else {
      mergedOptions.notation = getLogicSystem(options.logicSystem, 'hurley').derivationSystem;
    }
    delete mergedOptions.ruleset;
  }
  await assertValidQuestionSnapshot(snapshot, mergedOptions);

  process.appsettings = process.appsettings || {};
  if (mergedOptions.notation) {
    process.appsettings.defaultnotation = mergedOptions.notation;
  }

  const result = await gradeQuestion(question, submission, mergedOptions);
  return {
    isCorrect: result.successstatus === 'correct',
    score: result.score,
    result,
  };
}

import type {
  AnsweredTruthTableQuestion,
  AnswerKey,
  ChoiceAnswer,
  ChoiceFields,
  ComboDerivationQuestion,
  ComboTruthTableQuestion,
  DerivationQuestion,
  EvaluateTruthQuestion,
  ExpectedArgument,
  PartialTruthTableQuestion,
  Proof,
  ProofArgumentExtractionQuestion,
  QuestionOptions,
  SingleRowTruthTableQuestion,
  SymbolicTranslationQuestion,
  TruthTableQuestion,
  TruthValue,
} from './question.ts';
import type { TruthRow, TruthTableAnswers } from './truthTableAnswer.ts';

export type SuccessStatus = 'correct' | 'partial' | 'incorrect' | 'indeterminate';

// line number to category to severity to message and how often it came up
export type ProofErrors = Record<string, Record<string, Record<string, Record<string, number>>>>;

export interface CheckerResult {
  successstatus: SuccessStatus;
  score: number;
  componentScores?: number[];
  componentWeights?: number[];
  message?: string;
  messages?: string[];
  transmessage?: string;
  errors?: ProofErrors;
  offcells?: unknown;
  qright?: boolean;
  rowdiff?: number;
}

export interface CheckerOptions extends QuestionOptions {
  checkBlankJustifications?: boolean;
}

export type Checker<Question, Answer, Submission> = (
  question: Question,
  answer: Answer,
  givenans: Submission,
  partialcredit: boolean,
  cheat: boolean,
  options: CheckerOptions
) => Promise<CheckerResult>;

export interface SubmittedTable {
  // -1 is a blank cell
  rows: (boolean | -1)[][];
  colhls: boolean[];
}

export interface TruthTableSubmission {
  lefts: SubmittedTable[];
  right: SubmittedTable;
  rowhls: boolean[];
  mcans?: number | string[];
  taut?: boolean;
  contra?: boolean;
  valid?: boolean;
  equiv?: boolean;
}

export interface RowSubmission {
  row: TruthValue[];
  compound?: TruthValue;
}

export type ChoiceSelection = ChoiceAnswer | ChoiceAnswer[];
export type ChoiceSubmission = ChoiceSelection | { answers: ChoiceSelection[] } | { ans: ChoiceSelection };

export interface ComboTruthTableSubmission {
  argumentLine: string;
  tableAns?: TruthTableSubmission;
}

export interface ComboDerivationSubmission {
  argumentLine: string;
  proof?: Proof;
  derivationState?: Proof | { ans?: Proof };
}

export interface ProofArgumentExtractionSubmission {
  argumentLine: string;
  proof?: Proof;
  formulas?: string[];
  justifications?: string[];
}

type DerivationChecker = Checker<
  Pick<DerivationQuestion, 'prems' | 'conc' | 'ruleset'>, null, Proof
>;
type ChoiceChecker = Checker<ChoiceFields & { multipleChoice?: ChoiceFields }, AnswerKey['answer'], ChoiceSubmission>;

// ties every checker to the question answer and submission it grades
export interface Checkers {
  derivation: DerivationChecker;
  'derivation-hurley': DerivationChecker;
  'derivation-calgary': DerivationChecker;
  'formula-truth-table': Checker<
    TruthTableQuestion | AnsweredTruthTableQuestion, TruthTableAnswers['formula'], TruthTableSubmission
  >;
  'equivalence-truth-table': Checker<
    TruthTableQuestion | AnsweredTruthTableQuestion, TruthTableAnswers['equivalence'], TruthTableSubmission
  >;
  'argument-truth-table': Checker<
    TruthTableQuestion | AnsweredTruthTableQuestion, TruthTableAnswers['argument'], TruthTableSubmission
  >;
  'combo-translation-truth-table': Checker<
    ComboTruthTableQuestion, string | ExpectedArgument | undefined, ComboTruthTableSubmission
  >;
  'combo-translation-derivation': Checker<
    ComboDerivationQuestion, string | ExpectedArgument | undefined, ComboDerivationSubmission
  >;
  'proof-argument-extraction': Checker<
    ProofArgumentExtractionQuestion, null, ProofArgumentExtractionSubmission
  >;
  'symbolic-translation': Checker<SymbolicTranslationQuestion, string | undefined, string>;
  'multiple-choice': ChoiceChecker;
  'indirect-truth-table': ChoiceChecker;
  'nonclassical-truth-table': ChoiceChecker;
  'partial-truth-table': Checker<PartialTruthTableQuestion, null, RowSubmission>;
  'evaluate-truth': Checker<EvaluateTruthQuestion, boolean, boolean>;
  'single-row-truth-table': Checker<
    SingleRowTruthTableQuestion, { row: TruthRow; tv: boolean }, RowSubmission
  >;
}

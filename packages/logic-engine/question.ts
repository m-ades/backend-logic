import { getCompositeSubquestions } from './multiple-choice-utils.ts';

export const QUESTION_TYPES = [
  'derivation',
  'derivation-hurley',
  'derivation-calgary',
  'truth-table',
  'formula-truth-table',
  'equivalence-truth-table',
  'argument-truth-table',
  'partial-truth-table',
  'single-row-truth-table',
  'indirect-truth-table',
  'nonclassical-truth-table',
  'symbolic-translation',
  'multiple-choice',
  'evaluate-truth',
  'combo-translation-truth-table',
  'combo-translation-derivation',
  'proof-argument-extraction',
] as const;

export type QuestionType = (typeof QUESTION_TYPES)[number];

export type TruthTableKind = 'formula' | 'equivalence' | 'argument';
export type TruthValue = boolean | number | string | null;
export type ChoiceAnswer = number | string | boolean | null;

export interface QuestionOptions {
  partialCredit?: boolean;
  partialcredit?: boolean;
  partial_credit?: boolean;
  question?: boolean | string;
  highlightMainOperator?: boolean;
  highlightWitnessRow?: boolean;
  logicSystem?: string;
  notation?: string;
  ruleset?: Ruleset;
  pred?: boolean;
  hints?: boolean;
}

type RuleList = string | string[];

export interface Ruleset {
  allow?: RuleList;
  allowed?: RuleList;
  deny?: RuleList;
  disallow?: RuleList;
  disallowed?: RuleList;
  forbid?: RuleList;
  forbidden?: RuleList;
  require?: RuleList;
  required?: RuleList;
  requireAny?: RuleList;
  requiredAny?: RuleList;
}

export interface TruthTable {
  kind?: string;
  prompt?: string;
  statements?: string[];
  formulas?: string[];
  statement?: string;
  formula?: string;
  lefts?: string[];
  left?: string;
  right?: string;
  options?: QuestionOptions;
}

export interface AnswerKey {
  answer?: ChoiceAnswer | ChoiceAnswer[];
  answerIndex?: ChoiceAnswer;
  answerIndices?: ChoiceAnswer[];
  correctIndex?: ChoiceAnswer;
}

export interface Subquestion extends AnswerKey {
  type?: string;
  prompt?: string;
  choices?: string[];
  multiSelect?: boolean;
}

export interface ChoiceFields extends Subquestion {
  subquestions?: Subquestion[];
  questions?: Subquestion[];
}

export interface Argument {
  premises?: string[];
  prems?: string[];
  conclusion?: string;
  conc?: string;
}

export interface ExpectedArgument {
  argument?: string;
  argumentLine?: string;
  premises?: string[];
  conclusion?: string;
  translations?: string[];
  index?: number;
}

export interface ProofPart {
  n?: string | number;
  s?: string;
  j?: string;
  parts?: ProofPart[];
  showline?: ProofPart;
  isMainConclusion?: boolean;
}

export interface Proof {
  parts?: ProofPart[];
  prems?: string[];
  conc?: string;
}

export interface AssumptionScope {
  start: number;
  end: number;
}

export type SymbolizationEntry = string | { symbol?: string; meaning?: string };

/*
every name a saved question has used for its fields
nothing checks the json so any value can still be missing or the wrong type
*/
export interface StoredQuestion {
  type?: string;
  problemType?: string;
  logic_problem_type?: string;
  prompt?: string;
  description?: string;
  text?: string;
  legend?: string;
  legend_text?: string;
  legendText?: string;
  solution?: unknown;
  options?: QuestionOptions;
  partialCredit?: boolean;
  partialcredit?: boolean;
  partial_credit?: boolean;
  prems?: string[];
  premises?: string[];
  conc?: string;
  conclusion?: string;
  ruleset?: Ruleset;
  ruleSet?: Ruleset;
  lines?: string[];
  justifications?: string[];
  assumptionScopes?: AssumptionScope[];
  truthTable?: TruthTable;
  truth_table?: TruthTable;
  statement?: string;
  formula?: string;
  evaluateTruth?: string;
  interpretation?: Record<string, boolean>;
  row?: TruthValue[];
  sentence?: string;
  question?: string;
  symbolizationKey?: SymbolizationEntry[];
  symbolization_key?: SymbolizationEntry[];
  translationAnswer?: string;
  multipleChoice?: ChoiceFields;
  subquestions?: Subquestion[];
  questions?: Subquestion[];
  choicePrompt?: string;
  choices?: string[];
  multiSelect?: boolean;
  answer?: unknown;
  answerIndex?: ChoiceAnswer;
  answerIndices?: ChoiceAnswer[];
  argument?: Argument;
  sandbox?: unknown;
  truthValueToggle?: string[];
  truth_value_toggle?: string[];
  truthValueCycle?: string[];
  truth_value_cycle?: string[];
}

interface QuestionBase {
  prompt: string;
  // the prompt or whichever older name holds the instructions
  description: string;
  legend: string;
  solution?: unknown;
  options: QuestionOptions;
  partialCredit: boolean;
}

export interface DerivationQuestion extends QuestionBase {
  type: 'derivation' | 'derivation-hurley' | 'derivation-calgary';
  premises: string[];
  conclusion: string;
  /*
  the checkers only read prems conc and ruleset
  so a question saved under just the other names shows up fine but can't be graded
  */
  prems?: string[];
  conc?: string;
  ruleset?: Ruleset;
  ruleSet?: Ruleset;
  // a model proof the fitch checker measures partial credit against
  answer?: Proof;
}

interface TruthTableQuestionOf<Kind extends TruthTableKind> extends QuestionBase {
  type: 'truth-table';
  kind: Kind;
  truthTable: TruthTable;
  statement?: string;
}

export type TruthTableQuestion =
  | TruthTableQuestionOf<'formula'>
  | TruthTableQuestionOf<'equivalence'>
  | TruthTableQuestionOf<'argument'>;

// names its checker as its type and is graded against the answer saved with it
export interface AnsweredTruthTableQuestion extends QuestionBase {
  type: `${TruthTableKind}-truth-table`;
  answer: unknown;
}

export interface PartialTruthTableQuestion extends QuestionBase {
  type: 'partial-truth-table';
  statement: string;
  row?: TruthValue[];
}

export interface SingleRowTruthTableQuestion extends QuestionBase {
  type: 'single-row-truth-table';
  statement?: string;
  interpretation: Record<string, boolean>;
  row?: TruthValue[];
}

export interface ChoiceTableQuestion extends QuestionBase, ChoiceFields {
  type: 'indirect-truth-table' | 'nonclassical-truth-table';
  prompt: string;
  choices: string[];
  choicePrompt: string;
  argument: Argument;
  sandbox?: unknown;
  truthValueToggle?: string[];
  multipleChoice?: ChoiceFields;
}

export interface SymbolicTranslationQuestion extends QuestionBase {
  type: 'symbolic-translation';
  sentence: string;
  symbolizationKey: SymbolizationEntry[];
  answer?: string;
}

export interface MultipleChoiceQuestion extends QuestionBase, ChoiceFields {
  type: 'multiple-choice';
  prompt: string;
  choices: string[];
  multipleChoice?: ChoiceFields;
}

export interface EvaluateTruthQuestion extends QuestionBase {
  type: 'evaluate-truth';
  statement?: string;
  interpretation: Record<string, boolean>;
  // only for display, grading evaluates the statement
  answer?: boolean;
}

export interface ComboTruthTableQuestion extends QuestionBase {
  type: 'combo-translation-truth-table';
  answer?: string | ExpectedArgument;
}

export interface ComboDerivationQuestion extends QuestionBase {
  type: 'combo-translation-derivation';
  answer?: string | ExpectedArgument;
  ruleset?: Ruleset;
}

export interface ProofArgumentExtractionQuestion extends QuestionBase {
  type: 'proof-argument-extraction';
  prems: string[];
  lines: string[];
  justifications: string[];
  assumptionScopes?: AssumptionScope[];
  ruleset?: Ruleset;
}

// a type nothing can show or grade
export interface UnsupportedQuestion extends QuestionBase {
  type: 'unsupported';
  storedType: string;
}

export type Question =
  | DerivationQuestion
  | TruthTableQuestion
  | AnsweredTruthTableQuestion
  | PartialTruthTableQuestion
  | SingleRowTruthTableQuestion
  | ChoiceTableQuestion
  | SymbolicTranslationQuestion
  | MultipleChoiceQuestion
  | EvaluateTruthQuestion
  | ComboTruthTableQuestion
  | ComboDerivationQuestion
  | ProofArgumentExtractionQuestion
  | UnsupportedQuestion;

const asStored = (snapshot: unknown): StoredQuestion => (
  snapshot !== null && typeof snapshot === 'object' ? snapshot : {}
);

const firstList = <Item>(...values: (Item[] | undefined)[]): Item[] => values.find(Array.isArray) ?? [];

const storedType = (stored: StoredQuestion): string => (
  stored.type || stored.problemType || stored.logic_problem_type || 'derivation'
);

const storedOptions = (stored: StoredQuestion): QuestionOptions => ({
  ...stored.options,
  ...stored.truthTable?.options,
  ...stored.truth_table?.options,
});

const isQuestionType = (type: string): type is QuestionType => (
  (QUESTION_TYPES as readonly string[]).includes(type)
);

const isTruthTableKind = (kind: string): kind is TruthTableKind => (
  kind === 'formula' || kind === 'equivalence' || kind === 'argument'
);

export const getQuestionType = (snapshot: unknown): string => storedType(asStored(snapshot));

export function grantsPartialCredit(options: QuestionOptions): boolean {
  return Boolean(options.partialcredit ?? options.partialCredit ?? options.partial_credit);
}

/*
takes the first name set at the top level then in options then in the truth table options
but a lowercase partialcredit in either options overrides the top level
*/
export function resolvePartialCredit(snapshot: unknown): boolean {
  const stored = asStored(snapshot);
  const partialcredit = [stored, stored.options, stored.truthTable?.options, stored.truth_table?.options]
    .flatMap((source) => [source?.partialCredit, source?.partialcredit, source?.partial_credit])
    .find((value) => value != null);
  return grantsPartialCredit({ partialcredit, ...storedOptions(stored) });
}

// reads any saved snapshot, old field names included, and never throws
export function parseQuestion(snapshot: unknown): Question {
  const stored = asStored(snapshot);
  const type = storedType(stored);
  const base: QuestionBase = {
    prompt: stored.prompt || '',
    description: stored.prompt || stored.description || stored.text || '',
    legend: stored.legend || stored.legend_text || stored.legendText || '',
    solution: stored.solution,
    options: storedOptions(stored),
    partialCredit: resolvePartialCredit(stored),
  };
  if (!isQuestionType(type)) return { ...base, type: 'unsupported', storedType: String(type) };

  switch (type) {
    case 'derivation':
    case 'derivation-hurley':
    case 'derivation-calgary':
      return {
        ...base,
        type,
        premises: firstList(stored.prems, stored.premises),
        conclusion: stored.conc || stored.conclusion || '',
        prems: stored.prems,
        conc: stored.conc,
        ruleset: stored.ruleset,
        ruleSet: stored.ruleSet,
        answer: stored.answer as Proof,
      };
    case 'truth-table': {
      const truthTable = stored.truthTable || stored.truth_table || {};
      const kind = stored.truthTable?.kind || stored.truth_table?.kind || 'formula';
      if (!isTruthTableKind(kind)) return { ...base, type: 'unsupported', storedType: `${kind}-truth-table` };
      return { ...base, type, kind, truthTable, statement: stored.statement };
    }
    case 'formula-truth-table':
    case 'equivalence-truth-table':
    case 'argument-truth-table':
      return { ...base, type, answer: stored.answer };
    case 'partial-truth-table':
      return { ...base, type, statement: stored.statement || stored.formula || '', row: stored.row };
    case 'single-row-truth-table':
      return {
        ...base,
        type,
        statement: stored.statement || stored.evaluateTruth,
        interpretation: stored.interpretation || {},
        row: stored.row,
      };
    case 'indirect-truth-table':
    case 'nonclassical-truth-table':
      return {
        ...base,
        ...storedChoices(stored),
        type,
        choicePrompt: stored.choicePrompt || stored.question || '',
        argument: stored.argument || {},
        sandbox: stored.sandbox,
        truthValueToggle: stored.truthValueToggle || stored.truth_value_toggle
          || stored.truthValueCycle || stored.truth_value_cycle,
      };
    case 'symbolic-translation':
      return {
        ...base,
        type,
        prompt: stored.prompt || stored.statement || stored.question || '',
        sentence: stored.sentence || '',
        symbolizationKey: firstList(stored.symbolizationKey, stored.symbolization_key),
        answer: (stored.answer === undefined ? stored.translationAnswer : stored.answer) as string,
      };
    case 'multiple-choice':
      return { ...base, ...storedChoices(stored), type };
    case 'evaluate-truth':
      return {
        ...base,
        type,
        statement: stored.evaluateTruth || stored.statement,
        interpretation: stored.interpretation || {},
        answer: stored.answer as boolean,
      };
    case 'combo-translation-truth-table':
      return { ...base, type, answer: stored.answer as ExpectedArgument };
    case 'combo-translation-derivation':
      return { ...base, type, answer: stored.answer as ExpectedArgument, ruleset: stored.ruleset };
    case 'proof-argument-extraction':
      return {
        ...base,
        type,
        prems: firstList(stored.prems),
        lines: firstList(stored.lines),
        justifications: firstList(stored.justifications),
        assumptionScopes: stored.assumptionScopes,
        ruleset: stored.ruleset,
      };
  }
}

function storedChoices(stored: StoredQuestion) {
  const subquestions = getCompositeSubquestions(stored);
  return {
    choices: firstList(stored.choices),
    multiSelect: stored.multiSelect,
    // a blank answer grades differently under an empty list than under none so keep whichever was saved
    subquestions: subquestions.length > 0 ? subquestions : stored.subquestions || stored.questions,
    multipleChoice: stored.multipleChoice,
    answer: stored.answer as AnswerKey['answer'],
    answerIndex: stored.answerIndex,
    answerIndices: stored.answerIndices,
  };
}

import getFormulaClass from './symbolic/formula.js';
import { formulaTable, equivTablesMany, argumentTables } from './symbolic/libsemantics.js';
import type { TruthTable, TruthTableKind } from './question.ts';

export type TruthRow = boolean[];

export interface ComputedTable {
  rows: TruthRow[];
  opspot: number;
}

export interface TruthTableAnswers {
  formula: ComputedTable & { taut: boolean; contra: boolean };
  equivalence: { equiv: boolean; tables: ComputedTable[] };
  argument: { valid: boolean; prems: ComputedTable[]; conc: ComputedTable };
}

interface TruthTableSource {
  truthTable?: TruthTable;
  truth_table?: TruthTable;
  statement?: string;
}

interface NotationOption {
  notation?: string;
}

/*
returns ordered statements from current or legacy truth table snapshots
preserves premise order and places the conclusion last without mutation
missing statements return an empty list
*/
export function getTruthTableStatements(question: TruthTableSource): string[] {
  const table = question.truthTable || question.truth_table || {};
  if (Array.isArray(table.statements) && table.statements.length) return table.statements;
  if (Array.isArray(table.formulas) && table.formulas.length) return table.formulas;
  if (table.kind === 'argument') return table.right ? [...(table.lefts || []), table.right] : [];
  if (table.kind === 'equivalence') return table.left && table.right ? [table.left, table.right] : [];
  const statement = table.statement || table.formula || question.statement;
  return statement ? [statement] : [];
}

/*
builds semantic answers from truth table snapshots without mutation
uses the supplied notation and defaults to hurley
returns undefined for unknown kinds and propagates parser errors
*/
export function computeTruthTableAnswer<Kind extends TruthTableKind>(
  question: TruthTableSource & { kind: Kind }, options?: NotationOption
): TruthTableAnswers[Kind];
export function computeTruthTableAnswer(
  question: TruthTableSource, options?: NotationOption
): TruthTableAnswers[TruthTableKind] | undefined;
export function computeTruthTableAnswer(
  question: TruthTableSource, options: NotationOption = {}
): TruthTableAnswers[TruthTableKind] | undefined {
  const notation = options.notation || 'hurley';
  const Formula = getFormulaClass(notation);
  const truthTable = question.truthTable || question.truth_table || {};
  const kind = truthTable.kind || 'formula';
  const statements = getTruthTableStatements(question);

  if (kind === 'formula') {
    return formulaTable(Formula.from(statements[0]), notation);
  }

  if (kind === 'equivalence') {
    return equivTablesMany(statements.map((statement) => Formula.from(statement)), notation);
  }

  if (kind === 'argument') {
    const prems = statements.slice(0, -1).map((prem) => Formula.from(prem));
    return argumentTables(prems, Formula.from(statements.at(-1)), notation);
  }

  return undefined;
}

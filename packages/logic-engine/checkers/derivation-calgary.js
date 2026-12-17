// LICENSE: GNU GPL v3 You should have received a copy of the GNU General
// Public License along with this program. If not, see
// https://www.gnu.org/licenses/.

///////////////// checkers/derivation-calgary.js /////////////////////
// calgary-specific derivation checker, uses derivation-check.js    //
//////////////////////////////////////////////////////////////////////

import getRules from './rules/forallx-rules.js';
import DerivationCheck from './derivation-check.js';
import getFormulaClass from '../symbolic/formula.js';
import { normalizeRuleSymbolName } from '../symbolic/libsyntax.js';
import {
    addRequiredRuleErrors,
    applyRuleFilters,
    getRulesetRestrictions,
} from './derivation-rule-restrictions.js';

// default notation from settings, but calgary otherwise
let defaultnotation = 'calgary';
if ((typeof process != "undefined") && (process?.appsettings?.defaultnotation)) {
    defaultnotation = process.appsettings.defaultnotation;
}

function normalizeRuleName(rule, notationname = defaultnotation) {
    if (!rule) return '';
    const syntax = getFormulaClass(notationname).syntax;
    const normalized = normalizeRuleSymbolName(rule, syntax);
    return DerivationCheck.ruleAliases?.[normalized] ||
        DerivationCheck.ruleAliases?.[rule] ||
        normalized;
}

/** @type {import('../checkerTypes.ts').Checkers['derivation-calgary']} */
export default async function(
    question, _answer, givenans, _partialcredit, _cheat, options
) {
    // clone the answer to avoid messing it up when checking it
    const ansclone = JSON.parse(JSON.stringify(givenans));
    const notationname = (options?.notation ?? defaultnotation);
    const { allow, deny, require, requireAny } = getRulesetRestrictions(question, options);
    const normalizeForNotation = (rule) => normalizeRuleName(rule, notationname);
    const rules = applyRuleFilters(
        getRules('calgary', notationname),
        allow,
        deny,
        normalizeForNotation
    );
    const checkResult = new DerivationCheck(
        rules,
        ansclone,
        question.prems,
        question.conc,
        { notation: notationname, assumptionMode: 'nested', checkBlankJustifications: options?.checkBlankJustifications }
    ).report();
    addRequiredRuleErrors(checkResult, ansclone, require, requireAny, normalizeForNotation);
    // only correct if no errors
    const correct = (Object.keys(checkResult.errors).length == 0);
    return {
        successstatus: (correct ? "correct" : "incorrect"),
        errors: checkResult.errors,
        score: correct ? 100 : 0
    }
}

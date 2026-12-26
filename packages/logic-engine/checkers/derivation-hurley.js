// LICENSE: GNU GPL v3 You should have received a copy of the GNU General
// Public License along with this program. If not, see
// https://www.gnu.org/licenses/.

///////////////// checkers/derivation-hurley.js /////////////////////
// hurley-specific derivation checker, uses derivation-check.js    //
////////////////////////////////////////////////////////////////////////

import getRules from './rules/hurley-rules.js';
import DerivationCheck from './derivation-check.js';
import {
    addRequiredRuleErrors,
    applyRuleFilters,
    getRulesetRestrictions,
} from './derivation-rule-restrictions.js';

function normalizeRuleName(rule) {
    if (!rule) return '';
    const alias = DerivationCheck.ruleAliases?.[rule];
    return alias || rule;
}

/*
checks only the submitted hurley proof and ignores the answer key
missing proof data returns incorrect with a zero score
*/
/** @type {import('../checkerTypes.ts').Checkers['derivation-hurley']} */
export default async function(
    question, _answer, givenans, _partialcredit, _cheat, options
) {
    const proof = givenans;
    if (!proof) {
        return {
            successstatus: "incorrect",
            errors: { '??': { justification: { high: { 'no proof data': 1 } } } },
            score: 0
        };
    }
    // clone the answer to avoid messing it up when checking it
    const ansclone = JSON.parse(JSON.stringify(proof));
    const { allow, deny, require, requireAny } = getRulesetRestrictions(question, options);
    const rules = applyRuleFilters(getRules(), allow, deny, normalizeRuleName);
    const checkResult = new DerivationCheck(
        rules,
        ansclone,
        question.prems,
        question.conc,
        { allowOpenScopeCitations: true, assumptionMode: 'flat', checkBlankJustifications: options?.checkBlankJustifications }
    ).report();
    addRequiredRuleErrors(checkResult, ansclone, require, requireAny, normalizeRuleName);
    // only correct if no errors
    const correct = (Object.keys(checkResult.errors).length == 0);
    return {
        successstatus: (correct ? "correct" : "incorrect"),
        errors: checkResult.errors,
        score: correct ? 100 : 0
    }
}

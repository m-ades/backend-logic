// LICENSE: GNU GPL v3 You should have received a copy of the GNU General
// Public License along with this program. If not, see
// https://www.gnu.org/licenses/.

//////////////// checkers/evaluate-truth.js ////////////////////////////
// determines whether a truth/falsity evaluation is correct           //
////////////////////////////////////////////////////////////////////////

// partial credit not really an option here

/** @type {import('../checkerTypes.ts').Checkers['evaluate-truth']} */
export default async function(
    question, answer, givenans, partialcredit, cheat, options
) {
    let correct = (answer === givenans);
    return {
        successstatus: (correct ? "correct" : "incorrect"),
        score: correct ? 100 : 0
    }
}

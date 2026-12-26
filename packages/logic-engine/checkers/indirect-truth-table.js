import multipleChoice from './multiple-choice.js';

/** @type {import('../checkerTypes.ts').Checkers['indirect-truth-table']} */
export default async function(
  question, answer, givenans, partialcredit, cheat, options
) {
  const subquestions = question?.subquestions || question?.questions;
  const normalizedQuestion = subquestions ? { ...question, subquestions } : question;

  if (Array.isArray(subquestions)) {
    const answers = Array.isArray(givenans?.answers) ? givenans.answers : []
    const ansValue = givenans?.ans ?? givenans
    const normalizedAnswers = answers.length ? answers : (ansValue !== undefined ? [ansValue] : [])
    return multipleChoice(
      normalizedQuestion,
      answer,
      { answers: normalizedAnswers },
      partialcredit,
      cheat,
      options
    );
  }

  const actual = givenans?.ans ?? givenans;
  return multipleChoice(normalizedQuestion, answer, actual, partialcredit, cheat, options);
}

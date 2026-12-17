import express from 'express';
import { body } from 'express-validator';
import {
  Assignment,
  AssignmentQuestion,
  AssignmentExtension,
  AssignmentQuestionOverride,
  Accommodation,
  Course,
  CourseEnrollment,
  Submission,
  sequelize,
} from '../models/index.js';
import { validateLogicProblem } from '../validators/logic-engine.ts';
import { resolvePartialCredit } from '@logic-app/logic-engine/question.js';
import { LEGACY_LOGIC_SYSTEM, normalizeLogicSystem } from '@logic-app/logic-engine/logicSystems.js';
import { computeDeadlinePolicy } from '../utils/assignmentPolicy.js';
import {
  ensureZeroGradesForPastDue,
  lockStudentGrades,
  recomputeAssignmentGrades,
} from '../utils/grades.js';
import { handleValidationResult } from '../middleware/validation.js';
import { ensureSelfOrAdmin, isCourseStaff } from '../utils/authorization.js';
import { isAssignmentLocked } from '../utils/publicationPolicy.js';

const router = express.Router();

router.post(
  '/submission',
  [
    body('assignment_question_id').isInt({ gt: 0 }).toInt().withMessage('assignment_question_id is required'),
    body('user_id').isInt({ gt: 0 }).toInt().withMessage('user_id is required'),
    body('submission_data').exists().withMessage('submission_data is required'),
    handleValidationResult,
  ],
  async (req, res, next) => {
  try {
    // pull fields from the request body
    const {
      assignment_question_id,
      attempt,
      user_id,
      submission_data,
      validation_version,
    } = req.body;
    if (!ensureSelfOrAdmin(req, res, user_id)) {
      return;
    }

    // require fields that are definitely needed to accept a submission
    // load the question and its assignment for policy checks
    const assignmentQuestion = await AssignmentQuestion.findByPk(assignment_question_id, {
      include: [{ model: Assignment, include: [{ model: Course, attributes: ['id', 'logic_system', 'is_active'] }] }],
    });

    // 404
    if (!assignmentQuestion) {
      return res.status(404).json({ message: 'quetsion not found' });
    }

    const assignment = assignmentQuestion.Assignment;

    // submitter is enrolled in the course
    const enrollment = await CourseEnrollment.findOne({
      where: {
        user_id,
        course_id: assignment.course_id,
      },
    });

    if (!enrollment) {
      return res.status(403).json({ message: 'user not enrolled in this course' });
    }

    // staff can test grading before release and after the cutoff
    const isStaff = isCourseStaff(req.user, enrollment);

    if (!isStaff && !assignment.Course?.is_active) {
      return res.status(403).json({ message: 'Course is archived' });
    }

    if (!isStaff && isAssignmentLocked(assignment)) {
      return res.status(403).json({ message: 'assignment is locked' });
    }

    // apply due date, extensions, and accommodations for non-practice work
    const accommodation = await Accommodation.findOne({
      where: { course_id: assignment.course_id, user_id },
    });
    const extension = await AssignmentExtension.findOne({
      where: { assignment_id: assignment.id, user_id },
    });
    const questionOverride = await AssignmentQuestionOverride.findOne({
      where: { assignment_question_id, user_id },
    });

    if (!isStaff && assignment?.kind !== 'practice' && assignment?.due_date) {
      const policy = computeDeadlinePolicy({
        assignment,
        extension,
        accommodation,
      });

      // block submissions after the computed cutoff
      if (policy.cutoff_at && new Date() > policy.cutoff_at) {
        return res.status(403).json({ message: 'submission window has closed' });
      }
    }

    // count how many submission the student made for this question
    const existingAttempts = await Submission.count({
      where: {
        assignment_question_id,
        user_id,
      },
    });

    const nextAttempt = existingAttempts + 1;
    const baseAttemptLimit = assignmentQuestion.attempt_limit;
    const extraAttempts = Number.isFinite(questionOverride?.extra_attempts)
      ? questionOverride.extra_attempts
      : 0;
    const effectiveAttemptLimit = Math.max(1, baseAttemptLimit + extraAttempts);

    const attemptToUse = attempt || nextAttempt;
    if (attemptToUse > effectiveAttemptLimit) {
      return res.status(400).json({ message: 'Attempt limit exceeded' });
    }

    if (attemptToUse !== nextAttempt) {
      return res.status(400).json({ message: `Next attempt must be ${nextAttempt}` });
    }

    // validator options from the course and question snapshot
    const questionSnapshot = assignmentQuestion.question_snapshot || {};
    const logicSystem = normalizeLogicSystem(
      assignmentQuestion.Assignment?.Course?.logic_system,
      LEGACY_LOGIC_SYSTEM
    );
    const options = {
      logicSystem,
      partialcredit: resolvePartialCredit(questionSnapshot),
    };

    // run the autograder to score the submission
    const validation = await validateLogicProblem({
      question: questionSnapshot,
      submission: submission_data,
      options,
    });

    // attempt recount submission and grade commit together under the student's grade lock
    const submission = await sequelize.transaction(async (transaction) => {
      await lockStudentGrades({ assignmentIds: [assignment.id], userId: user_id, transaction });
      const committedAttempts = await Submission.count({
        where: { assignment_question_id, user_id },
        transaction,
      });
      if (committedAttempts !== existingAttempts) {
        const error = new Error('this attempt was already submitted');
        error.status = 409;
        throw error;
      }

      const created = await Submission.create({
        assignment_question_id,
        user_id,
        attempt: attemptToUse,
        submission_data,
        score: validation.score,
        is_correct: validation.isCorrect,
        validated_at: new Date(),
        validation_version: validation_version || 'logic-engine-v1',
      }, { transaction });

      await recomputeAssignmentGrades({
        assignmentIds: [assignment.id],
        userIds: [user_id],
        transaction,
      });
      return created;
    });

    // backfill zeros for past-due work. not on GET.
    ensureZeroGradesForPastDue({ userId: user_id }).catch((err) => {
      console.warn('Post-submission ensureZeroGrades failed:', err?.message || err);
    });

    // return the saved submission and the grading output (score at top level for reliable partial-credit display)
    const submissionPojo = submission.get ? submission.get({ plain: true }) : submission;
    res.json({
      ok: true,
      score: validation.score,
      submission: submissionPojo,
      validation: validation.result,
      attempt_limit: effectiveAttemptLimit,
    });
  } catch (error) {
    next(error);
  }
});

export default router;

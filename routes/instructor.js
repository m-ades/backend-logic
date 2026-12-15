import express from 'express';
import { Op } from 'sequelize';
import { body, param, query } from 'express-validator';
import {
  Assignment,
  AssignmentExtension,
  AssignmentQuestionOverride,
  CourseEnrollment,
  Accommodation,
  AssignmentGrade,
  AssignmentQuestion,
  Submission,
  User,
  sequelize,
} from '../models/index.js';
import { addDays, computeDeadlinePolicy } from '../utils/assignmentPolicy.js';
import {
  lockAssignmentGrades,
  lockStudentGrades,
  recomputeAssignmentGrades,
} from '../utils/grades.js';
import { requireEnrollmentForCourse, requireOpenEnrollment } from '../utils/enrollment.js';
import { formatDueDateEastern, parseDueDateForStorage } from '../utils/easternDate.js';
import {
  hashPassword,
  isStrongPassword,
  PASSWORD_POLICY_MESSAGE,
} from '../utils/passwords.js';
import { handleValidationResult } from '../middleware/validation.js';
import {
  assignmentIdParam,
  courseIdParam,
  userIdOptionalQuery,
} from '../validators/common.js';

const router = express.Router();
const courseAccessValidators = [courseIdParam, handleValidationResult];
const assignmentAccessValidators = [assignmentIdParam, handleValidationResult];
const EXTENSION_USER_ATTRIBUTES = ['id', 'username'];
const MAX_EXTENSION_REASON_LENGTH = 500;

// shared by both extension endpoints
const extendedDueDateBody = body('extended_due_date')
  .isISO8601()
  .withMessage('extended_due_date must be a valid date');
const extensionReasonBody = body('reason')
  .optional({ nullable: true, checkFalsy: true })
  .isString()
  .isLength({ max: MAX_EXTENSION_REASON_LENGTH });

const classwideExtensionValidators = [
  assignmentIdParam,
  extendedDueDateBody,
  extensionReasonBody,
  handleValidationResult,
];
const individualExtensionValidators = [
  assignmentIdParam,
  extendedDueDateBody,
  extensionReasonBody,
  handleValidationResult,
];

const normalizeExtensionReason = (reason) => {
  if (reason == null) return null;
  const text = String(reason).trim();
  if (!text) return null;
  return text.slice(0, MAX_EXTENSION_REASON_LENGTH);
};

const serializeUserRef = (user) => (
  user ? { id: user.id, username: user.username } : null
);

const serializeExtension = (row) => ({
  id: row.id,
  assignment_id: row.assignment_id,
  user_id: row.user_id,
  extended_due_date: row.extended_due_date,
  reason: row.reason,
  created_at: row.created_at,
  User: serializeUserRef(row.User),
  grantedBy: serializeUserRef(row.grantedBy),
});
const validateStrongPassword = (value) => {
  if (!isStrongPassword(value)) {
    throw new Error(PASSWORD_POLICY_MESSAGE);
  }
  return true;
};

const formatPolicyDates = (policy) => {
  if (!policy) return null;
  return {
    ...policy,
    due_at: policy.due_at ? formatDueDateEastern(policy.due_at) : policy.due_at,
    cutoff_at: policy.cutoff_at ? formatDueDateEastern(policy.cutoff_at) : policy.cutoff_at,
  };
};

/** true only for instructors in this course (not TAs). */
export async function requireInstructor(courseId, userId) {
  const enrollment = await CourseEnrollment.findOne({
    where: { course_id: courseId, user_id: userId },
  });
  return enrollment?.role === 'instructor';
}

/** instructor only. use for actions that must be restricted to instructors. */
export async function requireInstructorOnly(courseId, userId) {
  const enrollment = await CourseEnrollment.findOne({
    where: { course_id: courseId, user_id: userId },
  });
  return enrollment?.role === 'instructor';
}

export async function requireInstructorOrAdmin(courseId, userId) {
  const user = await User.findByPk(userId, { attributes: ['is_system_admin'] });
  if (user?.is_system_admin) {
    return true;
  }
  return requireInstructor(courseId, userId);
}

const sanitizeUser = (user) => {
  const data = user.toJSON ? user.toJSON() : user;
  delete data.password_hash;
  return data;
};

// account and enrollment commit together so a failed enrollment leaves no orphan username
function createEnrolledStudent({ courseId, username, passwordHash }) {
  return sequelize.transaction(async (transaction) => {
    const user = await User.create({ username, password_hash: passwordHash }, { transaction });
    await CourseEnrollment.create({
      course_id: courseId,
      user_id: user.id,
      role: 'student',
    }, { transaction });
    return user;
  });
}

router.post(
  '/courses/:id/students/bulk',
  [
    courseIdParam,
    body('students').isArray({ min: 1 }).withMessage('students must be a non-empty array'),
    body('students.*.username').isString().trim().notEmpty().withMessage('username is required'),
    body('students.*.password')
      .isString()
      .notEmpty()
      .withMessage('password is required')
      .bail()
      .custom(validateStrongPassword),
    handleValidationResult,
  ],
  async (req, res, next) => {
  try {
    const courseId = req.params.id;
    const userId = req.user.id;

    if (!(await requireInstructorOrAdmin(courseId, userId))) {
      return res.status(403).json({ message: 'Instructor or admin access required' });
    }

    await requireOpenEnrollment(courseId);
    const students = req.body.students || [];
    const results = {
      success: true,
      imported: 0,
      skipped: 0,
      errors: [],
      students: [],
    };

    const usernames = students.map((student) => String(student.username || '').trim());
    const existingUsers = await User.findAll({
      where: { username: usernames },
      attributes: ['username'],
    });
    const takenUsernames = new Set(existingUsers.map((user) => user.username));

    for (const [index, student] of students.entries()) {
      const username = usernames[index];
      const password = student.password;

      if (takenUsernames.has(username)) {
        results.skipped += 1;
        results.errors.push({ username, reason: 'Username already in use' });
        results.success = false;
        continue;
      }

      try {
        const passwordHash = await hashPassword(password);
        const newUser = await createEnrolledStudent({ courseId, username, passwordHash });
        takenUsernames.add(username);

        results.imported += 1;
        results.students.push(sanitizeUser(newUser));
      } catch (error) {
        results.skipped += 1;
        results.errors.push({ username, reason: error?.message || 'Failed to create student' });
        results.success = false;
      }
    }

    res.status(201).json(results);
  } catch (error) {
    next(error);
  }
});

router.post(
  '/courses/:id/students',
  [
    courseIdParam,
    body('username').isString().trim().notEmpty().withMessage('username is required'),
    body('password')
      .isString()
      .notEmpty()
      .withMessage('password is required')
      .bail()
      .custom(validateStrongPassword),
    handleValidationResult,
  ],
  async (req, res, next) => {
  try {
    const courseId = req.params.id;
    const userId = req.user.id;

    if (!(await requireInstructorOrAdmin(courseId, userId))) {
      return res.status(403).json({ message: 'Instructor or admin access required' });
    }

    await requireOpenEnrollment(courseId);
    const { username, password } = req.body;

    const existing = await User.findOne({
      where: {
        username,
      },
    });
    if (existing) {
      return res.status(409).json({ message: 'Username already in use' });
    }

    const passwordHash = await hashPassword(password);
    const newUser = await createEnrolledStudent({ courseId, username, passwordHash });

    res.status(201).json({ user: sanitizeUser(newUser) });
  } catch (error) {
    next(error);
  }
});

router.delete(
  '/courses/:id/students/:studentId',
  [
    courseIdParam,
    param('studentId').isInt({ gt: 0 }).toInt().withMessage('studentId must be a positive integer'),
    handleValidationResult,
  ],
  async (req, res, next) => {
  try {
    const courseId = req.params.id;
    const studentId = req.params.studentId;
    const userId = req.user.id;

    if (!(await requireInstructorOrAdmin(courseId, userId))) {
      return res.status(403).json({ message: 'Instructor or admin access required' });
    }

    const enrollment = await CourseEnrollment.findOne({
      where: { course_id: courseId, user_id: studentId, role: 'student' },
    });

    if (!enrollment) {
      return res.status(404).json({ message: 'Enrollment not found' });
    }

    await enrollment.destroy();
    res.json({ deleted: true, course_id: Number(courseId), user_id: Number(studentId) });
  } catch (error) {
    next(error);
  }
});

router.get('/courses/:id/roster', courseAccessValidators, async (req, res, next) => {
  try {
    const courseId = req.params.id;
    const userId = req.user.id;

    if (!(await requireInstructor(courseId, userId))) {
      return res.status(403).json({ message: 'Instructor access required' });
    }

    const roster = await CourseEnrollment.findAll({
      where: { course_id: courseId },
      include: [{ model: User, attributes: ['id', 'username'] }],
      order: [['role', 'ASC']],
    });

    res.json(roster);
  } catch (error) {
    next(error);
  }
});

router.put(
  '/courses/:id/roster/:userId/role',
  courseAccessValidators.concat([
    param('userId').isInt({ gt: 0 }).toInt().withMessage('userId must be a positive integer'),
    body('role').isIn(['student', 'ta']).withMessage('role must be student or ta'),
    handleValidationResult,
  ]),
  async (req, res, next) => {
    try {
      const courseId = req.params.id;
      const targetUserId = Number(req.params.userId);
      const { role } = req.body;
      const userId = req.user.id;

      if (!(await requireInstructorOnly(courseId, userId))) {
        return res.status(403).json({ message: 'Only the instructor can change roles' });
      }

      const enrollment = await CourseEnrollment.findOne({
        where: { course_id: courseId, user_id: targetUserId },
      });
      if (!enrollment) {
        return res.status(404).json({ message: 'Enrollment not found' });
      }
      if (enrollment.role === 'instructor') {
        return res.status(403).json({ message: 'Cannot change instructor role' });
      }

      await enrollment.update({ role });
      res.json(enrollment);
    } catch (error) {
      next(error);
    }
  }
);

router.get('/courses/:id/accommodations', courseAccessValidators, async (req, res, next) => {
  try {
    const courseId = req.params.id;
    const userId = req.user.id;

    if (!(await requireInstructor(courseId, userId))) {
      return res.status(403).json({ message: 'Instructor access required' });
    }

    const accommodations = await Accommodation.findAll({
      where: { course_id: courseId },
      include: [{ model: User, attributes: ['id', 'username'] }],
      order: [['id', 'ASC']],
    });

    res.json(accommodations);
  } catch (error) {
    next(error);
  }
});

router.post('/courses/:id/accommodations', courseAccessValidators, async (req, res, next) => {
  try {
    const courseId = req.params.id;
    const userId = req.user.id;

    if (!(await requireInstructor(courseId, userId))) {
      return res.status(403).json({ message: 'Instructor access required' });
    }

    const targetUserId = Number(req.body.user_id ?? req.body.student_id);
    if (!targetUserId) {
      return res.status(400).json({ message: 'target user_id is required' });
    }
    await requireEnrollmentForCourse(targetUserId, courseId, 'target user not enrolled in this course');

    const payload = {
      user_id: targetUserId,
      course_id: courseId,
      late_penalty_waived: Boolean(req.body.late_penalty_waived),
      extra_late_days: Number.isFinite(Number(req.body.extra_late_days))
        ? Number(req.body.extra_late_days)
        : 0,
    };

    const assignments = await Assignment.findAll({
      where: { course_id: courseId, kind: 'assignment' },
      attributes: ['id'],
    });
    const assignmentIds = assignments.map((assignment) => assignment.id);

    const { record, created } = await sequelize.transaction(async (transaction) => {
      await lockStudentGrades({ assignmentIds, userId: targetUserId, transaction });
      const existing = await Accommodation.findOne({
        where: { user_id: targetUserId, course_id: courseId },
        transaction,
      });
      const saved = existing
        ? await existing.update(payload, { transaction })
        : await Accommodation.create(payload, { transaction });
      await recomputeAssignmentGrades({ assignmentIds, userIds: [targetUserId], transaction });
      return { record: saved, created: !existing };
    });
    res.status(created ? 201 : 200).json(record);
  } catch (error) {
    next(error);
  }
});

router.get('/assignments/:id/extensions', assignmentAccessValidators, async (req, res, next) => {
  try {
    const assignmentId = req.params.id;
    const userId = req.user.id;

    const assignment = await Assignment.findByPk(assignmentId);
    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found' });
    }

    if (!(await requireInstructorOrAdmin(assignment.course_id, userId))) {
      return res.status(403).json({ message: 'Instructor access required' });
    }

    const extensions = await AssignmentExtension.findAll({
      where: { assignment_id: assignmentId },
      include: [
        { model: User, attributes: EXTENSION_USER_ATTRIBUTES },
        { model: User, as: 'grantedBy', attributes: EXTENSION_USER_ATTRIBUTES, required: false },
      ],
    });

    // re-sorted by username below
    const payload = extensions
      .map(serializeExtension)
      .sort((a, b) =>
        (a.User?.username || '').localeCompare(b.User?.username || '', undefined, { sensitivity: 'base' })
      );
    res.json(payload);
  } catch (error) {
    next(error);
  }
});

router.post('/assignments/:id/extensions', individualExtensionValidators, async (req, res, next) => {
  try {
    const assignmentId = req.params.id;
    const userId = req.user.id;

    const assignment = await Assignment.findByPk(assignmentId);
    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found' });
    }

    if (!(await requireInstructorOrAdmin(assignment.course_id, userId))) {
      return res.status(403).json({ message: 'Instructor access required' });
    }

    const targetUserId = Number(req.body.user_id ?? req.body.student_id);
    if (!targetUserId) {
      return res.status(400).json({ message: 'user_id is required' });
    }
    // bare dates become eastern midnight
    const extendedDueDate = parseDueDateForStorage(req.body.extended_due_date, 'extended_due_date');
    await requireEnrollmentForCourse(
      targetUserId,
      assignment.course_id,
      'target user not enrolled in this course'
    );

    const payload = {
      assignment_id: assignmentId,
      user_id: targetUserId,
      extended_due_date: extendedDueDate,
      reason: normalizeExtensionReason(req.body.reason),
      granted_by: userId,
      created_at: new Date(),
    };

    const { record, created } = await sequelize.transaction(async (transaction) => {
      await lockStudentGrades({ assignmentIds: [assignment.id], userId: targetUserId, transaction });
      const existing = await AssignmentExtension.findOne({
        where: { assignment_id: assignmentId, user_id: targetUserId },
        transaction,
      });
      const saved = existing
        ? await existing.update(payload, { transaction })
        : await AssignmentExtension.create(payload, { transaction });
      await recomputeAssignmentGrades({
        assignmentIds: [assignment.id],
        userIds: [targetUserId],
        transaction,
      });
      return { record: saved, created: !existing };
    });
    res.status(created ? 201 : 200).json(record);
  } catch (error) {
    next(error);
  }
});

async function requireAssignmentQuestionInstructorAccess(assignmentQuestionId, userId) {
  const question = await AssignmentQuestion.findByPk(assignmentQuestionId, {
    include: [{ model: Assignment }],
  });
  if (!question) {
    return { error: { status: 404, message: 'Assignment question not found' } };
  }
  if (!(await requireInstructor(question.Assignment?.course_id, userId))) {
    return { error: { status: 403, message: 'Instructor access required' } };
  }
  return { question };
}

function normalizeOverrideReason(value) {
  return typeof value === 'string' ? value.trim().slice(0, 500) || null : null;
}

// blocks bogus values
const MAX_EXTRA_ATTEMPTS = 100;

router.get('/assignment-questions/:id/overrides', [
  param('id').isInt({ gt: 0 }).toInt().withMessage('assignment_question_id is required'),
  handleValidationResult,
], async (req, res, next) => {
  try {
    const assignmentQuestionId = Number(req.params.id);
    const { question, error } = await requireAssignmentQuestionInstructorAccess(
      assignmentQuestionId,
      req.user.id
    );
    if (error) {
      return res.status(error.status).json({ message: error.message });
    }

    const overrides = await AssignmentQuestionOverride.findAll({
      where: { assignment_question_id: question.id },
      include: [{ model: User, attributes: ['id', 'username'] }],
      order: [['id', 'ASC']],
    });

    res.json(overrides);
  } catch (error) {
    next(error);
  }
});

router.post('/assignment-questions/:id/overrides', [
  param('id').isInt({ gt: 0 }).toInt().withMessage('assignment_question_id is required'),
  body('user_id').isInt({ gt: 0 }).toInt().withMessage('user_id is required'),
  body('extra_attempts').isInt({ min: 0, max: MAX_EXTRA_ATTEMPTS }).toInt().withMessage('extra_attempts is required'),
  body('reason').optional({ nullable: true, checkFalsy: true }).isString().isLength({ max: 500 }),
  handleValidationResult,
], async (req, res, next) => {
  try {
    const assignmentQuestionId = Number(req.params.id);
    const userId = req.user.id;
    const { question, error } = await requireAssignmentQuestionInstructorAccess(
      assignmentQuestionId,
      userId
    );
    if (error) {
      return res.status(error.status).json({ message: error.message });
    }

    const targetUserId = Number(req.body.user_id);
    const extraAttempts = Number(req.body.extra_attempts);

    // overrides are student-only
    const targetEnrollment = await CourseEnrollment.findOne({
      where: { user_id: targetUserId, course_id: question.Assignment?.course_id },
    });
    if (!targetEnrollment) {
      return res.status(403).json({ message: 'target user not enrolled in this course' });
    }
    if (targetEnrollment.role !== 'student') {
      return res.status(403).json({ message: 'extra attempts can only be granted to students' });
    }

    const payload = {
      assignment_question_id: assignmentQuestionId,
      user_id: targetUserId,
      extra_attempts: extraAttempts,
      reason: normalizeOverrideReason(req.body.reason),
      granted_by: userId,
    };

    // upsert avoids the find-then-create race
    const [record, created] = await AssignmentQuestionOverride.upsert(payload, {
      conflictFields: ['assignment_question_id', 'user_id'],
    });
    res.status(created ? 201 : 200).json(record);
  } catch (error) {
    next(error);
  }
});

async function classwideExtensionHandler(req, res, next) {
  try {
    const assignmentId = req.params.id;
    const userId = req.user.id;

    const assignment = await Assignment.findByPk(assignmentId);
    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found' });
    }

    if (!(await requireInstructor(assignment.course_id, userId))) {
      return res.status(403).json({ message: 'Instructor access required' });
    }

    // bare dates become eastern midnight
    const extendedDueDate = parseDueDateForStorage(req.body.extended_due_date, 'extended_due_date');
    const classwideMs = new Date(extendedDueDate).getTime();

    const enrollments = await CourseEnrollment.findAll({
      where: { course_id: assignment.course_id, role: 'student' },
      attributes: ['user_id'],
    });

    const total = enrollments.length;
    if (total === 0) {
      return res.status(200).json({ updated: 0, preserved: 0, total: 0 });
    }

    const studentIds = enrollments.map((enrollment) => enrollment.user_id);
    const reason = normalizeExtensionReason(req.body.reason);
    // same timestamp for the whole batch
    const grantedAt = new Date();

    const { updated, preserved } = await sequelize.transaction(async (transaction) => {
      await lockAssignmentGrades({ assignmentId: assignment.id, transaction });
      const existingRows = await AssignmentExtension.findAll({
        where: { assignment_id: assignmentId, user_id: { [Op.in]: studentIds } },
        transaction,
      });
      const existingByUser = new Map(existingRows.map((row) => [row.user_id, row]));

      const payload = [];
      let keptLater = 0;
      for (const { user_id: targetUserId } of enrollments) {
        const existing = existingByUser.get(targetUserId);
        // a student who already has a later individual extension keeps it
        const existingMs = existing ? new Date(existing.extended_due_date).getTime() : NaN;
        if (Number.isFinite(existingMs) && existingMs > classwideMs) {
          keptLater += 1;
          continue;
        }
        payload.push({
          assignment_id: assignmentId,
          user_id: targetUserId,
          extended_due_date: extendedDueDate,
          reason,
          granted_by: userId,
          created_at: grantedAt,
        });
      }

      if (payload.length > 0) {
        // no updated_at column; created_at tracks last grant
        await AssignmentExtension.bulkCreate(payload, {
          updateOnDuplicate: ['extended_due_date', 'reason', 'granted_by', 'created_at'],
          transaction,
        });
        // only students whose deadline actually moved need a grade recompute
        await recomputeAssignmentGrades({
          assignmentIds: [assignment.id],
          userIds: payload.map((row) => row.user_id),
          transaction,
        });
      }
      return { updated: payload.length, preserved: keptLater };
    });

    res.status(200).json({ updated, preserved, total });
  } catch (error) {
    next(error);
  }
}

router.post('/assignments/:id/extensions/classwide', classwideExtensionValidators, classwideExtensionHandler);
router.put('/assignments/:id/extensions/classwide', classwideExtensionValidators, classwideExtensionHandler);

// columns the classwide submissions table needs; leaves out the submission_data jsonb
const SUBMISSION_SUMMARY_ATTRIBUTES = [
  'id',
  'assignment_question_id',
  'user_id',
  'attempt',
  'score',
  'is_correct',
  'auto_submitted',
  'submitted_at',
];
const submissionListValidators = [
  assignmentIdParam,
  userIdOptionalQuery,
  /* summary=true drops submission_data so a whole-class listing stays small,
     default keeps every column since the per-student answer viewer needs it */
  query('summary').optional().isBoolean().toBoolean(),
  handleValidationResult,
];

// returns saved attempts to instructors/admins, optionally filtered to one student
router.get('/assignments/:id/submissions', submissionListValidators, async (req, res, next) => {
  try {
    const assignmentId = req.params.id;
    const userId = req.user.id;

    const assignment = await Assignment.findByPk(assignmentId);
    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found' });
    }

    if (!(await requireInstructorOrAdmin(assignment.course_id, userId))) {
      return res.status(403).json({ message: 'Instructor access required' });
    }

    const submissions = await Submission.findAll({
      ...(req.query.userId ? { where: { user_id: req.query.userId } } : {}),
      ...(req.query.summary === true ? { attributes: SUBMISSION_SUMMARY_ATTRIBUTES } : {}),
      include: [
        {
          model: AssignmentQuestion,
          where: { assignment_id: assignmentId },
          attributes: ['id', 'order_index', 'points_value'],
        },
        {
          model: User,
          attributes: ['id', 'username'],
        },
      ],
      order: [
        ['submitted_at', 'DESC'],
        ['id', 'DESC'],
      ],
    });

    res.json(submissions);
  } catch (error) {
    next(error);
  }
});

router.get('/assignments/:id/grades', assignmentAccessValidators, async (req, res, next) => {
  try {
    const assignmentId = req.params.id;
    const userId = req.user.id;

    const assignment = await Assignment.findByPk(assignmentId);
    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found' });
    }

    if (!(await requireInstructor(assignment.course_id, userId))) {
      return res.status(403).json({ message: 'Instructor access required' });
    }

    const [gradesFromDb, enrollments] = await Promise.all([
      AssignmentGrade.findAll({
        where: { assignment_id: assignmentId },
        include: [{ model: User, attributes: ['id', 'username'] }],
      }),
      CourseEnrollment.findAll({
        where: { course_id: assignment.course_id, role: { [Op.in]: ['student', 'ta'] } },
        include: [{ model: User, attributes: ['id', 'username'] }],
        attributes: ['user_id'],
      }),
    ]);

    const gradedUserIds = new Set(gradesFromDb.map((g) => g.user_id));
    if (!assignment.due_date) {
      return res.json(gradesFromDb.sort((a, b) => (b.graded_at || 0) - (a.graded_at || 0)));
    }

    const [extensions, accommodations] = await Promise.all([
      AssignmentExtension.findAll({
        where: { assignment_id: assignmentId, user_id: enrollments.map((e) => e.user_id) },
        attributes: ['user_id', 'extended_due_date'],
      }),
      Accommodation.findAll({
        where: { course_id: assignment.course_id, user_id: enrollments.map((e) => e.user_id) },
        attributes: ['user_id', 'extra_late_days'],
      }),
    ]);

    const extensionByUser = new Map(extensions.map((e) => [e.user_id, e]));
    const accommodationByUser = new Map(accommodations.map((a) => [a.user_id, a]));
    const now = new Date();
    const questionCount = await AssignmentQuestion.count({
      where: { assignment_id: assignmentId },
    });
    const maxScore = questionCount * 100;

    const synthetic = [];
    for (const enrollment of enrollments) {
      if (gradedUserIds.has(enrollment.user_id)) continue;
      const extension = extensionByUser.get(enrollment.user_id) ?? null;
      const accommodation = accommodationByUser.get(enrollment.user_id) ?? null;
      const policy = computeDeadlinePolicy({
        assignment: {
          due_date: assignment.due_date,
          late_window_days: assignment.late_window_days,
        },
        extension,
        accommodation,
      });
      if (!policy.due_at || now <= policy.due_at) continue;
      synthetic.push({
        user_id: enrollment.user_id,
        assignment_id: Number(assignmentId),
        raw_score: 0,
        max_score: maxScore,
        penalty_percent: 0,
        final_score: 0,
        graded_at: null,
        graded_by: null,
        User: enrollment.User,
      });
    }

    const grades = [
      ...gradesFromDb,
      ...synthetic,
    ].sort((a, b) => (b.graded_at ? new Date(b.graded_at).getTime() : 0) - (a.graded_at ? new Date(a.graded_at).getTime() : 0));

    res.json(grades);
  } catch (error) {
    next(error);
  }
});

router.get('/courses/:id/deadlines', courseAccessValidators, async (req, res, next) => {
  try {
    const courseId = req.params.id;
    const userId = req.user.id;

    if (!(await requireInstructor(courseId, userId))) {
      return res.status(403).json({ message: 'Instructor access required' });
    }

    const assignments = await Assignment.findAll({
      where: { course_id: courseId },
      order: [['due_date', 'ASC']],
    });

    const assignmentIds = assignments.map((assignment) => assignment.id);
    const [extensions, accommodation] = await Promise.all([
      AssignmentExtension.findAll({
        where: { assignment_id: assignmentIds, user_id: userId },
      }),
      Accommodation.findOne({
        where: { course_id: courseId, user_id: userId },
      }),
    ]);
    const extensionByAssignment = new Map(
      (extensions || []).map((extension) => [extension.assignment_id, extension])
    );

    const policies = assignments.map((assignment) => {
      const extension = extensionByAssignment.get(assignment.id) ?? null;
      const accommodationDueAt = accommodation?.extra_late_days && assignment?.due_date
        ? addDays(new Date(assignment.due_date), accommodation.extra_late_days)
        : null;
      return {
        assignment_id: assignment.id,
        title: assignment.title,
        ...formatPolicyDates(computeDeadlinePolicy({ assignment, extension, accommodation })),
        has_extension: Boolean(extension),
        extension_due_at: extension?.extended_due_date
          ? formatDueDateEastern(extension.extended_due_date)
          : null,
        accommodation_due_at: accommodationDueAt
          ? formatDueDateEastern(accommodationDueAt)
          : null,
      };
    });

    res.json(policies);
  } catch (error) {
    next(error);
  }
});

router.get(
  '/courses/:id/deadlines/:studentId',
  [
    courseIdParam,
    param('studentId')
      .isInt({ gt: 0 })
      .toInt()
      .withMessage('studentId must be a positive integer'),
    handleValidationResult,
  ],
  async (req, res, next) => {
    try {
      const courseId = req.params.id;
      const userId = req.user.id;
      const studentId = req.params.studentId;

      if (!(await requireInstructorOrAdmin(courseId, userId))) {
        return res.status(403).json({ message: 'Instructor access required' });
      }

      const assignments = await Assignment.findAll({
        where: { course_id: courseId },
        order: [['due_date', 'ASC']],
      });

      const assignmentIds = assignments.map((assignment) => assignment.id);

      const [extensions, accommodation] = await Promise.all([
        AssignmentExtension.findAll({
          where: { assignment_id: assignmentIds, user_id: studentId },
        }),
        Accommodation.findOne({
          where: { course_id: courseId, user_id: studentId },
        }),
      ]);
      const extensionByAssignment = new Map(
        (extensions || []).map((extension) => [extension.assignment_id, extension])
      );

      const policies = assignments.map((assignment) => {
        const extension = extensionByAssignment.get(assignment.id) ?? null;
        const accommodationDueAt = accommodation?.extra_late_days && assignment?.due_date
          ? addDays(new Date(assignment.due_date), accommodation.extra_late_days)
          : null;
        return {
          assignment_id: assignment.id,
          title: assignment.title,
          ...formatPolicyDates(computeDeadlinePolicy({ assignment, extension, accommodation })),
          has_extension: Boolean(extension),
          extension_due_at: extension?.extended_due_date
            ? formatDueDateEastern(extension.extended_due_date)
            : null,
          accommodation_due_at: accommodationDueAt
            ? formatDueDateEastern(accommodationDueAt)
            : null,
        };
      });

      res.json(policies);
    } catch (error) {
      next(error);
    }
  }
);

export default router;

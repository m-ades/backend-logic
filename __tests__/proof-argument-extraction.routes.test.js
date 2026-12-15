import { jest } from '@jest/globals';
import errorHandler from '../middleware/error-handler.js';

const assignmentFindByPk = jest.fn();
const assignmentQuestionBulkCreate = jest.fn();
const assignmentQuestionCreate = jest.fn();
const assignmentQuestionDestroy = jest.fn();
const assignmentQuestionFindByPk = jest.fn();
const accommodationFindOne = jest.fn();
const courseEnrollmentFindOne = jest.fn();
const extensionFindOne = jest.fn();
const overrideFindOne = jest.fn();
const submissionCount = jest.fn();
const submissionCreate = jest.fn();
const requireInstructorOrAdmin = jest.fn();
const recomputeAssignmentGrades = jest.fn();
const lockAssignmentGrades = jest.fn();
const lockStudentGrades = jest.fn();
const databaseTransaction = {};
const transaction = jest.fn(async (callback) => callback(databaseTransaction));

jest.unstable_mockModule('../models/index.js', () => ({
  Accommodation: { findOne: accommodationFindOne },
  Assignment: { findByPk: assignmentFindByPk },
  AssignmentExtension: { findOne: extensionFindOne },
  AssignmentQuestion: {
    bulkCreate: assignmentQuestionBulkCreate,
    create: assignmentQuestionCreate,
    destroy: assignmentQuestionDestroy,
    findByPk: assignmentQuestionFindByPk,
    sequelize: { transaction },
  },
  AssignmentQuestionOverride: { findOne: overrideFindOne },
  Course: {},
  CourseEnrollment: { findOne: courseEnrollmentFindOne },
  Submission: { count: submissionCount, create: submissionCreate },
  User: {},
  sequelize: { transaction },
}));

jest.unstable_mockModule('../routes/instructor.js', () => ({
  requireInstructorOrAdmin,
}));

jest.unstable_mockModule('../utils/grades.js', () => ({
  ensureZeroGradesForPastDue: jest.fn().mockResolvedValue(undefined),
  lockAssignmentGrades,
  lockStudentGrades,
  recomputeAssignmentGrades,
}));

const assignmentQuestionsRouter = (await import('../routes/assignment-questions.js')).default;
const validateRouter = (await import('../routes/validate.js')).default;

const getRouteHandlers = (router, path, method) => {
  const layer = router.stack.find(
    (entry) => entry.route?.path === path && entry.route.methods[method]
  );
  if (!layer) throw new Error(`route not found: ${method.toUpperCase()} ${path}`);
  return layer.route.stack.map((entry) => entry.handle);
};

const getCrudRouter = (router) => {
  const layer = router.stack.find((entry) => Array.isArray(entry.handle?.stack));
  if (!layer) throw new Error('CRUD router not found');
  return layer.handle;
};

const createRes = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.body = payload;
    return this;
  },
});

const runHandlers = async (handlers, req, res) => {
  let index = 0;
  let error = null;
  while (index < handlers.length && !error) {
    let nextCalled = false;
    await handlers[index](req, res, (nextError) => {
      nextCalled = true;
      if (nextError) error = nextError;
      else index += 1;
    });
    if (!nextCalled) break;
  }
  if (error) await errorHandler(error, req, res, () => {});
  return res;
};

const assignment = {
  id: 9,
  course_id: 3,
  Course: { is_active: true, logic_system: 'fitch' },
};

const invalidScopeQuestion = {
  type: 'proof-argument-extraction',
  prems: ['P ∧ Q'],
  lines: ['P'],
  assumptionScopes: [{ start: 0, end: 0 }],
};

const validQuestion = {
  type: 'proof-argument-extraction',
  prems: ['P ∧ Q'],
  lines: ['P'],
  justifications: ['∧E 1'],
};

const invalidQuestions = [
  { question: invalidScopeQuestion, message: 'must end before the conclusion' },
];

describe('question snapshot boundaries', () => {
  let consoleErrorSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    requireInstructorOrAdmin.mockResolvedValue(true);
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it.each(invalidQuestions)('rejects invalid question data before create %#', async ({ question, message }) => {
    assignmentFindByPk.mockResolvedValue(assignment);
    const handlers = getRouteHandlers(getCrudRouter(assignmentQuestionsRouter), '/', 'post');
    const req = {
      body: {
        assignment_id: assignment.id,
        order_index: 0,
        points_value: 100,
        question_snapshot: question,
      },
      user: { id: 7 },
    };

    const res = await runHandlers(handlers, req, createRes());

    expect(res.statusCode).toBe(422);
    expect(res.body.message).toContain(message);
    expect(assignmentQuestionCreate).not.toHaveBeenCalled();
  });

  it('rejects a bulk save containing an invalid question', async () => {
    assignmentFindByPk.mockResolvedValue(assignment);
    const handlers = getRouteHandlers(assignmentQuestionsRouter, '/bulk', 'post');
    const req = {
      body: {
        assignment_id: assignment.id,
        questions: [
          { question_snapshot: validQuestion, order_index: 0 },
          { question_snapshot: invalidScopeQuestion, order_index: 1 },
        ],
      },
      user: { id: 7 },
    };

    const res = await runHandlers(handlers, req, createRes());

    expect(res.statusCode).toBe(422);
    expect(assignmentQuestionBulkCreate).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('permits enabling a witness requirement on a valid argument during update', async () => {
    const update = jest.fn();
    assignmentQuestionFindByPk.mockResolvedValue({
      id: 21,
      assignment_id: assignment.id,
      question_snapshot: { type: 'truth-table', truthTable: { kind: 'argument', lefts: ['P'], right: 'P' } },
      update,
    });
    assignmentFindByPk.mockResolvedValue(assignment);
    const handlers = getRouteHandlers(getCrudRouter(assignmentQuestionsRouter), '/:id', 'put');
    const req = {
      params: { id: '21' },
      body: { question_snapshot: { truthTable: { options: { highlightWitnessRow: true } } } },
      user: { id: 7 },
    };

    const res = await runHandlers(handlers, req, createRes());

    expect(res.statusCode).toBe(200);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      question_snapshot: expect.objectContaining({
        truthTable: expect.objectContaining({
          options: expect.objectContaining({ highlightWitnessRow: true }),
        }),
      }),
    }));
  });

  it('normalizes nonpositive attempt limits when creating questions', async () => {
    assignmentFindByPk.mockResolvedValueOnce(assignment);
    assignmentQuestionCreate.mockImplementationOnce(async (payload) => payload);
    const handlers = getRouteHandlers(getCrudRouter(assignmentQuestionsRouter), '/', 'post');
    const req = {
      body: {
        assignment_id: assignment.id,
        order_index: 0,
        points_value: 100,
        attempt_limit: 0,
        question_snapshot: {
          type: 'symbolic-translation',
          prompt: 'Translate.',
          answer: 'P',
        },
      },
      user: { id: 7 },
    };

    const res = await runHandlers(handlers, req, createRes());

    expect(res.statusCode).toBe(201);
    expect(assignmentQuestionCreate).toHaveBeenCalledWith(expect.objectContaining({
      attempt_limit: 3,
    }), { transaction: databaseTransaction });
    // a new question raises max_score so the assignment's grades follow in the same transaction
    expect(lockAssignmentGrades).toHaveBeenCalledWith({
      assignmentId: assignment.id,
      transaction: databaseTransaction,
    });
    expect(recomputeAssignmentGrades).toHaveBeenCalledWith({
      assignmentIds: [assignment.id],
      transaction: databaseTransaction,
    });
  });

  it('recomputes grades in the same transaction as a bulk question add', async () => {
    assignmentFindByPk.mockResolvedValue(assignment);
    assignmentQuestionBulkCreate.mockResolvedValue([{ id: 30 }]);
    const handlers = getRouteHandlers(assignmentQuestionsRouter, '/bulk', 'post');
    const req = {
      body: {
        assignment_id: assignment.id,
        questions: [{ question_snapshot: validQuestion, order_index: 0 }],
      },
      user: { id: 7 },
    };

    const res = await runHandlers(handlers, req, createRes());

    expect(res.statusCode).toBe(201);
    expect(assignmentQuestionBulkCreate.mock.calls[0][1]).toEqual({
      returning: true,
      transaction: databaseTransaction,
    });
    expect(recomputeAssignmentGrades).toHaveBeenCalledWith({
      assignmentIds: [assignment.id],
      transaction: databaseTransaction,
    });
  });

  it('does not expose a single question delete that would skip grading', () => {
    const crudRouter = getCrudRouter(assignmentQuestionsRouter);
    expect(() => getRouteHandlers(crudRouter, '/:id', 'delete')).toThrow('route not found');
  });

  it('recomputes persisted grades after deleting a question', async () => {
    assignmentFindByPk.mockResolvedValue(assignment);
    assignmentQuestionDestroy.mockResolvedValue(1);
    recomputeAssignmentGrades.mockResolvedValue([]);
    const handlers = getRouteHandlers(assignmentQuestionsRouter, '/', 'delete');
    const req = {
      body: { assignment_id: assignment.id, ids: [21] },
      user: { id: 4 },
    };

    const res = await runHandlers(handlers, req, createRes());

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ deleted: 1 });
    expect(assignmentQuestionDestroy).toHaveBeenCalledWith({
      where: { id: [21], assignment_id: assignment.id },
      transaction: databaseTransaction,
    });
    expect(lockAssignmentGrades).toHaveBeenCalledTimes(1);
    expect(lockAssignmentGrades).toHaveBeenCalledWith({
      assignmentId: assignment.id,
      transaction: databaseTransaction,
    });
    expect(lockAssignmentGrades.mock.invocationCallOrder[0])
      .toBeLessThan(assignmentQuestionDestroy.mock.invocationCallOrder[0]);
    // one batched recompute covers every student instead of one call each
    expect(recomputeAssignmentGrades).toHaveBeenCalledTimes(1);
    expect(recomputeAssignmentGrades).toHaveBeenCalledWith({
      assignmentIds: [assignment.id],
      transaction: databaseTransaction,
    });
  });

  it('rejects invalid provided citations before update', async () => {
    const update = jest.fn();
    assignmentQuestionFindByPk.mockResolvedValue({
      id: 21,
      assignment_id: assignment.id,
      question_snapshot: validQuestion,
      update,
    });
    assignmentFindByPk
      .mockResolvedValueOnce({ id: assignment.id, course_id: assignment.course_id })
      .mockResolvedValueOnce(assignment);
    const handlers = getRouteHandlers(getCrudRouter(assignmentQuestionsRouter), '/:id', 'put');
    const req = {
      params: { id: '21' },
      body: { question_snapshot: { justifications: ['∧E 2'] } },
      user: { id: 7 },
    };

    const res = await runHandlers(handlers, req, createRes());

    expect(res.statusCode).toBe(422);
    expect(res.body.message).toContain('Provided justification for line 2 is invalid');
    expect(update).not.toHaveBeenCalled();
  });

  it.each(invalidQuestions)('does not record an attempt for legacy invalid question data %#', async ({ question, message }) => {
    assignmentQuestionFindByPk.mockResolvedValue({
      id: 21,
      attempt_limit: 3,
      question_snapshot: question,
      Assignment: {
        ...assignment,
        is_locked: false,
        kind: 'assignment',
      },
    });
    accommodationFindOne.mockResolvedValue(null);
    extensionFindOne.mockResolvedValue(null);
    overrideFindOne.mockResolvedValue(null);
    courseEnrollmentFindOne.mockResolvedValue({ id: 5 });
    submissionCount.mockResolvedValue(0);
    const handlers = getRouteHandlers(validateRouter, '/submission', 'post');
    const req = {
      body: {
        assignment_question_id: 21,
        user_id: 7,
        submission_data: {
          argumentLine: 'P ∧ Q ∴ P',
          justifications: ['∧E 1'],
        },
      },
      user: { id: 7 },
    };

    const res = await runHandlers(handlers, req, createRes());

    expect(res.statusCode).toBe(422);
    expect(res.body.message).toContain(message);
    expect(submissionCreate).not.toHaveBeenCalled();
  });

  it('allows validation after a schedule is reached despite a stale lock flag', async () => {
    assignmentQuestionFindByPk.mockResolvedValue({
      id: 21,
      attempt_limit: 3,
      question_snapshot: invalidScopeQuestion,
      Assignment: {
        ...assignment,
        is_locked: true,
        publish_at: '2000-01-01T00:00:00Z',
        kind: 'assignment',
      },
    });
    accommodationFindOne.mockResolvedValue(null);
    extensionFindOne.mockResolvedValue(null);
    overrideFindOne.mockResolvedValue(null);
    courseEnrollmentFindOne.mockResolvedValue({ id: 5 });
    submissionCount.mockResolvedValue(0);
    const handlers = getRouteHandlers(validateRouter, '/submission', 'post');
    const req = {
      body: {
        assignment_question_id: 21,
        user_id: 7,
        submission_data: {
          argumentLine: 'P ∧ Q ∴ P',
          justifications: ['∧E 1'],
        },
      },
      user: { id: 7 },
    };

    const res = await runHandlers(handlers, req, createRes());

    expect(res.statusCode).toBe(422);
    expect(res.body.message).toContain('must end before the conclusion');
  });

  it('blocks validation before a schedule despite a stale unlocked flag', async () => {
    assignmentQuestionFindByPk.mockResolvedValue({
      id: 21,
      attempt_limit: 3,
      question_snapshot: validQuestion,
      Assignment: {
        ...assignment,
        is_locked: false,
        publish_at: '2999-01-01T00:00:00Z',
        kind: 'assignment',
      },
    });
    courseEnrollmentFindOne.mockResolvedValue({ id: 5, role: 'student' });
    const handlers = getRouteHandlers(validateRouter, '/submission', 'post');
    const req = {
      body: {
        assignment_question_id: 21,
        user_id: 7,
        submission_data: {},
      },
      user: { id: 7 },
    };

    const res = await runHandlers(handlers, req, createRes());

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ message: 'assignment is locked' });
    expect(accommodationFindOne).not.toHaveBeenCalled();
  });
  describe('graded submission writes', () => {
    const submitRequest = () => ({
      body: {
        assignment_question_id: 21,
        user_id: 7,
        submission_data: {
          argumentLine: 'P ∧ Q ∴ P',
          justifications: ['∧E 1'],
        },
      },
      user: { id: 7 },
    });

    beforeEach(() => {
      assignmentQuestionFindByPk.mockResolvedValue({
        id: 21,
        attempt_limit: 3,
        question_snapshot: validQuestion,
        Assignment: { ...assignment, is_locked: false, kind: 'assignment' },
      });
      accommodationFindOne.mockResolvedValue(null);
      extensionFindOne.mockResolvedValue(null);
      overrideFindOne.mockResolvedValue(null);
      courseEnrollmentFindOne.mockResolvedValue({ id: 5 });
    });

    it('rejects archived submissions before grading', async () => {
      assignmentQuestionFindByPk.mockResolvedValueOnce({
        Assignment: { ...assignment, Course: { is_active: false } },
      });
      const res = await runHandlers(getRouteHandlers(validateRouter, '/submission', 'post'), submitRequest(), createRes());
      expect(res.statusCode).toBe(403);
      expect(res.body.message).toBe('Course is archived');
      expect(submissionCreate).not.toHaveBeenCalled();
    });

    it('recounts inserts and regrades inside one locked transaction', async () => {
      submissionCount.mockResolvedValue(1);
      submissionCreate.mockImplementation(async (payload) => ({ id: 40, ...payload }));
      const handlers = getRouteHandlers(validateRouter, '/submission', 'post');

      const res = await runHandlers(handlers, submitRequest(), createRes());

      expect(res.statusCode).toBe(200);
      expect(res.body.submission).toEqual(expect.objectContaining({ id: 40, attempt: 2 }));
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(lockStudentGrades).toHaveBeenCalledWith({
        assignmentIds: [assignment.id],
        userId: 7,
        transaction: databaseTransaction,
      });
      expect(submissionCount).toHaveBeenLastCalledWith({
        where: { assignment_question_id: 21, user_id: 7 },
        transaction: databaseTransaction,
      });
      expect(submissionCreate.mock.calls[0][1]).toEqual({ transaction: databaseTransaction });
      expect(recomputeAssignmentGrades).toHaveBeenCalledWith({
        assignmentIds: [assignment.id],
        userIds: [7],
        transaction: databaseTransaction,
      });
      // the lock is taken before the recount and the grade is written after the insert
      expect(lockStudentGrades.mock.invocationCallOrder[0])
        .toBeLessThan(submissionCount.mock.invocationCallOrder[1]);
      expect(submissionCreate.mock.invocationCallOrder[0])
        .toBeLessThan(recomputeAssignmentGrades.mock.invocationCallOrder[0]);
    });

    it('rejects a concurrent duplicate attempt with a conflict instead of a server error', async () => {
      // the precheck saw no attempts but another request committed one before the lock
      submissionCount.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
      const handlers = getRouteHandlers(validateRouter, '/submission', 'post');

      const res = await runHandlers(handlers, submitRequest(), createRes());

      expect(res.statusCode).toBe(409);
      expect(res.body).toEqual({ message: 'this attempt was already submitted' });
      expect(submissionCreate).not.toHaveBeenCalled();
      expect(recomputeAssignmentGrades).not.toHaveBeenCalled();
    });
  });
});

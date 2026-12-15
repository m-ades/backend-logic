import { jest } from '@jest/globals';
import errorHandler from '../middleware/error-handler.js';

const create = jest.fn();
const findByPk = jest.fn();
const assignmentQuestionFindByPk = jest.fn();
const courseEnrollmentFindOne = jest.fn();

jest.unstable_mockModule('../models/index.js', () => ({
  QuestionSession: { create, findByPk },
  AssignmentQuestion: { findByPk: assignmentQuestionFindByPk },
  Assignment: {},
  Course: {},
  CourseEnrollment: { findOne: courseEnrollmentFindOne },
}));

const questionSessionsRouter = (await import('../routes/question-sessions.js')).default;

const getRouteHandlers = (path, method) => {
  const layer = questionSessionsRouter.stack.find(
    (entry) => entry.route?.path === path && entry.route.methods[method]
  );
  if (!layer) {
    throw new Error(`route not found: ${method.toUpperCase()} ${path}`);
  }
  return layer.route.stack.map((entry) => entry.handle);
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
  end() {
    return this;
  },
});

const runHandlers = async (handlers, req, res) => {
  let index = 0;
  let error = null;

  while (index < handlers.length && !error) {
    const handler = handlers[index];
    let nextCalled = false;

    await handler(req, res, (err) => {
      nextCalled = true;
      if (err) {
        error = err;
      } else {
        index += 1;
      }
    });

    if (!nextCalled) {
      break;
    }
  }

  if (error) {
    await errorHandler(error, req, res, () => {});
  }

  return res;
};

describe('question sessions routes', () => {
  beforeEach(() => {
    create.mockReset();
    findByPk.mockReset();
    assignmentQuestionFindByPk.mockReset().mockResolvedValue({ Assignment: { course_id: 3 } });
    courseEnrollmentFindOne.mockReset().mockResolvedValue({ role: 'student', Course: { is_active: true } });
  });

  describe('POST /', () => {
    it('returns 400 when assignment_question_id is missing', async () => {
      const handlers = getRouteHandlers('/', 'post');
      const req = { body: {}, user: { id: 42 } };
      const res = await runHandlers(handlers, req, createRes());

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe('assignment_question_id is required');
      expect(create).not.toHaveBeenCalled();
    });

    it('returns 404 when assignment question does not exist', async () => {
      assignmentQuestionFindByPk.mockResolvedValueOnce(null);

      const handlers = getRouteHandlers('/', 'post');
      const req = { body: { assignment_question_id: 999 }, user: { id: 42 } };
      const res = await runHandlers(handlers, req, createRes());

      expect(res.statusCode).toBe(404);
      expect(res.body.message).toBe('assignment_question_id not found');
      expect(create).not.toHaveBeenCalled();
    });

    it('creates a session with current user id for non-admins', async () => {
      assignmentQuestionFindByPk.mockResolvedValueOnce({ id: 10, Assignment: { course_id: 3 } });
      create.mockResolvedValueOnce({ id: 1, assignment_question_id: 10, user_id: 42 });

      const handlers = getRouteHandlers('/', 'post');
      const req = {
        body: { assignment_question_id: 10, user_id: 999, started_at: '2026-04-09T00:00:00Z' },
        user: { id: 42, is_system_admin: false },
      };
      const res = await runHandlers(handlers, req, createRes());

      expect(res.statusCode).toBe(201);
      expect(create).toHaveBeenCalledWith({
        assignment_question_id: 10,
        user_id: 42,
        started_at: expect.any(Date),
        ended_at: null,
      });
    });

    it('preserves payload user_id for system admins', async () => {
      assignmentQuestionFindByPk.mockResolvedValueOnce({ id: 10, Assignment: { course_id: 3 } });
      create.mockResolvedValueOnce({ id: 1, assignment_question_id: 10, user_id: 7 });

      const handlers = getRouteHandlers('/', 'post');
      const req = {
        body: { assignment_question_id: 10, user_id: 7, started_at: '2026-04-09T00:00:00Z' },
        user: { id: 1, is_system_admin: true },
      };
      const res = await runHandlers(handlers, req, createRes());

      expect(res.statusCode).toBe(201);
      expect(create).toHaveBeenCalledWith({
        assignment_question_id: 10,
        user_id: 7,
        started_at: expect.any(Date),
        ended_at: null,
      });
    });

    it('rejects a session for a course the caller is not enrolled in', async () => {
      assignmentQuestionFindByPk.mockResolvedValueOnce({ id: 10, Assignment: { course_id: 3 } });
      courseEnrollmentFindOne.mockResolvedValueOnce(null);

      const handlers = getRouteHandlers('/', 'post');
      const req = {
        body: { assignment_question_id: 10, started_at: '2026-04-09T00:00:00Z' },
        user: { id: 42, is_system_admin: false },
      };
      const res = await runHandlers(handlers, req, createRes());

      expect(res.statusCode).toBe(403);
      expect(create).not.toHaveBeenCalled();
    });
  });

  describe('POST /:id/close', () => {
    it('rejects a close beacon after archiving', async () => {
      const update = jest.fn();
      findByPk.mockResolvedValue({ id: 5, user_id: 42, assignment_question_id: 10, update });
      courseEnrollmentFindOne.mockResolvedValue({ role: 'student', Course: { is_active: false } });
      const res = await runHandlers(getRouteHandlers('/:id/close', 'post'), {
        params: { id: '5' }, user: { id: 42 },
      }, createRes());
      expect(res.statusCode).toBe(403);
      expect(update).not.toHaveBeenCalled();
    });

    it('marks an open session ended for its owner', async () => {
      const update = jest.fn().mockResolvedValue();
      findByPk.mockResolvedValueOnce({ id: 5, user_id: 42, assignment_question_id: 10, ended_at: null, update });

      const handlers = getRouteHandlers('/:id/close', 'post');
      const req = { params: { id: '5' }, user: { id: 42, is_system_admin: false } };
      const res = await runHandlers(handlers, req, createRes());

      expect(res.statusCode).toBe(204);
      expect(update).toHaveBeenCalledWith({ ended_at: expect.any(Date) });
    });

    it('is idempotent - does not re-update an already-ended session', async () => {
      const update = jest.fn();
      findByPk.mockResolvedValueOnce({ id: 5, user_id: 42, assignment_question_id: 10, ended_at: new Date('2026-01-01'), update });

      const handlers = getRouteHandlers('/:id/close', 'post');
      const req = { params: { id: '5' }, user: { id: 42, is_system_admin: false } };
      const res = await runHandlers(handlers, req, createRes());

      expect(res.statusCode).toBe(204);
      expect(update).not.toHaveBeenCalled();
    });

    it('treats an already-gone session as success, since a beacon call has no way to retry', async () => {
      findByPk.mockResolvedValueOnce(null);

      const handlers = getRouteHandlers('/:id/close', 'post');
      const req = { params: { id: '999' }, user: { id: 42, is_system_admin: false } };
      const res = await runHandlers(handlers, req, createRes());

      expect(res.statusCode).toBe(204);
    });

    it("rejects closing another user's session", async () => {
      const update = jest.fn();
      findByPk.mockResolvedValueOnce({ id: 5, user_id: 7, ended_at: null, update });

      const handlers = getRouteHandlers('/:id/close', 'post');
      const req = { params: { id: '5' }, user: { id: 42, is_system_admin: false } };
      const res = await runHandlers(handlers, req, createRes());

      expect(res.statusCode).toBe(403);
      expect(update).not.toHaveBeenCalled();
    });

    it('allows system admins to close any session', async () => {
      const update = jest.fn().mockResolvedValue();
      findByPk.mockResolvedValueOnce({ id: 5, user_id: 7, ended_at: null, update });

      const handlers = getRouteHandlers('/:id/close', 'post');
      const req = { params: { id: '5' }, user: { id: 1, is_system_admin: true } };
      const res = await runHandlers(handlers, req, createRes());

      expect(res.statusCode).toBe(204);
      expect(update).toHaveBeenCalledWith({ ended_at: expect.any(Date) });
    });
  });
});

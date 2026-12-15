import { createCrudRouter } from './crud.js';
import { CourseEnrollment } from '../models/index.js';
import { isSystemAdmin } from '../utils/authorization.js';
import { requireOpenEnrollment } from '../utils/enrollment.js';

const router = createCrudRouter(CourseEnrollment, {
  listFilter: (req) => (isSystemAdmin(req.user) ? {} : { where: { user_id: req.user.id } }),
  authorizeCreate: (req) => isSystemAdmin(req.user),
  beforeCreate: async (req, payload) => {
    if (payload.role === 'student') await requireOpenEnrollment(payload.course_id);
    return payload;
  },
  beforeUpdate: async (req, payload, record) => {
    const courseId = payload.course_id ?? record.course_id;
    if ((payload.role ?? record.role) === 'student' &&
        (Number(courseId) !== record.course_id || Number(payload.user_id ?? record.user_id) !== record.user_id)) {
      await requireOpenEnrollment(courseId);
    }
    return payload;
  },
  authorizeRecord: (req, record, action) => {
    if (isSystemAdmin(req.user)) {
      return true;
    }
    if (action === 'read') {
      return Number(record.user_id) === Number(req.user?.id);
    }
    return false;
  },
});

export default router;

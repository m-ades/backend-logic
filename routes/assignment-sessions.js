import { createCrudRouter } from './crud.js';
import { AssignmentSession } from '../models/index.js';
import { isSystemAdmin } from '../utils/authorization.js';
import { authorizeWorkRecord, requireAssignmentWrite } from '../utils/enrollment.js';

const router = createCrudRouter(AssignmentSession, {
  listFilter: (req) => (isSystemAdmin(req.user) ? {} : { where: { user_id: req.user.id } }),
  immutableFields: ['assignment_id'],
  authorizeRecord: authorizeWorkRecord,
  authorizeCreate: (req) => Boolean(req.user),
  beforeCreate: async (req, payload) => {
    const effective = isSystemAdmin(req.user) ? payload : { ...payload, user_id: req.user.id };
    await requireAssignmentWrite(req.user, effective.assignment_id);
    return effective;
  },
  beforeUpdate: (req, payload, record) => (
    isSystemAdmin(req.user) ? payload : { ...payload, user_id: record.user_id }
  ),
});

export default router;

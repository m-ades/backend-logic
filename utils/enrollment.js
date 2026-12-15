import { Course, CourseEnrollment, Assignment, AssignmentQuestion } from '../models/index.js';
import { isCourseStaff, isSystemAdmin } from './authorization.js';

// return the enrollment and course status or reject missing access with forbidden
export async function requireEnrollmentForCourse(userId, courseId, message = 'user not enrolled in this course') {
  const enrollment = await CourseEnrollment.findOne({
    where: { user_id: userId, course_id: courseId },
    include: [{ model: Course, attributes: ['is_active'] }],
  });
  if (!enrollment) {
    const error = new Error(message);
    error.status = 403;
    throw error;
  }
  return enrollment;
}

// reject new student enrollments in archived courses with forbidden before creating accounts
export async function requireOpenEnrollment(courseId) {
  const course = await Course.findByPk(courseId, { attributes: ['is_active'] });
  if (!course?.is_active) {
    throw Object.assign(new Error('Course enrollment is closed'), { status: 403 });
  }
}

// require enrollment for writes and reject archived student work with forbidden
async function requireCourseWrite(user, courseId) {
  if (isSystemAdmin(user)) return;
  const enrollment = await requireEnrollmentForCourse(user.id, courseId);
  if (!isCourseStaff(user, enrollment) && !enrollment.Course?.is_active) {
    throw Object.assign(new Error('Course is archived'), { status: 403 });
  }
}

// require course write access or return not found for a missing assignment
export async function requireAssignmentWrite(user, assignmentId) {
  const assignment = await Assignment.findByPk(assignmentId);
  if (!assignment) {
    const error = new Error('assignment_id not found');
    error.status = 404;
    throw error;
  }
  await requireCourseWrite(user, assignment.course_id);
  return assignment;
}

// require course write access or return not found for a missing question
export async function requireQuestionWrite(user, assignmentQuestionId) {
  const assignmentQuestion = await AssignmentQuestion.findByPk(assignmentQuestionId, {
    include: [{ model: Assignment }],
  });
  if (!assignmentQuestion) {
    const error = new Error('assignment_question_id not found');
    error.status = 404;
    throw error;
  }
  await requireCourseWrite(user, assignmentQuestion.Assignment?.course_id);
  return assignmentQuestion;
}

// let owners review drafts and sessions but check the original course before any change
export async function authorizeWorkRecord(req, record, action) {
  if (isSystemAdmin(req.user)) return true;
  if (Number(record.user_id) !== Number(req.user.id)) return false;
  if (action === 'read') return true;
  if (record.assignment_question_id != null) {
    await requireQuestionWrite(req.user, record.assignment_question_id);
  } else {
    await requireAssignmentWrite(req.user, record.assignment_id);
  }
  return true;
}

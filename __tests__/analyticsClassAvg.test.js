import { jest } from '@jest/globals';

const Course = {};
const CourseEnrollment = { findAll: jest.fn() };
const AssignmentGrade = { findAll: jest.fn() };
const AssignmentExtension = { findAll: jest.fn() };
const Accommodation = { findAll: jest.fn() };
const Assignment = {};
const AssignmentQuestion = {};
const AssignmentQuestionOverride = {};
const Submission = {};
const User = {};
const sequelize = {};

jest.unstable_mockModule('../models/index.js', () => ({
  Course,
  CourseEnrollment,
  AssignmentGrade,
  AssignmentExtension,
  Accommodation,
  Assignment,
  AssignmentQuestion,
  AssignmentQuestionOverride,
  Submission,
  User,
  sequelize,
}));

const { computeClassAvgWithDrop, effectiveGradesForGradebook, computeGradebookStudents } = await import(
  '../routes/analytics.js'
);

describe('analytics helpers', () => {
  beforeEach(() => {
    CourseEnrollment.findAll.mockReset();
    AssignmentGrade.findAll.mockReset();
    AssignmentExtension.findAll.mockReset().mockResolvedValue([]);
    Accommodation.findAll.mockReset().mockResolvedValue([]);
  });

  it('includes students with all missing past-due work as zero in class average', async () => {
    // class avg should include students with all missing past due work as zero
    const past = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const rows = [
      { id: 1, is_locked: false, due_date: past, avg_percent: 1, total_points: 100 },
      { id: 2, is_locked: false, due_date: past, avg_percent: 1, total_points: 100 },
      { id: 3, is_locked: false, due_date: past, avg_percent: 1, total_points: 100 },
    ];

    CourseEnrollment.findAll.mockResolvedValueOnce([
      { user_id: 1 },
      { user_id: 2 },
    ]);
    AssignmentGrade.findAll.mockResolvedValueOnce([
      { user_id: 1, assignment_id: 1, final_score: 100, max_score: 100 },
      { user_id: 1, assignment_id: 2, final_score: 100, max_score: 100 },
      { user_id: 1, assignment_id: 3, final_score: 100, max_score: 100 },
    ]);

    const avg = await computeClassAvgWithDrop(1, rows, 2);

    expect(avg).toBeCloseTo(50, 6);
  });

  it('does not synthesize a zero before the effective due date', async () => {
    // extension delays synthetic zero creation until effective due date
    const past = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const assignments = [
      {
        id: 1,
        due_date: past,
        total_points: 100,
        late_window_days: 0,
      },
    ];
    const enrollments = [{ user_id: 1 }];
    const grades = [];

    AssignmentExtension.findAll.mockResolvedValueOnce([
      { assignment_id: 1, user_id: 1, extended_due_date: future },
    ]);
    Accommodation.findAll.mockResolvedValueOnce([]);

    const result = await effectiveGradesForGradebook(
      assignments,
      enrollments,
      grades,
      1
    );

    expect(result.grades).toHaveLength(0);
    expect(result.eligibleGradeKeys.size).toBe(0);
  });

  it('synthesizes a zero after the effective due date', async () => {
    // the extension is the operative deadline, so the zero waits for it rather than the due date
    const longPast = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const past = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const assignments = [
      {
        id: 1,
        due_date: longPast,
        total_points: 100,
        late_window_days: 0,
      },
    ];
    const enrollments = [{ user_id: 1 }];
    const grades = [];

    AssignmentExtension.findAll.mockResolvedValueOnce([
      { assignment_id: 1, user_id: 1, extended_due_date: past },
    ]);
    Accommodation.findAll.mockResolvedValueOnce([]);

    const result = await effectiveGradesForGradebook(
      assignments,
      enrollments,
      grades,
      1
    );

    expect(result.grades).toHaveLength(1);
    expect(result.eligibleGradeKeys).toContain('1-1');
    expect(result.grades[0]).toMatchObject({
      user_id: 1,
      assignment_id: 1,
      final_score: 0,
      max_score: 100,
    });
  });

  it('synthesizes a zero once the due date passes, without waiting for the late window', async () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const assignments = [
      {
        id: 1,
        due_date: twoDaysAgo,
        total_points: 100,
        late_window_days: 5,
      },
    ];

    const result = await effectiveGradesForGradebook(
      assignments,
      [{ user_id: 1 }],
      [],
      1
    );

    expect(result.grades).toHaveLength(1);
    expect(result.eligibleGradeKeys).toContain('1-1');
  });

  it('updates the student and class average when a late submission replaces missing work', async () => {
    const assignments = [{
      id: 1, is_locked: false, total_points: 100,
      due_date: new Date(Date.now() - 3600000), late_window_days: 3,
    }];
    const enrollments = [{ user_id: 1, User: { id: 1, username: 'student' } }];
    CourseEnrollment.findAll.mockResolvedValue(enrollments);

    for (const [grades, expected] of [
      [[], 0],
      [[{ user_id: 1, assignment_id: 1, final_score: 60, max_score: 100 }], 0.6],
    ]) {
      AssignmentGrade.findAll.mockResolvedValue(grades);
      const effective = await effectiveGradesForGradebook(assignments, enrollments, grades, 1);
      const [student] = computeGradebookStudents(assignments, enrollments, effective.grades, 3, {
        eligibleGradeKeys: effective.eligibleGradeKeys,
      });

      expect(student.dropped.average_percent).toBeCloseTo(expected, 6);
      expect(await computeClassAvgWithDrop(1, assignments, 3)).toBeCloseTo(expected * 100, 6);
    }
  });

  it('waits for the adjusted due date even when an early grade exists', async () => {
    const day = 86400000;
    const assignments = [{
      id: 1, is_locked: false, total_points: 100,
      due_date: new Date(Date.now() - 7 * day), late_window_days: 3,
    }];
    const enrollments = [{ user_id: 1, User: { id: 1, username: 'student' } }];
    const grades = [{ user_id: 1, assignment_id: 1, final_score: 80, max_score: 100 }];
    CourseEnrollment.findAll.mockResolvedValue(enrollments);
    AssignmentGrade.findAll.mockResolvedValue(grades);
    AssignmentExtension.findAll.mockResolvedValue([{
      assignment_id: 1, user_id: 1, extended_due_date: new Date(Date.now() - day),
    }]);
    Accommodation.findAll.mockResolvedValue([{ user_id: 1, extra_late_days: 2 }]);

    const effective = await effectiveGradesForGradebook(assignments, enrollments, grades, 1);
    const [student] = computeGradebookStudents(assignments, enrollments, effective.grades, 3, {
      eligibleGradeKeys: effective.eligibleGradeKeys,
    });

    expect(student.assignments[0].final_score).toBe(80);
    expect(student.dropped.average_percent).toBeNull();
    expect(await computeClassAvgWithDrop(1, assignments, 3)).toBeNull();
  });

  it.each([
    [0, 52.5],
    [1, 190 / 3],
    [2, 75],
    [3, 90],
    [4, 52.5],
    [10, 52.5],
  ])('uses the course drop count of %i for student and class averages', async (count, expected) => {
    const assignments = [1, 2, 3, 4].map((id) => ({
      id, is_locked: false, total_points: 100,
      due_date: new Date(Date.now() - 3600000), late_window_days: 3,
    }));
    const enrollments = [{ user_id: 1, User: { id: 1, username: 'student' } }];
    const grades = [20, 40, 90, 60].map((score, index) => ({
      user_id: 1, assignment_id: index + 1, final_score: score, max_score: 100,
    }));
    CourseEnrollment.findAll.mockResolvedValue(enrollments);
    AssignmentGrade.findAll.mockResolvedValue(grades);

    const effective = await effectiveGradesForGradebook(assignments, enrollments, grades, 1);
    const [student] = computeGradebookStudents(assignments, enrollments, effective.grades, count, {
      eligibleGradeKeys: effective.eligibleGradeKeys,
    });

    expect(student.dropped.average_percent).toBeCloseTo(expected / 100, 6);
    expect(await computeClassAvgWithDrop(1, assignments, count)).toBeCloseTo(expected, 6);
  });

  it('ignores assignments with no questions in the class average', async () => {
    const past = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const rows = [
      { id: 1, is_locked: false, due_date: past, late_window_days: 0, total_points: 100 },
      { id: 2, is_locked: false, due_date: past, late_window_days: 0, total_points: 0 },
    ];

    CourseEnrollment.findAll.mockResolvedValueOnce([{ user_id: 1 }]);
    AssignmentGrade.findAll.mockResolvedValueOnce([
      { user_id: 1, assignment_id: 1, final_score: 100, max_score: 100 },
    ]);

    // the questionless assignment must not drag the student to 50
    expect(await computeClassAvgWithDrop(1, rows, 2)).toBeCloseTo(100, 6);
  });

  it.each([
    ['no stored grade', []],
    ['a stored zero grade', [{ user_id: 1, assignment_id: 1, final_score: 0, max_score: 0 }]],
    ['a grade from deleted questions', [{ user_id: 1, assignment_id: 1, final_score: 100, max_score: 100 }]],
  ])('returns null averages for empty work with %s', async (_name, grades) => {
    const assignments = [{
      id: 1, is_locked: false, total_points: 0, question_count: 0,
      due_date: new Date(Date.now() - 86400000),
    }];
    const enrollments = [{ user_id: 1, User: { id: 1, username: 'student' } }];
    CourseEnrollment.findAll.mockResolvedValue(enrollments);
    AssignmentGrade.findAll.mockResolvedValue(grades);

    const effective = await effectiveGradesForGradebook(assignments, enrollments, grades, 1);
    const [student] = computeGradebookStudents(assignments, enrollments, effective.grades, 3, {
      eligibleGradeKeys: effective.eligibleGradeKeys,
    });

    expect(effective.grades).toEqual(grades);
    expect(effective.eligibleGradeKeys.size).toBe(0);
    expect(student.assignments).toHaveLength(1);
    expect(student.dropped.average_percent).toBeNull();
    expect(await computeClassAvgWithDrop(1, assignments, 3)).toBeNull();
  });

  it.each([
    ['preserves an earned zero', [0], 0],
    ['preserves a missing past due zero', [null], 0],
    ['does not trigger dropping with only two scored assignments', [40, 100], 0.7],
    ['keeps all three scores until a fourth qualifies', [20, 40, 90], 0.5],
    ['drops three scores including missing work', [80, 40, 90, null, 60], 0.85],
  ])('%s when an empty assignment is present', async (_name, scores, average) => {
    const past = new Date(Date.now() - 86400000);
    const assignments = [
      ...scores.map((_score, index) => ({
        id: index + 1, is_locked: false, total_points: 100, due_date: past,
      })),
      { id: 99, is_locked: false, total_points: 0, due_date: past },
    ];
    const enrollments = [{ user_id: 1, User: { id: 1, username: 'student' } }];
    const grades = scores.flatMap((score, index) => score == null ? [] : [{
      user_id: 1, assignment_id: index + 1, final_score: score, max_score: 100,
    }]);
    CourseEnrollment.findAll.mockResolvedValue(enrollments);
    AssignmentGrade.findAll.mockResolvedValue(grades);

    const effective = await effectiveGradesForGradebook(assignments, enrollments, grades, 1);
    const [student] = computeGradebookStudents(assignments, enrollments, effective.grades, 3, {
      eligibleGradeKeys: effective.eligibleGradeKeys,
    });

    expect(effective.eligibleGradeKeys).not.toContain('1-99');
    expect(effective.grades.some((grade) => grade.assignment_id === 99)).toBe(false);
    expect(student.assignments).toHaveLength(assignments.length);
    expect(student.dropped.average_percent).toBeCloseTo(average, 6);
    expect(await computeClassAvgWithDrop(1, assignments, 3)).toBeCloseTo(average * 100, 6);
  });

  it('leaves an extended student out of the class average', async () => {
    const past = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const rows = [{ id: 1, is_locked: false, due_date: past, late_window_days: 0, total_points: 100 }];

    CourseEnrollment.findAll.mockResolvedValueOnce([{ user_id: 1 }, { user_id: 2 }]);
    AssignmentGrade.findAll.mockResolvedValueOnce([
      { user_id: 1, assignment_id: 1, final_score: 80, max_score: 100 },
    ]);
    AssignmentExtension.findAll.mockResolvedValueOnce([
      { assignment_id: 1, user_id: 2, extended_due_date: future },
    ]);

    // student 2's extension has not lapsed, so only student 1 counts
    const avg = await computeClassAvgWithDrop(1, rows, 2);

    expect(avg).toBeCloseTo(80, 6);
  });

  it('keeps an extended assignment out of the student rollup', async () => {
    const past = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const assignments = [
      {
        id: 1,
        due_date: past,
        total_points: 100,
        late_window_days: 0,
        is_locked: false,
      },
    ];
    const enrollments = [
      { user_id: 1, User: { id: 1, username: 'student1' }, role: 'student' },
    ];

    AssignmentExtension.findAll.mockResolvedValueOnce([
      { assignment_id: 1, user_id: 1, extended_due_date: future },
    ]);
    Accommodation.findAll.mockResolvedValueOnce([]);

    const effective = await effectiveGradesForGradebook(
      assignments,
      enrollments,
      [],
      1
    );
    const [student] = computeGradebookStudents(
      assignments,
      enrollments,
      effective.grades,
      0,
      { eligibleGradeKeys: effective.eligibleGradeKeys }
    );

    expect(student.dropped.average_percent).toBeNull();
  });

  it('returns no average when no assignments are eligible', async () => {
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const assignments = [
      {
        id: 1,
        due_date: future,
        total_points: 100,
        late_window_days: 0,
      },
    ];
    const enrollments = [
      { user_id: 1, User: { id: 1, username: 'student1' }, role: 'student' },
    ];

    const effectiveGrades = [];
    const [student] = computeGradebookStudents(
      assignments,
      enrollments,
      effectiveGrades,
      0
    );

    expect(student.dropped.average_percent).toBeNull();
  });
});

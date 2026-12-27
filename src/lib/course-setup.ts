import { db } from "@/lib/db";
import {
  checkpoints,
  courses,
  repositories,
  studentGroups,
  students,
} from "@/lib/db/schema";
import type { GradingConfig } from "@/lib/db/schema";
import { and, eq, inArray } from "drizzle-orm";

// Course-scoped setup operations shared by the UI server actions and the MCP
// tools. Every function takes the courseId and only touches rows in that
// course, so callers only have to check course membership.

const EMPTY_GRADING_CONFIG: GradingConfig = {
  categories: [],
  gradeThresholds: [],
  checkpointOverrides: {},
  ungradedCheckpoints: [],
};

export function normalizeGitEmails(emails: string[]): string[] {
  return [
    ...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean)),
  ];
}

function courseGroupIds(courseId: string) {
  return db
    .select({ id: studentGroups.id })
    .from(studentGroups)
    .where(eq(studentGroups.courseId, courseId));
}

export async function addRepository(
  courseId: string,
  groupId: string,
  url: string
) {
  const [group] = await db
    .select({ id: studentGroups.id })
    .from(studentGroups)
    .where(
      and(eq(studentGroups.id, groupId), eq(studentGroups.courseId, courseId))
    );
  if (!group) return null;

  const [repository] = await db
    .insert(repositories)
    .values({ url, groupId })
    .returning();
  return repository;
}

export async function updateRepository(
  courseId: string,
  repositoryId: string,
  url: string
) {
  const [repository] = await db
    .update(repositories)
    .set({ url })
    .where(
      and(
        eq(repositories.id, repositoryId),
        inArray(repositories.groupId, courseGroupIds(courseId))
      )
    )
    .returning();
  return repository ?? null;
}

export async function removeRepository(courseId: string, repositoryId: string) {
  const deleted = await db
    .delete(repositories)
    .where(
      and(
        eq(repositories.id, repositoryId),
        inArray(repositories.groupId, courseGroupIds(courseId))
      )
    )
    .returning({ id: repositories.id });
  return deleted.length > 0;
}

export async function setStudentGitEmails(
  courseId: string,
  studentId: string,
  gitEmails: string[]
) {
  const [student] = await db
    .update(students)
    .set({ gitEmails: normalizeGitEmails(gitEmails) })
    .where(
      and(
        eq(students.id, studentId),
        inArray(students.groupId, courseGroupIds(courseId))
      )
    )
    .returning({ id: students.id, gitEmails: students.gitEmails });
  return student ?? null;
}

export async function setIgnoredGitEmails(
  courseId: string,
  gitEmails: string[]
) {
  const [course] = await db
    .update(courses)
    .set({
      ignoredGitEmails: normalizeGitEmails(gitEmails),
      updatedAt: new Date(),
    })
    .where(eq(courses.id, courseId))
    .returning({ ignoredGitEmails: courses.ignoredGitEmails });
  return course ?? null;
}

export async function getGradingConfig(
  courseId: string
): Promise<GradingConfig> {
  const [course] = await db
    .select({ gradingConfig: courses.gradingConfig })
    .from(courses)
    .where(eq(courses.id, courseId));
  return { ...EMPTY_GRADING_CONFIG, ...course?.gradingConfig };
}

export async function setGradingConfig(
  courseId: string,
  config: GradingConfig
) {
  await db
    .update(courses)
    .set({ gradingConfig: config, updatedAt: new Date() })
    .where(eq(courses.id, courseId));
}

export async function getCourseCheckpointIds(courseId: string) {
  const rows = await db
    .select({ id: checkpoints.id })
    .from(checkpoints)
    .where(eq(checkpoints.courseId, courseId));
  return new Set(rows.map((r) => r.id));
}

/**
 * Checks a grading config for internal consistency and against the course's
 * checkpoints, using the same limits as the course settings UI. Returns an
 * error message or null.
 */
export function validateGradingConfig(
  config: GradingConfig,
  courseCheckpointIds: Set<string>
): string | null {
  const categoryIds = new Set<string>();
  for (const c of config.categories) {
    if (!c.name.trim()) return "Category names must not be empty.";
    if (!(c.maxPoints >= 0))
      return `Category ${c.name} needs maxPoints of 0 or more.`;
    if (categoryIds.has(c.id)) return `Duplicate category id ${c.id}.`;
    categoryIds.add(c.id);
  }

  const grades = new Set<string>();
  for (const t of config.gradeThresholds) {
    if (!t.grade.trim()) return "Grade labels must not be empty.";
    if (!(t.minPercentage >= 0 && t.minPercentage <= 100))
      return `Threshold for ${t.grade} must be between 0 and 100 percent.`;
    if (grades.has(t.grade)) return `Duplicate grade label ${t.grade}.`;
    grades.add(t.grade);
  }

  for (const [checkpointId, overrides] of Object.entries(
    config.checkpointOverrides
  )) {
    if (!courseCheckpointIds.has(checkpointId))
      return `Checkpoint ${checkpointId} is not in this course.`;
    for (const [categoryId, { maxPoints }] of Object.entries(overrides)) {
      const category = config.categories.find((c) => c.id === categoryId);
      if (!category?.perCheckpoint)
        return `Override for ${categoryId} must target a per-checkpoint category.`;
      if (!(maxPoints >= 0))
        return `Override maxPoints for ${category.name} must be 0 or more.`;
    }
  }

  for (const checkpointId of config.ungradedCheckpoints) {
    if (!courseCheckpointIds.has(checkpointId))
      return `Checkpoint ${checkpointId} is not in this course.`;
  }
  return null;
}

/**
 * Drops overrides and exclusions that point at deleted categories or
 * checkpoints. The UI leaves these behind on deletion; they have no effect but
 * would otherwise fail validation on every later update.
 */
export function pruneStaleGradingReferences(
  config: GradingConfig,
  courseCheckpointIds: Set<string>
): GradingConfig {
  const categoryIds = new Set(config.categories.map((c) => c.id));
  const checkpointOverrides: GradingConfig["checkpointOverrides"] = {};
  for (const [checkpointId, overrides] of Object.entries(
    config.checkpointOverrides
  )) {
    if (!courseCheckpointIds.has(checkpointId)) continue;
    const kept = Object.entries(overrides).filter(([id]) =>
      categoryIds.has(id)
    );
    if (kept.length)
      checkpointOverrides[checkpointId] = Object.fromEntries(kept);
  }
  return {
    ...config,
    checkpointOverrides,
    ungradedCheckpoints: config.ungradedCheckpoints.filter((id) =>
      courseCheckpointIds.has(id)
    ),
  };
}

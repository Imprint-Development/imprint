import { db } from "@/lib/db";
import { grades } from "@/lib/db/schema";
import type { GradingConfig } from "@/lib/db/schema";
import { sql } from "drizzle-orm";

export interface GradeUpsert {
  studentId: string;
  categoryId: string;
  checkpointId: string | null;
  points: number;
  notes?: string | null;
}

/** Inserts or updates one grade, matching the partial unique indexes on grades. */
export async function upsertGrade(entry: GradeUpsert, gradedBy: string) {
  const notes = entry.notes === undefined ? {} : { notes: entry.notes };
  await db
    .insert(grades)
    .values({ ...entry, gradedBy })
    .onConflictDoUpdate({
      target: entry.checkpointId
        ? [grades.studentId, grades.categoryId, grades.checkpointId]
        : [grades.studentId, grades.categoryId],
      targetWhere: entry.checkpointId
        ? sql`checkpoint_id IS NOT NULL`
        : sql`checkpoint_id IS NULL`,
      set: { points: entry.points, gradedBy, ...notes },
    });
}

/**
 * Checks grade entries against the course's grading config and membership,
 * mirroring the limits the grading UI enforces. Returns an error message or null.
 */
export function validateGradeEntries(
  config: GradingConfig,
  courseStudentIds: Set<string>,
  courseCheckpointIds: Set<string>,
  entries: GradeUpsert[]
): string | null {
  for (const e of entries) {
    const category = config.categories.find((c) => c.id === e.categoryId);
    if (!category) return `Unknown category ${e.categoryId}.`;
    if (!courseStudentIds.has(e.studentId))
      return `Student ${e.studentId} is not in this course.`;
    if (category.perCheckpoint !== (e.checkpointId !== null))
      return category.perCheckpoint
        ? `Category ${category.name} is graded per checkpoint; checkpointId is required.`
        : `Category ${category.name} is standalone; checkpointId must be null.`;
    if (e.checkpointId && !courseCheckpointIds.has(e.checkpointId))
      return `Checkpoint ${e.checkpointId} is not in this course.`;
    const max = e.checkpointId
      ? (config.checkpointOverrides?.[e.checkpointId]?.[category.id]
          ?.maxPoints ?? category.maxPoints)
      : category.maxPoints;
    if (e.points < 0 || e.points > max)
      return `Points for ${category.name} must be between 0 and ${max}.`;
  }
  return null;
}

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  aiReports,
  checkpointAnalyses,
  checkpoints,
  courseCollaborators,
  courses,
  grades,
  repositories,
  studentGroups,
  students,
} from "@/lib/db/schema";
import type { GradingConfig } from "@/lib/db/schema";
import { and, desc, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ALL_PIPELINE_IDS } from "@/lib/analysis/pipelines/registry";
import { startCheckpointAnalysis } from "@/lib/analysis/trigger";
import { upsertGrade, validateGradeEntries } from "@/lib/grades";
import {
  addRepository,
  getCourseCheckpointIds,
  getGradingConfig,
  pruneStaleGradingReferences,
  removeRepository,
  setGradingConfig,
  setIgnoredGitEmails,
  setStudentGitEmails,
  updateRepository,
  validateGradingConfig,
} from "@/lib/course-setup";

function json(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function toolError(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

async function hasCourseAccess(userId: string, courseId: string) {
  const [membership] = await db
    .select({ id: courseCollaborators.id })
    .from(courseCollaborators)
    .where(
      and(
        eq(courseCollaborators.courseId, courseId),
        eq(courseCollaborators.userId, userId)
      )
    )
    .limit(1);
  return Boolean(membership);
}

async function accessibleCheckpoint(userId: string, checkpointId: string) {
  const [checkpoint] = await db
    .select()
    .from(checkpoints)
    .where(eq(checkpoints.id, checkpointId))
    .limit(1);
  if (!checkpoint || !(await hasCourseAccess(userId, checkpoint.courseId)))
    return null;
  return checkpoint;
}

const NOT_FOUND = "Not found or you do not have access to it.";

// Repository URLs are passed to `git clone` on the server, so only allow
// https remotes (no file://, ext:: or local paths).
const repositoryUrl = z
  .string()
  .trim()
  .url()
  .refine((u) => new URL(u).protocol === "https:", {
    message: "Only https:// repository URLs are supported.",
  });

const gitEmails = z
  .array(
    z
      .string()
      .trim()
      .max(320)
      .regex(/^[^\s@]+@[^\s@]+$/, "Not an email address.")
  )
  .max(100);

const gradingConfigPatch = {
  categories: z
    .array(
      z.object({
        id: z.string().min(1).optional(),
        name: z.string().trim().min(1),
        maxPoints: z.number().min(0),
        perCheckpoint: z.boolean(),
      })
    )
    .optional()
    .describe(
      "Replaces all categories, in display order. Omit id to create a category; keep ids to preserve existing grades."
    ),
  gradeThresholds: z
    .array(
      z.object({
        grade: z.string().trim().min(1),
        minPercentage: z.number().min(0).max(100),
      })
    )
    .optional()
    .describe("Replaces all grade thresholds."),
  checkpointOverrides: z
    .record(
      z.string().uuid(),
      z.record(z.string(), z.object({ maxPoints: z.number().min(0) }))
    )
    .optional()
    .describe(
      "Replaces all overrides: checkpointId -> categoryId -> { maxPoints } for per-checkpoint categories."
    ),
  ungradedCheckpoints: z
    .array(z.string().uuid())
    .optional()
    .describe(
      "Replaces the list of checkpoint IDs excluded from grading and totals."
    ),
};
const readOnly = { readOnlyHint: true, openWorldHint: false };
const write = { readOnlyHint: false, openWorldHint: false };

/** Builds an MCP server whose tools act on behalf of `userId`. */
export function createImprintMcpServer(userId: string) {
  const server = new McpServer({ name: "imprint", version: "0.1.0" });

  server.registerTool(
    "list_courses",
    {
      description: "List the courses you own or collaborate on.",
      annotations: readOnly,
    },
    async () =>
      json(
        await db
          .select({
            id: courses.id,
            name: courses.name,
            semester: courses.semester,
            role: courseCollaborators.role,
          })
          .from(courseCollaborators)
          .innerJoin(courses, eq(courses.id, courseCollaborators.courseId))
          .where(eq(courseCollaborators.userId, userId))
      )
  );

  server.registerTool(
    "get_course",
    {
      description:
        "Get a course with its grading config, checkpoints, and groups (students and repositories).",
      inputSchema: { courseId: z.string().uuid() },
      annotations: readOnly,
    },
    async ({ courseId }) => {
      if (!(await hasCourseAccess(userId, courseId)))
        return toolError(NOT_FOUND);

      const [course] = await db
        .select({
          id: courses.id,
          name: courses.name,
          semester: courses.semester,
          gradingConfig: courses.gradingConfig,
          ignoredGitEmails: courses.ignoredGitEmails,
          ignoredGithubUsernames: courses.ignoredGithubUsernames,
        })
        .from(courses)
        .where(eq(courses.id, courseId));
      const courseCheckpoints = await db
        .select({
          id: checkpoints.id,
          name: checkpoints.name,
          startDate: checkpoints.startDate,
          endDate: checkpoints.endDate,
          gitRef: checkpoints.gitRef,
          status: checkpoints.status,
          enabledPipelines: checkpoints.enabledPipelines,
        })
        .from(checkpoints)
        .where(eq(checkpoints.courseId, courseId));
      const groups = await db
        .select({ id: studentGroups.id, name: studentGroups.name })
        .from(studentGroups)
        .where(eq(studentGroups.courseId, courseId))
        .orderBy(studentGroups.name);
      const groupIds = groups.map((g) => g.id);
      const groupStudents = groupIds.length
        ? await db
            .select()
            .from(students)
            .where(inArray(students.groupId, groupIds))
        : [];
      const groupRepos = groupIds.length
        ? await db
            .select()
            .from(repositories)
            .where(inArray(repositories.groupId, groupIds))
        : [];

      return json({
        ...course,
        checkpoints: courseCheckpoints,
        groups: groups.map((g) => ({
          ...g,
          students: groupStudents.filter((s) => s.groupId === g.id),
          repositories: groupRepos
            .filter((r) => r.groupId === g.id)
            .map((r) => ({ id: r.id, url: r.url })),
        })),
      });
    }
  );

  server.registerTool(
    "get_checkpoint_analysis",
    {
      description:
        "Get the per-student contribution metrics (code, tests, reviews, …) computed for a checkpoint, optionally limited to one group.",
      inputSchema: {
        checkpointId: z.string().uuid(),
        groupId: z.string().uuid().optional(),
      },
      annotations: readOnly,
    },
    async ({ checkpointId, groupId }) => {
      const checkpoint = await accessibleCheckpoint(userId, checkpointId);
      if (!checkpoint) return toolError(NOT_FOUND);

      const rows = await db
        .select({
          studentId: students.id,
          studentName: students.displayName,
          groupId: students.groupId,
          repositoryUrl: repositories.url,
          codeMetrics: checkpointAnalyses.codeMetrics,
          testMetrics: checkpointAnalyses.testMetrics,
          docMetrics: checkpointAnalyses.docMetrics,
          cicdMetrics: checkpointAnalyses.cicdMetrics,
          reviewMetrics: checkpointAnalyses.reviewMetrics,
          boardMetrics: checkpointAnalyses.boardMetrics,
          createdAt: checkpointAnalyses.createdAt,
        })
        .from(checkpointAnalyses)
        .innerJoin(students, eq(students.id, checkpointAnalyses.studentId))
        .innerJoin(
          repositories,
          eq(repositories.id, checkpointAnalyses.repositoryId)
        )
        .where(
          and(
            eq(checkpointAnalyses.checkpointId, checkpointId),
            groupId ? eq(students.groupId, groupId) : undefined
          )
        );

      return json({
        checkpoint: {
          id: checkpoint.id,
          name: checkpoint.name,
          status: checkpoint.status,
        },
        analyses: rows,
      });
    }
  );

  server.registerTool(
    "get_ai_reports",
    {
      description:
        "Get AI-generated reports for a checkpoint, newest first. studentId = null marks a group summary.",
      inputSchema: {
        checkpointId: z.string().uuid(),
        groupId: z.string().uuid().optional(),
      },
      annotations: readOnly,
    },
    async ({ checkpointId, groupId }) => {
      if (!(await accessibleCheckpoint(userId, checkpointId)))
        return toolError(NOT_FOUND);

      return json(
        await db
          .select({
            id: aiReports.id,
            groupId: aiReports.groupId,
            studentId: aiReports.studentId,
            studentName: students.displayName,
            content: aiReports.content,
            model: aiReports.model,
            createdAt: aiReports.createdAt,
          })
          .from(aiReports)
          .leftJoin(students, eq(students.id, aiReports.studentId))
          .where(
            and(
              eq(aiReports.checkpointId, checkpointId),
              groupId ? eq(aiReports.groupId, groupId) : undefined
            )
          )
          .orderBy(desc(aiReports.createdAt))
      );
    }
  );

  server.registerTool(
    "get_grades",
    {
      description:
        "Get all recorded grades for a course. Category IDs refer to the course's gradingConfig; checkpointId = null marks a standalone category.",
      inputSchema: { courseId: z.string().uuid() },
      annotations: readOnly,
    },
    async ({ courseId }) => {
      if (!(await hasCourseAccess(userId, courseId)))
        return toolError(NOT_FOUND);

      return json(
        await db
          .select({
            studentId: grades.studentId,
            studentName: students.displayName,
            groupName: studentGroups.name,
            categoryId: grades.categoryId,
            checkpointId: grades.checkpointId,
            points: grades.points,
            notes: grades.notes,
          })
          .from(grades)
          .innerJoin(students, eq(students.id, grades.studentId))
          .innerJoin(studentGroups, eq(studentGroups.id, students.groupId))
          .where(eq(studentGroups.courseId, courseId))
      );
    }
  );

  server.registerTool(
    "create_checkpoint",
    {
      description:
        "Create a checkpoint (an analysis window) in a course. Dates are ISO 8601; gitRef optionally pins a branch, tag or commit.",
      inputSchema: {
        courseId: z.string().uuid(),
        name: z.string().trim().min(1),
        startDate: z.string().datetime({ offset: true }).optional(),
        endDate: z.string().datetime({ offset: true }).optional(),
        gitRef: z.string().trim().min(1).optional(),
      },
      annotations: { ...write, destructiveHint: false },
    },
    async ({ courseId, name, startDate, endDate, gitRef }) => {
      if (!(await hasCourseAccess(userId, courseId)))
        return toolError(NOT_FOUND);

      const [checkpoint] = await db
        .insert(checkpoints)
        .values({
          courseId,
          name,
          gitRef: gitRef ?? null,
          startDate: startDate ? new Date(startDate) : null,
          endDate: endDate ? new Date(endDate) : null,
          status: "pending",
        })
        .returning();

      revalidatePath(`/courses/${courseId}/checkpoints`);
      return json(checkpoint);
    }
  );

  server.registerTool(
    "trigger_analysis",
    {
      description: `Run (or re-run) the analysis of a checkpoint in the background. Replaces previous logs. Poll get_course or get_checkpoint_analysis for status. Pipelines: ${ALL_PIPELINE_IDS.join(", ")} (default: all).`,
      inputSchema: {
        checkpointId: z.string().uuid(),
        pipelines: z
          .array(z.enum(ALL_PIPELINE_IDS as [string, ...string[]]))
          .optional(),
      },
      annotations: { ...write, destructiveHint: true, idempotentHint: true },
    },
    async ({ checkpointId, pipelines }) => {
      const checkpoint = await accessibleCheckpoint(userId, checkpointId);
      if (!checkpoint) return toolError(NOT_FOUND);
      if (checkpoint.status === "analyzing")
        return toolError("This checkpoint is already being analyzed.");

      await startCheckpointAnalysis(
        checkpointId,
        checkpoint.courseId,
        pipelines?.length ? pipelines : ALL_PIPELINE_IDS
      );

      revalidatePath(
        `/courses/${checkpoint.courseId}/checkpoints/${checkpointId}`
      );
      return json({ checkpointId, status: "analyzing" });
    }
  );

  server.registerTool(
    "save_grades",
    {
      description:
        "Create or update grades for students in a course. categoryId comes from the course's gradingConfig; checkpointId is required for per-checkpoint categories and must be null for standalone ones. All entries are validated before any is saved.",
      inputSchema: {
        courseId: z.string().uuid(),
        grades: z
          .array(
            z.object({
              studentId: z.string().uuid(),
              categoryId: z.string(),
              checkpointId: z.string().uuid().nullable(),
              points: z.number(),
              notes: z.string().nullable().optional(),
            })
          )
          .min(1),
      },
      annotations: { ...write, destructiveHint: true, idempotentHint: true },
    },
    async ({ courseId, grades: entries }) => {
      if (!(await hasCourseAccess(userId, courseId)))
        return toolError(NOT_FOUND);

      const [course] = await db
        .select({ gradingConfig: courses.gradingConfig })
        .from(courses)
        .where(eq(courses.id, courseId));
      const courseStudents = await db
        .select({ id: students.id })
        .from(students)
        .innerJoin(studentGroups, eq(studentGroups.id, students.groupId))
        .where(eq(studentGroups.courseId, courseId));
      const courseCheckpoints = await db
        .select({ id: checkpoints.id })
        .from(checkpoints)
        .where(eq(checkpoints.courseId, courseId));

      const error = validateGradeEntries(
        course.gradingConfig,
        new Set(courseStudents.map((s) => s.id)),
        new Set(courseCheckpoints.map((c) => c.id)),
        entries
      );
      if (error) return toolError(error);

      for (const entry of entries) await upsertGrade(entry, userId);

      revalidatePath(`/courses/${courseId}/grading`);
      return json({ saved: entries.length });
    }
  );

  server.registerTool(
    "add_repository",
    {
      description:
        "Add a Git repository (https URL) to a student group. Analyses clone it.",
      inputSchema: {
        courseId: z.string().uuid(),
        groupId: z.string().uuid(),
        url: repositoryUrl,
      },
      annotations: { ...write, destructiveHint: false },
    },
    async ({ courseId, groupId, url }) => {
      if (!(await hasCourseAccess(userId, courseId)))
        return toolError(NOT_FOUND);
      const repository = await addRepository(courseId, groupId, url);
      if (!repository) return toolError(NOT_FOUND);

      revalidatePath(`/courses/${courseId}`);
      return json(repository);
    }
  );

  server.registerTool(
    "update_repository",
    {
      description: "Change the URL of a group's repository.",
      inputSchema: {
        courseId: z.string().uuid(),
        repositoryId: z.string().uuid(),
        url: repositoryUrl,
      },
      annotations: { ...write, destructiveHint: true, idempotentHint: true },
    },
    async ({ courseId, repositoryId, url }) => {
      if (!(await hasCourseAccess(userId, courseId)))
        return toolError(NOT_FOUND);
      const repository = await updateRepository(courseId, repositoryId, url);
      if (!repository) return toolError(NOT_FOUND);

      revalidatePath(`/courses/${courseId}`);
      return json(repository);
    }
  );

  server.registerTool(
    "remove_repository",
    {
      description:
        "Remove a repository from its group. Also deletes its analysis results.",
      inputSchema: {
        courseId: z.string().uuid(),
        repositoryId: z.string().uuid(),
      },
      annotations: { ...write, destructiveHint: true, idempotentHint: true },
    },
    async ({ courseId, repositoryId }) => {
      if (!(await hasCourseAccess(userId, courseId)))
        return toolError(NOT_FOUND);
      if (!(await removeRepository(courseId, repositoryId)))
        return toolError(NOT_FOUND);

      revalidatePath(`/courses/${courseId}`);
      return json({ removed: repositoryId });
    }
  );

  server.registerTool(
    "set_student_git_emails",
    {
      description:
        "Replace the Git commit emails attributed to a student (current list: get_course). Emails are lowercased and deduplicated.",
      inputSchema: {
        courseId: z.string().uuid(),
        studentId: z.string().uuid(),
        gitEmails,
      },
      annotations: { ...write, destructiveHint: true, idempotentHint: true },
    },
    async ({ courseId, studentId, gitEmails }) => {
      if (!(await hasCourseAccess(userId, courseId)))
        return toolError(NOT_FOUND);
      const student = await setStudentGitEmails(courseId, studentId, gitEmails);
      if (!student) return toolError(NOT_FOUND);

      revalidatePath(`/courses/${courseId}`);
      return json(student);
    }
  );

  server.registerTool(
    "set_ignored_git_emails",
    {
      description:
        "Replace the course's ignored Git emails (e.g. bots, lecturers); commits from them are not attributed to anyone. Current list: get_course.",
      inputSchema: { courseId: z.string().uuid(), gitEmails },
      annotations: { ...write, destructiveHint: true, idempotentHint: true },
    },
    async ({ courseId, gitEmails }) => {
      if (!(await hasCourseAccess(userId, courseId)))
        return toolError(NOT_FOUND);
      const course = await setIgnoredGitEmails(courseId, gitEmails);
      if (!course) return toolError(NOT_FOUND);

      revalidatePath(`/courses/${courseId}`);
      return json(course);
    }
  );

  server.registerTool(
    "update_grading_config",
    {
      description:
        "Update a course's grading setup (current config: get_course). Each provided field replaces that part; omitted fields stay unchanged. Removing a category hides grades already given in it.",
      inputSchema: { courseId: z.string().uuid(), ...gradingConfigPatch },
      annotations: { ...write, destructiveHint: true, idempotentHint: true },
    },
    async ({
      courseId,
      categories,
      gradeThresholds,
      checkpointOverrides,
      ungradedCheckpoints,
    }) => {
      if (!(await hasCourseAccess(userId, courseId)))
        return toolError(NOT_FOUND);

      const checkpointIds = await getCourseCheckpointIds(courseId);
      const current = pruneStaleGradingReferences(
        await getGradingConfig(courseId),
        checkpointIds
      );
      const next: GradingConfig = {
        categories:
          categories?.map((c) => ({ ...c, id: c.id ?? crypto.randomUUID() })) ??
          current.categories,
        gradeThresholds: gradeThresholds
          ? [...gradeThresholds].sort(
              (a, b) => b.minPercentage - a.minPercentage
            )
          : current.gradeThresholds,
        checkpointOverrides: checkpointOverrides ?? current.checkpointOverrides,
        ungradedCheckpoints: ungradedCheckpoints
          ? [...new Set(ungradedCheckpoints)]
          : current.ungradedCheckpoints,
      };

      const error = validateGradingConfig(next, checkpointIds);
      if (error) return toolError(error);

      await setGradingConfig(courseId, next);
      revalidatePath(`/courses/${courseId}`);
      return json(next);
    }
  );

  return server;
}

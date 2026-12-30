import {
  pgTable,
  text,
  timestamp,
  uuid,
  integer,
  jsonb,
  real,
  unique,
  index,
  customType,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const DEFAULT_AI_SYSTEM_PROMPT = `You are an academic assessment assistant helping a lecturer evaluate student contributions to a software engineering group project. You will receive quantitative contribution metrics for one student covering a checkpoint period.

Write a concise, professional Markdown report (2–4 paragraphs) that:
1. Summarises the student's overall contribution level relative to the group
2. Highlights notable patterns (consistent commits, test coverage, active review participation)
3. Flags concerns (very low activity, commit spikes near deadlines only, no review participation)
4. Gives a short qualitative summary suitable for academic feedback

Be objective and evidence-based. Cite specific numbers. Do not speculate beyond what the data shows.`;

export type AiAnalysisConfig = {
  enabled: boolean;
  provider: "openai" | "anthropic";
  model: string;
  systemPrompt: string;
  /** Optional custom base URL — useful for OpenRouter, local Ollama, etc. */
  baseUrl?: string;
};

export type GradingCategory = {
  id: string;
  name: string;
  maxPoints: number;
  perCheckpoint: boolean;
};

export type GradeThreshold = {
  grade: string;
  minPercentage: number;
};

export type GradingConfig = {
  categories: GradingCategory[];
  gradeThresholds: GradeThreshold[];
  // checkpointId -> categoryId -> override max points
  checkpointOverrides: Record<string, Record<string, { maxPoints: number }>>;
  // checkpoint IDs excluded from grading (hidden columns, not counted in total)
  ungradedCheckpoints: string[];
};

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").unique().notNull(),
  name: text("name"),
  role: text("role").default("lecturer"),
  status: text("status").default("active"),
  githubId: text("github_id").unique(),
  image: text("image"),
  emailVerified: timestamp("email_verified", { mode: "date" }),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow(),
});

export const systemSettings = pgTable("system_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id)
      .notNull(),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (table) => [unique().on(table.provider, table.providerAccountId)]
);

export const sessions = pgTable("sessions", {
  sessionToken: text("session_token").primaryKey(),
  userId: uuid("user_id")
    .references(() => users.id)
    .notNull(),
  expires: timestamp("expires", { mode: "date" }).notNull(),
});

export const courses = pgTable("courses", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  semester: text("semester").notNull(),
  ignoredGitEmails: text("ignored_git_emails")
    .array()
    .notNull()
    .default(sql`ARRAY[]::text[]`),
  ignoredGithubUsernames: text("ignored_github_usernames")
    .array()
    .notNull()
    .default(sql`ARRAY[]::text[]`),
  gradingConfig: jsonb("grading_config")
    .$type<GradingConfig>()
    .notNull()
    .default({
      categories: [],
      gradeThresholds: [],
      checkpointOverrides: {},
      ungradedCheckpoints: [],
    }),
  aiAnalysisConfig: jsonb("ai_analysis_config")
    .$type<AiAnalysisConfig>()
    .notNull()
    .default(
      sql`'{"enabled":false,"provider":"openai","model":"gpt-4o","systemPrompt":""}'::jsonb`
    ),
  createdBy: uuid("created_by")
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow(),
  updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow(),
});

export const courseCollaborators = pgTable(
  "course_collaborators",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .references(() => courses.id)
      .notNull(),
    userId: uuid("user_id")
      .references(() => users.id)
      .notNull(),
    role: text("role").default("collaborator").notNull(),
  },
  (table) => [unique().on(table.courseId, table.userId)]
);

export const studentGroups = pgTable("student_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  courseId: uuid("course_id")
    .references(() => courses.id, { onDelete: "cascade" })
    .notNull(),
});

export const students = pgTable("students", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  displayName: text("display_name").notNull(),
  gitEmails: text("git_emails")
    .array()
    .notNull()
    .default(sql`ARRAY[]::text[]`),
  githubUsername: text("github_username"),
  groupId: uuid("group_id")
    .references(() => studentGroups.id, { onDelete: "cascade" })
    .notNull(),
});

export const repositories = pgTable("repositories", {
  id: uuid("id").primaryKey().defaultRandom(),
  url: text("url").notNull(),
  groupId: uuid("group_id")
    .references(() => studentGroups.id, { onDelete: "cascade" })
    .notNull(),
});

export const checkpoints = pgTable("checkpoints", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  courseId: uuid("course_id")
    .references(() => courses.id, { onDelete: "cascade" })
    .notNull(),
  startDate: timestamp("start_date", { mode: "date" }),
  endDate: timestamp("end_date", { mode: "date" }),
  gitRef: text("git_ref"),
  status: text("status").default("pending").notNull(),
  enabledPipelines: text("enabled_pipelines")
    .array()
    .notNull()
    .default(sql`ARRAY['contributions']::text[]`),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow(),
});

export const checkpointAnalyses = pgTable("checkpoint_analyses", {
  id: uuid("id").primaryKey().defaultRandom(),
  checkpointId: uuid("checkpoint_id").references(() => checkpoints.id, {
    onDelete: "cascade",
  }),
  studentId: uuid("student_id").references(() => students.id, {
    onDelete: "cascade",
  }),
  repositoryId: uuid("repository_id").references(() => repositories.id, {
    onDelete: "cascade",
  }),
  codeMetrics: jsonb("code_metrics"),
  testMetrics: jsonb("test_metrics"),
  docMetrics: jsonb("doc_metrics"),
  cicdMetrics: jsonb("cicd_metrics"),
  reviewMetrics: jsonb("review_metrics"),
  boardMetrics: jsonb("board_metrics"),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow(),
});

// Grades are now per-student and per-category (defined in course gradingConfig).
// checkpointId is null for standalone (non-checkpoint-specific) categories.
// Uniqueness is enforced by two partial indexes in the migration:
//   - grades_per_checkpoint_unique ON (student_id, category_id, checkpoint_id) WHERE checkpoint_id IS NOT NULL
//   - grades_standalone_unique ON (student_id, category_id) WHERE checkpoint_id IS NULL
export const grades = pgTable("grades", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentId: uuid("student_id").references(() => students.id, {
    onDelete: "cascade",
  }),
  categoryId: text("category_id").notNull(),
  checkpointId: uuid("checkpoint_id").references(() => checkpoints.id, {
    onDelete: "cascade",
  }),
  points: real("points").notNull(),
  notes: text("notes"),
  gradedBy: uuid("graded_by").references(() => users.id),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow(),
});

export const checkpointLogs = pgTable("checkpoint_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  checkpointId: uuid("checkpoint_id")
    .references(() => checkpoints.id, { onDelete: "cascade" })
    .notNull(),
  groupId: uuid("group_id").references(() => studentGroups.id, {
    onDelete: "cascade",
  }),
  repositoryId: uuid("repository_id").references(() => repositories.id, {
    onDelete: "cascade",
  }),
  pipeline: text("pipeline").notNull(),
  level: text("level").notNull(), // "info" | "warn" | "error"
  message: text("message").notNull(),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
});

export const checkpointRepoMeta = pgTable("checkpoint_repo_meta", {
  id: uuid("id").primaryKey().defaultRandom(),
  checkpointId: uuid("checkpoint_id")
    .references(() => checkpoints.id, { onDelete: "cascade" })
    .notNull(),
  repositoryId: uuid("repository_id")
    .references(() => repositories.id, { onDelete: "cascade" })
    .notNull(),
  unidentifiedAuthors: jsonb("unidentified_authors")
    .$type<string[]>()
    .notNull()
    .default([]),
});

/**
 * AI-generated reports for each student (and one group-level summary) per
 * checkpoint run. Multiple rows per student are kept so history is preserved
 * across re-runs. studentId = null means it is a group-level summary report.
 */
export const aiReports = pgTable("ai_reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  checkpointId: uuid("checkpoint_id")
    .references(() => checkpoints.id, { onDelete: "cascade" })
    .notNull(),
  groupId: uuid("group_id")
    .references(() => studentGroups.id, { onDelete: "cascade" })
    .notNull(),
  studentId: uuid("student_id").references(() => students.id, {
    onDelete: "cascade",
  }),
  content: text("content").notNull(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  systemPrompt: text("system_prompt").notNull(),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
});

/**
 * Personal API tokens used by AI assistants to access the MCP endpoint
 * (/api/mcp). Only the SHA-256 hash of the token is stored.
 */
export const apiTokens = pgTable("api_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull(),
  name: text("name").notNull(),
  tokenHash: text("token_hash").unique().notNull(),
  lastUsedAt: timestamp("last_used_at", { mode: "date" }),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
});

const bytea = customType<{ data: Buffer }>({
  dataType: () => "bytea",
});

/**
 * Files lecturers attach to a student group (e.g. submitted reports). Contents
 * live in Postgres because the self-hosted deployment has no object storage.
 */
export const groupFiles = pgTable(
  "group_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id")
      .references(() => studentGroups.id, { onDelete: "cascade" })
      .notNull(),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    data: bytea("data").notNull(),
    uploadedBy: uuid("uploaded_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("group_files_group_id_idx").on(t.groupId)]
);

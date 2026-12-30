import { describe, expect, it, vi } from "vitest";
import type { GradingConfig } from "@/lib/db/schema";

vi.mock("@/lib/db", () => ({ db: {} }));

const {
  normalizeGitEmails,
  pruneStaleGradingReferences,
  validateGradingConfig,
} = await import("@/lib/course-setup");

const checkpointIds = new Set(["cp1", "cp2"]);
const config = (patch: Partial<GradingConfig> = {}): GradingConfig => ({
  categories: [
    { id: "code", name: "Code", maxPoints: 10, perCheckpoint: true },
    { id: "exam", name: "Exam", maxPoints: 40, perCheckpoint: false },
  ],
  gradeThresholds: [
    { grade: "1", minPercentage: 90 },
    { grade: "5", minPercentage: 0 },
  ],
  checkpointOverrides: { cp1: { code: { maxPoints: 5 } } },
  ungradedCheckpoints: ["cp2"],
  ...patch,
});

describe("validateGradingConfig", () => {
  it("accepts a consistent config", () => {
    expect(validateGradingConfig(config(), checkpointIds)).toBeNull();
  });

  it.each<[string, Partial<GradingConfig>, RegExp]>([
    [
      "duplicate category ids",
      {
        categories: [
          { id: "a", name: "A", maxPoints: 1, perCheckpoint: false },
          { id: "a", name: "B", maxPoints: 1, perCheckpoint: false },
        ],
        checkpointOverrides: {},
      },
      /Duplicate category/,
    ],
    [
      "negative maxPoints",
      {
        categories: [
          { id: "a", name: "A", maxPoints: -1, perCheckpoint: false },
        ],
        checkpointOverrides: {},
      },
      /0 or more/,
    ],
    [
      "duplicate grade labels",
      {
        gradeThresholds: [
          { grade: "1", minPercentage: 90 },
          { grade: "1", minPercentage: 80 },
        ],
      },
      /Duplicate grade/,
    ],
    [
      "threshold above 100",
      { gradeThresholds: [{ grade: "1", minPercentage: 101 }] },
      /between 0 and 100/,
    ],
    [
      "override for a foreign checkpoint",
      { checkpointOverrides: { cp9: { code: { maxPoints: 5 } } } },
      /not in this course/,
    ],
    [
      "override for a standalone category",
      { checkpointOverrides: { cp1: { exam: { maxPoints: 5 } } } },
      /per-checkpoint category/,
    ],
    [
      "excluding a foreign checkpoint",
      { ungradedCheckpoints: ["cp9"] },
      /not in this course/,
    ],
  ])("rejects %s", (_label, patch, message) => {
    expect(validateGradingConfig(config(patch), checkpointIds)).toMatch(
      message
    );
  });
});

describe("pruneStaleGradingReferences", () => {
  it("drops references to deleted categories and checkpoints only", () => {
    const pruned = pruneStaleGradingReferences(
      config({
        checkpointOverrides: {
          cp1: { code: { maxPoints: 5 }, gone: { maxPoints: 1 } },
          cpGone: { code: { maxPoints: 3 } },
          cp2: { gone: { maxPoints: 2 } },
        },
        ungradedCheckpoints: ["cp2", "cpGone"],
      }),
      checkpointIds
    );
    expect(pruned.checkpointOverrides).toEqual({
      cp1: { code: { maxPoints: 5 } },
    });
    expect(pruned.ungradedCheckpoints).toEqual(["cp2"]);
    expect(validateGradingConfig(pruned, checkpointIds)).toBeNull();
  });
});

describe("normalizeGitEmails", () => {
  it("trims, lowercases, drops blanks and deduplicates", () => {
    expect(
      normalizeGitEmails([" Ana@X.org", "ana@x.org", "", "bot@ci "])
    ).toEqual(["ana@x.org", "bot@ci"]);
  });
});

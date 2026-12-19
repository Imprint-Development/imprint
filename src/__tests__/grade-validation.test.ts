import { describe, expect, it, vi } from "vitest";
import type { GradingConfig } from "@/lib/db/schema";

vi.mock("@/lib/db", () => ({ db: {} }));

const { validateGradeEntries } = await import("@/lib/grades");

const config: GradingConfig = {
  categories: [
    { id: "code", name: "Code", maxPoints: 10, perCheckpoint: true },
    { id: "exam", name: "Exam", maxPoints: 40, perCheckpoint: false },
  ],
  gradeThresholds: [],
  checkpointOverrides: { cp1: { code: { maxPoints: 5 } } },
  ungradedCheckpoints: [],
};
const studentIds = new Set(["s1"]);
const checkpointIds = new Set(["cp1", "cp2"]);
const validate = (
  entry: Partial<Parameters<typeof validateGradeEntries>[3][0]>
) =>
  validateGradeEntries(config, studentIds, checkpointIds, [
    {
      studentId: "s1",
      categoryId: "code",
      checkpointId: "cp2",
      points: 8,
      ...entry,
    },
  ]);

describe("validateGradeEntries", () => {
  it("accepts valid per-checkpoint and standalone grades", () => {
    expect(validate({})).toBeNull();
    expect(
      validate({ categoryId: "exam", checkpointId: null, points: 40 })
    ).toBeNull();
  });

  it.each([
    ["unknown category", { categoryId: "nope" }, /Unknown category/],
    ["student outside course", { studentId: "s9" }, /not in this course/],
    [
      "checkpoint outside course",
      { checkpointId: "cp9" },
      /not in this course/,
    ],
    ["missing checkpoint", { checkpointId: null }, /checkpointId is required/],
    ["checkpoint on standalone", { categoryId: "exam" }, /must be null/],
    ["negative points", { points: -1 }, /between 0 and 10/],
    ["above max", { points: 11 }, /between 0 and 10/],
    [
      "above checkpoint override",
      { checkpointId: "cp1", points: 6 },
      /between 0 and 5/,
    ],
  ])("rejects %s", (_label, entry, message) => {
    expect(validate(entry)).toMatch(message);
  });
});

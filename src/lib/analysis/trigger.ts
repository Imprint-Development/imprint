import { db } from "@/lib/db";
import { checkpoints, checkpointLogs } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { analysisQueue } from "@/lib/queue";

/** Resets logs, marks the checkpoint as analyzing and enqueues the worker job. */
export async function startCheckpointAnalysis(
  checkpointId: string,
  courseId: string,
  enabledPipelines: string[]
) {
  await db
    .delete(checkpointLogs)
    .where(eq(checkpointLogs.checkpointId, checkpointId));

  await db
    .update(checkpoints)
    .set({ status: "analyzing", enabledPipelines })
    .where(eq(checkpoints.id, checkpointId));

  // The worker updates the status when done
  await analysisQueue.add("analyze", { checkpointId, courseId });
}

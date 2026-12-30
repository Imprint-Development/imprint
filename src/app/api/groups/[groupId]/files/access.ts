import { db } from "@/lib/db";
import { courseCollaborators, studentGroups } from "@/lib/db/schema";
import { auth } from "@/lib/auth";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

export const isUuid = (id: string) => z.uuid().safeParse(id).success;

/**
 * Resolves the signed-in user's access to a group: the group must exist and
 * the user must collaborate on its course. Returns an error Response
 * otherwise. Missing and inaccessible groups both yield 404 so group IDs from
 * other courses cannot be probed.
 */
export async function authorizeGroup(
  groupId: string
): Promise<{ userId: string; courseId: string } | Response> {
  const session = await auth();
  if (!session?.user?.id)
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isUuid(groupId))
    return Response.json({ error: "Group not found" }, { status: 404 });

  const [group] = await db
    .select({ courseId: studentGroups.courseId })
    .from(studentGroups)
    .innerJoin(
      courseCollaborators,
      and(
        eq(courseCollaborators.courseId, studentGroups.courseId),
        eq(courseCollaborators.userId, session.user.id)
      )
    )
    .where(eq(studentGroups.id, groupId));
  if (!group)
    return Response.json({ error: "Group not found" }, { status: 404 });

  return { userId: session.user.id, courseId: group.courseId };
}

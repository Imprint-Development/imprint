import { db } from "@/lib/db";
import { groupFiles } from "@/lib/db/schema";
import { groupFileHeaders } from "@/lib/group-files";
import { and, eq } from "drizzle-orm";
import { authorizeGroup, isUuid } from "../access";

type Params = { params: Promise<{ groupId: string; fileId: string }> };

const notFound = () =>
  Response.json({ error: "File not found" }, { status: 404 });

/** Serves the file: PDFs inline (browser viewer), everything else as download. */
export async function GET(_request: Request, { params }: Params) {
  const { groupId, fileId } = await params;
  const access = await authorizeGroup(groupId);
  if (access instanceof Response) return access;
  if (!isUuid(fileId)) return notFound();

  const [file] = await db
    .select()
    .from(groupFiles)
    .where(and(eq(groupFiles.id, fileId), eq(groupFiles.groupId, groupId)));
  if (!file) return notFound();

  return new Response(new Uint8Array(file.data), {
    headers: groupFileHeaders(file),
  });
}

export async function DELETE(_request: Request, { params }: Params) {
  const { groupId, fileId } = await params;
  const access = await authorizeGroup(groupId);
  if (access instanceof Response) return access;
  if (!isUuid(fileId)) return notFound();

  const deleted = await db
    .delete(groupFiles)
    .where(and(eq(groupFiles.id, fileId), eq(groupFiles.groupId, groupId)))
    .returning({ id: groupFiles.id });
  if (deleted.length === 0) return notFound();

  return new Response(null, { status: 204 });
}

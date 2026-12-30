import { db } from "@/lib/db";
import { groupFiles } from "@/lib/db/schema";
import {
  MAX_GROUP_FILE_BYTES,
  normalizeContentType,
  validateGroupFile,
} from "@/lib/group-files";
import { authorizeGroup } from "./access";

// Uploads go through a route handler rather than a Server Action because
// Server Actions cap request bodies at 1 MB. /api is outside the proxy matcher,
// so proxyClientMaxBodySize (10 MB) does not truncate the body either.
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

/** Uploads one file (multipart field "file") to the group. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ groupId: string }> }
) {
  const { groupId } = await params;
  const access = await authorizeGroup(groupId);
  if (access instanceof Response) return access;

  // Reject oversized bodies before buffering them.
  const length = Number(request.headers.get("content-length"));
  if (length > MAX_GROUP_FILE_BYTES + MULTIPART_OVERHEAD_BYTES)
    return Response.json({ error: "File too large." }, { status: 413 });

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");
  if (!(file instanceof File))
    return Response.json({ error: "No file uploaded." }, { status: 400 });

  const error = validateGroupFile(file);
  if (error)
    return Response.json(
      { error },
      { status: file.size > MAX_GROUP_FILE_BYTES ? 413 : 400 }
    );

  const [created] = await db
    .insert(groupFiles)
    .values({
      groupId,
      filename: file.name,
      contentType: normalizeContentType(file.type),
      size: file.size,
      data: Buffer.from(await file.arrayBuffer()),
      uploadedBy: access.userId,
    })
    .returning({ id: groupFiles.id });

  return Response.json(created, { status: 201 });
}

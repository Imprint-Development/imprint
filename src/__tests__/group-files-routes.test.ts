// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_GROUP_FILE_BYTES } from "@/lib/group-files";

const authMock = vi.fn();
// Each awaited query pops the next queued result.
const results: unknown[][] = [];
const valuesMock = vi.fn();

vi.mock("@/lib/auth", () => ({ auth: authMock }));
vi.mock("@/lib/db", () => {
  const chain = () => {
    const c: Record<string, unknown> = {};
    for (const m of ["from", "innerJoin", "where", "returning"]) c[m] = () => c;
    c.values = (v: unknown) => {
      valuesMock(v);
      return c;
    };
    c.then = (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
      Promise.resolve(results.shift() ?? []).then(resolve, reject);
    return c;
  };
  return { db: { select: chain, insert: chain, delete: chain } };
});

const { POST } = await import("@/app/api/groups/[groupId]/files/route");
const { GET, DELETE } =
  await import("@/app/api/groups/[groupId]/files/[fileId]/route");

const GROUP = "11111111-1111-4111-8111-111111111111";
const FILE = "22222222-2222-4222-8222-222222222222";
const fileParams = (groupId = GROUP, fileId = FILE) => ({
  params: Promise.resolve({ groupId, fileId }),
});
const groupParams = (groupId = GROUP) => ({
  params: Promise.resolve({ groupId }),
});

function uploadRequest(file?: File, headers?: Record<string, string>) {
  const body = new FormData();
  if (file) body.append("file", file);
  return new Request("http://test/api", { method: "POST", body, headers });
}

beforeEach(() => {
  results.length = 0;
  valuesMock.mockReset();
  authMock.mockResolvedValue({ user: { id: "user-1" } });
});

describe("group file access", () => {
  it("rejects unauthenticated requests", async () => {
    authMock.mockResolvedValue(null);
    expect((await GET(new Request("http://t"), fileParams())).status).toBe(401);
    expect((await POST(uploadRequest(), groupParams())).status).toBe(401);
  });

  it("returns 404 when the user does not collaborate on the group's course", async () => {
    results.push([]); // membership join finds nothing
    const res = await GET(new Request("http://t"), fileParams());
    expect(res.status).toBe(404);
    expect(results).toHaveLength(0);
  });

  it("returns 404 for malformed ids without querying", async () => {
    results.push([{ courseId: "c1" }]);
    expect(
      (await GET(new Request("http://t"), fileParams("nope"))).status
    ).toBe(404);
    expect(
      (await DELETE(new Request("http://t"), fileParams(GROUP, "nope"))).status
    ).toBe(404);
  });

  it("returns 404 for a file that belongs to another group", async () => {
    results.push([{ courseId: "c1" }], []);
    expect((await GET(new Request("http://t"), fileParams())).status).toBe(404);
  });
});

describe("GET file", () => {
  it("serves PDF bytes inline with nosniff", async () => {
    results.push(
      [{ courseId: "c1" }],
      [
        {
          filename: "r.pdf",
          contentType: "application/pdf",
          size: 3,
          data: Buffer.from("PDF"),
        },
      ]
    );
    const res = await GET(new Request("http://t"), fileParams());
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toMatch(/^inline/);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await res.text()).toBe("PDF");
  });

  it("serves HTML uploads as attachments", async () => {
    results.push(
      [{ courseId: "c1" }],
      [
        {
          filename: "x.html",
          contentType: "text/html",
          size: 6,
          data: Buffer.from("<html>"),
        },
      ]
    );
    const res = await GET(new Request("http://t"), fileParams());
    expect(res.headers.get("Content-Disposition")).toMatch(/^attachment/);
  });
});

describe("POST upload", () => {
  it("stores the file with the uploader and a normalized type", async () => {
    results.push([{ courseId: "c1" }], [{ id: FILE }]);
    const file = new File(["%PDF-1.4"], "report.pdf", {
      type: "Application/PDF",
    });
    const res = await POST(uploadRequest(file), groupParams());
    expect(res.status).toBe(201);
    expect(valuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        groupId: GROUP,
        filename: "report.pdf",
        contentType: "application/pdf",
        size: 8,
        uploadedBy: "user-1",
      })
    );
  });

  it("rejects bodies over the limit before parsing", async () => {
    results.push([{ courseId: "c1" }]);
    const res = await POST(
      uploadRequest(new File(["x"], "a.txt"), {
        "content-length": String(MAX_GROUP_FILE_BYTES * 2),
      }),
      groupParams()
    );
    expect(res.status).toBe(413);
    expect(valuesMock).not.toHaveBeenCalled();
  });

  it("rejects requests without a file and empty files", async () => {
    results.push([{ courseId: "c1" }], [{ courseId: "c1" }]);
    expect((await POST(uploadRequest(), groupParams())).status).toBe(400);
    expect(
      (await POST(uploadRequest(new File([], "e.pdf")), groupParams())).status
    ).toBe(400);
    expect(valuesMock).not.toHaveBeenCalled();
  });
});

describe("DELETE file", () => {
  it("deletes a file in the group", async () => {
    results.push([{ courseId: "c1" }], [{ id: FILE }]);
    expect((await DELETE(new Request("http://t"), fileParams())).status).toBe(
      204
    );
  });

  it("returns 404 when nothing was deleted", async () => {
    results.push([{ courseId: "c1" }], []);
    expect((await DELETE(new Request("http://t"), fileParams())).status).toBe(
      404
    );
  });
});

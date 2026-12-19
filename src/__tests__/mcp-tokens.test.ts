import { beforeEach, describe, expect, it, vi } from "vitest";

const limitMock = vi.fn();
const updateMock = vi.fn();

vi.mock("@/lib/db", () => {
  const chain = {
    from: () => chain,
    innerJoin: () => chain,
    where: () => chain,
    limit: limitMock,
  };
  return {
    db: {
      select: () => chain,
      update: () => {
        updateMock();
        return { set: () => ({ where: vi.fn() }) };
      },
    },
  };
});

const { authenticateApiToken, generateApiToken, hashApiToken } =
  await import("@/lib/mcp/tokens");

describe("authenticateApiToken", () => {
  beforeEach(() => {
    limitMock.mockReset();
    updateMock.mockReset();
  });

  it("rejects missing or malformed headers without hitting the DB", async () => {
    for (const header of [
      null,
      "imp_abc",
      "Bearer ",
      "Bearer abc",
      "Basic imp_x",
    ]) {
      expect(await authenticateApiToken(header)).toBeNull();
    }
    expect(limitMock).not.toHaveBeenCalled();
  });

  it("resolves an active user's token and records usage", async () => {
    limitMock.mockResolvedValue([{ id: "t1", userId: "u1", status: "active" }]);
    expect(await authenticateApiToken("Bearer imp_abc")).toBe("u1");
    expect(updateMock).toHaveBeenCalled();
  });

  it.each(["locked", "banned"])("rejects %s users", async (status) => {
    limitMock.mockResolvedValue([{ id: "t1", userId: "u1", status }]);
    expect(await authenticateApiToken("Bearer imp_abc")).toBeNull();
  });

  it("rejects unknown tokens", async () => {
    limitMock.mockResolvedValue([]);
    expect(await authenticateApiToken("Bearer imp_abc")).toBeNull();
  });

  it("generates unique prefixed tokens and stores only a hash", () => {
    const a = generateApiToken();
    expect(a).toMatch(/^imp_[\w-]{43}$/);
    expect(a).not.toBe(generateApiToken());
    expect(hashApiToken(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});

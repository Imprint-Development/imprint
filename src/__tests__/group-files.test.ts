import { describe, expect, it } from "vitest";
import {
  MAX_GROUP_FILE_BYTES,
  groupFileHeaders,
  normalizeContentType,
  validateGroupFile,
} from "@/lib/group-files";

describe("validateGroupFile", () => {
  it("accepts files up to the limit", () => {
    expect(
      validateGroupFile({ name: "a.pdf", size: MAX_GROUP_FILE_BYTES })
    ).toBeNull();
  });

  it("rejects files over the limit, empty files and blank names", () => {
    expect(
      validateGroupFile({ name: "a.pdf", size: MAX_GROUP_FILE_BYTES + 1 })
    ).toMatch(/exceeds the 20\.0 MB limit/);
    expect(validateGroupFile({ name: "a.pdf", size: 0 })).toMatch(/empty/);
    expect(validateGroupFile({ name: "  ", size: 10 })).toMatch(/name/);
  });
});

describe("normalizeContentType", () => {
  it("keeps valid types, lowercased and without parameters", () => {
    expect(normalizeContentType("Application/PDF")).toBe("application/pdf");
    expect(normalizeContentType("text/html; charset=utf-8")).toBe("text/html");
  });

  it("falls back to octet-stream for missing or malformed types", () => {
    for (const t of ["", "pdf", "text/html\r\nX-Evil: 1", "a/b/c"]) {
      expect(normalizeContentType(t)).toBe("application/octet-stream");
    }
  });
});

describe("groupFileHeaders", () => {
  const headers = (filename: string, contentType: string) =>
    groupFileHeaders({ filename, contentType, size: 42 });

  it("renders PDFs inline", () => {
    const h = headers("report.pdf", "application/pdf");
    expect(h.get("Content-Type")).toBe("application/pdf");
    expect(h.get("Content-Disposition")).toMatch(/^inline;/);
    expect(h.get("Content-Length")).toBe("42");
    expect(h.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("forces HTML, SVG and other types to download", () => {
    for (const type of ["text/html", "image/svg+xml", "image/png"]) {
      const h = headers("x", type);
      expect(h.get("Content-Disposition")).toMatch(/^attachment;/);
      expect(h.get("X-Content-Type-Options")).toBe("nosniff");
    }
  });

  it("escapes quotes and non-ASCII characters in the filename", () => {
    const h = headers('Bericht "final" für\'s Team.pdf', "application/pdf");
    expect(h.get("Content-Disposition")).toBe(
      "inline; filename=\"Bericht _final_ f_r's Team.pdf\"; filename*=UTF-8''Bericht%20%22final%22%20f%C3%BCr%27s%20Team.pdf"
    );
  });
});

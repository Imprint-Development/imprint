// Pure helpers for group file uploads, shared by the API routes and the Files
// tab. Keep this module free of server-only imports so the client can use it.

export const MAX_GROUP_FILE_BYTES = 20 * 1024 * 1024;

const MIME_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;

/** Returns an error message, or null when the file may be stored. */
export function validateGroupFile(file: {
  name: string;
  size: number;
}): string | null {
  if (!file.name.trim()) return "File name must not be empty.";
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > MAX_GROUP_FILE_BYTES)
    return `${file.name} exceeds the ${formatFileSize(MAX_GROUP_FILE_BYTES)} limit.`;
  return null;
}

/** Browser-reported MIME types are untrusted; fall back for anything odd. */
export function normalizeContentType(type: string): string {
  const t = type.split(";")[0].trim().toLowerCase();
  return MIME_TYPE.test(t) ? t : "application/octet-stream";
}

/**
 * Response headers for serving a stored file. Only PDFs render inline; every
 * other type (including HTML and SVG) is forced to download.
 */
export function groupFileHeaders(file: {
  filename: string;
  contentType: string;
  size: number;
}): Headers {
  const inline = file.contentType === "application/pdf";
  const asciiName = file.filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  // RFC 5987 ext-value: encodeURIComponent leaves ' ( ) * unescaped
  const utf8Name = encodeURIComponent(file.filename).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return new Headers({
    "Content-Type": inline ? "application/pdf" : file.contentType,
    "Content-Length": String(file.size),
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${asciiName}"; filename*=UTF-8''${utf8Name}`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  });
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

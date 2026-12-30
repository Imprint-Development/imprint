"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Alert from "@mui/material/Alert";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import IconButton from "@mui/material/IconButton";
import MuiLink from "@mui/material/Link";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DeleteRounded from "@mui/icons-material/DeleteRounded";
import DownloadRounded from "@mui/icons-material/DownloadRounded";
import UploadFileRounded from "@mui/icons-material/UploadFileRounded";
import OpenInNewRounded from "@mui/icons-material/OpenInNewRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import {
  MAX_GROUP_FILE_BYTES,
  formatFileSize,
  validateGroupFile,
} from "@/lib/group-files";

export interface GroupFileRow {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  uploaderName: string | null;
  uploadedAt: string;
}

interface Props {
  groupId: string;
  files: GroupFileRow[];
}

export default function FilesTab({ groupId, files }: Props) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [preview, setPreview] = useState<GroupFileRow | null>(null);
  const fileUrl = (id: string) => `/api/groups/${groupId}/files/${id}`;

  async function upload(selected: File[]) {
    setBusy(true);
    const failed: string[] = [];
    // One request per file keeps each body under the server-side cap.
    for (const file of selected) {
      const invalid = validateGroupFile(file);
      if (invalid) {
        failed.push(invalid);
        continue;
      }
      const body = new FormData();
      body.append("file", file);
      const res = await fetch(`/api/groups/${groupId}/files`, {
        method: "POST",
        body,
      }).catch(() => null);
      if (!res?.ok) {
        const data = await res?.json().catch(() => ({}));
        failed.push(
          `${file.name}: ${(data as { error?: string })?.error ?? "Upload failed."}`
        );
      }
    }
    setErrors(failed);
    setBusy(false);
    router.refresh();
  }

  async function remove(file: GroupFileRow) {
    setBusy(true);
    const res = await fetch(fileUrl(file.id), { method: "DELETE" }).catch(
      () => null
    );
    setErrors(res?.ok ? [] : [`Could not delete ${file.filename}.`]);
    setBusy(false);
    router.refresh();
  }

  return (
    <Box>
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", mb: 2 }}
      >
        <Typography variant="h6">Files</Typography>
        <Button
          size="small"
          variant="contained"
          startIcon={<UploadFileRounded />}
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {busy ? "Working…" : "Upload files"}
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          data-testid="group-file-input"
          onChange={(e) => {
            const selected = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (selected.length) upload(selected);
          }}
        />
      </Stack>

      {errors.length > 0 && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErrors([])}>
          {errors.map((e) => (
            <div key={e}>{e}</div>
          ))}
        </Alert>
      )}

      {files.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          No files yet. Uploads are limited to{" "}
          {formatFileSize(MAX_GROUP_FILE_BYTES)} per file
        </Typography>
      ) : (
        <TableContainer
          sx={{
            border: "1px solid",
            borderColor: "divider",
            borderRadius: 1,
            overflow: "hidden",
          }}
        >
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell>Size</TableCell>
                <TableCell>Uploaded by</TableCell>
                <TableCell>Uploaded</TableCell>
                <TableCell sx={{ width: 100 }} />
              </TableRow>
            </TableHead>
            <TableBody>
              {files.map((file) => (
                <TableRow key={file.id}>
                  <TableCell>
                    {file.contentType === "application/pdf" ? (
                      <MuiLink
                        component="button"
                        variant="body2"
                        underline="hover"
                        onClick={() => setPreview(file)}
                      >
                        {file.filename}
                      </MuiLink>
                    ) : (
                      <MuiLink
                        href={fileUrl(file.id)}
                        variant="body2"
                        underline="hover"
                      >
                        {file.filename}
                      </MuiLink>
                    )}
                  </TableCell>
                  <TableCell>{formatFileSize(file.size)}</TableCell>
                  <TableCell>{file.uploaderName ?? "—"}</TableCell>
                  <TableCell>{file.uploadedAt}</TableCell>
                  <TableCell align="right">
                    <IconButton
                      size="small"
                      href={fileUrl(file.id)}
                      download={file.filename}
                      aria-label={`Download ${file.filename}`}
                    >
                      <DownloadRounded fontSize="small" />
                    </IconButton>
                    <IconButton
                      size="small"
                      color="error"
                      disabled={busy}
                      onClick={() => remove(file)}
                      aria-label={`Delete ${file.filename}`}
                    >
                      <DeleteRounded fontSize="small" />
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Dialog
        open={preview !== null}
        onClose={() => setPreview(null)}
        fullWidth
        maxWidth="lg"
      >
        {preview && (
          <>
            <DialogTitle
              sx={{ display: "flex", alignItems: "center", gap: 1, pr: 1 }}
            >
              <Box
                component="span"
                sx={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}
              >
                {preview.filename}
              </Box>
              <Button
                size="small"
                href={fileUrl(preview.id)}
                target="_blank"
                rel="noopener noreferrer"
                endIcon={<OpenInNewRounded />}
              >
                Open in new tab
              </Button>
              <IconButton
                aria-label="Close preview"
                onClick={() => setPreview(null)}
              >
                <CloseRounded />
              </IconButton>
            </DialogTitle>
            <DialogContent dividers sx={{ p: 0, height: "80vh" }}>
              <Box
                component="iframe"
                src={fileUrl(preview.id)}
                title={`Preview of ${preview.filename}`}
                sx={{ border: 0, width: "100%", height: "100%" }}
              />
            </DialogContent>
          </>
        )}
      </Dialog>
    </Box>
  );
}

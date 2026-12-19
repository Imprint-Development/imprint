"use client";

import { useActionState } from "react";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import Alert from "@mui/material/Alert";
import Typography from "@mui/material/Typography";
import { createApiToken } from "@/lib/actions/apiTokens";

export default function CreateApiTokenForm({ mcpUrl }: { mcpUrl: string }) {
  const [state, formAction, isPending] = useActionState(createApiToken, {
    token: null,
  });

  return (
    <form action={formAction} aria-label="Create API token">
      <Stack direction="row" spacing={1}>
        <TextField
          name="name"
          label="Token name"
          placeholder="e.g. Claude Desktop"
          size="small"
          sx={{ flex: 1, maxWidth: 400 }}
        />
        <Button
          type="submit"
          size="small"
          variant="contained"
          disabled={isPending}
        >
          Create token
        </Button>
      </Stack>
      {state.token && (
        <Alert severity="success" sx={{ mt: 2 }}>
          <Typography variant="body2" sx={{ mb: 1 }}>
            Copy this token now — it will not be shown again. To connect Claude
            Code, run:
          </Typography>
          <Typography
            component="pre"
            variant="body2"
            sx={{ fontFamily: "monospace", whiteSpace: "pre-wrap", m: 0 }}
          >
            {`claude mcp add --transport http imprint ${mcpUrl} \\\n  --header "Authorization: Bearer ${state.token}"`}
          </Typography>
        </Alert>
      )}
    </form>
  );
}

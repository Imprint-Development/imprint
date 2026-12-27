import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { apiTokens } from "@/lib/db/schema";
import { revokeApiToken } from "@/lib/actions/apiTokens";
import { desc, eq } from "drizzle-orm";
import ConfirmDeleteButton from "@/components/ConfirmDeleteButton";
import CreateApiTokenForm from "./CreateApiTokenForm";
import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";

export default async function AccountPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const tokens = await db
    .select({
      id: apiTokens.id,
      name: apiTokens.name,
      createdAt: apiTokens.createdAt,
      lastUsedAt: apiTokens.lastUsedAt,
    })
    .from(apiTokens)
    .where(eq(apiTokens.userId, session.user.id))
    .orderBy(desc(apiTokens.createdAt));

  const h = await headers();
  const proto = h.get("x-forwarded-proto") ?? "http";
  const mcpUrl = `${proto}://${h.get("host")}/api/mcp`;

  return (
    <Box sx={{ p: { xs: 2, md: 3 }, maxWidth: 900 }}>
      <Typography variant="h5" sx={{ mb: 1 }}>
        AI access (MCP)
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        AI assistants such as Claude can read your courses, groups, checkpoint
        metrics, AI reports and grades, create checkpoints, start analyses and
        save grades, and configure repositories, Git identities and grading
        through the MCP endpoint <code>{mcpUrl}</code>. Access is limited to
        courses you collaborate on, and changes are recorded as yours.
      </Typography>

      <Card variant="outlined" sx={{ mb: 3 }}>
        <CardContent>
          <CreateApiTokenForm mcpUrl={mcpUrl} />
        </CardContent>
      </Card>

      {tokens.length > 0 && (
        <Table size="small" aria-label="API tokens">
          <TableHead>
            <TableRow>
              <TableCell>Name</TableCell>
              <TableCell>Created</TableCell>
              <TableCell>Last used</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {tokens.map((t) => (
              <TableRow key={t.id}>
                <TableCell>{t.name}</TableCell>
                <TableCell>{t.createdAt.toLocaleString()}</TableCell>
                <TableCell>
                  {t.lastUsedAt?.toLocaleString() ?? "Never"}
                </TableCell>
                <TableCell align="right">
                  <ConfirmDeleteButton
                    title="Revoke token?"
                    description={`Assistants using "${t.name}" will lose access immediately.`}
                    buttonLabel="Revoke"
                    action={revokeApiToken.bind(null, t.id)}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Box>
  );
}

"use server";

import { db } from "@/lib/db";
import { apiTokens } from "@/lib/db/schema";
import { auth } from "@/lib/auth";
import { generateApiToken, hashApiToken } from "@/lib/mcp/tokens";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

export async function createApiToken(
  _prevState: { token: string | null },
  formData: FormData
): Promise<{ token: string | null }> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Unauthorized");

  const name = (formData.get("name") as string).trim() || "AI assistant";
  const token = generateApiToken();
  await db.insert(apiTokens).values({
    userId: session.user.id,
    name,
    tokenHash: hashApiToken(token),
  });

  revalidatePath("/account");
  return { token };
}

export async function revokeApiToken(tokenId: string) {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Unauthorized");

  await db
    .delete(apiTokens)
    .where(
      and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, session.user.id))
    );

  revalidatePath("/account");
}

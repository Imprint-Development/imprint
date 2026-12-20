import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authenticateApiToken } from "@/lib/mcp/tokens";
import { createImprintMcpServer } from "@/lib/mcp/server";

async function handler(request: Request): Promise<Response> {
  const userId = await authenticateApiToken(
    request.headers.get("authorization")
  );
  if (!userId) {
    return new Response("Unauthorized: create an API token on /account", {
      status: 401,
      headers: { "WWW-Authenticate": 'Bearer realm="imprint"' },
    });
  }

  // Stateless: a fresh server per request, so no session state between calls.
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await createImprintMcpServer(userId).connect(transport);
  return transport.handleRequest(request);
}

export { handler as GET, handler as POST, handler as DELETE };

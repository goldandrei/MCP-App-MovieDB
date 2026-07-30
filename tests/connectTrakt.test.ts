import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "skybridge/server";
import { connectTraktTool, handleConnectTrakt } from "../src/tools/connectTrakt.js";

// Regression test for the arity bug (Finding 1): the MCP SDK calls a tool
// handler with a single `extra` argument when the tool has no `inputSchema`,
// and with `(args, extra)` when it does. `handleConnectTrakt` is written as
// `(_input, extra) => ...` expecting the two-argument form, so this only
// exercises the real bug if the tool is registered on a real McpServer and
// invoked through a real `tools/call` round-trip — a pure unit test calling
// `handleConnectTrakt` directly would never catch this, since it lets the
// caller pick whatever arity it likes.
test("connect-trakt is invocable through a real MCP server round-trip and returns the not-configured message", async () => {
  // No Trakt/Clerk/Upstash env vars set in this test environment, so the
  // tool's own early-return does the work of proving the call actually
  // reached the handler and executed past argument destructuring.
  const server = new McpServer(
    { name: "test-server", version: "0.0.0" },
    { capabilities: {} },
  ).registerTool(connectTraktTool, handleConnectTrakt);

  const client = new Client({ name: "test-client", version: "0.0.0" });

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);

  try {
    const result = await client.callTool({ name: "connect-trakt", arguments: {} });

    assert.equal(result.isError, true);
    const content = result.content as Array<{ type: string; text?: string }>;
    assert.equal(content.length, 1);
    assert.match(content[0]?.text ?? "", /isn't configured/i);
  } finally {
    await client.close();
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "skybridge/server";
import { connectTraktTool, handleConnectTrakt } from "../src/tools/connectTrakt.js";

const CONFIG_ENV_VARS = [
  "CLERK_DOMAIN",
  "TRAKT_CLIENT_ID",
  "TRAKT_CLIENT_SECRET",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
] as const;

// Regression test for the arity bug (Finding 1): the MCP SDK calls a tool
// handler with a single `extra` argument when the tool has no `inputSchema`,
// and with `(args, extra)` when it does. `handleConnectTrakt` is written as
// `(_input, extra) => ...` expecting the two-argument form, so this only
// exercises the real bug if the tool is registered on a real McpServer and
// invoked through a real `tools/call` round-trip — a pure unit test calling
// `handleConnectTrakt` directly would never catch this, since it lets the
// caller pick whatever arity it likes.
//
// All 5 config env vars are set here (to arbitrary non-empty values — nothing
// in this code path actually calls out to Trakt/Clerk/Upstash) so that
// `isTraktIntegrationConfigured()` passes and execution reaches past the
// "not configured" early-return down to the `extra.authInfo` access — the
// line the arity bug actually broke. Leaving the env vars unset would make
// the handler return at the early-return instead, before the buggy line ever
// runs, giving zero regression coverage for the bug this test exists to catch.
test("connect-trakt is invocable through a real MCP server round-trip and reaches the authInfo check", async () => {
  const previousValues = new Map(CONFIG_ENV_VARS.map((name) => [name, process.env[name]]));
  for (const name of CONFIG_ENV_VARS) process.env[name] = "test-value";

  try {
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
      // InMemoryTransport's Client doesn't attach a real authInfo, so
      // extra.authInfo is undefined here — the handler should fall through
      // to "could not determine your signed-in account" rather than throwing
      // (which is what the pre-fix `extra.authInfo?.clientId` access did when
      // `extra` itself was the wrong argument entirely).
      const result = await client.callTool({ name: "connect-trakt", arguments: {} });

      assert.equal(result.isError, true);
      const content = result.content as Array<{ type: string; text?: string }>;
      assert.equal(content.length, 1);
      assert.match(content[0]?.text ?? "", /Could not determine your signed-in account/i);
    } finally {
      await client.close();
    }
  } finally {
    for (const name of CONFIG_ENV_VARS) {
      const previous = previousValues.get(name);
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    }
  }
});

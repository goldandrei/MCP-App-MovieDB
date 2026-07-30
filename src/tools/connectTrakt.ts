import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { AuthInfo } from "skybridge/server";
import { requestTraktDeviceCode, pollTraktDeviceToken } from "../trakt/client.js";
import {
  getValidTraktAccessToken, getPendingDeviceCode, storePendingDeviceCode, storeTraktTokens, clearPendingDeviceCode,
} from "../storage/traktTokens.js";

export const connectTraktTool = {
  name: "connect-trakt",
  description: "Link your Trakt.tv account so future features can know what you've already watched. Call this tool; the first time, you'll get a short code and a link to trakt.tv/activate — go there, enter the code, then call this tool again to finish connecting. If you're already connected, it just confirms that. Requires signing in.",
  inputSchema: {},
  annotations: { title: "Connect Trakt account", readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  _meta: { "openai/toolInvocation/invoking": "Checking Trakt connection…", "openai/toolInvocation/invoked": "Trakt status ready." },
} as const;

function isTraktIntegrationConfigured(): boolean {
  return Boolean(
    process.env.CLERK_DOMAIN
    && process.env.TRAKT_CLIENT_ID
    && process.env.TRAKT_CLIENT_SECRET
    && process.env.UPSTASH_REDIS_REST_URL
    && process.env.UPSTASH_REDIS_REST_TOKEN,
  );
}

export async function handleConnectTrakt(_input: Record<string, unknown>, extra: { authInfo?: AuthInfo }) {
  if (!isTraktIntegrationConfigured()) {
    return { content: [{ type: "text" as const, text: "Trakt integration isn't configured on this server. Please contact the server operator." }], isError: true } satisfies CallToolResult;
  }
  const subject = extra.authInfo?.extra?.subject;
  const clerkUserId = typeof subject === "string" && subject ? subject : undefined;
  if (!clerkUserId) {
    return { content: [{ type: "text" as const, text: "Could not determine your signed-in account. Please try signing in again." }], isError: true } satisfies CallToolResult;
  }

  try {
    const existingToken = await getValidTraktAccessToken(clerkUserId);
    if (existingToken) {
      return { content: [{ type: "text" as const, text: "You're already connected to Trakt." }], isError: false } satisfies CallToolResult;
    }

    const pendingDeviceCode = await getPendingDeviceCode(clerkUserId);
    if (!pendingDeviceCode) {
      const deviceCode = await requestTraktDeviceCode();
      await storePendingDeviceCode(clerkUserId, deviceCode.deviceCode, deviceCode.expiresIn);
      return {
        content: [{
          type: "text" as const,
          text: `Go to ${deviceCode.verificationUrl} and enter this code: ${deviceCode.userCode}. Then ask me to check again to finish connecting.`,
        }],
        isError: false,
      } satisfies CallToolResult;
    }

    const result = await pollTraktDeviceToken(pendingDeviceCode);
    if (result.status === "connected") {
      await storeTraktTokens(clerkUserId, result.tokens);
      await clearPendingDeviceCode(clerkUserId);
      return { content: [{ type: "text" as const, text: "Connected! Your Trakt account is now linked." }], isError: false } satisfies CallToolResult;
    }
    if (result.status === "pending") {
      return { content: [{ type: "text" as const, text: "Still waiting — have you gone to trakt.tv/activate and entered the code yet?" }], isError: false } satisfies CallToolResult;
    }
    await clearPendingDeviceCode(clerkUserId);
    return {
      content: [{ type: "text" as const, text: "That code expired or was denied. Call this tool again to get a fresh one." }],
      isError: false,
    } satisfies CallToolResult;
  } catch (error) {
    // Matches every other tool's single-try-block shape in this codebase.
    // Whatever failed here — Redis unreachable, Trakt's device-code endpoint
    // down, a malformed stored value — the safe response is the same neutral
    // "try again" message. Critically, this must never say "here's how to
    // connect" (the not-connected-yet message): an already-connected user
    // must not be told to reconnect just because a dependency hiccuped.
    console.error("connect-trakt failed", error);
    return { content: [{ type: "text" as const, text: "Trakt connection service is temporarily unavailable. Please try again shortly." }], isError: true } satisfies CallToolResult;
  }
}

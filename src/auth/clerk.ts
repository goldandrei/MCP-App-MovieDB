import { clerkProvider } from "skybridge/server";
import type { OAuthConfig } from "skybridge/server";

/** Returns undefined when CLERK_DOMAIN is unset, so server.ts can omit `oauth` entirely rather than crash on boot. */
export async function buildClerkOAuthConfig(): Promise<OAuthConfig | undefined> {
  const domain = process.env.CLERK_DOMAIN;
  if (!domain) return undefined;
  return clerkProvider({ domain });
}

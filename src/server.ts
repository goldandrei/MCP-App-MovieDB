import { McpServer } from "skybridge/server";

try { process.loadEnvFile(); } catch { /* Production environments inject variables directly. */ }

const server = new McpServer(
  { name: "imdb-mcp-app", version: "0.1.0" },
  { capabilities: {} },
);

export default await server.run();
export type AppType = typeof server;

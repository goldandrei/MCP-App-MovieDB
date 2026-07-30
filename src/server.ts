import { McpServer } from "skybridge/server";
import { searchMoviesTool, handleSearchMovies } from "./tools/searchMovies.js";
import { getMovieDetailsTool, handleGetMovieDetails } from "./tools/getMovieDetails.js";
import { similarMoviesTool, handleSimilarMovies } from "./tools/similarMovies.js";
import { browseMoviesTool, handleBrowseMovies } from "./tools/browseMovies.js";
import { whereToWatchTool, handleWhereToWatch } from "./tools/whereToWatch.js";
import { movieCollectionTool, handleMovieCollection } from "./tools/movieCollection.js";
import { shortlistMoviesTool, handleShortlistMovies } from "./tools/shortlistMovies.js";
import { connectTraktTool, handleConnectTrakt } from "./tools/connectTrakt.js";
import { buildClerkOAuthConfig } from "./auth/clerk.js";

try { process.loadEnvFile(); } catch { /* Production environments inject variables directly. */ }

// Performs OAuth discovery over the network at boot. A Clerk outage at
// startup fails the whole server (all 7 existing tools included) — that's
// intentional: silently swallowing the failure and dropping `oauth` would
// un-gate connect-trakt instead of just failing loudly at startup.
const oauth = await buildClerkOAuthConfig();

const server = new McpServer(
  { name: "imdb-mcp-app", version: "0.1.0" },
  { capabilities: {} },
  oauth ? { oauth } : {},
).registerTool(searchMoviesTool, handleSearchMovies)
  .registerTool(getMovieDetailsTool, handleGetMovieDetails)
  .registerTool(similarMoviesTool, handleSimilarMovies)
  .registerTool(browseMoviesTool, handleBrowseMovies)
  .registerTool(whereToWatchTool, handleWhereToWatch)
  .registerTool(movieCollectionTool, handleMovieCollection)
  .registerTool(shortlistMoviesTool, handleShortlistMovies)
  .registerTool(connectTraktTool, handleConnectTrakt);

export default await server.run();
export type AppType = typeof server;

import { McpServer } from "skybridge/server";
import { searchMoviesTool, handleSearchMovies } from "./tools/searchMovies.js";
import { getMovieDetailsTool, handleGetMovieDetails } from "./tools/getMovieDetails.js";
import { similarMoviesTool, handleSimilarMovies } from "./tools/similarMovies.js";
import { browseMoviesTool, handleBrowseMovies } from "./tools/browseMovies.js";
import { whereToWatchTool, handleWhereToWatch } from "./tools/whereToWatch.js";

try { process.loadEnvFile(); } catch { /* Production environments inject variables directly. */ }

const server = new McpServer(
  { name: "imdb-mcp-app", version: "0.1.0" },
  { capabilities: {} },
).registerTool(searchMoviesTool, handleSearchMovies)
  .registerTool(getMovieDetailsTool, handleGetMovieDetails)
  .registerTool(similarMoviesTool, handleSimilarMovies)
  .registerTool(browseMoviesTool, handleBrowseMovies)
  .registerTool(whereToWatchTool, handleWhereToWatch);

export default await server.run();
export type AppType = typeof server;

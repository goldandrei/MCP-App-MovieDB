# IMDb MCP App

An MCP server that answers natural-language movie questions ("top 10 popular horror movies", "highest rated movie", "10 movies with Nicolas Cage") using live TMDb data, with React views rendered inline in chat.

## Setup

1. Get a free TMDb API Read Access Token: https://www.themoviedb.org/settings/api
2. Copy `.env.example` to `.env` and set `TMDB_API_KEY` to that token.
3. `npm install`

## Development

- `npm run dev` — starts a local MCP server with hot reload, plus a devtools URL for invoking tools and previewing views.
- `npm run dev:tunnel` — same as `dev`, plus a public tunnel URL (`{tunnel-url}/mcp`) you can add as a custom connector in Claude or ChatGPT to test before deploying.
- `npm test` — runs the unit test suite (pure logic only; network-calling code is smoke-tested manually, see below).

## Deploy

- `npm run build` — builds the production bundle (also what `alpic deploy` runs from the Dockerfile).
- `npm run deploy` — deploys via Alpic. Requires `TMDB_API_KEY` to be set as an environment variable/secret in the deploy target.

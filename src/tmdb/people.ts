import { tmdbGet } from "./client.js";
import { selectBestMatch } from "./mappers.js";

type TmdbPerson = { id: number; name: string; popularity: number };

export async function resolvePersonId(name: string): Promise<number | undefined> {
  const { results } = await tmdbGet<{ results: TmdbPerson[] }>("/search/person", { query: name });
  return selectBestMatch(results)?.id;
}

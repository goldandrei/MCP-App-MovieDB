const GENRES: Array<{ id: number; name: string; aliases?: string[] }> = [
  { id: 28, name: "Action" },
  { id: 12, name: "Adventure" },
  { id: 16, name: "Animation" },
  { id: 35, name: "Comedy" },
  { id: 80, name: "Crime" },
  { id: 99, name: "Documentary" },
  { id: 18, name: "Drama" },
  { id: 10751, name: "Family" },
  { id: 14, name: "Fantasy" },
  { id: 36, name: "History" },
  { id: 27, name: "Horror" },
  { id: 10402, name: "Music" },
  { id: 9648, name: "Mystery" },
  { id: 10749, name: "Romance" },
  { id: 878, name: "Science Fiction", aliases: ["sci-fi"] },
  { id: 10770, name: "TV Movie" },
  { id: 53, name: "Thriller" },
  { id: 10752, name: "War" },
  { id: 37, name: "Western" },
];

const NAME_TO_ID = new Map<string, number>();
const ID_TO_NAME = new Map<number, string>();
for (const genre of GENRES) {
  ID_TO_NAME.set(genre.id, genre.name);
  NAME_TO_ID.set(genre.name.toLocaleLowerCase(), genre.id);
  for (const alias of genre.aliases ?? []) NAME_TO_ID.set(alias.toLocaleLowerCase(), genre.id);
}

export function resolveGenreId(name: string): number | undefined {
  return NAME_TO_ID.get(name.trim().toLocaleLowerCase());
}

export function listGenreNames(): string[] {
  return GENRES.map((genre) => genre.name);
}

export function genreNamesFromIds(ids: number[]): string[] {
  return ids.map((id) => ID_TO_NAME.get(id)).filter((name): name is string => Boolean(name));
}

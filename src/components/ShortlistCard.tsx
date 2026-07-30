import { useState } from "react";
import { useCallTool } from "../helpers.js";
import { toMovieSummaryFromDetail } from "../tmdb/mappers.js";
import type { MovieSummary } from "../data/movie.js";

export default function ShortlistCard({ initialMovies }: { initialMovies: MovieSummary[] }) {
  const [movies, setMovies] = useState<MovieSummary[]>(initialMovies);
  const [query, setQuery] = useState("");
  const [addError, setAddError] = useState<string | undefined>();
  const { callTool, isPending } = useCallTool("get-movie-details");

  const removeMovie = (id: number) => setMovies((prev) => prev.filter((movie) => movie.id !== id));

  const handleAdd = (event: React.FormEvent) => {
    event.preventDefault();
    const title = query.trim();
    if (!title) return;
    setAddError(undefined);
    callTool(
      { title },
      {
        onSuccess: (result) => {
          if (result.isError || !result.structuredContent?.movie) {
            setAddError(`No movie found matching "${title}".`);
            return;
          }
          const summary = toMovieSummaryFromDetail(result.structuredContent.movie);
          setMovies((prev) => (prev.some((movie) => movie.id === summary.id) ? prev : [...prev, summary]));
          setQuery("");
        },
        onError: () => setAddError(`No movie found matching "${title}".`),
      },
    );
  };

  return (
    <main className="shortlist">
      <form className="shortlist-add" onSubmit={handleAdd}>
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Add a movie by title…"
          disabled={isPending}
        />
        <button type="submit" disabled={isPending || query.trim().length === 0}>
          {isPending ? "Searching…" : "Add"}
        </button>
      </form>
      {addError && <p className="shortlist-add-error">{addError}</p>}
      {movies.length === 0 ? (
        <p className="movie-status">Your shortlist is empty — search to add a movie.</p>
      ) : (
        <ul className="shortlist-rows">
          {movies.map((movie) => (
            <li className="movie-row shortlist-row" key={movie.id}>
              {movie.posterUrl ? (
                <img className="poster" src={movie.posterUrl} alt={`${movie.title} poster`} />
              ) : (
                <div className="poster poster-placeholder" aria-hidden="true" />
              )}
              <div className="details">
                <h3>{movie.title}{movie.year ? ` (${movie.year})` : ""}</h3>
                <p className="meta">
                  {movie.rating !== undefined && <span>⭐ {movie.rating}</span>}
                  {movie.genres.length > 0 && <span>{movie.genres.join(", ")}</span>}
                </p>
                {movie.overview && <p className="overview">{movie.overview}</p>}
              </div>
              <button type="button" className="remove-button" onClick={() => removeMovie(movie.id)} aria-label={`Remove ${movie.title}`}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

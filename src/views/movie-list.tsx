import { useState } from "react";
import "../index.css";
import { useOpenExternal } from "skybridge/web";
import { useToolInfo, useCallTool } from "../helpers.js";
import MovieDetailCard from "../components/MovieDetailCard.js";

export default function MovieList() {
  const toolInfo = useToolInfo<"search-movies" | "similar-movies">();
  const { callTool, isPending, data } = useCallTool("get-movie-details");
  const openExternal = useOpenExternal();
  const [selected, setSelected] = useState<{ id: number; title: string } | null>(null);
  const [awaitingImdb, setAwaitingImdb] = useState(false);

  if (selected) {
    const backToResults = () => setSelected(null);
    if (isPending || !data) return <Status>Loading {selected.title}…</Status>;
    if (data.isError) {
      const message = data.content.find((item): item is { type: "text"; text: string } => item.type === "text")?.text
        ?? "Something went wrong loading that movie.";
      return (
        <main className="movie-status-with-back">
          <button type="button" className="back-button" onClick={backToResults}>← Back to results</button>
          <p>{message}</p>
        </main>
      );
    }
    return <MovieDetailCard movie={data.structuredContent.movie} onBack={backToResults} />;
  }

  if (!toolInfo.isSuccess) return <Status>Searching TMDb…</Status>;
  if (!toolInfo.output) return <Status>Something went wrong searching TMDb.</Status>;
  const movies = toolInfo.output.movies;
  if (movies.length === 0) return <Status>No movies matched those filters.</Status>;

  // With a single result there's no real "list" to drill back into, so skip the
  // detail card entirely and go straight to IMDb once we know its real imdb_id.
  const openDetail = (movie: { id: number; title: string }) => {
    if (movies.length === 1) {
      setAwaitingImdb(true);
      callTool(
        { movie_id: movie.id },
        {
          onSettled: () => setAwaitingImdb(false),
          onSuccess: (result) => {
            const url = result.structuredContent.movie?.imdbUrl;
            if (url) openExternal(url);
            else setSelected(movie); // no imdb_id available — fall back to the detail card
          },
          onError: () => setSelected(movie), // fall back to the normal error display
        },
      );
      return;
    }
    setSelected(movie);
    callTool({ movie_id: movie.id });
  };

  return (
    <main className="movie-list">
      {movies.map((movie, index) => (
        <button type="button" className="movie-row" key={movie.id} onClick={() => openDetail(movie)} disabled={awaitingImdb}>
          <span className="rank">{index + 1}</span>
          {movie.posterUrl ? (
            <img className="poster" src={movie.posterUrl} alt={`${movie.title} poster`} />
          ) : (
            <div className="poster poster-placeholder" aria-hidden="true" />
          )}
          <div className="details">
            <h3>{movie.title}{movie.year ? ` (${movie.year})` : ""}</h3>
            <p className="meta">
              {awaitingImdb ? (
                <span>Opening IMDb…</span>
              ) : (
                <>
                  {movie.rating !== undefined && <span>⭐ {movie.rating}</span>}
                  {movie.genres.length > 0 && <span>{movie.genres.join(", ")}</span>}
                </>
              )}
            </p>
            {movie.overview && <p className="overview">{movie.overview}</p>}
          </div>
        </button>
      ))}
    </main>
  );
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

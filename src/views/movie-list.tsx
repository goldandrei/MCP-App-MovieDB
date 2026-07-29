import "../index.css";
import { useToolInfo } from "../helpers.js";

export default function MovieList() {
  const toolInfo = useToolInfo<"search-movies">();
  if (!toolInfo.isSuccess) return <Status>Searching TMDb…</Status>;
  if (!toolInfo.output) return <Status>Something went wrong searching TMDb.</Status>;
  const movies = toolInfo.output.movies;
  if (movies.length === 0) return <Status>No movies matched those filters.</Status>;
  return (
    <main className="movie-list">
      {movies.map((movie, index) => (
        <article className="movie-row" key={movie.id}>
          <span className="rank">{index + 1}</span>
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
        </article>
      ))}
    </main>
  );
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

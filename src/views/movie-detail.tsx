import "../index.css";
import { useToolInfo } from "../helpers.js";

export default function MovieDetail() {
  const toolInfo = useToolInfo<"get-movie-details">();
  if (!toolInfo.isSuccess) return <Status>Looking up movie details…</Status>;
  if (!toolInfo.output) return <Status>Something went wrong looking up that movie.</Status>;
  const movie = toolInfo.output.movie;
  return (
    <main className="movie-detail">
      {movie.posterUrl ? (
        <img className="poster" src={movie.posterUrl} alt={`${movie.title} poster`} />
      ) : (
        <div className="poster poster-placeholder" aria-hidden="true" />
      )}
      <div className="details">
        <h2>{movie.title}{movie.year ? ` (${movie.year})` : ""}</h2>
        <p className="meta">
          {movie.rating !== undefined && <span>⭐ {movie.rating}</span>}
          {movie.runtimeMinutes !== undefined && <span>{movie.runtimeMinutes} min</span>}
          {movie.genres.length > 0 && <span>{movie.genres.join(", ")}</span>}
        </p>
        {movie.director && <p className="director">Director: {movie.director}</p>}
        {movie.cast.length > 0 && <p className="cast">Cast: {movie.cast.join(", ")}</p>}
        {movie.overview && <p className="overview">{movie.overview}</p>}
      </div>
    </main>
  );
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

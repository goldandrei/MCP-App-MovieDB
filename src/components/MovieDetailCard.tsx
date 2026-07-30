import { useOpenExternal } from "skybridge/web";
import type { MovieDetail } from "../data/movie.js";

export default function MovieDetailCard({ movie, onBack }: { movie: MovieDetail; onBack?: () => void }) {
  const openExternal = useOpenExternal();
  const poster = movie.posterUrl ? (
    <img className="poster" src={movie.posterUrl} alt={`${movie.title} poster`} />
  ) : (
    <div className="poster poster-placeholder" aria-hidden="true" />
  );

  return (
    <div className="movie-detail-card">
      {onBack && (
        <button type="button" className="back-button" onClick={onBack}>
          ← Back to results
        </button>
      )}
      <main className="movie-detail">
        {movie.imdbUrl ? (
          <button
            type="button"
            className="poster-link"
            onClick={() => openExternal(movie.imdbUrl!)}
            aria-label={`View ${movie.title} on IMDb`}
          >
            {poster}
          </button>
        ) : (
          poster
        )}
        <div className="details">
          <h2>
            {movie.imdbUrl ? (
              <button type="button" className="title-link" onClick={() => openExternal(movie.imdbUrl!)}>
                {movie.title}
              </button>
            ) : (
              movie.title
            )}
            {movie.year ? ` (${movie.year})` : ""}
          </h2>
          <p className="meta">
            {movie.rating !== undefined && <span>TMDb ⭐ {movie.rating}</span>}
            {movie.imdbRating !== undefined && <span>IMDb ⭐ {movie.imdbRating}</span>}
            {movie.metascore !== undefined && <span>Metacritic {movie.metascore}</span>}
            {movie.tomatometerScore !== undefined && <span>RT 🍅 {movie.tomatometerScore}</span>}
            {movie.audienceScore !== undefined && <span>Audience 🍿 {movie.audienceScore}</span>}
            {movie.runtimeMinutes !== undefined && <span>{movie.runtimeMinutes} min</span>}
            {movie.genres.length > 0 && <span>{movie.genres.join(", ")}</span>}
          </p>
          {movie.director && <p className="director">Director: {movie.director}</p>}
          {movie.cast.length > 0 && <p className="cast">Cast: {movie.cast.join(", ")}</p>}
          {movie.overview && <p className="overview">{movie.overview}</p>}
        </div>
      </main>
    </div>
  );
}

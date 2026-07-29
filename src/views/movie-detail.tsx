import "../index.css";
import { useToolInfo } from "../helpers.js";
import MovieDetailCard from "../components/MovieDetailCard.js";

export default function MovieDetail() {
  const toolInfo = useToolInfo<"get-movie-details">();
  if (!toolInfo.isSuccess) return <Status>Looking up movie details…</Status>;
  if (!toolInfo.output) return <Status>Something went wrong looking up that movie.</Status>;
  return <MovieDetailCard movie={toolInfo.output.movie} />;
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

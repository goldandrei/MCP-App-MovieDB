import "../index.css";
import { useToolInfo } from "../helpers.js";
import { useAutoResize } from "../hooks/useAutoResize.js";
import MovieDetailCard from "../components/MovieDetailCard.js";

export default function MovieDetail() {
  const toolInfo = useToolInfo<"get-movie-details">();
  const rootRef = useAutoResize<HTMLDivElement>();
  const content = !toolInfo.isSuccess
    ? <Status>Looking up movie details…</Status>
    : !toolInfo.output
      ? <Status>Something went wrong looking up that movie.</Status>
      : <MovieDetailCard movie={toolInfo.output.movie} />;
  return <div ref={rootRef}>{content}</div>;
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

import "../index.css";
import { useToolInfo } from "../helpers.js";
import { useAutoResize } from "../hooks/useAutoResize.js";
import MovieRankedList from "../components/MovieRankedList.js";

export default function MovieList() {
  const toolInfo = useToolInfo<"search-movies">();
  const rootRef = useAutoResize<HTMLDivElement>();
  const content = !toolInfo.isSuccess
    ? <Status>Searching TMDb…</Status>
    : !toolInfo.output
      ? <Status>Something went wrong searching TMDb.</Status>
      : <MovieRankedList movies={toolInfo.output.movies} emptyMessage="No movies matched those filters." />;
  return <div ref={rootRef}>{content}</div>;
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

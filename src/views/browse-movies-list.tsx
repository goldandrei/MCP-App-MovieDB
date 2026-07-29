import "../index.css";
import { useToolInfo } from "../helpers.js";
import { useAutoResize } from "../hooks/useAutoResize.js";
import MovieRankedList from "../components/MovieRankedList.js";

export default function BrowseMoviesList() {
  const toolInfo = useToolInfo<"browse-movies">();
  const rootRef = useAutoResize<HTMLDivElement>();
  const content = !toolInfo.isSuccess
    ? <Status>Browsing TMDb…</Status>
    : !toolInfo.output
      ? <Status>Something went wrong browsing TMDb.</Status>
      : <MovieRankedList movies={toolInfo.output.movies} emptyMessage="No movies found for that feed." />;
  return <div ref={rootRef}>{content}</div>;
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

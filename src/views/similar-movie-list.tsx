import "../index.css";
import { useToolInfo } from "../helpers.js";
import { useAutoResize } from "../hooks/useAutoResize.js";
import MovieRankedList from "../components/MovieRankedList.js";

export default function SimilarMovieList() {
  const toolInfo = useToolInfo<"similar-movies">();
  const rootRef = useAutoResize<HTMLDivElement>();
  const content = !toolInfo.isSuccess
    ? <Status>Finding similar movies…</Status>
    : !toolInfo.output
      ? <Status>Something went wrong finding similar movies.</Status>
      : <MovieRankedList movies={toolInfo.output.movies} emptyMessage="No similar movies found." />;
  return <div ref={rootRef}>{content}</div>;
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

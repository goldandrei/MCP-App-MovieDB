import "../index.css";
import { useToolInfo } from "../helpers.js";
import { useAutoResize } from "../hooks/useAutoResize.js";
import MovieRankedList from "../components/MovieRankedList.js";

export default function ShortlistList() {
  const toolInfo = useToolInfo<"shortlist-movies">();
  const rootRef = useAutoResize<HTMLDivElement>();
  const content = !toolInfo.isSuccess
    ? <Status>Building your shortlist…</Status>
    : !toolInfo.output
      ? <Status>Something went wrong building the shortlist.</Status>
      : <MovieRankedList movies={toolInfo.output.movies} emptyMessage="Could not find any of the requested movies." />;
  return <div ref={rootRef}>{content}</div>;
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

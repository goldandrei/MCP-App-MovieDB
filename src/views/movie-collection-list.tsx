import "../index.css";
import { useToolInfo } from "../helpers.js";
import { useAutoResize } from "../hooks/useAutoResize.js";
import MovieRankedList from "../components/MovieRankedList.js";

export default function MovieCollectionList() {
  const toolInfo = useToolInfo<"movie-collection">();
  const rootRef = useAutoResize<HTMLDivElement>();
  const content = !toolInfo.isSuccess
    ? <Status>Looking up the collection…</Status>
    : !toolInfo.output
      ? <Status>Something went wrong looking up that collection.</Status>
      : <MovieRankedList movies={toolInfo.output.movies} emptyMessage="No movies found in that collection." />;
  return <div ref={rootRef}>{content}</div>;
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

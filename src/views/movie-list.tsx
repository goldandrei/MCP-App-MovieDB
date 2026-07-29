import "../index.css";
import { useToolInfo } from "../helpers.js";
import MovieRankedList from "../components/MovieRankedList.js";

export default function MovieList() {
  const toolInfo = useToolInfo<"search-movies">();
  if (!toolInfo.isSuccess) return <Status>Searching TMDb…</Status>;
  if (!toolInfo.output) return <Status>Something went wrong searching TMDb.</Status>;
  return <MovieRankedList movies={toolInfo.output.movies} emptyMessage="No movies matched those filters." />;
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

import "../index.css";
import { useToolInfo } from "../helpers.js";
import MovieRankedList from "../components/MovieRankedList.js";

export default function BrowseMoviesList() {
  const toolInfo = useToolInfo<"browse-movies">();
  if (!toolInfo.isSuccess) return <Status>Browsing TMDb…</Status>;
  if (!toolInfo.output) return <Status>Something went wrong browsing TMDb.</Status>;
  return <MovieRankedList movies={toolInfo.output.movies} emptyMessage="No movies found for that feed." />;
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

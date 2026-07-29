import "../index.css";
import { useToolInfo } from "../helpers.js";
import MovieRankedList from "../components/MovieRankedList.js";

export default function SimilarMovieList() {
  const toolInfo = useToolInfo<"similar-movies">();
  if (!toolInfo.isSuccess) return <Status>Finding similar movies…</Status>;
  if (!toolInfo.output) return <Status>Something went wrong finding similar movies.</Status>;
  return <MovieRankedList movies={toolInfo.output.movies} emptyMessage="No similar movies found." />;
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

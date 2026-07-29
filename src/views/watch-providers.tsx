import "../index.css";
import { useOpenExternal } from "skybridge/web";
import { useToolInfo } from "../helpers.js";
import type { WatchProvider } from "../data/movie.js";

export default function WatchProviders() {
  const toolInfo = useToolInfo<"where-to-watch">();
  const openExternal = useOpenExternal();
  if (!toolInfo.isSuccess) return <Status>Checking streaming availability…</Status>;
  if (!toolInfo.output) return <Status>Something went wrong checking streaming availability.</Status>;
  const { watchInfo } = toolInfo.output;
  const hasAnyOption = watchInfo.flatrate.length + watchInfo.rent.length + watchInfo.buy.length + watchInfo.free.length > 0;

  return (
    <main className="watch-providers">
      <h2>{watchInfo.movieTitle || "Where to watch"} <span className="region-tag">{watchInfo.region}</span></h2>
      {!hasAnyOption && <p className="overview">No streaming, rental, or purchase options found for this region.</p>}
      <ProviderSection title="Stream" providers={watchInfo.flatrate} />
      <ProviderSection title="Free" providers={watchInfo.free} />
      <ProviderSection title="Rent" providers={watchInfo.rent} />
      <ProviderSection title="Buy" providers={watchInfo.buy} />
      {watchInfo.link && (
        <button type="button" className="title-link watch-providers-more-link" onClick={() => openExternal(watchInfo.link!)}>
          More options on TMDb ↗
        </button>
      )}
    </main>
  );
}

function ProviderSection({ title, providers }: { title: string; providers: WatchProvider[] }) {
  if (providers.length === 0) return null;
  return (
    <section className="provider-section">
      <h3 className="subsection-title">{title}</h3>
      <div className="provider-grid">
        {providers.map((provider) => (
          <span className="provider-chip" key={provider.name}>
            {provider.logoUrl && <img src={provider.logoUrl} alt="" className="provider-logo" />}
            {provider.name}
          </span>
        ))}
      </div>
    </section>
  );
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

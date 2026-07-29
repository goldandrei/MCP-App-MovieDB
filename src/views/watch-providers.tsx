import "../index.css";
import { useOpenExternal } from "skybridge/web";
import { useToolInfo } from "../helpers.js";
import { useAutoResize } from "../hooks/useAutoResize.js";
import type { WatchProvider } from "../data/movie.js";

export default function WatchProviders() {
  const toolInfo = useToolInfo<"where-to-watch">();
  const openExternal = useOpenExternal();
  const rootRef = useAutoResize<HTMLDivElement>();

  let content: React.ReactNode;
  if (!toolInfo.isSuccess) {
    content = <Status>Checking streaming availability…</Status>;
  } else if (!toolInfo.output) {
    content = <Status>Something went wrong checking streaming availability.</Status>;
  } else {
    const { watchInfo } = toolInfo.output;
    const hasAnyOption = watchInfo.flatrate.length + watchInfo.rent.length + watchInfo.buy.length + watchInfo.free.length > 0;
    content = (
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

  return <div ref={rootRef}>{content}</div>;
}

function ProviderSection({ title, providers }: { title: string; providers: WatchProvider[] }) {
  const openExternal = useOpenExternal();
  if (providers.length === 0) return null;
  return (
    <section className="provider-section">
      <h3 className="subsection-title">{title}</h3>
      <div className="provider-grid">
        {providers.map((provider) => {
          const content = (
            <>
              {provider.logoUrl && <img src={provider.logoUrl} alt="" className="provider-logo" />}
              {provider.name}
            </>
          );
          return provider.searchUrl ? (
            <button type="button" className="provider-chip provider-chip-link" key={provider.name} onClick={() => openExternal(provider.searchUrl!)}>
              {content}
            </button>
          ) : (
            <span className="provider-chip" key={provider.name}>{content}</span>
          );
        })}
      </div>
    </section>
  );
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}

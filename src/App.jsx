import { useEffect, useState } from "react";
import QuickFacts from "./components/QuickFacts";
import Explorer from "./components/Explorer";
import { searchObservations } from "./lib/frameSeries";
import { parseQuery, toSearch } from "./lib/skyQuery";

const PROJECT = {
  name: "I.R.I.S",
  headline: "Watch the sky change between visits.",
  lede: "Enter a patch of sky and flip through SPHEREx images of it, taken on different dates, to spot anything that moves.",
};

// Repeated class strings live here so a style change happens in one place.
const WRAP = "mx-auto max-w-[68rem] px-6";
const BAND = "border-t border-rule py-9";
const H2 = "mb-6 font-serif text-3xl font-medium";

function ThemeToggle() {
  const [dark, setDark] = useState(
    () => document.documentElement.dataset.theme === "dark",
  );
  const label = dark ? "Switch to light mode" : "Switch to dark mode";

  function toggle() {
    const theme = dark ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    setDark(!dark);
    try {
      localStorage.setItem("iris-theme", theme);
    } catch {
      // The toggle still works when the browser blocks storage.
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className="grid size-11 cursor-pointer place-items-center rounded-full border border-rule hover:bg-plate"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {dark ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
          </>
        ) : (
          <path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z" />
        )}
      </svg>
    </button>
  );
}

export default function App() {
  // Starts from the URL, so a link like /?ra=133.795&dec=-7.245&fov=5 opens that view.
  const [query, setQuery] = useState(() => parseQuery(window.location.search));
  const [settledSearch, setSettledSearch] = useState(null);
  const search = settledSearch?.query === query ? settledSearch : null;

  useEffect(() => {
    const restoreSearch = () => setQuery(parseQuery(window.location.search));
    window.addEventListener("popstate", restoreSearch);
    return () => window.removeEventListener("popstate", restoreSearch);
  }, []);

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();

    searchObservations(query, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setSettledSearch({ query, result });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setSettledSearch({ query, error: error.message });
      });

    // A new search owns its own request, so a late response cannot replace it.
    return () => controller.abort();
  }, [query]);

  function showSearch(nextQuery) {
    const url = toSearch(nextQuery);
    if (window.location.search !== url) window.history.pushState(null, "", url);
    setQuery(nextQuery);
    document.getElementById("viewer")?.scrollIntoView();
  }

  return (
    <>
      <header id="top" className="border-b border-rule bg-panel">
        <div className="mx-auto flex max-w-272 items-center justify-between gap-2 px-3 py-3 sm:px-6 sm:py-4">
          <a className="flex items-center gap-4" href="#top">
            <span className="font-serif text-xl font-semibold tracking-wide sm:text-3xl">
              {PROJECT.name}
            </span>
          </a>
          <nav
            className="flex items-center gap-3 text-sm font-medium sm:gap-6 sm:text-base"
            aria-label="Main"
          >
            <a
              className="py-2 hover:underline underline-offset-4"
              href="#explorer"
            >
              Explorer
            </a>
            <a
              className="py-2 text-muted hover:text-ink hover:underline underline-offset-4"
              href="#facts"
            >
              Quick facts
            </a>
            <ThemeToggle />
          </nav>
        </div>
      </header>
      <div className={WRAP}>
        <main>
          <section className="py-6">
            <h1 className="mb-2 font-serif text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.05] font-medium tracking-[-0.02em]">
              {PROJECT.headline}
            </h1>
            <p className="max-w-3xl text-lg text-muted">{PROJECT.lede}</p>
          </section>
        </main>
      </div>

      <section className={BAND} id="explorer">
        <div className={WRAP}>
          <h2 className={H2}>Explorer</h2>
          <Explorer query={query} search={search} onSearch={showSearch} />
        </div>
      </section>

      <section className={BAND} id="facts">
        <div className={WRAP}>
          <h2 className={H2}>Quick facts</h2>
          <QuickFacts query={query} search={search} />
        </div>
      </section>

      <footer className="border-t border-rule pt-8 pb-12 text-[0.95rem] text-muted">
        <div className={WRAP}>
          <p className="max-w-176">
            Moving objects shown here are candidates for further checking, not
            confirmed discoveries. SPHEREx data: NASA/JPL-Caltech/IPAC. Built
            for the NASA Space Apps Challenge.
          </p>
        </div>
      </footer>
    </>
  );
}

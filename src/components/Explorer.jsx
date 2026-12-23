import { useEffect, useRef, useState } from "react";
import { COLORMAPS, getLut, gradientOf } from "../lib/colormaps";
import { loadFrame } from "../lib/frameSeries";
import { BANDS, presetName, toSearch } from "../lib/skyQuery";
import SearchBar from "./SearchBar";
import sample from "../frames/barnards_star_dir/stretch_dir/60915_432626204_barnards_star_1_stretch.png";

const VIEWER = "min-w-0 scroll-mt-4 lg:col-start-1 lg:row-start-1 lg:row-span-3";

const CONTROL = "min-w-0 rounded-2xl border border-rule bg-panel p-4 lg:col-start-2 lg:row-start-2";
const RANGE = "h-11 min-w-0 flex-1 cursor-pointer accent-ink disabled:opacity-40";
const PLACEHOLDER = "grid aspect-square place-content-center gap-3 rounded-2xl border border-rule bg-panel p-6 text-center text-muted";
const BTN =
  "cursor-pointer rounded-lg border border-ink px-5 py-2.5 text-ink hover:bg-ink/10 disabled:cursor-default disabled:opacity-40";
const NAV_BTN =
  "inline-flex cursor-pointer items-center gap-2 rounded-full border border-ink px-3 py-2.5 sm:px-5 text-ink hover:bg-ink/10 disabled:cursor-default disabled:opacity-40";

function Chevron({ left }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path d={left ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"} />
    </svg>
  );
}

export default function Explorer({ query, search, onSearch }) {
  const result = search?.result;
  const filtered = query?.startDate || query?.endDate || query?.band;

  const title = presetName(query) ?? (query ? `${query.ra}°, ${query.dec}°` : "Barnard’s Star");
  const message = search?.error ?? (!result
    ? "Searching the SPHEREx archive…"
    : filtered
      ? "No observations match these filters. Try a wider date range or reset filters."
      : "No observations cover this position. Check the coordinates or try a sample.");

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:grid-rows-[auto_auto_1fr] lg:gap-x-8">
      <SearchBar key={query ? toSearch(query) : ""} initial={query} onSearch={onSearch} />
      {!query ? (
        <figure id="viewer" className={VIEWER}>
          <ImageView title={title} source={() => sample}>
            <img src={sample} alt="SPHEREx sample of Barnard’s Star" className="block aspect-square w-full rounded-2xl bg-black object-contain" />
          </ImageView>
          <figcaption className="mt-3 flex items-center justify-between gap-2">
            <strong className="font-serif text-2xl">{title}</strong>
            <span className="text-sm text-muted">Sample image</span>
          </figcaption>
        </figure>
      ) : result?.frames.length ? (
        <FramePlayer result={result} title={title} />
      ) : (
        <div id="viewer" className={`${VIEWER} ${PLACEHOLDER}`}>
          {!search && <Spinner />}
          <p role={search?.error ? "alert" : "status"}>{message}</p>
          {search?.error && (
            <button type="button" className={`${BTN} justify-self-center`} onClick={() => onSearch({ ...query })}>
              Retry search
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Spinner() {
  return <span aria-hidden="true" className="mx-auto size-6 rounded-full border-2 border-rule border-t-ink motion-safe:animate-spin" />;
}

function ImageView({ title, children, source, onOpen }) {
  const dialog = useRef(null);
  const enlarged = useRef(null);

  function expand() {
    onOpen?.();
    enlarged.current.src = source();
    dialog.current.showModal();
  }

  return (
    <div className="relative">
      {children}
      <button type="button" onClick={expand} className="absolute top-3 right-3 cursor-pointer rounded-lg border border-white/40 bg-black/70 px-3 py-2 text-sm text-white hover:bg-black">
        Fullscreen
      </button>
      <dialog ref={dialog} aria-label={title} className="m-auto h-dvh max-h-none w-screen max-w-none bg-black backdrop:bg-black">
        <img ref={enlarged} alt={title} className="size-full object-contain [image-rendering:pixelated]" />
        <button type="button" className="absolute top-4 right-4 cursor-pointer rounded-lg bg-panel px-4 py-2" onClick={() => dialog.current.close()}>
          Close
        </button>
      </dialog>
    </div>
  );
}

function FramePlayer({ result, title }) {
  const { frames, matchedCount, archiveLimitReached } = result;
  const count = frames.length;
  const canvasRef = useRef(null);
  const [colormap, setColormap] = useState("grayscale");
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [previews, setPreviews] = useState({});
  const current = frames[index];
  const wavelength = BANDS.find(([id]) => id === current.band)?.[1];
  const preview = previews[current.id];
  const image = preview?.image;

  // Fetch only the selected frame. Decoded pixels stay available for this search.
  useEffect(() => {
    if (preview) return;
    const controller = new AbortController();
    loadFrame(current.imageUrl, controller.signal)
      .then((image) => {
        if (!controller.signal.aborted) {
          setPreviews((previous) => ({ ...previous, [current.id]: { image } }));
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setPreviews((previous) => ({
            ...previous,
            [current.id]: { error: error.message },
          }));
        }
      });
    return () => controller.abort();
  }, [current, preview]);

  // Give the frame time on screen after it arrives, even on a slow connection.
  useEffect(() => {
    if (!playing || !preview || count < 2) return;
    const timer = window.setTimeout(() => setIndex((i) => (i + 1) % count), 700);
    return () => window.clearTimeout(timer);
  }, [playing, preview, count, index]);

  // Redraw whenever the frame or color map changes. Empty pixels stay transparent (black behind).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    const { width, height, values, mask } = image;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    const out = ctx.createImageData(width, height);
    const lut = getLut(colormap);
    values.forEach((v, i) => {
      const [r, g, b] = lut[v];
      const o = i * 4;
      out.data[o] = r;
      out.data[o + 1] = g;
      out.data[o + 2] = b;
      out.data[o + 3] = mask[i];
    });
    ctx.putImageData(out, 0, 0);
  }, [image, colormap]);

  const step = (delta) => {
    setPlaying(false);
    setIndex((index + delta + count) % count);
  };

  return (
    <>
      <figure id="viewer" className={VIEWER}>
        {image ? (
          <ImageView title={`${title} · ${current.label} · ${current.band}`} source={() => canvasRef.current.toDataURL()} onOpen={() => setPlaying(false)}>
            <canvas
              ref={canvasRef}
              className="block w-full rounded-2xl border border-rule bg-black [image-rendering:pixelated]"
              role="img"
              aria-label={`SPHEREx image from ${current.label}, frame ${index + 1} of ${count}`}
            />
            <span className="absolute bottom-3 left-3 rounded-full bg-black/60 px-3 py-1 text-xs text-white">
              SPHEREx data: NASA/JPL-Caltech/IPAC
            </span>
          </ImageView>
        ) : (
          <div className={PLACEHOLDER}>
            {!preview && <Spinner />}
            <p role={preview?.error ? "alert" : "status"}>
              {preview?.error ?? "Loading SPHEREx preview…"}
            </p>
            {preview?.error && (
              <button
                type="button"
                className={`${BTN} justify-self-center`}
                onClick={() => {
                  setPlaying(false);
                  setPreviews((previous) => ({ ...previous, [current.id]: undefined }));
                }}
              >
                Retry preview
              </button>
            )}
          </div>
        )}
        <figcaption className="mt-3 text-sm text-muted">
          <strong className="block font-serif text-2xl text-ink">{title}</strong>
          <span className="font-semibold text-ink">{current.label} · {current.band}{wavelength && ` (${wavelength} µm)`}</span>
          <br />
          MJD {current.mjd.toFixed(4)} ·{" "}
          {current.collection.replace("spherex_", "").replaceAll("_", " ").toUpperCase()}
          {" · "}
          <a className="underline hover:text-ink" href={current.fitsUrl}>
            Original FITS
          </a>
        </figcaption>

        <div className="mt-5 flex items-center justify-between gap-2">
          <button
            type="button"
            className={NAV_BTN}
            disabled={count < 2}
            onClick={() => step(-1)}
          >
            <Chevron left /> <span className="max-sm:sr-only">Previous</span>
          </button>
          <span className="whitespace-nowrap font-semibold tabular-nums">
            {index + 1} / {count}
          </span>
          <button
            type="button"
            className={NAV_BTN}
            disabled={count < 2}
            onClick={() => step(1)}
          >
            <span className="max-sm:sr-only">Next</span> <Chevron />
          </button>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            className={BTN}
            disabled={count < 2}
            onClick={() => {
              if (!playing && index === count - 1) setIndex(0);
              setPlaying(!playing);
            }}
          >
            {playing ? "Pause" : "Play"}
          </button>
          <input
            type="range"
            className={RANGE}
            aria-label="Step through visits"
            min="0"
            max={Math.max(count - 1, 0)}
            value={index}
            disabled={count < 2}
            onChange={(e) => {
              setPlaying(false);
              setIndex(Number(e.target.value));
            }}
          />
        </div>
        <p role="status" className="mt-3 text-sm text-muted">
          {archiveLimitReached && "At least "}
          {matchedCount.toLocaleString()} {matchedCount === 1 ? "observation" : "observations"} found.
          {matchedCount > count && ` Showing the newest ${count}, earliest first.`}
        </p>
      </figure>

      <div className={CONTROL} role="group" aria-labelledby="color-map-title">
        <h3 id="color-map-title" className="mb-3 font-semibold">Color map</h3>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2">
          {Object.entries(COLORMAPS).map(([id, { label }]) => (
            <button
              key={id}
              type="button"
              className="grid min-w-0 cursor-pointer gap-1.5 [overflow-wrap:anywhere] rounded border border-rule bg-panel hover:bg-plate p-1.5 text-left text-sm text-ink aria-pressed:border-ink aria-pressed:outline-2 aria-pressed:outline-ink"
              aria-pressed={colormap === id}
              onClick={() => setColormap(id)}
            >
              <span
                className="block h-2.5 rounded-sm"
                style={{ backgroundImage: gradientOf(id) }}
              />
              {label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

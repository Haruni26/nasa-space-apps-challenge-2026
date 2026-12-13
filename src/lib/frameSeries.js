import { formatMjd } from "./mjd";
import { toSearch } from "./skyQuery";

const FRAME_LIMIT = 20;

async function fetchArchive(url, signal, failureMessage) {
  const response = await fetch(url, { signal });
  if (response.ok) return response;

  const body = await response.json().catch(() => null);
  // Vite's proxy sends a plain-text 502 if its FastAPI target is unreachable.
  // FastAPI's own 502 includes a JSON detail about the upstream archive.
  if (response.status === 502 && typeof body?.detail !== "string") {
    throw new Error("The site proxy could not reach FastAPI (HTTP 502). Check that the backend is running and try again.");
  }
  throw new Error(
    typeof body?.detail === "string" ? body.detail : `${failureMessage} (HTTP ${response.status}).`,
  );
}

export async function searchObservations(query, signal) {
  const response = await fetchArchive(
    `/api/sky/search${toSearch(query)}&limit=${FRAME_LIMIT}`,
    signal,
    "Could not search SPHEREx",
  );
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("The SPHEREx search API returned an unexpected response.");
  }
  const { observations, matched_count, archive_limit_reached } = await response.json();

  // FastAPI selects the latest observations. Arrange that subset for forward playback.
  const frames = observations.map((observation) => ({
    id: observation.id,
    mjd: observation.mjd,
    label: formatMjd(observation.mjd),
    band: observation.band,
    collection: observation.collection,
    imageUrl: observation.image_url,
    fitsUrl: observation.fits_url,
  })).sort((a, b) => a.mjd - b.mjd);

  return { frames, matchedCount: matched_count, archiveLimitReached: archive_limit_reached };
}

export async function loadFrame(url, signal) {
  const response = await fetchArchive(url, signal, "Could not load this preview");
  const bitmap = await createImageBitmap(await response.blob());
  try {
    const { width, height } = bitmap;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0);
    const rgba = ctx.getImageData(0, 0, width, height).data;

    // FastAPI's PNG already encodes missing pixels in alpha and aligns the sky grid.
    const values = new Uint8ClampedArray(width * height);
    const mask = new Uint8Array(width * height);
    for (let i = 0; i < values.length; i++) {
      values[i] = rgba[i * 4];
      mask[i] = rgba[i * 4 + 3];
    }
    return { width, height, values, mask };
  } finally {
    bitmap.close();
  }
}

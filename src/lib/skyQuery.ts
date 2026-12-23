// Everything about "which patch of sky is being viewed" lives here.
// A query looks like { ra, dec, fov }: degrees, degrees, arcminutes.

export const DEFAULT_FOV = 5;
export const FOV_OPTIONS = [2, 5, 10, 20, 30];

// WISE 0855 uses the challenge coordinates. The other presets use the centers
// of the corresponding 2025 FITS sample cutouts in this repository.
export const PRESETS = [
  { name: "WISE 0855", ra: 133.795129, dec: -7.245147 },
  { name: "Epsilon Indi", ra: 330.894, dec: -56.8043 },
  { name: "Barnard’s Star", ra: 269.445, dec: 4.76728 },
  { name: "RW Aurigae", ra: 76.9561, dec: 30.4012 },
  { name: "R Draconis", ra: 248.136, dec: 66.7567 },
];

export const BANDS = [
  ["D1", "0.744–1.116"],
  ["D2", "1.099–1.651"],
  ["D3", "1.636–2.421"],
  ["D4", "2.423–3.822"],
  ["D5", "3.809–4.420"],
  ["D6", "4.412–5.002"],
];

function validDate(value?: string) {
  if (!value) return true;
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export function filterError({ startDate, endDate, band }) {
  if (!validDate(startDate) || !validDate(endDate)) return "Enter valid UTC dates.";
  if (startDate && endDate && startDate > endDate) return "Start date must be on or before end date.";
  if (band && !BANDS.some(([id]) => band === id)) return "Choose a SPHEREx detector band.";
  return "";
}

export function isValid(q) {
  return (
    Number.isFinite(q.ra) &&
    q.ra >= 0 &&
    q.ra < 360 &&
    Number.isFinite(q.dec) &&
    q.dec >= -90 &&
    q.dec <= 90 &&
    Number.isFinite(q.fov) &&
    q.fov >= 0.1 &&
    q.fov <= 60 &&
    !filterError(q)
  );
}

// Accepts "133.795, -7.245" or "133.795 -7.245".
export function parseCoords(text) {
  const parts = text.trim().split(/[\s,]+/);
  if (parts.length !== 2 || parts.includes("")) return null;
  const [ra, dec] = parts.map(Number);
  return Number.isFinite(ra) && Number.isFinite(dec) ? { ra, dec } : null;
}

export function presetName(query) {
  return PRESETS.find(({ ra, dec }) => ra === query?.ra && dec === query?.dec)?.name;
}

export function findPreset(text) {
  const name = text.trim().toLowerCase().replaceAll(/['’]/g, "");
  return PRESETS.find((p) => p.name.toLowerCase().replaceAll(/['’]/g, "") === name) ?? null;
}

// Reads ?ra=133.795&dec=-7.245&fov=5 so a shared link reopens the same view.
export function parseQuery(search) {
  const p = new URLSearchParams(search);
  if (!p.has("ra") || !p.has("dec")) return null;
  const q = {
    ra: Number(p.get("ra")),
    dec: Number(p.get("dec")),
    fov: p.has("fov") ? Number(p.get("fov")) : DEFAULT_FOV,
    startDate: p.get("start_date") ?? "",
    endDate: p.get("end_date") ?? "",
    band: p.get("band") ?? "",
  };
  return isValid(q) ? q : null;
}

export function toSearch(q) {
  const params = new URLSearchParams({ ra: String(q.ra), dec: String(q.dec), fov: String(q.fov) });
  if (q.startDate) params.set("start_date", q.startDate);
  if (q.endDate) params.set("end_date", q.endDate);
  if (q.band) params.set("band", q.band);
  return `?${params}`;
}

// Degrees to hours/minutes/seconds so people can cross-check against catalogs.
function split(totalSeconds) {
  const t = Math.round(totalSeconds * 100) / 100;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t - h * 3600) / 60);
  return [h, m, t - h * 3600 - m * 60];
}
const two = (n) => String(n).padStart(2, "0");
const sec = (s) => s.toFixed(2).padStart(5, "0");

export function formatRa(deg) {
  const [h, m, s] = split((deg / 15) * 3600);
  return `${two(h)}h ${two(m)}m ${sec(s)}s`;
}

export function formatDec(deg) {
  const [d, m, s] = split(Math.abs(deg) * 3600);
  return `${deg < 0 ? "-" : "+"}${two(d)}° ${two(m)}′ ${sec(s)}″`;
}

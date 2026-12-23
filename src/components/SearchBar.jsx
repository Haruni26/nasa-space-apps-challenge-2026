import { useState } from "react";
import {
  DEFAULT_FOV, FOV_OPTIONS, findPreset, filterError, isValid,
  parseCoords, PRESETS, presetName,
} from "../lib/skyQuery";
import ObservationFilters from "./ObservationFilters";

const EMPTY = { startDate: "", endDate: "", band: "" };

export default function SearchBar({ initial, onSearch }) {
  const active = presetName(initial);
  const [text, setText] = useState(active ?? (initial ? `${initial.ra}, ${initial.dec}` : ""));
  const [fov, setFov] = useState(initial?.fov ?? DEFAULT_FOV);
  const [filters, setFilters] = useState({
    startDate: initial?.startDate ?? "",
    endDate: initial?.endDate ?? "",
    band: initial?.band ?? "",
  });
  const [error, setError] = useState("");
  const options = FOV_OPTIONS.includes(fov)
    ? FOV_OPTIONS
    : [...FOV_OPTIONS, fov].sort((a, b) => a - b);

  function search(input, values = filters) {
    const coords = parseCoords(input) ?? findPreset(input);
    if (!coords) {
      setError("Choose a sample name or enter RA, Dec in degrees, such as 133.795, -7.245.");
      return;
    }
    const query = { ...coords, fov, ...values };
    if (!isValid(query)) {
      setError(filterError(values) || "Use 0 ≤ RA < 360 and −90 ≤ Dec ≤ 90.");
      return;
    }
    setText(input);
    setError("");
    onSearch(query);
  }

  function reset() {
    setFilters(EMPTY);
    setError("");
    if (initial?.startDate || initial?.endDate || initial?.band) search(text, EMPTY);
  }

  return (
    <form className="rounded-2xl border border-rule bg-panel p-4 sm:p-5 lg:col-start-2 lg:row-start-1"
      onSubmit={(event) => {
        event.preventDefault();
        search(text);
      }}>
      <h3 className="mb-3 font-serif text-2xl font-medium">Find a sky patch</h3>
      <label className="block text-sm text-muted" htmlFor="q">Sample name or coordinates (RA, Dec)</label>
      <div className="flex gap-2">
        <input id="q" type="search" list="samples" className="field flex-1"
          placeholder="Barnard’s Star" value={text} onChange={(e) => setText(e.target.value)} />
        <datalist id="samples">
          {PRESETS.map(({ name }) => <option key={name} value={name} />)}
        </datalist>
        <select aria-label="Field of view" className="field max-w-28" value={fov}
          onChange={(e) => setFov(Number(e.target.value))}>
          {options.map((o) => <option key={o} value={o}>{o}′ field</option>)}
        </select>
      </div>
      <p className="mt-4 mb-2 text-sm text-muted">Try a sample</p>
      <div className="flex flex-wrap gap-2">
        {PRESETS.map(({ name }) => (
          <button key={name} type="button" aria-pressed={active === name}
            className="cursor-pointer rounded-full border border-rule px-3 py-2 text-sm hover:bg-plate aria-pressed:bg-ink aria-pressed:text-panel"
            onClick={() => search(name)}>
            {name}
          </button>
        ))}
      </div>
      <ObservationFilters filters={filters} onChange={setFilters} onReset={reset} />
      {error && <p className="mt-3 text-sm text-signal" role="alert">{error}</p>}
      <button className="mt-4 w-full cursor-pointer rounded-lg bg-ink py-3 font-semibold text-panel hover:bg-ink/90" type="submit">
        Search SPHEREx
      </button>
    </form>
  );
}

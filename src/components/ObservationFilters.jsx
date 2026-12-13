import { useState } from "react";
import { BANDS, filterError } from "../lib/skyQuery";

const FIELD = "w-full rounded border border-rule bg-panel px-3 py-2 text-ink";

export default function ObservationFilters({ query, onSearch }) {
  const [startDate, setStartDate] = useState(query.startDate ?? "");
  const [endDate, setEndDate] = useState(query.endDate ?? "");
  const [band, setBand] = useState(query.band ?? "");
  const [error, setError] = useState("");

  function apply(event) {
    event.preventDefault();
    const values = { startDate, endDate, band };
    const message = filterError(values);
    setError(message);
    if (!message) onSearch({ ...query, ...values });
  }

  function clear() {
    setStartDate("");
    setEndDate("");
    setBand("");
    setError("");
    onSearch({ ...query, startDate: "", endDate: "", band: "" });
  }

  return (
    <form className="mb-8" onSubmit={apply}>
      <fieldset>
        <legend className="mb-3 font-semibold">Observation filters</legend>
        <div className="grid max-w-3xl gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-sm">
            Start date (UTC)
            <input className={FIELD} type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm">
            End date (UTC)
            <input className={FIELD} type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm">
            Detector band
            <select className={FIELD} value={band} onChange={(event) => setBand(event.target.value)}>
              <option value="">All wavelength bands</option>
              {BANDS.map(([id, range]) => (
                <option key={id} value={id}>{id} ({range} µm)</option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="submit" className="cursor-pointer rounded bg-ink px-4 py-2 font-semibold text-plate hover:bg-ink/90">
            Apply filters
          </button>
          <button type="button" className="cursor-pointer rounded border border-rule px-4 py-2 hover:bg-ink/10" onClick={clear}>
            Clear filters
          </button>
        </div>
        {error && <p className="mt-3 text-signal" role="alert">{error}</p>}
      </fieldset>
    </form>
  );
}

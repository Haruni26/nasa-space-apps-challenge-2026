import { BANDS } from "../lib/skyQuery";

export default function ObservationFilters({ filters, onChange, onReset }) {
  function field(name) {
    return {
      value: filters[name],
      onChange: (event) => onChange({ ...filters, [name]: event.target.value }),
    };
  }

  return (
    <fieldset className="mt-5 min-w-0 border-t border-rule pt-4">
      <legend className="sr-only">Observation filters</legend>
      <div className="mb-3 flex items-center justify-between">
        <span className="font-semibold">Observation filters</span>
        <button type="button" className="cursor-pointer text-sm underline underline-offset-4" onClick={onReset}>
          Reset filters
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 text-sm text-muted">
        <label className="min-w-0">
          Start date (UTC)
          <input className="field" type="date" {...field("startDate")} />
        </label>
        <label className="min-w-0">
          End date (UTC)
          <input className="field" type="date" {...field("endDate")} />
        </label>
        <label className="col-span-2">
          Wavelength band
          <select className="field" {...field("band")}>
            <option value="">All wavelength bands</option>
            {BANDS.map(([id, range]) => (
              <option key={id} value={id}>{id} ({range} µm)</option>
            ))}
          </select>
        </label>
      </div>
    </fieldset>
  );
}

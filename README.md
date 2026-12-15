# SPHEREx Explorer

This NASA Space Apps project explores infrared observations from SPHEREx. React searches the archive through FastAPI and displays previews of current public observations.

## Run the React Explorer

Set up the Python environment once, then start both servers from the repository root.

```sh
python3.13 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r requirements.txt
npm ci
npm run dev
```

Open the URL Vite prints and choose WISE 0855, Epsilon Indi, Barnard’s Star, RW Aurigae, or R Draconis. You can also enter RA and Dec in degrees. The four stellar presets use the centers of the corresponding 2025 sample FITS cutouts. They hold the patch fixed while the stars can move through it.

In the Explorer, set either or both **UTC dates** and choose a **detector band**, then select **Apply filters**. **Clear filters** keeps the sky position and field of view. The Explorer starts at the first frame in the timeline. Use Previous, Next, the slider, or Play to move through the latest 20 matching images in chronological order. Resubmitting a search checks IRSA for newly indexed exposures.

The dev command starts FastAPI and waits for it before starting Vite. Vite forwards `/api` to `127.0.0.1:8000`. Press Ctrl+C to stop both. Restart the dev command after editing the backend. If you already started FastAPI separately, stop it before running `npm run dev`.

## Deploy on Vercel

The existing Vercel project can deploy both parts from the repository root. [vercel.json](vercel.json) builds the React site and routes `/api/sky/*` to [api/index.py](api/index.py), which exposes the same FastAPI app as local development. Vercel starts the Python function on request. Its free Hobby plan covers eligible personal deployments within plan limits. [Vercel Hobby plan](https://vercel.com/docs/plans/hobby)

Deploy the commit containing these files from the existing project's production branch. Verify the site's `/api/sky/search?ra=133.795129&dec=-7.245147&limit=1` returns JSON, then open the returned `image_url` on the same domain or click **View WISE 0855** in the Explorer.

## Run only the backend

After setting up the Python environment above, you can also start FastAPI by itself.

```sh
backend/.venv/bin/python -m uvicorn backend.main:app --reload
```

Uvicorn runs the local HTTP server. In `backend.main:app`, `backend.main` is the Python module and `app` is the FastAPI application inside it. Running from the repository root lets Python resolve that module and its imports.

## Try a live search and open a preview

1. Open [FastAPI's interactive docs](http://127.0.0.1:8000/docs).
2. Expand **GET /api/sky/search**, click **Try it out**, enter `ra=133.795129` and `dec=-7.245147` for WISE 0855, and execute the request. The default `fov` is 5 arcminutes and the default result limit is 20.
3. Copy any result's `image_url` and append it to `http://127.0.0.1:8000` in your browser. Open the result's `fits_url` to get the original archive file.

You can run the same search from a second terminal.

```sh
curl -fsS 'http://127.0.0.1:8000/api/sky/search?ra=133.795129&dec=-7.245147&fov=5&start_date=2025-05-05&end_date=2026-05-14&band=D3&limit=3'
```

`ra` and `dec` are ICRS coordinates in degrees. `fov` controls the width of the square preview (0.1–60 arcminutes). Search looks for exposures whose footprints intersect a one-arcsecond circle at the center. Near a detector edge, part or all of a preview can lack usable pixels.

The optional `start_date` and `end_date` accept `YYYY-MM-DD` and include exposures that start on either boundary day in UTC. The optional `band` selects one of SPHEREx’s six detector bands (`D1` through `D6`). Each detector covers a broad range, and the wavelength at a given sky position can vary between exposures. [IRSA band descriptions](https://irsa.ipac.caltech.edu/onlinehelp/spherex/spherex/overview.html#definitions)

Results are sorted by exposure start in Modified Julian Date (MJD), newest first. The API also accepts `since_mjd` as an inclusive lower cutoff. `matched_count` counts distinct products after filtering and before applying `limit`. If `archive_limit_reached` is true, IRSA reached its 5,000-row cap and the returned set may omit matches. Use a shorter date range to narrow that search.

## Follow the data through the code

1. **Submit the coordinates and filters.** [SearchBar.jsx](src/components/SearchBar.jsx) validates the position. [ObservationFilters.jsx](src/components/ObservationFilters.jsx) adds the dates and band to that same query. [App.jsx](src/App.jsx) writes the query to the URL so a shared link preserves the filters, starts the search, and shares the result with Quick Facts and the Explorer.
2. **Filter in FastAPI.** [backend/main.py](backend/main.py) validates the dates and converts the UTC boundaries to Modified Julian Date. [backend/irsa.py](backend/irsa.py) sends the coordinates, `TIME` in MJD, and `BAND` in meters to IRSA’s SIA2 service. SIA2 matches overlapping intervals, so the backend checks the exact detector label and exposure start in the resulting rows before sorting and taking the latest 20. [IRSA SIA2 query parameters](https://irsa.ipac.caltech.edu/ibe/sia.html)
3. **Fetch a frame on demand.** The search response contains dates, bands, release names, and URLs. [frameSeries.js](src/lib/frameSeries.js) puts the selected set in chronological order, then [Explorer.jsx](src/components/Explorer.jsx) fetches the `image_url` of the active frame. FastAPI requests a FITS cutout from IRSA and [backend/previews.py](backend/previews.py) uses the FITS World Coordinate System (WCS) to align it on a north-up grid. [IRSA spectral image tutorial](https://caltech-ipac.github.io/irsa-tutorials/spherex-intro/)
4. **Draw and reuse the pixels.** The browser decodes the grayscale PNG into brightness and alpha arrays. The Explorer keeps decoded frames for the current search, maps brightness through the selected palette, and draws to the canvas using the PNG's transparency. Stepping back to a loaded frame or changing its color map reuses those pixels. Each preview gets its own brightness stretch, so use the original FITS for quantitative measurements or brightness comparisons.

## Troubleshoot a 502

If the Explorer says the site proxy could not reach FastAPI, open [the backend docs directly](http://127.0.0.1:8000/docs). If they do not load, start Uvicorn as shown above and check the Vite terminal for a connection error. If FastAPI responds with a message about NASA IRSA, the proxy reached the backend. Check the Uvicorn terminal for the archive error. FastAPI retries a transient archive search failure once, and **Retry search** reruns the same position and filters.

A successful empty list means the archive returned no matching observations. FastAPI returns `422` for invalid filters and `404` for a rendered cutout without data.

Run the API tests with `python -m unittest backend.test_api`. They exercise the route and PNG conversion with an in-memory FITS file, so they work offline.

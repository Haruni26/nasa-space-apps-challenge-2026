"""HTTP routes for discovering SPHEREx observations and viewing them as PNGs."""

import logging
from datetime import date
from typing import Annotated, Literal
from urllib.parse import urlencode

from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.responses import JSONResponse

from . import irsa
from .previews import NoImageData, render_preview

app = FastAPI(title="SPHEREx Explorer API")
logger = logging.getLogger(__name__)

# Match the Explorer's ICRS coordinate and field-of-view units.
RightAscension = Annotated[float, Query(ge=0, lt=360, description="ICRS RA in degrees")]
Declination = Annotated[float, Query(ge=-90, le=90, description="ICRS Dec in degrees")]
FieldOfView = Annotated[float, Query(ge=0.1, le=60, description="Square width in arcminutes")]
DetectorBand = Literal["D1", "D2", "D3", "D4", "D5", "D6"]
MJD_EPOCH = date(1858, 11, 17)


@app.get("/")
def home():
    return {"message": "SPHEREx Explorer API", "docs": "/docs"}


@app.get("/healthz", include_in_schema=False)
def health():
    return {"status": "ok"}


@app.exception_handler(irsa.ArchiveError)
def archive_error(_request, exc):
    logger.warning("IRSA request failed: %s", exc)
    detail = "NASA IRSA returned an unusable SPHEREx response. Try again shortly."
    if isinstance(exc, irsa.ArchiveUnavailable):
        detail = "FastAPI could not get a response from NASA IRSA. Try again shortly."
    return JSONResponse(
        {"detail": detail},
        status_code=502,
    )


@app.get("/api/sky/search")
def search_sky(
    response: Response,
    ra: RightAscension,
    dec: Declination,
    fov: FieldOfView = 5,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    since_mjd: Annotated[float | None, Query(ge=0, allow_inf_nan=False)] = None,
    start_date: Annotated[date | None, Query(description="First exposure day (UTC)")] = None,
    end_date: Annotated[date | None, Query(description="Last exposure day (UTC), inclusive")] = None,
    band: Annotated[DetectorBand | None, Query(description="SPHEREx detector wavelength band")] = None,
):
    """Find exposures covering the center, newest observation first."""
    if start_date and end_date and start_date > end_date:
        raise HTTPException(422, "Start date must be on or before end date.")

    if start_date:
        start_mjd = (start_date - MJD_EPOCH).days
        since_mjd = start_mjd if since_mjd is None else max(since_mjd, start_mjd)
    # Include the entire final UTC day by using an exclusive next-midnight cutoff.
    before_mjd = (end_date - MJD_EPOCH).days + 1 if end_date else None
    products, archive_limit_reached = (
        ([], False)
        if since_mjd is not None and before_mjd is not None and since_mjd >= before_mjd
        else irsa.search(ra, dec, since_mjd, before_mjd=before_mjd, band=band)
    )
    cutout_query = urlencode({"ra": ra, "dec": dec, "fov": fov})
    response.headers["Cache-Control"] = "no-store"
    return {
        "right_ascension": ra,
        "declination": dec,
        "fov_arcmin": fov,
        "matched_count": len(products),
        "archive_limit_reached": archive_limit_reached,
        "observations": [
            {
                "id": product.path,
                "collection": product.collection,
                "observation_id": product.observation_id,
                "mjd": product.mjd,
                "band": product.band,
                "fits_url": irsa.DATA_ROOT + product.path,
                "image_url": f"/api/sky/images/{product.path}?{cutout_query}",
            }
            for product in products[:limit]
        ],
    }


@app.get(
    "/api/sky/images/{product_path:path}",
    response_class=Response,
    responses={200: {"content": {"image/png": {}}}},
)
def preview_image(product_path: str, ra: RightAscension, dec: Declination, fov: FieldOfView = 5):
    """Render one search result as a north-up, east-left PNG."""
    if not irsa.is_product_path(product_path):
        raise HTTPException(404, "Unknown SPHEREx product path.")

    cutout = irsa.fetch_cutout(product_path, ra, dec, fov)
    try:
        png = render_preview(cutout, ra, dec, fov)
    except NoImageData as exc:
        raise HTTPException(404, "This exposure has no image data at the requested position.") from exc
    except (OSError, ValueError, KeyError) as exc:
        raise irsa.ArchiveError("Invalid FITS cutout") from exc
    return Response(png, media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})

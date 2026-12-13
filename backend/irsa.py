"""Translate between the app's coordinates and NASA/IPAC IRSA's SIA and cutout APIs."""

import csv
import io
import math
import re
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx

IRSA_ORIGIN = "https://irsa.ipac.caltech.edu"
DATA_ROOT = IRSA_ORIGIN + "/ibe/data/spherex/"
COLLECTIONS = ("spherex_dr1", "spherex_dr1_deep", "spherex_qr3", "spherex_qr3_deep")
ARCHIVE_LIMIT = 5000
PIXEL_SCALE_ARCSEC = 6.15
# IRSA's published detector ranges, in meters as required by SIA BAND.
BAND_RANGES = {
    "D1": "0.744e-6 1.116e-6",
    "D2": "1.099e-6 1.651e-6",
    "D3": "1.636e-6 2.421e-6",
    "D4": "2.423e-6 3.822e-6",
    "D5": "3.809e-6 4.420e-6",
    "D6": "4.412e-6 5.002e-6",
}
PRODUCT_PATH = re.compile(
    r"(?:dr1|qr3)/level2/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[1-6]/level2_[A-Za-z0-9_-]+\.fits"
)


class ArchiveError(RuntimeError):
    """IRSA did not return a usable response."""


class ArchiveUnavailable(ArchiveError):
    """The archive could not be reached or returned a transient error."""


@dataclass(frozen=True)
class Product:
    path: str
    collection: str
    observation_id: str
    mjd: float
    band: str


def is_product_path(path):
    return PRODUCT_PATH.fullmatch(path) is not None


def _read_response(url, params, max_bytes):
    # Bound the size before the full response reaches CSV or FITS parsing.
    timeout = httpx.Timeout(25, connect=5)
    with httpx.stream("GET", url, params=params, timeout=timeout, follow_redirects=False) as response:
        response.raise_for_status()
        data = bytearray()
        for chunk in response.iter_bytes():
            if len(data) + len(chunk) > max_bytes:
                raise ArchiveError("IRSA response exceeded the download limit")
            data.extend(chunk)
    return data


def _download(url, params, max_bytes, *, attempts=1):
    for attempt in range(attempts):
        try:
            return _read_response(url, params, max_bytes)
        except httpx.HTTPError as exc:
            transient = (
                isinstance(exc, httpx.TransportError)
                or isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code in {502, 503, 504}
            )
            if not transient:
                raise ArchiveError(str(exc)) from exc
            if attempt == attempts - 1:
                raise ArchiveUnavailable(str(exc)) from exc


def search(
    ra: float,
    dec: float,
    since_mjd: float | None,
    *,
    before_mjd: float | None = None,
    band: str | None = None,
) -> tuple[list[Product], bool]:
    # SIA matches footprints against a 1-arcsecond circle around the requested center.
    params = [("COLLECTION", name) for name in COLLECTIONS]
    params += [
        ("POS", f"circle {ra} {dec} {1 / 3600:.9f}"),
        ("RESPONSEFORMAT", "CSV"),
        ("MAXREC", str(ARCHIVE_LIMIT)),
    ]
    if since_mjd is not None or before_mjd is not None:
        start = since_mjd if since_mjd is not None else "-Inf"
        end = before_mjd if before_mjd is not None else "+Inf"
        params.append(("TIME", f"{start} {end}"))
    if band:
        params.append(("BAND", BAND_RANGES[band]))
    data = _download(IRSA_ORIGIN + "/SIA", params, 16 * 1024**2, attempts=2)

    products = {}
    row_count = 0
    try:
        rows = csv.DictReader(io.StringIO(data.decode("utf-8-sig")), strict=True)
        required = {"access_url", "obs_collection", "obs_id", "t_min", "energy_bandpassname"}
        if not required.issubset(rows.fieldnames or []):
            raise ArchiveError("Unexpected IRSA search columns")
        for row in rows:
            row_count += 1
            url = row["access_url"]
            mjd = float(row["t_min"])
            if not url or not url.startswith(DATA_ROOT) or not math.isfinite(mjd):
                raise ArchiveError("Invalid product metadata in IRSA search")
            path = urlsplit(url).path.removeprefix("/ibe/data/spherex/")
            if not is_product_path(path):
                raise ArchiveError("Unexpected SPHEREx product path")
            # SIA matches overlapping intervals. Enforce the exposure start and exact
            # detector here because adjacent SPHEREx wavelength ranges can overlap.
            row_band = row["energy_bandpassname"]
            if (since_mjd is not None and mjd < since_mjd) or (before_mjd is not None and mjd >= before_mjd):
                continue
            if band and row_band != f"SPHEREx-{band}":
                continue
            products[path] = Product(path, row["obs_collection"], row["obs_id"], mjd, row_band)
    except (csv.Error, TypeError, ValueError) as exc:
        raise ArchiveError("Could not read the IRSA search response") from exc

    newest_first = sorted(products.values(), key=lambda product: (-product.mjd, product.path))
    return newest_first, row_count >= ARCHIVE_LIMIT


def fetch_cutout(path: str, ra: float, dec: float, fov_arcmin: float) -> bytearray:
    # The archive crops in detector orientation. Keep the corners of the later
    # north-up square by allowing for rotation plus two pixels of interpolation.
    size = math.sqrt(2) * fov_arcmin + 4 * PIXEL_SCALE_ARCSEC / 60
    return _download(
        DATA_ROOT + path,
        {"center": f"{ra},{dec}deg", "size": f"{size}arcmin", "gzip": "false"},
        32 * 1024**2,
    )

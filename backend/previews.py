"""Project a SPHEREx science cutout onto the browser preview's sky grid."""

import io
import math

import numpy as np
from astropy.io import fits
from astropy.wcs import WCS
from astropy.wcs.utils import pixel_to_pixel

from .imaging import to_png_bytes
from .irsa import PIXEL_SCALE_ARCSEC


class NoImageData(ValueError):
    """The exposure does not contain usable pixels in the requested view."""


def _sample_bilinear(data, x, y):
    """Sample FITS pixels at fractional detector coordinates, preserving gaps."""
    height, width = data.shape
    covered = (
        np.isfinite(x) & np.isfinite(y)
        & (x >= -0.5) & (x <= width - 0.5)
        & (y >= -0.5) & (y <= height - 0.5)
    )
    # The half-pixel border belongs to the outermost pixel. Beyond it is no data.
    x = np.clip(x[covered], 0, width - 1)
    y = np.clip(y[covered], 0, height - 1)
    left, bottom = x.astype(int), y.astype(int)
    right, top = np.minimum(left + 1, width - 1), np.minimum(bottom + 1, height - 1)
    dx, dy = x - left, y - bottom

    sampled = np.zeros_like(x)
    for rows, cols, weight in (
        (bottom, left, (1 - dx) * (1 - dy)),
        (bottom, right, dx * (1 - dy)),
        (top, left, (1 - dx) * dy),
        (top, right, dx * dy),
    ):
        active = weight > 0
        sampled[active] += data[rows[active], cols[active]] * weight[active]

    image = np.full(covered.shape, np.nan)
    image[covered] = sampled
    return image


def render_preview(cutout: bytes | bytearray, ra: float, dec: float, fov_arcmin: float) -> bytes:
    width = math.ceil(fov_arcmin * 60 / PIXEL_SCALE_ARCSEC)
    degrees_per_pixel = fov_arcmin / (60 * width)
    grid = WCS(naxis=2)
    grid.wcs.ctype = ["RA---TAN", "DEC--TAN"]
    grid.wcs.radesys = "ICRS"
    grid.wcs.crval = [ra, dec]
    # FITS counts pixels from 1. Negative RA scale puts east to the left.
    grid.wcs.crpix = [(width + 1) / 2] * 2
    grid.wcs.cdelt = [-degrees_per_pixel, degrees_per_pixel]

    with fits.open(io.BytesIO(cutout), memmap=False) as hdus:
        science = hdus["IMAGE"]
        detector = WCS(science.header).celestial
        row, col = np.indices((width, width))
        x, y = pixel_to_pixel(grid, detector, col, row)
        # Reject positions where the detector WCS cannot be inverted reliably.
        mapped_col, mapped_row = pixel_to_pixel(detector, grid, x, y)
        valid = (np.abs(mapped_col - col) <= 1) & (np.abs(mapped_row - row) <= 1)
        image = _sample_bilinear(science.data, np.where(valid, x, np.nan), y)

    if not np.isfinite(image).any():
        raise NoImageData
    return to_png_bytes(image)

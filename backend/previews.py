"""Project a SPHEREx science cutout onto the browser preview's sky grid."""

import io
import math

import numpy as np
from astropy.io import fits
from astropy.wcs import WCS
from reproject import reproject_interp

from .imaging import to_png_bytes
from .irsa import PIXEL_SCALE_ARCSEC


class NoImageData(ValueError):
    """The exposure does not contain usable pixels in the requested view."""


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
        image, footprint = reproject_interp(
            (science.data, WCS(science.header).celestial),
            grid,
            shape_out=(width, width),
        )

    image[footprint == 0] = np.nan
    if not np.isfinite(image).any():
        raise NoImageData
    return to_png_bytes(image)

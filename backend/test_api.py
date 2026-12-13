"""Exercise the API with in-memory archive responses and a synthetic FITS cutout."""

import io
import unittest
from unittest.mock import patch

import httpx
import numpy as np
from astropy.io import fits
from astropy.wcs import WCS
from fastapi.testclient import TestClient
from PIL import Image

from backend import irsa
from backend.main import app
from backend.previews import _sample_bilinear

PRODUCT = "qr3/level2/2026W21_2A/l2b-v27-2026-268/1/level2_2026W21_2A_0001_2D1_spx_l2b-v27-2026-268.fits"
OLDER_PRODUCT = PRODUCT.replace("0001", "0002")
CSV_HEADER = "access_url,obs_collection,obs_id,t_min,energy_bandpassname\n"


class SkyApiTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.params = {"ra": 10, "dec": 20, "fov": 0.5}

    @patch("backend.irsa._download")
    def test_search_sorts_and_links_to_a_north_up_png(self, download):
        rows = (
            f"{irsa.DATA_ROOT}{OLDER_PRODUCT},spherex_qr3,older,61200,SPHEREx-D1\n"
            f"{irsa.DATA_ROOT}{PRODUCT},spherex_qr3,newer,61201,SPHEREx-D1\n"
        )

        # In this detector, RA increases to the right. On the preview, the bright
        # northeastern pixel must land in the top-left, and the NaNs stay transparent.
        detector = WCS(naxis=2)
        detector.wcs.ctype = ["RA---TAN", "DEC--TAN"]
        detector.wcs.crval = [10, 20]
        detector.wcs.crpix = [4, 4]
        detector.wcs.cdelt = [0.5 / (60 * 5)] * 2
        pixels = np.full((7, 7), np.nan)
        pixels[2:6, 2:6] = 1
        pixels[4, 4] = 100
        buf = io.BytesIO()
        fits.HDUList([
            fits.PrimaryHDU(),
            fits.ImageHDU(pixels, detector.to_header(), name="IMAGE"),
        ]).writeto(buf)
        download.side_effect = [(CSV_HEADER + rows + rows).encode(), buf.getvalue()]

        search = self.client.get("/api/sky/search", params={**self.params, "limit": 1})
        self.assertEqual(search.status_code, 200)
        self.assertEqual(search.headers["cache-control"], "no-store")
        result = search.json()
        self.assertEqual(result["matched_count"], 2)
        self.assertEqual(result["observations"][0]["id"], PRODUCT)
        self.assertEqual(len(result["observations"]), 1)

        preview = self.client.get(result["observations"][0]["image_url"])
        self.assertEqual(preview.status_code, 200)
        self.assertEqual(preview.headers["content-type"], "image/png")
        with Image.open(io.BytesIO(preview.content)) as png:
            self.assertEqual(png.size, (5, 5))
            self.assertEqual(png.getpixel((1, 1)), (255, 255))
            self.assertEqual(png.getpixel((4, 4))[1], 0)

    @patch("backend.irsa._download")
    def test_empty_search_and_archive_failure_have_distinct_responses(self, download):
        download.side_effect = [CSV_HEADER.encode(), b"<html>Upstream error</html>"]
        empty = self.client.get("/api/sky/search", params=self.params)
        self.assertEqual(empty.status_code, 200)
        self.assertEqual(empty.json()["observations"], [])
        failed = self.client.get("/api/sky/search", params=self.params)
        self.assertEqual(failed.status_code, 502)

    @patch("backend.irsa._download")
    def test_invalid_inputs_are_rejected_before_contacting_irsa(self, download):
        invalid_search = self.client.get("/api/sky/search", params={**self.params, "ra": 360})
        self.assertEqual(invalid_search.status_code, 422)
        invalid_image = self.client.get("/api/sky/images/other/file.fits", params=self.params)
        self.assertEqual(invalid_image.status_code, 404)
        download.assert_not_called()

    @patch("backend.irsa._download")
    def test_filters_use_inclusive_utc_dates_and_exact_detector_before_limit(self, download):
        rows = [
            ("0001", 60800.9, "D2"),
            ("0002", 60801, "D2"),
            ("0003", 60800.95, "D3"),
            ("0004", 60800, "D2"),
            ("0005", 60799.99, "D2"),
        ]
        download.return_value = (CSV_HEADER + "".join(
            f"{irsa.DATA_ROOT}{PRODUCT.replace('0001', frame)},spherex_qr3,{frame},{mjd},SPHEREx-{band}\n"
            for frame, mjd, band in rows
        )).encode()
        response = self.client.get("/api/sky/search", params={
            **self.params, "start_date": "2025-05-05", "end_date": "2025-05-05",
            "band": "D2", "limit": 1,
        })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["matched_count"], 2)
        self.assertEqual([item["id"] for item in response.json()["observations"]], [PRODUCT])
        params = download.call_args.args[1]
        self.assertIn(("TIME", "60800 60801"), params)
        self.assertIn(("BAND", "1.099e-6 1.651e-6"), params)

    @patch("backend.irsa._download")
    def test_invalid_date_and_band_filters_do_not_contact_irsa(self, download):
        for filters in (
            {"start_date": "2025-05-06", "end_date": "2025-05-05"},
            {"start_date": "2025-02-30"},
            {"band": "D7"},
        ):
            with self.subTest(filters=filters):
                result = self.client.get("/api/sky/search", params={**self.params, **filters})
                self.assertEqual(result.status_code, 422)
        download.assert_not_called()

    @patch("backend.irsa._read_response")
    def test_transient_failure_gets_one_retry_and_a_distinct_message(self, read):
        read.side_effect = [httpx.ConnectError("offline"), CSV_HEADER.encode()]
        self.assertEqual(self.client.get("/api/sky/search", params=self.params).status_code, 200)
        self.assertEqual(read.call_count, 2)

        read.reset_mock(side_effect=True)
        read.side_effect = httpx.ConnectError("offline")
        failed = self.client.get("/api/sky/search", params=self.params)
        self.assertEqual(failed.status_code, 502)
        self.assertIn("NASA IRSA", failed.json()["detail"])
        self.assertEqual(read.call_count, 2)

    def test_bilinear_sampling_preserves_the_detector_edge_and_gaps(self):
        data = np.array([[0, 2, np.nan], [4, 6, np.nan]])
        x = np.array([0.5, -0.25, -0.75, 1, 1.5, np.nan])
        y = np.full_like(x, 0.5)
        np.testing.assert_allclose(
            _sample_bilinear(data, x, y),
            [3, 2, np.nan, 4, np.nan, np.nan],
            equal_nan=True,
        )

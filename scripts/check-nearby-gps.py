"""Check coarse public test coordinates through the local reverse geocoding route."""
import json
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from automation_config import gateway_url


def reverse(lat, lon, expected=200, headers=None):
    req_headers = {"Content-Type": "application/json", "X-Requested-With": "GiveAid"}
    if headers is not None:
        req_headers = headers
    request = Request(gateway_url() + "/geocode-location/reverse", method="POST",
                      headers=req_headers,
                      data=json.dumps({"latitude": lat, "longitude": lon}).encode())
    deadline = time.monotonic() + 35
    while True:
        try:
            with urlopen(request, timeout=15) as response:
                assert response.status == expected
                return json.load(response)
        except HTTPError as error:
            # The gateway allows 12 requests per minute with a small burst.
            # A prior run may have consumed the shared local quota.
            if error.code == 429 and expected != 429 and time.monotonic() < deadline:
                error.close()
                time.sleep(5)
                continue
            with error:
                assert error.code == expected, (error.code, expected)
                return None


if __name__ == "__main__":
    reverse(21.33, 103.91, 403, headers={"Content-Type": "application/json"})
    reverse(200, 103, 400)
    reverse("21.33", 103.91, 400)
    for lat, lon, expected_tokens in (
        (21.33, 103.91, ("Sơn La", "Son La")),
        (21.03, 105.85, ("Hà Nội", "Ha Noi", "Hanoi")),
        (10.78, 106.70, ("Ho Chi Minh", "Hồ Chí Minh")),
    ):
        result = reverse(lat, lon)
        assert set(result) == {"province"} and result["province"], (lat, lon, result)
        assert any(token in result["province"] for token in expected_tokens), (lat, lon, result)
    print("PASS invalid position, CSRF header check, three public test locations and province-only response")

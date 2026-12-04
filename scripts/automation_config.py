"""Resolve the local gateway consistently for Python integration checks."""

import os
import time
import urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def gateway_url() -> str:
    override = os.environ.get("GIVEAID_TEST_BASE")
    if override:
        return override.rstrip("/")
    port = os.environ.get("WEB_PORT")
    env_file = ROOT / ".env"
    if not port and env_file.is_file():
        for line in env_file.read_text(encoding="utf-8-sig").splitlines():
            key, _, value = line.partition("=")
            if key.strip() == "WEB_PORT":
                port = value.split("#", 1)[0].strip().strip("'\"")
    port = port or "8080"
    if not port.isascii() or not port.isdecimal() or not 1 <= int(port) <= 65535:
        raise ValueError("WEB_PORT must be a port number between 1 and 65535")
    return f"http://127.0.0.1:{port}"


def open_fixture_request(open_request, request, expected, timeout=30):
    """Wait for the shared auth quota without masking a rate-limit assertion."""
    deadline = time.monotonic() + 65
    expected_codes = (expected,) if isinstance(expected, int) else expected
    while True:
        try:
            return open_request(request, timeout=timeout)
        except urllib.error.HTTPError as error:
            if (error.code != 429 or 429 in expected_codes
                    or not request.selector.startswith("/api/auth/")
                    or time.monotonic() >= deadline):
                raise
            error.close()
            time.sleep(5)

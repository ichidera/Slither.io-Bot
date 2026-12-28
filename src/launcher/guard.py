"""Request and overlay guards for the production launcher.

The launcher opens slither.io in a fresh ephemeral browser context and injects
the trainer bundle before page scripts run. It never clicks Play or starts a
run. This module only strips social/like widgets, rejects cookie/consent
prompts, and blocks known third-party social, consent and analytics requests.
"""

from __future__ import annotations

from pathlib import Path
from urllib.parse import urlparse

OVERLAYS_SCRIPT = Path(__file__).with_name("overlays.js")

BLOCKED_HOST_SUFFIXES = (
    "facebook.com",
    "facebook.net",
    "fbcdn.net",
    "twitter.com",
    "twimg.com",
    "doubleclick.net",
    "googlesyndication.com",
    "google-analytics.com",
    "googletagmanager.com",
    "cookielaw.org",
    "onetrust.com",
    "cookiebot.com",
    "consentmanager.net",
    "quantcast.com",
    "privacy-mgmt.com",
    "sourcepoint.com",
    "truste.com",
    "consensu.org",
)

SLITHER_HOSTS = ("slither.io", "www.slither.io", "slither.com", "www.slither.com")
BLOCKED_SLITHER_PATHS = ("/social-box",)


def _host_matches(host: str, suffix: str) -> bool:
    return host == suffix or host.endswith("." + suffix)


def is_blocked_url(url: str) -> bool:
    """Return True when a URL belongs to a social/consent/tracking widget."""
    try:
        parsed = urlparse(url)
    except ValueError:
        return False
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").lower().rstrip(".")
    if host and any(_host_matches(host, suffix) for suffix in BLOCKED_HOST_SUFFIXES):
        return True
    if host in SLITHER_HOSTS:
        path = parsed.path.lower()
        return any(marker in path for marker in BLOCKED_SLITHER_PATHS)
    return False


def install_guard(context, bundle_path: Path) -> None:
    """Install request blocking, overlay cleanup and the trainer on a context."""

    def handle_route(route) -> None:
        if is_blocked_url(route.request.url):
            route.abort("blockedbyclient")
        else:
            route.continue_()

    context.route("**/*", handle_route)
    context.add_init_script(path=str(OVERLAYS_SCRIPT))
    context.add_init_script(path=str(bundle_path))

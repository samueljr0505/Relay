"""Spotting a likely duplicate investor organization before it is created.

An investor is one canonical organization that every company it backs points at, so a second
"Endurance Capital" would silently split its history. Matching is deliberately conservative: it
only compares names with case, punctuation and common legal suffixes removed, and website domains
with scheme / `www.` / path removed. Nothing is merged automatically — a match is only surfaced so
the person can pick the existing organization or confirm the new one really is different.
"""

import re
from urllib.parse import urlparse

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Organization, OrganizationType

_LEGAL_SUFFIXES = {"llc", "inc", "incorporated", "lp", "llp", "ltd", "limited", "corp", "co"}


def normalize_name(name: str) -> str:
    words = re.sub(r"[^a-z0-9]+", " ", name.lower().replace("&", " and ")).split()
    while words and words[-1] in _LEGAL_SUFFIXES:
        words.pop()
    return " ".join(words)


def website_domain(website: str | None) -> str | None:
    if not website or not website.strip():
        return None
    raw = website.strip()
    host = urlparse(raw if "//" in raw else f"//{raw}").hostname or ""
    host = host.lower().removeprefix("www.")
    return host or None


async def find_duplicate_investors(
    session: AsyncSession, name: str, website: str | None = None, *, exclude_id=None
) -> list[Organization]:
    """Existing investor organizations with the same normalized name or the same website domain."""
    wanted_name = normalize_name(name)
    wanted_domain = website_domain(website)
    investors = (
        await session.scalars(
            select(Organization).where(Organization.organization_type == OrganizationType.INVESTOR)
        )
    ).all()
    return [
        investor
        for investor in investors
        if investor.id != exclude_id
        and (
            (wanted_name and normalize_name(investor.name) == wanted_name)
            or (wanted_domain and website_domain(investor.website) == wanted_domain)
        )
    ]

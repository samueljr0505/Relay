"""The controlled Sector list for operating companies.

Stored as a plain string on the shared `industries` vocabulary (the same table search-fund target
industries use), so the control is enforced here, in the application, and only for operating
companies — not as a database enum, which would be painful to evolve and would wrongly constrain the
other users of that table.
"""

SECTORS: tuple[str, ...] = (
    "Aerospace",
    "Building Services",
    "Business Services",
    "Consumer Services",
    "Ecommerce",
    "Financial Services",
    "Healthcare Providers",
    "Healthcare Services",
    "Information Services",
    "Information Technology",
    "Manufacturing",
    "Media",
    "Property Management",
    "Telecommunications",
    "Travel & Entertainment",
    "Waste Management",
)

_BY_LOWER = {sector.lower(): sector for sector in SECTORS}


class InvalidSectorError(ValueError):
    pass


def normalize_sector(value: str | None, *, current: str | None = None) -> str | None:
    """The canonical spelling of `value`, or None when blank (an unset sector stays unset).

    A value that already matches what the company has stored is accepted untouched, so a company
    holding a legacy free-text industry can still be edited without being forced to pick a sector
    first. Anything else outside the list is rejected.
    """
    cleaned = (value or "").strip()
    if not cleaned:
        return None
    canonical = _BY_LOWER.get(cleaned.lower())
    if canonical is not None:
        return canonical
    if current is not None and cleaned == current:
        return cleaned
    raise InvalidSectorError(
        f"'{cleaned}' is not a valid sector. Choose one of: {', '.join(SECTORS)}."
    )

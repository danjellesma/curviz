"""A small stand-in for the removed ``Dataset.report``, built on ``Dataset.query``.

Tests that only want a total, a date range or a per-dimension breakdown use this instead
of spelling out a ``QuerySpec`` each time.
"""

from curviz.query import Filter, QuerySpec

BREAKDOWNS = ("service", "account", "region", "charge_type")


def report(
    dataset,
    filters: dict[str, str] | None = None,
    measure: str | None = None,
    show_credits: bool = True,
    show_marketplace: bool = True,
) -> dict:
    """Total, range, line items and breakdowns (cost desc, then name) for ``filters``."""
    base = dict(
        measure=measure,
        filters=tuple(Filter(k, "in", (v,)) for k, v in (filters or {}).items()),
        include_credits=show_credits,
        include_marketplace=show_marketplace,
    )
    result = dataset.query(QuerySpec(**base))
    breakdowns = {}
    for name in BREAKDOWNS:
        if name != "service" and name not in dataset.has:
            continue
        rows = dataset.query(QuerySpec(**base, group_by=(name,)))["rows"]
        breakdowns[name] = sorted(
            ({"name": r[0], "cost": r[1]} for r in rows), key=lambda r: (-r["cost"], r["name"])
        )
    return {
        "measure": result["measure"],
        "total": result["total"]["cost"],
        "start": result["start"],
        "end": result["end"],
        "line_items": result["total"]["line_items"],
        "breakdowns": breakdowns,
    }

"""Build the parameterised SQL behind the explorer's aggregate queries.

Security model: the SQL text is assembled only from the module-level whitelist dicts
below, so no identifier (column, table, ``date_trunc`` unit, step or ``order by``
expression) ever comes from a request. Every user value -- filter values, tag keys,
dates and the kept top groups -- is handed to DuckDB as a bound ``?`` parameter, appended in the
same textual order as its placeholder.
"""

from __future__ import annotations

import datetime as dt
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from curviz.dimensions import DIMENSIONS

Clauses = tuple[list[str], list]  # conditions to join with AND, and their params in order

GroupKey = str  # a dimension name from DIMENSIONS, or "tag:<key>"


@dataclass(frozen=True)
class Filter:
    key: GroupKey
    op: Literal["in", "not_in"]
    values: tuple[str, ...]


@dataclass(frozen=True)
class QuerySpec:
    measure: str | None = None
    start: dt.date | None = None
    end: dt.date | None = None
    filters: tuple[Filter, ...] = ()
    include_credits: bool = True
    include_marketplace: bool = True
    group_by: tuple[GroupKey, ...] = ()
    granularity: Literal["none", "day", "week", "month"] = "none"
    top_n: int | None = None
    rank_over: Literal["dataset", "selection"] = "dataset"
    # Narrows the ranking, whatever `rank_over` is: a tab with a fixed scope ranks inside it.
    rank_filters: tuple[Filter, ...] = ()
    source: Literal["daily", "resources"] = "daily"


# Fixed identifier whitelists. Everything interpolated into SQL is looked up here by a
# name that has already been validated; the request never supplies the text itself.
DIMENSION_COLUMNS: dict[str, str] = {d.key: d.key for d in DIMENSIONS}
RESOURCE_COLUMNS: dict[str, str] = {
    "resource_id": "resource_id",
    **{d.key: d.key for d in DIMENSIONS if d.resources},
}

# "monthly" is internal (never a request's `source`): `Dataset.query` routes a query there
# when the monthly rollup of `daily` gives the same answer (chunk 8.1).
TABLES = {"daily": "daily", "monthly": "monthly", "resources": "resource_monthly"}
TIME_COLUMNS = {"daily": "day", "monthly": "month", "resources": "month"}
# The sources that have the columns of `daily` (dimensions, tags, usage amount, toggles).
DAILY_LIKE = ("daily", "monthly")
TRUNC_UNITS = {"day": None, "week": "week", "month": "month"}
STEP_INTERVALS = {"day": "1 day", "week": "1 week", "month": "1 month"}
FILTER_OPS = {"in": "in", "not_in": "not in"}
GRANULARITIES = ("none", "day", "week", "month")
RANK_OVER = ("dataset", "selection")
SOURCES = ("daily", "resources")
TOP_N_MAX = 50
FILTER_VALUES_MAX = 500
GROUP_BY_MAX = 2
UNTAGGED = "(untagged)"
OTHER = "Other"
TAG_PREFIX = "tag:"

_SPEC_FIELDS = frozenset(QuerySpec.__dataclass_fields__)
_FILTER_FIELDS = frozenset(Filter.__dataclass_fields__)
_STRING_FIELDS = {
    "granularity": "granularity must be one of none, day, week, month",
    "rank_over": "rank_over must be 'dataset' or 'selection'",
    "source": "source must be 'daily' or 'resources'",
}


def literal(value: str) -> str:
    """Quote a constant that is ours, never a request value."""
    return "'" + value.replace("'", "''") + "'"


def all_of(*parts: Clauses) -> Clauses:
    """Every condition of `parts`, with the params in the same textual order."""
    return [text for texts, _ in parts for text in texts], [v for _, values in parts for v in values]


def where(clauses: list[str]) -> str:
    """The text after `where`: every condition, or `true` when there is none."""
    return " and ".join(clauses) if clauses else "true"


def toggle_clauses(include_credits: bool, include_marketplace: bool) -> list[str]:
    """The SQL clauses that hide credits and marketplace spend, used by every query."""
    clauses = []
    if not include_credits:
        clauses.append("charge_type <> 'Credit'")
    if not include_marketplace:
        clauses.append("not marketplace")
    return clauses


def period_expression(source: str, granularity: str) -> str:
    """The SQL period column: the raw time column for days, else a truncated date."""
    column = TIME_COLUMNS[source]
    unit = TRUNC_UNITS[granularity]
    if unit is None:
        return column
    # DuckDB 2.0.1 returns TIMESTAMP from date_trunc on a DATE, so cast it back.
    return f"date_trunc('{unit}', {column})::date"


def region_sources(types: dict[str, str]) -> list[str]:
    """SQL for each place a line can name its region, best first; NULL where it is blank.

    `product_region_code` is blank on many usage lines, such as data transfer and global
    services. The product's `region` attribute (a key of the `product` map in CUR 2.0, a
    column in legacy CUR) and the ends of a transfer name it there. `types` maps the
    export's columns to their DuckDB types.
    """
    found = []
    if "product_region_code" in types:
        found.append("nullif(product_region_code, '')")
    if types.get("product", "").startswith("MAP"):
        found.append("nullif(product['region'], '')")
    for column in ("product_region", "product_from_region_code", "product_to_region_code"):
        if column in types:
            found.append(f"nullif({column}, '')")
    return found


def dimension_expression(key: str, source: str) -> tuple[str, list]:
    """The SQL expression for a group/filter key, plus its params (a tag key)."""
    if key.startswith(TAG_PREFIX):
        if source not in DAILY_LIKE:
            raise ValueError(f"cannot use {key!r} with resource queries")
        return f"coalesce(tags[?], {literal(UNTAGGED)})", [key[len(TAG_PREFIX):]]
    columns = DIMENSION_COLUMNS if source in DAILY_LIKE else RESOURCE_COLUMNS
    if key not in columns:
        raise ValueError(f"unknown dimension {key!r}")
    return columns[key], []


def date_clauses(source: str, start: dt.date | None, end: dt.date | None) -> Clauses:
    """Inclusive date bounds; resource rows snap to whole months."""
    if source == "daily":
        ge = "day >= cast(? as date)"
        le = "day <= cast(? as date)"
    else:
        ge = "month >= date_trunc('month', cast(? as date))"
        le = "month <= date_trunc('month', cast(? as date))"
    clauses: list[str] = []
    params: list = []
    if start is not None:
        clauses.append(ge)
        params.append(start.isoformat())
    if end is not None:
        clauses.append(le)
        params.append(end.isoformat())
    return clauses, params


def filter_clauses(filters: tuple[Filter, ...], source: str) -> Clauses:
    """One clause per key and op, to be joined with AND.

    A row passes when every key it is filtered on has one of the `in` values (if any) and
    none of the `not_in` values, so an exclusion always narrows an inclusion.
    """
    merged: dict[tuple[str, str], list] = {}
    for item in filters:
        if item.op not in FILTER_OPS:
            raise ValueError("filter op must be 'in' or 'not_in'")
        merged.setdefault((item.key, item.op), []).extend(item.values)

    clauses: list[str] = []
    params: list = []
    for (key, op), values in merged.items():
        expression, expression_params = dimension_expression(key, source)
        placeholders = ", ".join("?" for _ in values)
        clauses.append(f"{expression} {FILTER_OPS[op]} ({placeholders})")
        params.extend(expression_params)
        params.extend(values)
    return clauses, params


def check_key(key: str, dataset_has: set[str], source: str) -> None:
    """Raise unless `key` names a column this source and export can show.

    Public so that `Dataset.values` applies exactly the same whitelist as a spec.
    """
    if not isinstance(key, str):
        raise ValueError("dimension keys must be strings")
    if source == "daily":
        if key == "service":  # always present, even when `has` does not list it
            return
        if key in DIMENSION_COLUMNS:
            if key not in dataset_has:
                raise ValueError(f"{key} is not in this export")
            return
        if key.startswith(TAG_PREFIX):
            if not key[len(TAG_PREFIX):]:
                raise ValueError("tag keys cannot be empty")
            if "tags" not in dataset_has:
                raise ValueError("this export has no tags")
            return
        raise ValueError(f"unknown dimension {key!r}")

    if "resources" not in dataset_has:
        raise ValueError("this export has no resource ids")
    if key not in RESOURCE_COLUMNS:
        raise ValueError(f"cannot use {key!r} with resource queries")
    if key not in ("service", "resource_id") and key not in dataset_has:
        if key in DIMENSION_COLUMNS:
            raise ValueError(f"{key} is not in this export")
        raise ValueError(f"unknown dimension {key!r}")


def validate_spec(spec: QuerySpec, dataset_has: set[str], measures: list[str]) -> None:
    """Raise ``ValueError`` unless `spec` is safe and answerable from this export.

    This is the single set of checks for both hand-built and parsed specs. For
    ``source="resources"`` the credits and marketplace toggles are ignored, because
    ``resource_monthly`` has neither column; the spec is not mutated.
    """
    if spec.measure is not None and spec.measure not in measures:
        raise ValueError(f"measure {spec.measure!r} is not available in this export")

    if spec.start is not None and spec.end is not None and spec.start > spec.end:
        raise ValueError("start is after end")

    if spec.source not in SOURCES:
        raise ValueError("source must be 'daily' or 'resources'")
    if spec.source == "resources" and "resources" not in dataset_has:
        # Checked before any group/filter key, so an empty resource spec is rejected too.
        raise ValueError("this export has no resource ids")
    if spec.granularity not in GRANULARITIES:
        raise ValueError("granularity must be one of none, day, week, month")
    if spec.rank_over not in RANK_OVER:
        raise ValueError("rank_over must be 'dataset' or 'selection'")

    if len(spec.group_by) > GROUP_BY_MAX:
        raise ValueError("group_by takes at most 2 keys")
    for key in spec.group_by:
        if not isinstance(key, str) or not key:
            raise ValueError("group keys must be non-empty strings")

    if spec.source == "resources" and spec.granularity not in ("none", "month"):
        raise ValueError("resource queries are monthly; use granularity 'month'")

    for key in spec.group_by:
        check_key(key, dataset_has, spec.source)
    for item in (*spec.filters, *spec.rank_filters):
        if not isinstance(item.key, str) or not item.key:
            raise ValueError("filter key must be a string")
        check_key(item.key, dataset_has, spec.source)

    for item in (*spec.filters, *spec.rank_filters):
        if not isinstance(item.op, str) or item.op not in FILTER_OPS:
            raise ValueError("filter op must be 'in' or 'not_in'")
        values = item.values
        if (
            not isinstance(values, (tuple, list))
            or not 1 <= len(values) <= FILTER_VALUES_MAX
            or not all(isinstance(value, str) for value in values)
        ):
            raise ValueError("filter values must be a list of 1 to 500 strings")

    if spec.top_n is not None:
        if (
            isinstance(spec.top_n, bool)
            or not isinstance(spec.top_n, int)
            or not 1 <= spec.top_n <= TOP_N_MAX
        ):
            raise ValueError("top_n must be a number from 1 to 50")
        if not spec.group_by:
            raise ValueError("top_n needs a group by")

    if not isinstance(spec.include_credits, bool):
        raise ValueError("include_credits must be true or false")
    if not isinstance(spec.include_marketplace, bool):
        raise ValueError("include_marketplace must be true or false")


def _date(raw: dict, name: str) -> dt.date | None:
    value = raw.get(name)
    if value is None:
        return None
    if isinstance(value, str):
        try:
            return dt.date.fromisoformat(value)
        except ValueError:
            pass
    raise ValueError(f"{name} must be a date like 2026-07-01")


def _filters(raw: dict, name: str) -> tuple[Filter, ...]:
    items = raw.get(name, [])
    if not isinstance(items, list):
        raise ValueError(f"{name} must be a list")
    filters: list[Filter] = []
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("each filter must be an object with key, op and values")
        for key in item:
            if key not in _FILTER_FIELDS:
                raise ValueError(f"unknown filter option {key!r}")
        key = item.get("key")
        if not isinstance(key, str):
            raise ValueError("filter key must be a string")
        values = item.get("values")
        if not isinstance(values, list) or not all(isinstance(v, str) for v in values):
            raise ValueError("filter values must be a list of 1 to 500 strings")
        # op, its membership and the value count are checked by validate_spec.
        filters.append(Filter(key, item.get("op"), tuple(values)))
    return tuple(filters)


def parse_spec(raw: dict, dataset_has: set[str], measures: list[str]) -> QuerySpec:
    """Coerce a JSON-decoded object into a validated :class:`QuerySpec`."""
    if not isinstance(raw, dict):
        raise ValueError("the query must be an object")
    for key in raw:
        if key not in _SPEC_FIELDS:
            raise ValueError(f"unknown option {key!r}")

    measure = raw.get("measure")
    if measure is not None and not isinstance(measure, str):
        raise ValueError("measure must be a string")

    filters = _filters(raw, "filters")
    rank_filters = _filters(raw, "rank_filters")

    group_by = raw.get("group_by", [])
    if not isinstance(group_by, list) or not all(isinstance(key, str) for key in group_by):
        raise ValueError("group_by must be a list of at most 2 dimension names")

    top_n = raw.get("top_n")
    if top_n is not None and (isinstance(top_n, bool) or not isinstance(top_n, int)):
        raise ValueError("top_n must be a number from 1 to 50")

    for name, message in _STRING_FIELDS.items():
        value = raw.get(name)
        if value is not None and not isinstance(value, str):
            raise ValueError(message)

    toggles: dict[str, bool] = {}
    for name in ("include_credits", "include_marketplace"):
        value = raw.get(name, True)
        if not isinstance(value, bool):
            raise ValueError(f"{name} must be true or false")
        toggles[name] = value

    spec = QuerySpec(
        measure=measure,
        start=_date(raw, "start"),
        end=_date(raw, "end"),
        filters=filters,
        include_credits=toggles["include_credits"],
        include_marketplace=toggles["include_marketplace"],
        group_by=tuple(group_by),
        granularity=raw.get("granularity", "none"),
        top_n=top_n,
        rank_over=raw.get("rank_over", "dataset"),
        rank_filters=rank_filters,
        source=raw.get("source", "daily"),
    )
    validate_spec(spec, dataset_has, measures)
    return spec


def _toggles(spec: QuerySpec) -> Clauses:
    if spec.source not in DAILY_LIKE:  # `resource_monthly` has neither column
        return [], []
    return toggle_clauses(spec.include_credits, spec.include_marketplace), []


def selection_clauses(spec: QuerySpec) -> Clauses:
    """The dates, credits and marketplace toggles and filters of `spec`."""
    return all_of(
        date_clauses(spec.source, spec.start, spec.end),
        _toggles(spec),
        filter_clauses(spec.filters, spec.source),
    )


def _ranking_clauses(spec: QuerySpec) -> Clauses:
    """The ranking selection: toggles and ``rank_filters``, with ``selection`` also dates and filters."""
    ranked = filter_clauses(spec.rank_filters, spec.source)
    if spec.rank_over == "selection":
        return all_of(selection_clauses(spec), ranked)
    return all_of(_toggles(spec), ranked)


def _select(expressions: list[str]) -> str:
    """A select list, one expression per line, for a CTE body."""
    return "    select " + ",\n           ".join(expressions)


def _has_period(spec: QuerySpec) -> bool:
    return spec.granularity != "none"


def _keys(spec: QuerySpec) -> list[str]:
    """The names of the group columns inside the query: k0, k1."""
    return [f"k{index}" for index in range(len(spec.group_by))]


def _amounts(spec: QuerySpec) -> list[str]:
    """The summed columns of the answer. Only the daily tables have a usage amount."""
    return ["cost", *(["usage_amount"] if spec.source in DAILY_LIKE else []), "line_items"]


def _span_cte(spec: QuerySpec) -> tuple[str, list]:
    """The first and last day of the answer: the range asked for, else the data's own."""
    table, column = TABLES[spec.source], TIME_COLUMNS[spec.source]
    text = (
        "span as (\n"
        f"    select coalesce(cast(? as date), (select min({column}) from {table})) as lo,\n"
        f"           coalesce(cast(? as date), (select max({column}) from {table})) as hi\n"
        ")"
    )
    return text, [day.isoformat() if day else None for day in (spec.start, spec.end)]


def _periods_cte(spec: QuerySpec) -> tuple[str, list]:
    """Every period of the span, so that one without costs still gets a row."""
    unit = TRUNC_UNITS[spec.granularity] or spec.granularity  # "day" for the raw column
    step = STEP_INTERVALS[spec.granularity]
    text = (
        "periods as (\n"
        f"    select cast(date_trunc('{unit}', span.lo) + (t.i * interval '{step}') as date) "
        "as period\n"
        f"    from span, range(0, coalesce(date_diff('{unit}', span.lo, span.hi), 0) + 1) "
        "as t(i)\n"
        "    where span.lo is not null and span.hi is not null\n"
        ")"
    )
    return text, []


def _base_cte(spec: QuerySpec, measure_column: str) -> tuple[str, list]:
    """The selected rows, with their period and group keys."""
    expressions: list[str] = []
    params: list = []
    if _has_period(spec):
        expressions.append(f"{period_expression(spec.source, spec.granularity)} as period")
    for name, key in zip(_keys(spec), spec.group_by):
        text, values = dimension_expression(key, spec.source)
        expressions.append(f"{text} as {name}")
        params.extend(values)
    expressions.append(f"{measure_column} as cost")
    expressions.extend(_amounts(spec)[1:])
    clauses, values = selection_clauses(spec)
    text = (
        f"base as (\n{_select(expressions)}\n"
        f"    from {TABLES[spec.source]}\n    where {where(clauses)}\n)"
    )
    return text, params + values


def _agg_cte(spec: QuerySpec, ranking: Sequence[str]) -> tuple[str, list]:
    """The sums per period and group, with the groups past the first `top_n` as "Other"."""
    grouped = ["period"] if _has_period(spec) else []
    grouped.extend(_keys(spec))
    expressions = list(grouped)
    params: list = []
    if spec.top_n is not None and spec.group_by:
        params = list(ranking[: spec.top_n])
        test = f"k0 in ({', '.join('?' for _ in params)})" if params else "false"
        expressions[grouped.index("k0")] = (
            f"case when {test} then k0 else {literal(OTHER)} end as k0"
        )
    expressions.extend(f"coalesce(sum({name}), 0) as {name}" for name in _amounts(spec))
    text = f"agg as (\n{_select(expressions)}\n    from base\n"
    if grouped:
        text += f"    group by {', '.join(str(n) for n in range(1, len(grouped) + 1))}\n"
    return text + ")", params


def _groups_cte(spec: QuerySpec) -> tuple[str, list]:
    return f"groups as (\n    select distinct {', '.join(_keys(spec))} from agg\n)", []


def _final_select(spec: QuerySpec) -> str:
    """The answer: a row for every period and group, 0 where `agg` has none."""
    amounts = _amounts(spec)
    frames = []  # (table, alias, its key columns)
    if _has_period(spec):
        frames.append(("periods", "p", ["period"]))
    if spec.group_by:
        frames.append(("groups", "g", _keys(spec)))
    if not frames:
        return f"select {', '.join(f'a.{name}' for name in amounts)}\nfrom agg a"

    columns = [(alias, name) for _, alias, names in frames for name in names]
    keys = [f"{alias}.{name}" for alias, name in columns]
    output = keys + [f"coalesce(a.{name}, 0) as {name}" for name in amounts]
    source = "\ncross join ".join(f"{table} {alias}" for table, alias, _ in frames)
    joined = " and ".join(f"a.{name} = {alias}.{name}" for alias, name in columns)
    return (
        f"select {', '.join(output)}\n"
        f"from {source}\n"
        f"left join agg a on {joined}\n"
        f"order by {', '.join(keys)}"
    )


def build_sql(
    spec: QuerySpec, measure_column: str, ranking: Sequence[str] = ()
) -> tuple[str, list]:
    """The zero-filled aggregate query for `spec`, with its bound params.

    `ranking` is the result of `build_ranking_sql`, best first; with `top_n` the groups past
    its first `top_n` entries are folded into "Other".

    Each CTE comes with the params of its own text, and both are joined in the same order, so
    the positional ``?`` placeholders stay aligned.
    """
    ctes = [_span_cte(spec), _periods_cte(spec)] if _has_period(spec) else []
    ctes += [_base_cte(spec, measure_column), _agg_cte(spec, ranking)]
    if spec.group_by:
        ctes.append(_groups_cte(spec))
    sql = "with " + ",\n".join(text for text, _ in ctes) + "\n" + _final_select(spec)
    return sql, [value for _, values in ctes for value in values]


def build_ranking_sql(
    spec: QuerySpec, measure_column: str, limit: int | None = None
) -> tuple[str, list]:
    """The ordered group ranking used for stable colors: each value, its cost and how many
    values there are. `limit` keeps only the first rows; the count still covers them all.
    """
    if not spec.group_by:
        raise ValueError("ranking needs a group by")
    expression, expression_params = dimension_expression(spec.group_by[0], spec.source)
    clauses, params = _ranking_clauses(spec)
    sql = (
        f"select {expression} as k0, sum({measure_column}) as cost, count(*) over () as found\n"
        f"from {TABLES[spec.source]}\n"
        f"where {where(clauses)}\n"
        "group by 1\n"
        "order by cost desc, k0"
    )
    params = expression_params + params
    if limit is not None:
        sql += "\nlimit ?"
        params.append(limit)
    return sql, params


def build_total_sql(spec: QuerySpec, measure_column: str) -> tuple[str, list]:
    """The overall total for the same selection `build_sql` uses."""
    clauses, params = selection_clauses(spec)
    sql = (
        f"select coalesce(sum({measure_column}), 0) as cost, "
        "coalesce(sum(line_items), 0) as line_items\n"
        f"from {TABLES[spec.source]}\n"
        f"where {where(clauses)}"
    )
    return sql, params

"""The cost waterfall from public on-demand cost to net amortized cost (chunk 6.2).

Everything is read from `daily`, per charge type, so the Discounts tab needs no table of
its own. The steps are defined on the net amortized measure, the one the waterfall ends
on, and they add up to it by construction: the named steps are exact differences, and
whatever they do not explain is reported as its own `other` step rather than hidden.

Per charge type `t`, with `P` the public on-demand cost, `A` the amortized cost and `N` the
net amortized cost (the same `daily` columns every other tab sums):

    covered  = DiscountedUsage, SavingsPlanCoveredUsage    (usage a commitment absorbed)
    unused   = RIFee, SavingsPlanRecurringFee               (commitment cost no usage absorbed)
    usage    = Usage
    discount = any type ending in "Discount" (EdpDiscount, BundledDiscount, ...)

    start                 = P(usage) + P(covered)
    commitment savings    = A(covered) - P(covered)          (negative)
    unused commitment     = A(unused)                        (positive)
    discounts             = N(usage) - P(usage)              rates below public on-demand
                          + N(covered) - A(covered)          net discounts on covered usage
                          + N(unused) - A(unused)            net discounts on commitment fees
                          + N(discount lines)
    credits, refunds, tax = N(Credit), N(Refund), N(Tax)
    other                 = N(everything else), as the residual: net amortized - all of the above

`commitment savings` is 6.1's `savings` (on-demand equivalent minus effective cost of the
covered usage, `curviz.commitments.savings`) and `unused commitment` is 6.1's `unused_cost`,
so the two tabs quote the same numbers. One difference: a covered or usage row with no public
on-demand cost (a Marketplace line, say) counts at its own amortized cost as its on-demand
equivalent, so it adds nothing to savings or discounts instead of looking like a loss. That
fallback is applied per `daily` row (one day and dimension combination), not per line item.

Net amortized cost follows `data.NET_AMORTIZED`: it is 0 for the discount charge types, whose
amounts are already folded into the usage lines' net cost, and for SavingsPlanNegation and
SavingsPlanUpfrontFee. A plain `Fee` (support, say) is not itemised above, so it lands in `other`.
"""

from __future__ import annotations

from curviz.query import QuerySpec, date_clauses, filter_clauses, toggle_clauses

USAGE_TYPES = ("Usage",)
COVERED_TYPES = ("DiscountedUsage", "SavingsPlanCoveredUsage")
UNUSED_TYPES = ("RIFee", "SavingsPlanRecurringFee")
# Charge types whose public on-demand cost is the waterfall's starting point.
ON_DEMAND_TYPES = USAGE_TYPES + COVERED_TYPES

# Below this a leftover is float noise from summing, not a real step.
RESIDUAL_EPSILON = 1e-6

STEP_LABELS = {
    "on_demand": "Public on-demand cost",
    "commitment_savings": "Commitment savings",
    "unused_commitment": "Unused commitment",
    "discounts": "Discounts and rates",
    "credits": "Credits",
    "refunds": "Refunds",
    "tax": "Tax",
    "other": "Other charges",
    "net_amortized": "Net amortized cost",
}


def is_discount_line(charge_type: str) -> bool:
    return charge_type.endswith("Discount")


def waterfall(rows: list[dict]) -> dict:
    """The waterfall steps for per-charge-type `rows`.

    Each row has `charge_type`, `on_demand` (public on-demand cost of the usage-like types,
    else 0), `amortized` and `net_amortized`. Returns `{"steps": [...], "net_amortized": n}`
    where steps run from the `total` step "on_demand" through `delta` steps to the `total`
    step "net_amortized"; each has `id`, `label`, `kind` and `value`, and the delta values
    add to `net_amortized - on_demand`. `other` is present only when something is left over.
    """

    def total(field: str, types) -> float:
        return sum(float(r[field]) for r in rows if r["charge_type"] in types)

    on_demand = total("on_demand", USAGE_TYPES) + total("on_demand", COVERED_TYPES)
    net_total = sum(float(r["net_amortized"]) for r in rows)
    discount_lines = [r["charge_type"] for r in rows if is_discount_line(r["charge_type"])]

    deltas = {
        "commitment_savings": total("amortized", COVERED_TYPES) - total("on_demand", COVERED_TYPES),
        "unused_commitment": total("amortized", UNUSED_TYPES),
        "discounts": (
            total("net_amortized", USAGE_TYPES)
            - total("on_demand", USAGE_TYPES)
            + total("net_amortized", COVERED_TYPES)
            - total("amortized", COVERED_TYPES)
            + total("net_amortized", UNUSED_TYPES)
            - total("amortized", UNUSED_TYPES)
            + total("net_amortized", discount_lines)
        ),
        "credits": total("net_amortized", ("Credit",)),
        "refunds": total("net_amortized", ("Refund",)),
        "tax": total("net_amortized", ("Tax",)),
    }
    other = net_total - on_demand - sum(deltas.values())
    if abs(other) > RESIDUAL_EPSILON:
        deltas["other"] = other

    steps = [{"id": "on_demand", "label": STEP_LABELS["on_demand"], "kind": "total", "value": on_demand}]
    steps += [
        {"id": step, "label": STEP_LABELS[step], "kind": "delta", "value": value}
        for step, value in deltas.items()
    ]
    steps.append(
        {"id": "net_amortized", "label": STEP_LABELS["net_amortized"], "kind": "total", "value": net_total}
    )
    return {"steps": steps, "net_amortized": net_total}


def charge_type_sql(spec: QuerySpec) -> tuple[str, list]:
    """Per charge type: the on-demand basis, amortized and net amortized cost of `spec`'s
    selection (date range, filters, credits and marketplace toggles of every other query)."""
    clauses, params = date_clauses("daily", spec.start, spec.end)
    clauses.extend(toggle_clauses(spec.include_credits, spec.include_marketplace))
    texts, values = filter_clauses(spec.filters, "daily")
    clauses.extend(texts)
    params.extend(values)
    types = ", ".join("'" + t + "'" for t in ON_DEMAND_TYPES)  # our constants, never a request value
    sql = (
        "select charge_type,\n"
        f"       coalesce(sum(case when charge_type in ({types}) then\n"
        "           case when public_on_demand_cost > 0 then public_on_demand_cost\n"
        "                else cost_amortized end\n"
        "           else 0 end), 0) as on_demand,\n"
        "       coalesce(sum(cost_amortized), 0) as amortized,\n"
        "       coalesce(sum(cost_net_amortized), 0) as net_amortized\n"
        "from daily\n"
        f"where {' and '.join(clauses) if clauses else 'true'}\n"
        "group by charge_type\n"
        "order by charge_type"
    )
    return sql, params

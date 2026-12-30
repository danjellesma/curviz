"""The dimensions costs can be grouped and filtered by: the one list the loader, the summary
tables and the query builder all read.

To add a dimension that is a column of the export, add its line here and bump
`cache.CACHE_VERSION`. A derived one (no `source`) also needs its expression in `sql/daily.sql`.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Dimension:
    key: str  # the name in a request, and the column in the summary tables
    label: str
    source: str | None  # the billing column it is read from; None when it is derived
    resources: bool = False  # whether `resource_monthly` keeps it too


# In display order.
DIMENSIONS = (
    Dimension("service", "Service", "line_item_product_code", resources=True),
    Dimension("account", "Account", "line_item_usage_account_id", resources=True),
    Dimension("region", "Region", "product_region_code", resources=True),
    Dimension("charge_type", "Charge type", "line_item_line_item_type"),
    Dimension("account_name", "Account name", "line_item_usage_account_name"),
    Dimension("payer_account", "Payer account", "bill_payer_account_id"),
    Dimension("usage_type", "Usage type", "line_item_usage_type", resources=True),
    Dimension("operation", "Operation", "line_item_operation"),
    Dimension("product_family", "Product family", "product_product_family"),
    Dimension("instance_type", "Instance type", "product_instance_type"),
    Dimension("purchase_option", "Purchase option", None),
    Dimension("pricing_term", "Pricing term", "pricing_term"),
    Dimension("billing_entity", "Billing entity", "bill_billing_entity"),
)

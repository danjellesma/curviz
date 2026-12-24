"""Write a deterministic CUR 2.0 demo export (plan chunk 0.1).

Usage::

    uv run curviz --demo                                   # generate once, then open the page
    uv run python scripts/make_demo_data.py /tmp/curviz-demo

The layout is the one a real Cost and Usage Report 2.0 export uses::

    data/BILLING_PERIOD=YYYY-MM/curviz-demo-NNNNN.parquet
    metadata/BILLING_PERIOD=YYYY-MM/curviz-demo-Manifest.json

Thirteen billing periods ending with November 2026 (the last full month of the
fixed date the plan names), six accounts, four regions, fifteen services and
every line item type the amortized cost formulas read. Nothing here is random:
DuckDB's ``hash()`` of the row's keys drives every choice, so two runs write
byte-identical files. A line item is one (day x service/usage type x account x
region x resource) aggregate rather than one resource-hour, which is how a bill
this size fits under two million rows.
"""

from __future__ import annotations

import argparse
import calendar
import json
import shutil
import sys
import tempfile
import time
from pathlib import Path

import duckdb

# The last billing period the demo covers: November 2026 is a full month.
LAST_MONTH = (2026, 11)
MONTHS = 13

EMPTY_TAGS = "'{}'::map(varchar, varchar)"

# account id, name, payer id, payer name, how often it uses a service (%),
# and how much bigger its workloads are than the base usage amount.
ACCOUNTS = [
    ("111111111111", "Acme Production", "999999999999", "Acme Holdings", 95, 2.0),
    ("222222222222", "Acme Staging", "999999999999", "Acme Holdings", 80, 0.5),
    ("333333333333", "Beta Analytics", "999999999999", "Acme Holdings", 90, 1.3),
    ("444444444444", "Beta Sandbox", "888888888888", "Beta Media Group", 40, 0.2),
    ("555555555555", "Gamma Media", "888888888888", "Beta Media Group", 75, 0.8),
    ("666666666666", "Gamma Research", "888888888888", "Beta Media Group", 60, 0.4),
]

# region code, availability zone, product location
REGIONS = [
    ("us-east-1", "us-east-1a", "US East (N. Virginia)"),
    ("us-west-2", "us-west-2a", "US West (Oregon)"),
    ("eu-west-1", "eu-west-1a", "EU (Ireland)"),
    ("ap-southeast-1", "ap-southeast-1a", "Asia Pacific (Singapore)"),
]

# service, family, usage type, operation, instance type, instance family, unit,
# rate per unit, usage per day, days the unit covers, replicas per account and
# region, percent of regions that use it, commitment kind ('sp', 'ri', 'both'
# or ''), resource id prefix.
SERVICES = [
    ("AmazonEC2", "Compute Instance", "BoxUsage:m5.large", "RunInstances", "m5.large", "m5",
     "Hrs", 0.096, 2600.0, 1, 4, 80, "both", "i-"),
    ("AmazonEC2", "Compute Instance", "BoxUsage:c5.xlarge", "RunInstances", "c5.xlarge", "c5",
     "Hrs", 0.17, 1500.0, 1, 2, 70, "both", "i-"),
    ("AmazonEC2", "Compute Instance", "BoxUsage:t3.medium", "RunInstances", "t3.medium", "t3",
     "Hrs", 0.0416, 18000.0, 1, 1, 35, "", "i-"),
    ("AmazonEC2", "Compute Instance", "BoxUsage:t3.large", "RunInstances", "t3.large", "t3",
     "Hrs", 0.0832, 1650.0, 1, 2, 35, "sp", "i-"),
    ("AmazonEC2", "Compute Instance", "BoxUsage:m5.2xlarge", "RunInstances", "m5.2xlarge", "m5",
     "Hrs", 0.384, 2700.0, 1, 1, 35, "ri", "i-"),
    ("AmazonEC2", "Compute Instance", "BoxUsage:m6i.xlarge", "RunInstances", "m6i.xlarge", "m6i",
     "Hrs", 0.192, 2900.0, 1, 2, 35, "both", "i-"),
    ("AmazonEC2", "Compute Instance", "BoxUsage:c6g.large", "RunInstances", "c6g.large", "c6g",
     "Hrs", 0.068, 2750.0, 1, 2, 35, "sp", "i-"),
    ("AmazonEC2", "Compute Instance", "BoxUsage:r5.xlarge", "RunInstances", "r5.xlarge", "r5",
     "Hrs", 0.252, 2050.0, 1, 2, 35, "both", "i-"),
    ("AmazonEC2", "Compute Instance", "BoxUsage:r6g.2xlarge", "RunInstances", "r6g.2xlarge",
     "r6g", "Hrs", 0.336, 1500.0, 1, 1, 35, "ri", "i-"),
    ("AmazonEC2", "Compute Instance", "BoxUsage:g5.xlarge", "RunInstances", "g5.xlarge", "g5",
     "Hrs", 1.006, 225.0, 1, 2, 35, "", "i-"),
    ("AmazonEC2", "Compute Instance", "BoxUsage:i3.large", "RunInstances", "i3.large", "i3",
     "Hrs", 0.156, 625.0, 1, 2, 35, "ri", "i-"),
    ("AmazonEC2", "Compute Instance", "BoxUsage:m7g.large", "RunInstances", "m7g.large", "m7g",
     "Hrs", 0.0816, 7300.0, 1, 1, 35, "sp", "i-"),
    ("AmazonEC2", "Compute Instance", "SpotUsage:m5.large", "RunInstances:SV001", "m5.large",
     "m5", "Hrs", 0.029, 9500.0, 1, 1, 35, "", "i-"),
    ("AmazonEC2", "Compute Instance", "SpotUsage:c5.xlarge", "RunInstances:SV001", "c5.xlarge",
     "c5", "Hrs", 0.051, 2700.0, 1, 1, 35, "", "i-"),
    ("AmazonEC2", "Compute Instance", "SpotUsage:c6g.large", "RunInstances:SV001", "c6g.large",
     "c6g", "Hrs", 0.0204, 2100.0, 1, 1, 20, "", "i-"),
    ("AmazonEC2", "Compute Instance", "SpotUsage:g5.xlarge", "RunInstances:SV001", "g5.xlarge",
     "g5", "Hrs", 0.302, 500.0, 1, 1, 25, "", "i-"),
    ("AmazonEC2", "Storage", "EBS:VolumeUsage.gp3", "CreateVolume", None, None, "GB-Mo", 0.08,
     26000.0, 30, 2, 60, "", "vol-"),
    ("AmazonS3", "Storage", "TimedStorage-ByteHrs", "PutObject", None, None, "GB-Mo", 0.023,
     160000.0, 30, 2, 70, "", "bucket-"),
    ("AmazonS3", "API Request", "Requests-Tier1", "GetObject", None, None, "Requests", 0.0000004,
     22000000.0, 1, 2, 70, "", "bucket-"),
    ("AmazonS3", "Data Transfer", "DataTransfer-Out-Bytes", "GetObject", None, None, "GB", 0.09,
     4000.0, 1, 1, 70, "", "bucket-"),
    ("AmazonRDS", "Database Instance", "InstanceUsage:db.r5.large", "CreateDBInstance",
     "db.r5.large", "db.r5", "Hrs", 0.24, 1600.0, 1, 2, 70, "ri", "db-"),
    ("AmazonRDS", "Storage", "RDS:StorageUsage", "CreateVolume", None, None, "GB-Mo", 0.115,
     12000.0, 30, 1, 60, "", "db-"),
    ("AmazonCloudFront", "Data Transfer", "DataTransfer-Out-Bytes", "GetDistribution", None,
     None, "GB", 0.085, 5200.0, 1, 2, 70, "", "dist-"),
    ("AmazonDynamoDB", "Database Storage", "TimedStorage-ByteHrs", "PutItem", None, None,
     "GB-Mo", 0.25, 9000.0, 30, 1, 55, "", "ddb-"),
    ("AmazonDynamoDB", "Throughput", "WriteRequestUnits", "PutItem", None, None, "RCU",
     0.00000125, 30000000.0, 1, 1, 55, "", "ddb-"),
    ("AWSLambda", "Requests", "Requests", "Invoke", None, None, "Requests", 0.0000002, 60000000.0,
     1, 1, 70, "sp", "fn-"),
    ("AWSLambda", "Compute", "GB-Second", "Invoke", None, None, "GB-Second", 0.0000166667,
     260000.0, 1, 1, 70, "sp", "fn-"),
    ("AmazonElastiCache", "Node", "NodeUsage:cache.r6g.large", "CreateCacheCluster",
     "cache.r6g.large", "cache.r6g", "Hrs", 0.1136, 900.0, 1, 1, 70, "ri", "cache-"),
    ("AmazonEKS", "Cluster", "AmazonEKS-Hours:perCluster", "CreateCluster", None, None, "Hrs",
     0.10, 480.0, 1, 1, 70, "", "cluster-"),
    ("AWSFargate", "Compute", "vCPU-Hours", "RunTask", None, None, "Hrs", 0.04048, 3200.0, 1, 1,
     70, "sp", "task-"),
    ("AWSFargate", "Memory", "GB-Hours", "RunTask", None, None, "GB-Hours", 0.004445, 6400.0, 1,
     1, 70, "sp", "task-"),
    ("AmazonSQS", "API Request", "Requests", "SendMessage", None, None, "Requests", 0.0000004,
     12000000.0, 1, 1, 60, "", "queue-"),
    ("AmazonSNS", "API Request", "Requests", "Publish", None, None, "Requests", 0.0000005,
     6000000.0, 1, 1, 60, "", "topic-"),
    ("AmazonCloudWatch", "Metrics", "MetricMonitorUsage", "PutMetricData", None, None,
     "Metrics", 0.30, 900.0, 30, 1, 60, "", "cw-"),
    ("AmazonRoute53", "DNS", "HostedZone", "CreateHostedZone", None, None, "HostedZone", 0.50,
     120.0, 30, 1, 50, "", "zone-"),
    ("AmazonRoute53", "DNS", "DNS-Queries", "ResolveQuery", None, None, "Queries", 0.0000004,
     3000.0, 1, 1, 50, "", "zone-"),
    ("AmazonVPC", "NAT Gateway", "NatGateway-Hours", "CreateNatGateway", None, None, "Hrs",
     0.045, 240.0, 1, 2, 60, "", "nat-"),
    ("AmazonVPC", "NAT Gateway", "NatGateway-Bytes", "CreateNatGateway", None, None, "GB",
     0.045, 8000.0, 1, 2, 60, "", "nat-"),
    ("AWSMarketplace", "Marketplace Subscription", "DataDog-InfraHost", "Subscribe", None, None,
     "Hosts", 15.0, 700.0, 30, 1, 55, "", "mp-"),
]

# Spot usage is billed at its own rate; the public on-demand cost of a spot line is
# the on-demand rate (USD per hour) the spot price discounted.
SPOT_ON_DEMAND = {
    "SpotUsage:m5.large": 0.096,
    "SpotUsage:c5.xlarge": 0.17,
    "SpotUsage:c6g.large": 0.068,
    "SpotUsage:g5.xlarge": 1.006,
}

# Usage types that only start billing on this day (a later migration or expansion).
START_DATES = {
    "BoxUsage:m7g.large": "2026-06-01",
    "BoxUsage:r6g.2xlarge": "2026-03-01",
}

# The line item types the amortized cost formulas in curviz/data.py switch on.
CHARGE_TYPES = (
    "Usage",
    "Tax",
    "Credit",
    "Refund",
    "Fee",
    "DiscountedUsage",
    "RIFee",
    "SavingsPlanCoveredUsage",
    "SavingsPlanRecurringFee",
    "SavingsPlanNegation",
)

# The columns we write: the CUR 2.0 names, the types DuckDB stores them as, and
# the manifest's spelling of those types.
COLUMNS = [
    ("bill_bill_type", "varchar"),
    ("bill_billing_entity", "varchar"),
    ("bill_billing_period_start_date", "timestamp with time zone"),
    ("bill_billing_period_end_date", "timestamp with time zone"),
    ("bill_invoice_id", "varchar"),
    ("bill_invoicing_entity", "varchar"),
    ("bill_payer_account_id", "varchar"),
    ("bill_payer_account_name", "varchar"),
    ("line_item_availability_zone", "varchar"),
    ("line_item_blended_cost", "double"),
    ("line_item_currency_code", "varchar"),
    ("line_item_legal_entity", "varchar"),
    ("line_item_line_item_description", "varchar"),
    ("line_item_line_item_type", "varchar"),
    ("line_item_net_unblended_cost", "double"),
    ("line_item_net_unblended_rate", "varchar"),
    ("line_item_normalization_factor", "double"),
    ("line_item_normalized_usage_amount", "double"),
    ("line_item_operation", "varchar"),
    ("line_item_product_code", "varchar"),
    ("line_item_resource_id", "varchar"),
    ("line_item_tax_type", "varchar"),
    ("line_item_unblended_cost", "double"),
    ("line_item_unblended_rate", "varchar"),
    ("line_item_usage_account_id", "varchar"),
    ("line_item_usage_account_name", "varchar"),
    ("line_item_usage_amount", "double"),
    ("line_item_usage_end_date", "timestamp with time zone"),
    ("line_item_usage_start_date", "timestamp with time zone"),
    ("line_item_usage_type", "varchar"),
    ("pricing_currency", "varchar"),
    ("pricing_offering_class", "varchar"),
    ("pricing_public_on_demand_cost", "double"),
    ("pricing_public_on_demand_rate", "varchar"),
    ("pricing_purchase_option", "varchar"),
    ("pricing_term", "varchar"),
    ("pricing_unit", "varchar"),
    ("product_instance_family", "varchar"),
    ("product_instance_type", "varchar"),
    ("product_location", "varchar"),
    ("product_location_type", "varchar"),
    ("product_operation", "varchar"),
    ("product_pricing_unit", "varchar"),
    ("product_product_family", "varchar"),
    ("product_region_code", "varchar"),
    ("product_servicecode", "varchar"),
    ("product_sku", "varchar"),
    ("product_usagetype", "varchar"),
    ("reservation_amortized_upfront_cost_for_usage", "double"),
    ("reservation_amortized_upfront_fee_for_billing_period", "double"),
    ("reservation_availability_zone", "varchar"),
    ("reservation_effective_cost", "double"),
    ("reservation_end_time", "varchar"),
    ("reservation_net_amortized_upfront_cost_for_usage", "double"),
    ("reservation_net_amortized_upfront_fee_for_billing_period", "double"),
    ("reservation_net_effective_cost", "double"),
    ("reservation_net_recurring_fee_for_usage", "double"),
    ("reservation_net_unused_amortized_upfront_fee_for_billing_period", "double"),
    ("reservation_net_unused_recurring_fee", "double"),
    ("reservation_number_of_reservations", "varchar"),
    ("reservation_recurring_fee_for_usage", "double"),
    ("reservation_reservation_a_r_n", "varchar"),
    ("reservation_start_time", "varchar"),
    ("reservation_subscription_id", "varchar"),
    ("reservation_total_reserved_units", "varchar"),
    ("reservation_units_per_reservation", "varchar"),
    ("reservation_unused_amortized_upfront_fee_for_billing_period", "double"),
    ("reservation_unused_quantity", "double"),
    ("reservation_unused_recurring_fee", "double"),
    ("resource_tags", "map(varchar, varchar)"),
    ("savings_plan_amortized_upfront_commitment_for_billing_period", "double"),
    ("savings_plan_end_time", "varchar"),
    ("savings_plan_instance_type_family", "varchar"),
    ("savings_plan_net_amortized_upfront_commitment_for_billing_period", "double"),
    ("savings_plan_net_recurring_commitment_for_billing_period", "double"),
    ("savings_plan_net_savings_plan_effective_cost", "double"),
    ("savings_plan_offering_type", "varchar"),
    ("savings_plan_payment_option", "varchar"),
    ("savings_plan_purchase_term", "varchar"),
    ("savings_plan_recurring_commitment_for_billing_period", "double"),
    ("savings_plan_region", "varchar"),
    ("savings_plan_savings_plan_a_r_n", "varchar"),
    ("savings_plan_savings_plan_effective_cost", "double"),
    ("savings_plan_savings_plan_rate", "double"),
    ("savings_plan_start_time", "varchar"),
    ("savings_plan_total_commitment_to_date", "double"),
    ("savings_plan_used_commitment", "double"),
]

MANIFEST_TYPES = {
    "VARCHAR": "string",
    "DOUBLE": "double",
    "TIMESTAMP WITH TIME ZONE": "timestamp[us, tz=UTC]",
    "MAP(VARCHAR, VARCHAR)": "map<string, string>",
}


def month_starts(months: int = MONTHS) -> list[tuple[int, int]]:
    """The (year, month) of the last ``months`` billing periods, oldest first."""
    year, month = LAST_MONTH
    out = []
    for _ in range(months):
        out.append((year, month))
        month -= 1
        if month == 0:
            year, month = year - 1, 12
    return list(reversed(out))


def _load_dimensions(con: duckdb.DuckDBPyConnection) -> None:
    con.execute(
        "create table accounts (account_id varchar, account_name varchar, "
        "payer_account_id varchar, payer_account_name varchar, coverage int, scale double)"
    )
    con.executemany("insert into accounts values (?, ?, ?, ?, ?, ?)", ACCOUNTS)
    con.execute("create table regions (region varchar, az varchar, location varchar)")
    con.executemany("insert into regions values (?, ?, ?)", REGIONS)
    con.execute(
        "create table services (service varchar, family varchar, usage_type varchar, "
        "operation varchar, instance_type varchar, instance_family varchar, unit varchar, "
        "rate double, base_usage double, period_days int, replicas int, region_pct int, "
        "commitment varchar, resource_prefix varchar)"
    )
    con.executemany(
        "insert into services values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", SERVICES
    )
    con.execute(
        "create table service_meta (usage_type varchar, on_demand_rate double, start_date date)"
    )
    con.executemany(
        "insert into service_meta values (?, ?, cast(? as date))",
        [
            (usage_type, SPOT_ON_DEMAND.get(usage_type), START_DATES.get(usage_type))
            for usage_type in sorted(set(SPOT_ON_DEMAND) | set(START_DATES))
        ],
    )


def _build_day_facts(
    con: duckdb.DuckDBPyConnection, start: str, end: str, scale: int = 1
) -> None:
    """One row per resource per day, before a line item type is chosen.

    ``scale`` multiplies the replicas of every service, so the export grows without
    changing its dimensions; a scale of 1 writes exactly the standard demo.
    """
    con.execute(
        f"create table days as select unnest(generate_series("
        f"date '{start}', date '{end}', interval 1 day))::date as day"
    )
    # A resource's identity, size and tags are stable across days; only the
    # daily multipliers move. Every usage type keeps at least two accounts and
    # one region, whatever the hash filter says, so no type vanishes.
    con.execute(
        f"""
        create table combos as
        with account_pick as (
          select
            u.usage_type,
            a.account_id,
            row_number() over (
              partition by u.usage_type order by hash(u.usage_type || '|' || a.account_id)
            ) as rank
          from (select distinct usage_type from services) u
          cross join accounts a
        ),
        region_pick as (
          select
            u.usage_type,
            r.region,
            row_number() over (
              partition by u.usage_type order by hash(u.usage_type || '|' || r.region)
            ) as rank
          from (select distinct usage_type from services) u
          cross join regions r
        )
        select
          s.service, s.family, s.usage_type, s.operation, s.instance_type,
          s.instance_family, s.unit, s.rate, s.base_usage, s.period_days,
          s.commitment, s.replicas,
          sm.on_demand_rate, sm.start_date,
          a.account_id, a.account_name, a.payer_account_id, a.payer_account_name, a.scale,
          r.region, r.az, r.location,
          cast(u.i as int) as replica,
          s.resource_prefix || lower(substr(md5(
              'resource|' || s.usage_type || '|' || a.account_id || '|' || r.region
              || '|' || cast(u.i as varchar)), 1, 17)) as resource_id
        from services s
        join account_pick ap on ap.usage_type = s.usage_type
        join accounts a on a.account_id = ap.account_id
        join region_pick rp on rp.usage_type = s.usage_type
        join regions r on r.region = rp.region
        left join service_meta sm on sm.usage_type = s.usage_type
        cross join range(1, {7 * scale + 1}) u(i)
        where u.i <= s.replicas * {scale}
          and (ap.rank <= 2
               or (hash(s.usage_type || '|' || a.account_id) % 100) < a.coverage)
          and (rp.rank <= 1
               or (hash(s.usage_type || '|' || r.region) % 100) < s.region_pct)
        """
    )
    con.execute(
        f"""
        create table facts as
        with sized as (
          select
            c.*,
            d.day,
            c.base_usage
              * (0.85 + 0.30 * (hash(c.usage_type || c.account_id || c.region
                  || cast(c.replica as varchar) || '|size') % 1000) / 1000.0)
              * c.scale
              * case
                  when c.usage_type = 'BoxUsage:m5.large'
                    and d.day >= date '2026-06-01'
                    then greatest(0.65e0, 1.0e0
                      - 0.07e0 * datediff('month', date '2026-06-01', d.day))
                  when c.usage_type = 'BoxUsage:m7g.large'
                    then least(1.0e0, 0.45e0
                      + 0.11e0 * datediff('month', date '2026-06-01', d.day))
                  else 1.0e0
                end as usage_amount
          from combos c
          cross join days d
          where c.start_date is null or d.day >= c.start_date
        ),
        multiplied as (
          select
            *,
            case when dayofweek(day) in (0, 6) then 0.72 else 1.0 end
              * (1 + 0.035 * datediff('month', date '{start}', day))
              * (0.90 + 0.20 * (hash(service || account_id || region
                  || cast(replica as varchar) || cast(day as varchar)) % 1000) / 1000.0)
              as price_factor
          from sized
        ),
        priced as (
          select
            *,
            round(usage_amount * rate / period_days * price_factor, 4) as od_cost,
            round(usage_amount * coalesce(on_demand_rate, rate) / period_days
              * price_factor, 4) as public_cost
          from multiplied
        ),
        tagged as (
          select
            *,
            case when hash('tag|' || resource_id) % 100 < 70 then map(
              ['user_team', 'user_env', 'user_app', 'user_cost-center'],
              [ ['platform', 'data', 'media', 'research', 'security']
                  [1 + cast(hash('team|' || resource_id) % 5 as int)],
                ['prod', 'staging', 'dev'][1 + cast(hash('env|' || resource_id) % 3 as int)],
                ['api', 'web', 'batch', 'ml', 'ingest']
                  [1 + cast(hash('app|' || resource_id) % 5 as int)],
                ['cc-100', 'cc-200', 'cc-300', 'cc-400']
                  [1 + cast(hash('cc|' || resource_id) % 4 as int)] ])
            else {EMPTY_TAGS} end as tags
          from priced
        ),
        typed as (
          select
            *,
            case
              when commitment in ('sp', 'both')
                and hash('type|' || usage_type || account_id || region
                    || cast(replica as varchar) || cast(day as varchar)) % 100 < 30
                then 'SavingsPlanCoveredUsage'
              when commitment in ('ri', 'both')
                and hash('type|' || usage_type || account_id || region
                    || cast(replica as varchar) || cast(day as varchar)) % 100 < 55
                then 'DiscountedUsage'
              else 'Usage'
            end as charge_type
          from tagged
        )
        select
          *,
          case charge_type
            when 'DiscountedUsage' then round(od_cost * 0.60, 6)
            else od_cost
          end as unblended,
          case charge_type
            when 'DiscountedUsage' then round(od_cost * 0.60 * 0.93, 6)
            else round(od_cost * 0.93, 6)
          end as net_unblended,
          round(od_cost * 0.68, 6) as sp_effective,
          round(od_cost * 0.68 * 0.93, 6) as sp_net_effective,
          'arn:aws:savingsplans::' || account_id || ':savingsplan/'
            || lower(substr(md5('sp|' || account_id), 1, 32)) as sp_arn,
          case when instance_family is not null then
            'arn:' || lower(case service when 'AmazonRDS' then 'rds' else 'ec2' end)
            || ':' || region || ':' || account_id || ':reserved-instances/'
            || lower(substr(md5('ri|' || account_id || '|' || service || '|' || region), 1, 32))
          end as res_arn
        from typed
        """
    )
    # Covered usage also gets a negation line that removes the on-demand part,
    # so unblended cost comes out at the Savings Plan cost (as in a real CUR).
    con.execute(
        """
        create table facts_all as
        select * from facts
        union all by name
        select * replace (
            'SavingsPlanNegation' as charge_type,
            round(-od_cost * 0.32, 6) as unblended,
            round(-od_cost * 0.32 * 0.93, 6) as net_unblended,
            0.0 as sp_effective,
            0.0 as sp_net_effective,
            0.0 as usage_amount,
            0.0 as od_cost,
            0.0 as public_cost
          )
        from facts
        where charge_type = 'SavingsPlanCoveredUsage'
        """
    )


def _create_line_items(con: duckdb.DuckDBPyConnection) -> None:
    columns = ", ".join(f"{name} {kind}" for name, kind in COLUMNS)
    con.execute(f"create table line_items ({columns})")

    # One insert for every charge type the per-day facts can carry.
    con.execute(
        """
        insert into line_items by name
        select
          'Anniversary' as bill_bill_type,
          case when f.service = 'AWSMarketplace' then 'AWS Marketplace' else 'AWS' end
            as bill_billing_entity,
          date_trunc('month', f.day)::timestamptz as bill_billing_period_start_date,
          (date_trunc('month', f.day) + interval 1 month)::timestamptz
            as bill_billing_period_end_date,
          'INV-' || strftime(f.day, '%Y-%m') as bill_invoice_id,
          'Amazon Web Services, Inc.' as bill_invoicing_entity,
          f.payer_account_id as bill_payer_account_id,
          f.payer_account_name as bill_payer_account_name,
          f.az as line_item_availability_zone,
          f.unblended as line_item_blended_cost,
          'USD' as line_item_currency_code,
          'Amazon Web Services, Inc.' as line_item_legal_entity,
          case when f.usage_type like 'SpotUsage:%' then
            printf('$%.3f per Spot Linux %s Instance hour', f.rate, f.instance_type)
          else f.service || ' ' || f.family || ': ' || f.usage_type end
            as line_item_line_item_description,
          f.charge_type as line_item_line_item_type,
          f.net_unblended as line_item_net_unblended_cost,
          cast(round(case when f.usage_amount > 0 then f.net_unblended / f.usage_amount
                          else f.rate * 0.93 end, 8) as varchar)
            as line_item_net_unblended_rate,
          1.0 as line_item_normalization_factor,
          f.usage_amount as line_item_normalized_usage_amount,
          f.operation as line_item_operation,
          f.service as line_item_product_code,
          f.resource_id as line_item_resource_id,
          f.unblended as line_item_unblended_cost,
          cast(round(case when f.usage_amount > 0 then f.unblended / f.usage_amount
                          else f.rate end, 8) as varchar) as line_item_unblended_rate,
          f.account_id as line_item_usage_account_id,
          f.account_name as line_item_usage_account_name,
          f.usage_amount as line_item_usage_amount,
          (f.day + 1)::timestamptz as line_item_usage_end_date,
          f.day::timestamptz as line_item_usage_start_date,
          f.usage_type as line_item_usage_type,
          'USD' as pricing_currency,
          f.public_cost as pricing_public_on_demand_cost,
          cast(coalesce(f.on_demand_rate, f.rate) as varchar)
            as pricing_public_on_demand_rate,
          case f.charge_type
            when 'DiscountedUsage' then 'Reserved'
            when 'SavingsPlanCoveredUsage' then 'All Upfront'
            else case when f.usage_type like 'SpotUsage:%' then null else 'OnDemand' end
          end as pricing_term,
          f.unit as pricing_unit,
          case when f.charge_type = 'SavingsPlanCoveredUsage' then 'Partial Upfront' end
            as pricing_purchase_option,
          f.instance_family as product_instance_family,
          f.instance_type as product_instance_type,
          f.location as product_location,
          'AWS Region' as product_location_type,
          f.operation as product_operation,
          f.unit as product_pricing_unit,
          f.family as product_product_family,
          f.region as product_region_code,
          f.service as product_servicecode,
          upper(substr(md5(f.service || '|' || f.usage_type), 1, 12)) as product_sku,
          f.usage_type as product_usagetype,
          case when f.charge_type = 'DiscountedUsage' then round(f.unblended * 0.30, 6)
          end as reservation_amortized_upfront_cost_for_usage,
          case when f.charge_type = 'DiscountedUsage' then round(f.unblended * 0.30 * 0.93, 6)
          end as reservation_net_amortized_upfront_cost_for_usage,
          case when f.charge_type = 'DiscountedUsage' then f.az end
            as reservation_availability_zone,
          case when f.charge_type = 'DiscountedUsage' then f.unblended end
            as reservation_effective_cost,
          case when f.charge_type = 'DiscountedUsage' then '2027-11-01T00:00:00Z' end
            as reservation_end_time,
          case when f.charge_type = 'DiscountedUsage' then f.net_unblended end
            as reservation_net_effective_cost,
          case when f.charge_type = 'DiscountedUsage' then round(f.net_unblended * 0.70, 6)
          end as reservation_net_recurring_fee_for_usage,
          case when f.charge_type = 'DiscountedUsage' then '1' end
            as reservation_number_of_reservations,
          case when f.charge_type = 'DiscountedUsage' then round(f.unblended * 0.70, 6)
          end as reservation_recurring_fee_for_usage,
          case when f.charge_type = 'DiscountedUsage' then f.res_arn end
            as reservation_reservation_a_r_n,
          case when f.charge_type = 'DiscountedUsage' then '2024-11-01T00:00:00Z' end
            as reservation_start_time,
          case when f.charge_type = 'DiscountedUsage' then
            'rio-' || substr(md5(f.res_arn), 1, 17) end as reservation_subscription_id,
          case when f.charge_type = 'DiscountedUsage' then '1' end
            as reservation_total_reserved_units,
          case when f.charge_type = 'DiscountedUsage' then '1' end
            as reservation_units_per_reservation,
          case when f.charge_type = 'DiscountedUsage' then 0.0 end
            as reservation_unused_quantity,
          f.tags as resource_tags,
          case when f.charge_type = 'SavingsPlanCoveredUsage'
            then round(od_cost * 0.20 * 0.93, 6) end
            as savings_plan_amortized_upfront_commitment_for_billing_period,
          case when f.charge_type = 'SavingsPlanCoveredUsage' then '2027-11-01T00:00:00Z' end
            as savings_plan_end_time,
          case when f.charge_type = 'SavingsPlanCoveredUsage' then f.instance_family end
            as savings_plan_instance_type_family,
          case when f.charge_type = 'SavingsPlanCoveredUsage'
            then round(od_cost * 0.20 * 0.93, 6) end
            as savings_plan_net_amortized_upfront_commitment_for_billing_period,
          case when f.charge_type = 'SavingsPlanCoveredUsage' then
            'ComputeSavingsPlans' end as savings_plan_offering_type,
          case when f.charge_type = 'SavingsPlanCoveredUsage' then 'Partial Upfront' end
            as savings_plan_payment_option,
          case when f.charge_type = 'SavingsPlanCoveredUsage' then '1yr' end
            as savings_plan_purchase_term,
          case when f.charge_type = 'SavingsPlanCoveredUsage' then f.region end
            as savings_plan_region,
          case when f.charge_type = 'SavingsPlanCoveredUsage' then f.sp_arn end
            as savings_plan_savings_plan_a_r_n,
          case when f.charge_type = 'SavingsPlanCoveredUsage' then f.sp_effective end
            as savings_plan_savings_plan_effective_cost,
          case when f.charge_type = 'SavingsPlanCoveredUsage' then f.rate * 0.68 end
            as savings_plan_savings_plan_rate,
          case when f.charge_type = 'SavingsPlanCoveredUsage' then f.sp_net_effective end
            as savings_plan_net_savings_plan_effective_cost,
          case when f.charge_type = 'SavingsPlanCoveredUsage' then '2024-11-01T00:00:00Z' end
            as savings_plan_start_time
        from facts_all f
        """
    )


def _create_fees(con: duckdb.DuckDBPyConnection) -> None:
    """The monthly fee, tax, credit and refund lines, then copy them in."""
    con.execute(
        """
        create table fees (
          day date, month date,
          account_id varchar, account_name varchar,
          payer_account_id varchar, payer_account_name varchar,
          service varchar, family varchar, usage_type varchar, operation varchar,
          instance_type varchar, instance_family varchar,
          region varchar, az varchar, location varchar,
          line_type varchar, description varchar, tax_type varchar,
          usage_amount double, unblended double, net_unblended double,
          sp_arn varchar, sp_commit double, sp_used double,
          sp_upfront double, sp_net_upfront double,
          res_arn varchar, res_az varchar, res_unused_upfront double,
          res_net_unused_upfront double, res_unused_recurring double,
          res_net_unused_recurring double,
          res_amortized_upfront double, res_net_amortized_upfront double,
          res_effective double, res_net_effective double
        )
        """
    )

    # Savings Plan recurring fees: the unused part of each month's commitment,
    # dated on a deterministic day inside the month. A real CUR puts every fee
    # on the first of the month, but a month-start lump of 40 thousand dollars
    # would dominate the daily cost charts, so each fee sits on its own day.
    con.execute(
        """
        insert into fees by name
        with used as (
          select
            date_trunc('month', line_item_usage_start_date)::date as month,
            bill_payer_account_id as payer_account_id,
            bill_payer_account_name as payer_account_name,
            line_item_usage_account_id as account_id,
            line_item_usage_account_name as account_name,
            savings_plan_savings_plan_a_r_n as sp_arn,
            product_region_code as region,
            savings_plan_instance_type_family as instance_family,
            sum(savings_plan_savings_plan_effective_cost) as used_cost
          from line_items
          where line_item_line_item_type = 'SavingsPlanCoveredUsage'
          group by all
        )
        select
          month + cast(hash('feeday|' || sp_arn || '|' || region || '|'
              || coalesce(instance_family, '') || cast(month as varchar)) % 27 as int) as day,
          month,
          account_id,
          account_name,
          payer_account_id,
          payer_account_name,
          'AmazonEC2' as service,
          'Savings Plan' as family,
          'ComputeSP:1yrPartialUpfront' as usage_type,
          'SavingsPlanRecurringFee' as operation,
          cast(null as varchar) as instance_type,
          instance_family,
          region,
          null as az,
          'US East (N. Virginia)' as location,
          'SavingsPlanRecurringFee' as line_type,
          'Compute Savings Plan recurring fee' as description,
          null as tax_type,
          0.0 as usage_amount,
          round(used_cost / 0.90 - used_cost, 2) as unblended,
          round((used_cost / 0.90 - used_cost) * 0.93, 2) as net_unblended,
          sp_arn,
          round(used_cost / 0.90, 2) as sp_commit,
          round(used_cost, 2) as sp_used,
          round(used_cost / 0.90 * 0.20, 2) as sp_upfront,
          round(used_cost / 0.90 * 0.20 * 0.93, 2) as sp_net_upfront
        from used
        """
    )

    # Reservation fees: the unused part of each RI, amortized over the month and
    # spread over the month for the same reason as the Savings Plan fees. One
    # ARN covers every instance type an account reserved in a region, so the
    # attributes are min() rather than any_value(): a tie must not pick one.
    con.execute(
        """
        insert into fees by name
        with used as (
          select
            date_trunc('month', line_item_usage_start_date)::date as month,
            bill_payer_account_id as payer_account_id,
            bill_payer_account_name as payer_account_name,
            line_item_usage_account_id as account_id,
            line_item_usage_account_name as account_name,
            line_item_product_code as service,
            product_product_family as family,
            reservation_reservation_a_r_n as res_arn,
            min(reservation_availability_zone) as az,
            min(product_region_code) as region,
            min(product_instance_family) as instance_family,
            min(product_instance_type) as instance_type,
            min(product_location) as location,
            sum(reservation_effective_cost) as effective
          from line_items
          where line_item_line_item_type = 'DiscountedUsage'
          group by all
        )
        select
          month + cast(hash('feeday|' || res_arn || cast(month as varchar)) % 27 as int) as day,
          month,
          account_id,
          account_name,
          payer_account_id,
          payer_account_name,
          service,
          family,
          'RIFee' as usage_type,
          'RIFee' as operation,
          instance_type,
          instance_family,
          region,
          az,
          location,
          'RIFee' as line_type,
          'Reserved instance unused amortized fee' as description,
          null as tax_type,
          0.0 as usage_amount,
          round(effective * (0.02 + 0.06 * (hash(res_arn) % 100) / 100.0), 2) as unblended,
          round(effective * (0.02 + 0.06 * (hash(res_arn) % 100) / 100.0) * 0.93, 2)
            as net_unblended,
          null as sp_arn,
          null as sp_commit,
          null as sp_used,
          null as sp_upfront,
          null as sp_net_upfront,
          res_arn,
          az as res_az,
          round(effective * (0.02 + 0.06 * (hash(res_arn) % 100) / 100.0) * 0.40, 2)
            as res_unused_upfront,
          round(effective * (0.02 + 0.06 * (hash(res_arn) % 100) / 100.0) * 0.40 * 0.93, 2)
            as res_net_unused_upfront,
          round(effective * (0.02 + 0.06 * (hash(res_arn) % 100) / 100.0) * 0.60, 2)
            as res_unused_recurring,
          round(effective * (0.02 + 0.06 * (hash(res_arn) % 100) / 100.0) * 0.60 * 0.93, 2)
            as res_net_unused_recurring,
          round(effective * 0.30, 2) as res_amortized_upfront,
          round(effective * 0.30 * 0.93, 2) as res_net_amortized_upfront,
          round(effective, 2) as res_effective,
          round(effective * 0.93, 2) as res_net_effective
        from used
        """
    )

    # Sales tax, accrued per account, service and day. A single month-start
    # lump would distort the daily cost series.
    con.execute(
        """
        insert into fees by name
        with spend as (
          select
            line_item_usage_start_date::date as day,
            bill_payer_account_id as payer_account_id,
            bill_payer_account_name as payer_account_name,
            line_item_usage_account_id as account_id,
            line_item_usage_account_name as account_name,
            line_item_product_code as service,
            sum(line_item_unblended_cost) as cost
          from line_items
          where line_item_line_item_type in
            ('Usage', 'DiscountedUsage', 'SavingsPlanCoveredUsage', 'SavingsPlanNegation')
          group by all
        )
        select
          day,
          date_trunc('month', day)::date as month,
          account_id,
          account_name,
          payer_account_id,
          payer_account_name,
          service,
          'Tax' as family,
          service || ':Tax' as usage_type,
          'Tax' as operation,
          null as instance_type,
          null as instance_family,
          null as region,
          null as az,
          null as location,
          'Tax' as line_type,
          'Sales tax' as description,
          'Sales Tax' as tax_type,
          0.0 as usage_amount,
          round(cost * 0.075, 2) as unblended,
          round(cost * 0.075, 2) as net_unblended
        from spend
        where cost > 0
        """
    )

    # Private pricing credits, accrued daily per account and service for the
    # same reason as the tax: one lump would leave a day of spend negative.
    con.execute(
        """
        insert into fees by name
        with spend as (
          select
            line_item_usage_start_date::date as day,
            bill_payer_account_id as payer_account_id,
            bill_payer_account_name as payer_account_name,
            line_item_usage_account_id as account_id,
            line_item_usage_account_name as account_name,
            line_item_product_code as service,
            sum(line_item_unblended_cost) as cost
          from line_items
          where line_item_line_item_type in
            ('Usage', 'DiscountedUsage', 'SavingsPlanCoveredUsage', 'SavingsPlanNegation')
          group by all
        )
        select
          day,
          date_trunc('month', day)::date as month,
          account_id,
          account_name,
          payer_account_id,
          payer_account_name,
          service,
          'Credit' as family,
          service || ':Credit' as usage_type,
          'Credit' as operation,
          null as instance_type,
          null as instance_family,
          null as region,
          null as az,
          null as location,
          'Credit' as line_type,
          'Private pricing discount' as description,
          null as tax_type,
          0.0 as usage_amount,
          round(-cost * 0.035, 2) as unblended,
          round(-cost * 0.035, 2) as net_unblended
        from spend
        where cost > 0
        """
    )

    # Two refunds a year, on the third and eighth month of whatever range was
    # generated, so the Refund charge type is never empty.
    con.execute(
        """
        insert into fees by name
        with spend as (
          select
            date_trunc('month', line_item_usage_start_date)::date as month,
            bill_payer_account_id as payer_account_id,
            bill_payer_account_name as payer_account_name,
            line_item_usage_account_id as account_id,
            line_item_usage_account_name as account_name,
            line_item_product_code as service,
            sum(line_item_unblended_cost) as cost
          from line_items
          where line_item_line_item_type = 'Usage'
          group by all
        ),
        months as (
          select
            month,
            row_number() over (order by month) - 1 as index,
            count(*) over () as total
          from (select distinct date_trunc('month', day)::date as month from days)
        ),
        refunds as (
          select month, index, total from months
          where index in (total // 3, 2 * total // 3)
        ),
        biggest as (
          select * from (
            select
              s.*,
              r.index,
              r.total,
              row_number() over (partition by s.month order by s.cost desc, s.service) as rank
            from spend s
            join refunds r on r.month = s.month
          )
          where rank = 1
        )
        select
          month as day,
          month,
          account_id,
          account_name,
          payer_account_id,
          payer_account_name,
          service,
          'Refund' as family,
          service || ':Refund' as usage_type,
          'Refund' as operation,
          null as instance_type,
          null as instance_family,
          null as region,
          null as az,
          null as location,
          'Refund' as line_type,
          'Service refund' as description,
          null as tax_type,
          0.0 as usage_amount,
          case when index = total // 3 then -1850.00 else -640.00 end as unblended,
          case when index = total // 3 then -1850.00 else -640.00 end as net_unblended
        from biggest
        """
    )

    # A plain Fee line: Route 53 domain registration, one per account per month.
    con.execute(
        """
        insert into fees by name
        select
          date_trunc('month', d.day)::date as day,
          date_trunc('month', d.day)::date as month,
          a.account_id,
          a.account_name,
          a.payer_account_id,
          a.payer_account_name,
          'AmazonRoute53' as service,
          'Fee' as family,
          'DomainRegistration' as usage_type,
          'RegisterDomain' as operation,
          null as instance_type,
          null as instance_family,
          'us-east-1' as region,
          null as az,
          'US East (N. Virginia)' as location,
          'Fee' as line_type,
          'Domain registration fee' as description,
          null as tax_type,
          1.0 as usage_amount,
          round(1 + (hash('fee|' || a.account_id || '|' || cast(d.day as varchar)) % 1200)
                / 100.0, 2) as unblended,
          round(1 + (hash('fee|' || a.account_id || '|' || cast(d.day as varchar)) % 1200)
                / 100.0, 2) as net_unblended
        from accounts a
        cross join (select distinct date_trunc('month', day)::date as day from days) d
        """
    )

    con.execute(
        f"""
        insert into line_items by name
        select
          'Anniversary' as bill_bill_type,
          case when service = 'AWSMarketplace' then 'AWS Marketplace' else 'AWS' end
            as bill_billing_entity,
          month::timestamptz as bill_billing_period_start_date,
          (month + interval 1 month)::timestamptz as bill_billing_period_end_date,
          'INV-' || strftime(month, '%Y-%m') as bill_invoice_id,
          'Amazon Web Services, Inc.' as bill_invoicing_entity,
          payer_account_id as bill_payer_account_id,
          payer_account_name as bill_payer_account_name,
          az as line_item_availability_zone,
          unblended as line_item_blended_cost,
          'USD' as line_item_currency_code,
          'Amazon Web Services, Inc.' as line_item_legal_entity,
          description as line_item_line_item_description,
          line_type as line_item_line_item_type,
          net_unblended as line_item_net_unblended_cost,
          cast(round(case when usage_amount > 0 then net_unblended / usage_amount
                          else net_unblended end, 8) as varchar)
            as line_item_net_unblended_rate,
          1.0 as line_item_normalization_factor,
          usage_amount as line_item_normalized_usage_amount,
          operation as line_item_operation,
          service as line_item_product_code,
          null as line_item_resource_id,
          unblended as line_item_unblended_cost,
          cast(round(case when usage_amount > 0 then unblended / usage_amount
                          else unblended end, 8) as varchar) as line_item_unblended_rate,
          account_id as line_item_usage_account_id,
          account_name as line_item_usage_account_name,
          usage_amount as line_item_usage_amount,
          (day + 1)::timestamptz as line_item_usage_end_date,
          day::timestamptz as line_item_usage_start_date,
          usage_type as line_item_usage_type,
          'USD' as pricing_currency,
          null as pricing_public_on_demand_cost,
          null as pricing_public_on_demand_rate,
          case line_type when 'Tax' then 'All Upfront'
                         when 'RIFee' then 'Reserved'
                         when 'SavingsPlanRecurringFee' then 'All Upfront'
                         else 'OnDemand' end as pricing_term,
          case when line_type = 'Tax' then 'USD'
               when line_type in ('Fee', 'Credit', 'Refund') then 'USD'
               else 'Hrs' end as pricing_unit,
          case when line_type = 'SavingsPlanRecurringFee' then 'Partial Upfront' end
            as pricing_purchase_option,
          instance_family as product_instance_family,
          instance_type as product_instance_type,
          location as product_location,
          'AWS Region' as product_location_type,
          operation as product_operation,
          'Hrs' as product_pricing_unit,
          family as product_product_family,
          region as product_region_code,
          service as product_servicecode,
          upper(substr(md5(service || '|' || usage_type), 1, 12)) as product_sku,
          usage_type as product_usagetype,
          res_amortized_upfront as reservation_amortized_upfront_cost_for_usage,
          res_net_amortized_upfront as reservation_net_amortized_upfront_cost_for_usage,
          res_az as reservation_availability_zone,
          res_effective as reservation_effective_cost,
          case when res_arn is not null then '2027-11-01T00:00:00Z' end
            as reservation_end_time,
          res_net_effective as reservation_net_effective_cost,
          res_unused_recurring as reservation_unused_recurring_fee,
          res_net_unused_recurring as reservation_net_unused_recurring_fee,
          res_arn as reservation_reservation_a_r_n,
          case when res_arn is not null then '2024-11-01T00:00:00Z' end
            as reservation_start_time,
          case when res_arn is not null then 'rio-' || substr(md5(res_arn), 1, 17) end
            as reservation_subscription_id,
          res_net_amortized_upfront
            as reservation_net_amortized_upfront_fee_for_billing_period,
          res_amortized_upfront as reservation_amortized_upfront_fee_for_billing_period,
          res_unused_upfront as reservation_unused_amortized_upfront_fee_for_billing_period,
          res_net_unused_upfront
            as reservation_net_unused_amortized_upfront_fee_for_billing_period,
          {EMPTY_TAGS} as resource_tags,
          sp_upfront as savings_plan_amortized_upfront_commitment_for_billing_period,
          case when sp_arn is not null then '2027-11-01T00:00:00Z' end
            as savings_plan_end_time,
          case when sp_arn is not null then instance_family end
            as savings_plan_instance_type_family,
          sp_net_upfront as savings_plan_net_amortized_upfront_commitment_for_billing_period,
          case when sp_arn is not null then 'ComputeSavingsPlans' end
            as savings_plan_offering_type,
          case when sp_arn is not null then 'Partial Upfront' end
            as savings_plan_payment_option,
          case when sp_arn is not null then '1yr' end as savings_plan_purchase_term,
          case when sp_arn is not null then region end as savings_plan_region,
          sp_arn as savings_plan_savings_plan_a_r_n,
          null as savings_plan_savings_plan_effective_cost,
          null as savings_plan_net_savings_plan_effective_cost,
          null as savings_plan_savings_plan_rate,
          case when sp_arn is not null then '2024-11-01T00:00:00Z' end
            as savings_plan_start_time,
          sp_commit as savings_plan_total_commitment_to_date,
          sp_used as savings_plan_used_commitment,
          tax_type as line_item_tax_type
        from fees
        """
    )

    found = {
        row[0]
        for row in con.execute(
            "select distinct line_item_line_item_type from line_items"
        ).fetchall()
    }
    missing = set(CHARGE_TYPES) - found
    if missing:
        raise RuntimeError(f"the demo export never produced: {', '.join(sorted(missing))}")


def _write(con: duckdb.DuckDBPyConnection, dest: Path, starts: list[tuple[int, int]]) -> dict:
    """Copy one Parquet file and one manifest per billing period."""
    rows = con.execute("select count(*) from line_items").fetchone()[0]
    columns = [
        {"name": row[0], "type": MANIFEST_TYPES.get(row[1], row[1])}
        for row in con.execute("describe line_items").fetchall()
    ]
    first_day, last_day = con.execute(
        "select min(line_item_usage_start_date)::date, max(line_item_usage_start_date)::date "
        "from line_items"
    ).fetchone()
    written = 0
    for index, (year, month) in enumerate(starts, start=1):
        period = f"{year:04d}-{month:02d}"
        end_year, end_month = (year + (month == 12), month % 12 + 1)
        period_end = f"{end_year:04d}-{end_month:02d}-01"
        window = (
            f"line_item_usage_start_date >= cast('{period}-01 00:00:00+00' as timestamptz) "
            f"and line_item_usage_start_date < cast('{period_end} 00:00:00+00' as timestamptz)"
        )
        relative = Path("data") / f"BILLING_PERIOD={period}" / f"curviz-demo-{index:05d}.parquet"
        path = dest / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        con.execute(
            f"""copy (
              select * from line_items where {window}
              order by line_item_usage_start_date, md5(concat_ws('|',
                line_item_product_code, line_item_usage_type, line_item_operation,
                line_item_usage_account_id, line_item_resource_id, line_item_line_item_type,
                product_region_code, product_instance_family, line_item_availability_zone,
                reservation_reservation_a_r_n, savings_plan_savings_plan_a_r_n,
                cast(line_item_unblended_cost as varchar),
                cast(line_item_net_unblended_cost as varchar),
                cast(line_item_usage_amount as varchar)))
            ) to '{path}' (format parquet, compression zstd)"""
        )
        period_rows = con.execute(
            f"select count(*) from line_items where {window}"
        ).fetchone()[0]
        manifest = {
            "exportName": "curviz-demo",
            "billingPeriod": {
                "start": f"{period}-01T00:00:00Z",
                "end": f"{period_end}T00:00:00Z",
            },
            "dataFiles": [relative.as_posix()],
            "rowCount": period_rows,
            "columns": columns,
        }
        manifest_path = (
            dest / "metadata" / f"BILLING_PERIOD={period}" / "curviz-demo-Manifest.json"
        )
        manifest_path.parent.mkdir(parents=True, exist_ok=True)
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        written += period_rows
    return {
        "rows": rows,
        "files": len(starts),
        "written": written,
        "start": first_day.isoformat(),
        "end": last_day.isoformat(),
    }


def generate(dest: Path | str, *, months: int = MONTHS, scale: int = 1) -> dict:
    """Write the demo export under ``dest`` and return a few facts about it.

    The directory is reused, not emptied, so pointing it at a folder that holds
    another export would mix the two. The tests and the CLI both pass a fresh
    temporary directory.
    """
    if scale < 1:
        raise ValueError("scale must be at least 1")
    dest = Path(dest)
    starts = month_starts(months)
    start = f"{starts[0][0]:04d}-{starts[0][1]:02d}-01"
    last_year, last_month = starts[-1]
    end = f"{last_year:04d}-{last_month:02d}-{calendar.monthrange(last_year, last_month)[1]:02d}"

    con = duckdb.connect()
    try:
        con.execute("set timezone = 'UTC'")
        _load_dimensions(con)
        _build_day_facts(con, start, end, scale)
        _create_line_items(con)
        _create_fees(con)
        return _write(con, dest, starts)
    finally:
        con.close()


# Bump when the generator's output changes, so ``curviz --demo`` writes a fresh copy
# instead of reusing the one an older version left in the cache folder.
DEMO_VERSION = 2


def ensure_demo(root: Path, *, log=None) -> Path:
    """Return the demo export under ``root``, generating it on the first call.

    It is written into a temporary sibling folder and renamed into place, so an
    interrupted run never leaves half an export behind to be reused.
    """
    dest = Path(root) / f"demo-v{DEMO_VERSION}"
    if (dest / "data").is_dir():
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    if log:
        log(f"curviz: generating demo data in {dest} (once; this takes a few seconds)")
    work = Path(tempfile.mkdtemp(prefix=".demo-", dir=dest.parent))
    try:
        generate(work)
        try:
            work.rename(dest)
        except OSError:
            if not (dest / "data").is_dir():  # not a concurrent run that finished first
                raise
    finally:
        shutil.rmtree(work, ignore_errors=True)
    return dest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="make_demo_data.py",
        description="Write a deterministic CUR 2.0 demo export for curviz.",
    )
    parser.add_argument("dest", type=Path, help="directory to write data/ and metadata/ into")
    parser.add_argument(
        "--scale",
        type=int,
        default=1,
        help="multiply the replicas of every service (10 gives about 20M line items)",
    )
    args = parser.parse_args(argv)
    started = time.perf_counter()
    result = generate(args.dest, scale=args.scale)
    seconds = time.perf_counter() - started
    print(
        f"{args.dest}: {result['rows']:,} line items in {result['files']} files "
        f"({result['start']} to {result['end']}) in {seconds:.2f}s"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

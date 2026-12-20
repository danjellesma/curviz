-- The month rollup of `daily` (chunk 8.1): the same columns, with `month` for `day`. A query over
-- whole months (or whole months with the data's own edges) reads this instead: it is far smaller,
-- and sums to the same numbers. The placeholder is the same as in summary.sql.
create table monthly as
select date_trunc('month', day)::date as month, currency, service, marketplace, account, region,
       charge_type, tags, account_name, payer_account, usage_type, operation, product_family,
       instance_type, purchase_option, pricing_term, billing_entity,
       sum(cost) as cost{measures},
       sum(usage_amount) as usage_amount,
       sum(public_on_demand_cost) as public_on_demand_cost,
       sum(line_items) as line_items
from daily
group by all;

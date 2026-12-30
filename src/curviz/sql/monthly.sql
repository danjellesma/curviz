-- The month rollup of `daily`: the same columns, with `month` for `day`. A query over whole
-- months (or whole months with the data's own edges) reads this instead: it is far smaller,
-- and sums to the same numbers. The placeholders are the same as in daily.sql.
create table monthly as
select date_trunc('month', day)::date as month, currency, marketplace, tags, {dimensions},
       {measures},
       sum(usage_amount) as usage_amount,
       sum(public_on_demand_cost) as public_on_demand_cost,
       sum(line_items) as line_items
from daily
group by all;

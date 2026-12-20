-- One row per month and resource, for the Resources tab (plan chunk 5.6) and its drill-down.
-- Only rows that name a resource are kept, so the file's tax and credit lines do not appear;
-- a resource id is not a dimension of `daily`, where those lines would need a '(none)' value.
-- The placeholder after sum(cost) becomes the extra sum() columns of the available measures.
create table resource_monthly as
select date_trunc('month', day)::date as month,
       resource_id, service, account, region, usage_type,
       sum(cost) as cost{measures},
       count(*) as line_items
from billing
where resource_id <> ''
group by all;

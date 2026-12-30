-- One row per month and resource, for the Resources tab and its drill-down.
-- Only rows that name a resource are kept, so the file's tax and credit lines do not appear;
-- a resource id is not a dimension of `daily`, where those lines would need a '(none)' value.
-- The first placeholder becomes the columns of `query.RESOURCE_COLUMNS`, the second a sum() for each
-- cost measure the export has.
create table resource_monthly as
select date_trunc('month', day)::date as month, {dimensions},
       {measures},
       count(*) as line_items
from billing
where resource_id <> ''
group by all;

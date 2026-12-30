-- One row per day, currency and dimension. Every page reads this table, not the files.
-- The first placeholder becomes the columns of `dimensions.DIMENSIONS`, the second a sum() for each
-- cost measure the export has.
-- Every dimension is present even when the export lacks its column: it is then '(none)'.
create table daily as
select day, currency, marketplace, tags, {dimensions},
       {measures},
       sum(usage_amount) as usage_amount,
       sum(public_on_demand_cost) as public_on_demand_cost,
       count(*) as line_items
from (
  select *,
         case
           -- Commitment fees count with their option: under unblended cost they carry the
           -- commitment, under amortized cost only its unused part.
           when charge_type in ('SavingsPlanCoveredUsage', 'SavingsPlanNegation',
                                'SavingsPlanRecurringFee', 'SavingsPlanUpfrontFee')
             then 'Savings Plan'
           when charge_type in ('DiscountedUsage', 'RIFee') then 'Reserved'
           when charge_type = 'Usage' and usage_type ilike '%SpotUsage%' then 'Spot'
           when charge_type = 'Usage' then 'On-Demand'
           else 'Other'
         end as purchase_option
  from billing
)
group by all;

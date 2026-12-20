-- One row per day, currency and dimension. Every page reads this table, not the files.
-- The placeholder after sum(cost) becomes the extra sum() columns of the available measures.
-- Every dimension is present even when the export lacks its column: it is then '(none)'.
create table daily as
select day, currency, service, marketplace, account, region, charge_type, tags,
       account_name, payer_account, usage_type, operation, product_family, instance_type,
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
       end as purchase_option,
       pricing_term, billing_entity,
       sum(cost) as cost{measures},
       sum(usage_amount) as usage_amount,
       sum(public_on_demand_cost) as public_on_demand_cost,
       count(*) as line_items
from billing
group by all;

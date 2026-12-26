-- The seating plan that the tables of an event were copied from
ALTER TABLE floor_plans
    ADD COLUMN seating_plan_id UUID REFERENCES seating_plans(id) ON DELETE SET NULL;

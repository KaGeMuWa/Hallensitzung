ALTER TABLE settings
    DROP COLUMN IF EXISTS table_arrangement,
    DROP COLUMN IF EXISTS stairs_steps,
    DROP COLUMN IF EXISTS stairs_depth,
    DROP COLUMN IF EXISTS stairs_width;

-- Stairs in the middle of the stage front; lengths in centimetres.
-- table_arrangement says how the two physical tables of one logical table stand.
ALTER TABLE settings
    ADD COLUMN stairs_width INTEGER NOT NULL DEFAULT 200,
    ADD COLUMN stairs_depth INTEGER NOT NULL DEFAULT 120,
    ADD COLUMN stairs_steps INTEGER NOT NULL DEFAULT 4,
    ADD COLUMN table_arrangement TEXT NOT NULL DEFAULT 'end_to_end'
        CHECK (table_arrangement IN ('end_to_end', 'side_by_side'));

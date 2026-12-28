-- Guests of honor have fixed seats, which they only swap among each other
ALTER TABLE persons ADD COLUMN honorary BOOLEAN NOT NULL DEFAULT FALSE;

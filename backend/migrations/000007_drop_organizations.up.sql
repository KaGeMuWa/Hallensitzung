-- All events belong to the same organization, so every user works on all of them.
-- Drop the column first: events must not be deleted along with their organization.
DROP INDEX IF EXISTS idx_events_organization;
ALTER TABLE events DROP COLUMN IF EXISTS organization_id;

ALTER TABLE session DROP COLUMN IF EXISTS "activeOrganizationId";

DROP TABLE IF EXISTS invitation;
DROP TABLE IF EXISTS member;
DROP TABLE IF EXISTS organization;

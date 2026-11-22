-- Visszahozott eszközök naplója az eseményen.
-- A visszavételkor a szertar.event_id link törlődik (az eszköz újra szabad),
-- ezért az esemény kártyáján a visszahozott eszközök ebből a naplóból jelennek meg.

ALTER TABLE events ADD COLUMN IF NOT EXISTS equipment_log JSONB DEFAULT '[]'::jsonb;

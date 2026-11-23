-- Eszköz "javítás alatt" jelzője.
-- Független a kiadás állapotától (allapot = szertarban / elvitt): egy eszköz
-- lehet szertárban és javítás alatt, illetve elvitt és javítás alatt is.
-- A jelző csak megjelenítésre és szűrésre szolgál, a kiadást nem tiltja.

ALTER TABLE szertar ADD COLUMN IF NOT EXISTS javitas BOOLEAN NOT NULL DEFAULT FALSE;

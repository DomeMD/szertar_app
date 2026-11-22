-- Fogyóeszközök: kiszerelés (packaging) oszlop hozzáadása.
-- A kiszerelés azt jelenti, hogy 1 egységnyi mennyiség hány mértékegységet tartalmaz
-- (pl. 1 doboz = 12 db). NULL / üres érték esetén 1-nek számít.
ALTER TABLE consumables
    ADD COLUMN IF NOT EXISTS packaging DECIMAL(10, 2);

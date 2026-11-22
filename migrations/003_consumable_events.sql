-- Fogyóeszköz kiadás + esemény követés
-- A consumable_movements.quantity mindig a consumables.quantity "kiszerelés
-- darabszám" egységében értendő (pl. 3 üveg), a unit/packaging a pillanatnyi
-- állapot másolata a megjelenítéshez.

CREATE TABLE IF NOT EXISTS events (
    id SERIAL PRIMARY KEY,
    title VARCHAR(150) NOT NULL,
    borrower_name VARCHAR(120) NOT NULL,
    start_date DATE,
    due_date DATE,
    notes TEXT,
    created_by VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    closed_at TIMESTAMP
);

ALTER TABLE szertar ADD COLUMN IF NOT EXISTS event_id INTEGER REFERENCES events(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS consumable_movements (
    id SERIAL PRIMARY KEY,
    consumable_id INTEGER NOT NULL REFERENCES consumables(id) ON DELETE CASCADE,
    kind VARCHAR(20) NOT NULL CHECK (kind IN ('beerkezes', 'kiadas', 'visszahozott', 'felhasznalt', 'korrekcio')),
    quantity DECIMAL(10, 2) NOT NULL,
    unit VARCHAR(50) NOT NULL,
    packaging DECIMAL(10, 2),
    event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
    partner VARCHAR(120),
    note TEXT,
    created_by VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_consumable_movements_item ON consumable_movements (consumable_id);
CREATE INDEX IF NOT EXISTS idx_consumable_movements_event ON consumable_movements (event_id);
CREATE INDEX IF NOT EXISTS idx_szertar_event ON szertar (event_id);

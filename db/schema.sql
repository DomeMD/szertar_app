-- =====================================================================
--  Szertár App – teljes adatbázis séma (ÚJ, üres adatbázishoz)
--
--  Használat (Neon SQL Editorban beillesztve, vagy psql-lel):
--      psql "$DATABASE_URL" -f db/schema.sql
--
--  A fájl szándékosan idempotens: többször is lefuttatható, meglévő
--  adatbázison is.
-- =====================================================================
-- Eszközök
CREATE TABLE IF NOT EXISTS szertar (
    id SERIAL PRIMARY KEY,
    nev VARCHAR(60),
    kod VARCHAR(10),
    sorszam INT,
    helyszin VARCHAR(100),
    kategoria VARCHAR(60),
    allapot VARCHAR(60),
    elvitel BOOLEAN,
    elvitte VARCHAR(60),
    datum DATE,
    datum_ig DATE,
    kiadta VARCHAR(100),
    leiras VARCHAR(100),
    javitas BOOLEAN NOT NULL DEFAULT FALSE,
    item_type VARCHAR(20) NOT NULL DEFAULT 'unique',
    quantity INTEGER NOT NULL DEFAULT 1
);
-- Meglévő adatbázis: az új oszlopok utólag is bekerülnek.
ALTER TABLE szertar
ADD COLUMN IF NOT EXISTS item_type VARCHAR(20) NOT NULL DEFAULT 'unique';
ALTER TABLE szertar
ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1;
-- Szerepkörök (user / manager / admin)
CREATE TABLE IF NOT EXISTS user_roles (
    ecset_kod VARCHAR(100) PRIMARY KEY,
    role VARCHAR(20) NOT NULL,
    name VARCHAR(255),
    last_login TIMESTAMP
);
-- Fogyóeszközök
CREATE TABLE IF NOT EXISTS consumables (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    category VARCHAR(100),
    subcategory VARCHAR(100),
    quantity DECIMAL(10, 2) NOT NULL DEFAULT 0,
    unit VARCHAR(50) NOT NULL,
    packaging DECIMAL(10, 2),
    location VARCHAR(100),
    description TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
-- Admin napló
CREATE TABLE IF NOT EXISTS activity_logs (
    id SERIAL PRIMARY KEY,
    ecset_kod VARCHAR(100),
    name VARCHAR(255),
    action TEXT,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
-- Kiadási események (egy kivitel = egy esemény, több eszközzel)
CREATE TABLE IF NOT EXISTS events (
    id SERIAL PRIMARY KEY,
    title VARCHAR(150) NOT NULL,
    borrower_name VARCHAR(120) NOT NULL,
    start_date DATE,
    due_date DATE,
    notes TEXT,
    created_by VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    closed_at TIMESTAMP,
    equipment_log JSONB DEFAULT '[]'::jsonb
);
ALTER TABLE szertar
ADD COLUMN IF NOT EXISTS event_id INTEGER REFERENCES events(id) ON DELETE
SET NULL;
-- Darabszámos tétel (item_type = 'group') készletmozgásai.
-- A quantity a szertar.quantity (elérhető darabszám) változása;
-- a 'korrekcio' event_id nélküli kézi készletjavítás.
CREATE TABLE IF NOT EXISTS szertar_issues (
    id SERIAL PRIMARY KEY,
    szertar_id INTEGER NOT NULL REFERENCES szertar(id) ON DELETE CASCADE,
    event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
    kind VARCHAR(20) NOT NULL CHECK (kind IN ('kiadas', 'visszahozott', 'korrekcio')),
    quantity INTEGER NOT NULL,
    note TEXT,
    created_by VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_szertar_issues_item ON szertar_issues (szertar_id);
CREATE INDEX IF NOT EXISTS idx_szertar_issues_event ON szertar_issues (event_id);
-- Fogyóeszköz mozgások
-- A quantity mindig a consumables.quantity "kiszerelés darabszám" egységében
-- értendő (pl. 3 üveg), a unit/packaging a pillanatnyi állapot másolata.
CREATE TABLE IF NOT EXISTS consumable_movements (
    id SERIAL PRIMARY KEY,
    consumable_id INTEGER NOT NULL REFERENCES consumables(id) ON DELETE CASCADE,
    kind VARCHAR(20) NOT NULL CHECK (
        kind IN (
            'beerkezes',
            'kiadas',
            'visszahozott',
            'felhasznalt',
            'korrekcio'
        )
    ),
    quantity DECIMAL(10, 2) NOT NULL,
    unit VARCHAR(50) NOT NULL,
    packaging DECIMAL(10, 2),
    event_id INTEGER REFERENCES events(id) ON DELETE
    SET NULL,
        partner VARCHAR(120),
        note TEXT,
        created_by VARCHAR(100),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
-- Indexek
CREATE INDEX IF NOT EXISTS idx_consumable_movements_item ON consumable_movements (consumable_id);
CREATE INDEX IF NOT EXISTS idx_consumable_movements_event ON consumable_movements (event_id);
CREATE INDEX IF NOT EXISTS idx_szertar_event ON szertar (event_id);
-- Csapat a felhasználóknál: az Ecset "csapat" claimje (pl. mcssz/47) bejelentkezéskor
-- ide kerül. A fogyóeszközök csak az egyező csapatú felhasználóknak láthatók.
ALTER TABLE user_roles
ADD COLUMN IF NOT EXISTS team VARCHAR(50);
CREATE INDEX IF NOT EXISTS idx_user_roles_team ON user_roles (team);
-- Szekvencia a tömeges eszközfelvitelhez (párhuzamos beszúrásnál ne ütközzön a sorszám)
CREATE SEQUENCE IF NOT EXISTS szertar_sorszam_seq;
SELECT setval(
        'szertar_sorszam_seq',
        COALESCE((SELECT MAX(sorszam) FROM szertar), 0) + 1,
        false
    );
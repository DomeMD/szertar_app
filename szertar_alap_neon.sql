DROP TABLE IF EXISTS szertar;
CREATE TABLE szertar (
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
    leiras VARCHAR(100)
);
SELECT setval(
        pg_get_serial_sequence('szertar', 'id'),
        coalesce(max(id), 0) + 1,
        false
    )
FROM szertar;
CREATE TABLE IF NOT EXISTS user_roles (
    ecset_kod VARCHAR(100) PRIMARY KEY,
    role VARCHAR(20) NOT NULL,
    name VARCHAR(255),
    last_login TIMESTAMP
);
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
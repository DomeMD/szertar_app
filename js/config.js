// =====================================================================
//  TESTRESZABÁS – egy új telepítésnél elsősorban EZT a fájlt kell átírni.
//  A frontend minden márkanevet, helyszínt, kategóriát és színt innen kap,
//  így nem kell a HTML/CSS/JS fájlokban keresgélni.
// =====================================================================

export const APP_CONFIG = {
    app: {
        // A böngészőfülön és a fejlécben megjelenő név
        title: "Szertár App",
        // A láblécben megjelenő verziószám. A legutóbbi minor kiadás
        // (pl. v1.1.0) óta minden javító commit eggyel növeli a patch számot.
        version: "1.4.0",
        // A fejlécben a név után megjelenő szervezet (üresen hagyható)
        organization: "47. (P.C.F.)",
        // A fejléc ikonja (Phosphor Icons osztály)
        brandIcon: "ph ph-package",
        // Alapértelmezett téma: "dark" | "light" | "ecset"
        defaultTheme: "dark",
        // Az első (beégetett) admin Ecset-kódja. Csak megjelenítéshez kell,
        // a jogosultságot a szerver az ADMIN_ECSET_KOD env változóból adja.
        // csak megjelenítéshez; nyilvános repóban hagyd üresen
        rootAdminKod: "",
    },

    // Bármely CSS változó felülírható innen (a style.css :root értékei élnek,
    // ha egy kulcsot törölsz). Például: "--primary-color": "#1f7a4d".
    colors: {
        "--primary-color": "#0d6efd",
        "--manager-color": "#ff9800",
    },

    inventory: {
        // A szertár helyszínei. A "value" kerül az adatbázisba, a "label" a
        // felületre. Ha új helyszínt vesz fel, itt kell felvenni.
        locations: [
            { value: "1. arkad", label: "1. árkád" },
            { value: "2. arkad", label: "2. árkád" },
            { value: "3. arkad", label: "3. árkád" },
            { value: "folyoso", label: "Folyosó" },
        ],
        // Eszközkategóriák (a szűrőben és az "Új tárgy" űrlapon jelennek meg).
        categories: [
            { value: "sator", label: "Sátor" },
            { value: "szerszam", label: "Szerszám" },
        ],
    },

    consumables: {
        units: [
            "g",
            "liter",
            "ml",
            "db",
            "csomag",
            "zacskó",
            "üveg",
            "konzerv",
            "doboz",
            "guriga",
        ],
        categories: [
            { value: "elelmiszer", label: "Élelmiszer" },
            { value: "fuszer", label: "Fűszer" },
            { value: "vegyszer", label: "Vegyszer" },
            { value: "higiena", label: "Higiéniai" },
            { value: "gyogyszer", label: "Gyógyszer" },
            { value: "egyeb", label: "Egyéb" },
        ],
        // Kategóriánkénti alkategóriák. Amelyik kategória hiányzik, ott a
        // felület csak "Nincs" opciót mutat. Üres value = üres sor.
        subcategories: {
            elelmiszer: [
                { value: "teszta", label: "Tészta" },
                { value: "krem", label: "Májkrém / Pástétom" },
                { value: "savanyu", label: "Savanyúság" },
                { value: "konzerv", label: "Konzerv" },
                { value: "befott", label: "Befőtt / Lekvár / Szörp" },
                { value: "muzli", label: "Műzli" },
            ],
            fuszer: [
                { value: "bontatlan", label: "Bontatlan" },
                { value: "bontott", label: "Bontott" },
                { value: "edes", label: "Cukor / Puding / Kakaó" },
            ],
            egyeb: [{ value: "nyakkendo", label: "Nyakkendő" }],
        },
        // Ha üresen hagyod, a szertár helyszíneit használja.
        locations: [],
    },
};

// A fogyóeszközök helyszínei: saját lista vagy a szertáré.
export const CONSUMABLE_LOCATIONS =
    APP_CONFIG.consumables.locations.length > 0
        ? APP_CONFIG.consumables.locations
        : APP_CONFIG.inventory.locations.map((l) => l.value);

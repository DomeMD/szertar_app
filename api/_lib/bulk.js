// Tömeges beszúrás egyetlen tranzakcióban.
//
// A Neon SQL-over-HTTP végpont a `{ queries: [...] }` kérést egyetlen, nem
// interaktív tranzakcióban futtatja: ha bármelyik utasítás hibázik, minden
// visszavonódik. Hiba esetén megkeressük az első hibás sort bináris kereséssel:
// a szelet utáni `SELECT 1/0` (division_by_zero, 22012) jelzi, hogy a szelet
// sorai rendben lettek végrehajtva.

export async function insertAllOrNothing(runBatch, queries, names) {
    try {
        await runBatch(queries);
        return;
    } catch (error) {
        const code = String(error.code || "");
        // Csak adat- (22xxx) és megszorítás-hiba (23xxx) esetén keresünk sort.
        const isRowError = code.startsWith("22") || code.startsWith("23");
        let row = 0;

        if (isRowError) {
            // Bináris keresés: megtaláljuk az első hibás sorszámot (1-indexelt).
            // A `runBatch` hívásban a tesztelt prefix utána elhelyezett `SELECT 1/0`
            // dobja a 22012-es hibakódot, ha a prefix utasítások sikeresek.
            let lo = 1;
            let hi = queries.length;
            while (lo < hi) {
                const mid = Math.floor((lo + hi) / 2);
                try {
                    await runBatch([
                        ...queries.slice(0, mid),
                        { query: "SELECT 1 / 0" },
                    ]);
                    // Probe hibázott 22012-kel -> prefix OK
                    lo = mid + 1;
                } catch (e) {
                    // Ha nem 22012 a hiba, a prefixben van a hibás sor
                    if (String(e.code) !== "22012") hi = mid;
                    else lo = mid + 1;
                }
            }
            row = lo;
        }

        const who = row > 0 && names[row - 1] ? ` („${names[row - 1]}”)` : "";
        const where = row > 0 ? `a ${row}. sornál${who}` : "mentés közben";
        const err = new Error(
            `Nem sikerült a mentés, egy sor sem került be. Hiba ${where}: ${error.message}`,
        );
        err.status = row > 0 ? 400 : 500;
        throw err;
    }
}
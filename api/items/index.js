import { neon } from "@neondatabase/serverless";

export default async function handler(req, res) {
    // CORS headers for offline testing / external access
    res.setHeader("Access-Control-Allow-Credentials", true);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS,PATCH,DELETE,POST,PUT");
    res.setHeader(
        "Access-Control-Allow-Headers",
        "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version"
    );

    if (req.method === "OPTIONS") {
        return res.status(200).end();
    }

    // Connect to Neon using the environment variable
    const sql = neon(process.env.DATABASE_URL);

    if (req.method === "GET") {
        try {
            const items =
                await sql`SELECT id, nev, kod, sorszam, helyszin, allapot, elvitel, elvitte, datum, leiras FROM szertar ORDER BY id DESC`;
            return res.status(200).json(items);
        } catch (error) {
            return res.status(500).json({ error: "Failed to fetch items" });
        }
    }

    if (req.method === "POST") {
        const cookies = req.headers.cookie || "";
        const tokenCookie = cookies.split("; ").find(c => c.startsWith("ecset_token="));
        if (!tokenCookie) {
            return res.status(401).json({ error: "Nincs jogosultságod! Kérjük lépj be." });
        }

        const {
            name,
            description,
            location,
            status,
            borrowedBy,
            borrowedDate,
        } = req.body;
        const elvitel = status === "borrowed";
        const elvitte = status === "borrowed" && borrowedBy ? borrowedBy : null;
        const datum =
            status === "borrowed" && borrowedDate ? borrowedDate : null;

        try {
            const result = await sql`
                INSERT INTO szertar (nev, helyszin, allapot, elvitel, elvitte, datum, leiras)
                VALUES (${name}, ${location}, ${status}, ${elvitel}, ${elvitte}, ${datum}, ${description})
                RETURNING *;
            `;
            return res.status(201).json(result[0]);
        } catch (error) {
            return res.status(500).json({ error: "Failed to create item" });
        }
    }

    // If it's not GET or POST, reject the request
    res.setHeader("Allow", ["GET", "POST"]);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
}

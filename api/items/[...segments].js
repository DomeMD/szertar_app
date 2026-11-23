import { neon } from "@neondatabase/serverless";

async function handleCollection(req, res) {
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

async function handleItem(req, res) {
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

    const sql = neon(process.env.DATABASE_URL);
    const { id } = req.query; // Vercel automatically extracts the ID from the file name bracket syntax
    
    // Auth Check
    const cookies = req.headers.cookie || "";
    const tokenCookie = cookies.split("; ").find(c => c.startsWith("ecset_token="));
    if (!tokenCookie) {
        return res.status(401).json({ error: "Nincs jogosultságod! Kérjük lépj be." });
    }

    if (req.method === "PUT") {
        const {
            name,
            description,
            location,
            status,
            borrowedBy,
            borrowedDate,
            borrowedEndDate,
        } = req.body;
        const elvitel = status === "borrowed";
        const elvitte = status === "borrowed" && borrowedBy ? borrowedBy : null;
        const datum =
            status === "borrowed" && borrowedDate ? borrowedDate : null;
        const datum_ig =
            status === "borrowed" && borrowedEndDate ? borrowedEndDate : null;

        try {
            const result = await sql`
                UPDATE szertar 
                SET nev = ${name}, leiras = ${description}, helyszin = ${location}, allapot = ${status}, elvitel = ${elvitel}, elvitte = ${elvitte}, datum = ${datum}, datum_ig = ${datum_ig}
                WHERE id = ${id}
                RETURNING *;
            `;

            // If the item is being borrowed, send a notification email
            if (status === "borrowed") {
                // Use the standard fetch API to send the email without needing to install the 'resend' npm package
                // (This keeps your folder exactly as it is, without needing a package.json)
                try {
                    await fetch("https://api.resend.com/emails", {
                        method: "POST",
                        headers: {
                            Authorization:
                                "Bearer re_gWQe1LUF_76JQas5uzhNupd77xmkSN1gQ",
                            "Content-Type": "application/json",
                        },
                        body: JSON.stringify({
                            from: "onboarding@resend.dev",
                            to: "vas.domonkos@cserkesz.hu",
                            subject: `Eszköz kiadva: ${name}`,
                            html: `<p>Új eszköz lett kiadva!</p>
                                   <ul>
                                       <li><strong>Eszköz neve:</strong> ${name}</li>
                                       <li><strong>Kivette:</strong> ${borrowedBy || "Ismeretlen"}</li>
                                       <li><strong>Kiadás kezdete:</strong> ${borrowedDate || "Ismeretlen"}</li>
                                       <li><strong>Kiadás vége:</strong> ${borrowedEndDate || "Ismeretlen"}</li>
                                   </ul>`,
                        }),
                    });
                } catch (emailError) {
                    console.error("Failed to send email", emailError);
                }
            }

            return res.status(200).json(result[0]);
        } catch (error) {
            return res.status(500).json({ error: "Failed to update item" });
        }
    }

    if (req.method === "DELETE") {
        try {
            await sql`DELETE FROM szertar WHERE id = ${id}`;
            return res.status(204).end();
        } catch (error) {
            return res.status(500).json({ error: "Failed to delete item" });
        }
    }

    res.setHeader("Allow", ["PUT", "DELETE"]);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
}

const COLLECTION_SEGMENT = "_index";

// Egy Vercel Function az eszköz végpontokra:
//   /api/items      -> lista / létrehozás (vercel.json rewrite: _index)
//   /api/items/:id  -> módosítás / törlés
export default function handler(req, res) {
    const segments = [].concat(req.query.segments || []);

    if (segments.length === 0) {
        return res.status(404).json({ error: "Ismeretlen végpont." });
    }

    const first = segments[0];
    if (first === COLLECTION_SEGMENT) {
        return handleCollection(req, res);
    }
    if (segments.length > 1) {
        return res.status(404).json({ error: "Ismeretlen végpont." });
    }

    req.query.id = first;
    return handleItem(req, res);
}

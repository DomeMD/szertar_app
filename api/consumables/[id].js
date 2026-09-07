import { neon } from "@neondatabase/serverless";

export default async function handler(req, res) {
    // CORS headers for offline testing / external access
    res.setHeader("Access-Control-Allow-Credentials", true);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "PUT,DELETE,OPTIONS");
    res.setHeader(
        "Access-Control-Allow-Headers",
        "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version"
    );

    if (req.method === "OPTIONS") {
        return res.status(200).end();
    }

    const { id } = req.query;

    const cookies = req.headers.cookie || "";
    const tokenCookie = cookies.split("; ").find(c => c.startsWith("ecset_token="));
    if (!tokenCookie) {
        return res.status(401).json({ error: "Nincs jogosultságod! Kérjük lépj be." });
    }
    const token = tokenCookie.split("=")[1];

    try {
        const userResponse = await fetch("https://ecset.cserkesz.hu/o/userinfo/", {
            headers: { "Authorization": `Bearer ${token}` }
        });
        
        if (!userResponse.ok) {
            return res.status(401).json({ error: "Érvénytelen vagy lejárt token." });
        }
        
        const userData = await userResponse.json();
        const ecsetKod = userData.preferred_username || userData.sub || userData.ecset_kod;

        const neonUrl = process.env.DATABASE_URL;
        const urlObj = new URL(neonUrl);
        const neonSqlUrl = `https://${urlObj.hostname}/sql`;
        
        let role = "user";
        if (ecsetKod === "AA5368-9") {
            role = "admin";
        } else {
            const roleRes = await fetch(neonSqlUrl, {
                method: "POST",
                headers: { "Neon-Connection-String": neonUrl, "Content-Type": "application/json" },
                body: JSON.stringify({ query: "SELECT role FROM user_roles WHERE ecset_kod = $1", params: [ecsetKod] })
            });
            if (roleRes.ok) {
                const roleData = await roleRes.json();
                if (roleData.rows && roleData.rows.length > 0) {
                    role = roleData.rows[0].role;
                }
            }
        }

        if (role !== "admin" && role !== "manager") {
            return res.status(403).json({ error: "Csak menedzserek és adminisztrátorok férhetnek hozzá." });
        }

        const sql = neon(process.env.DATABASE_URL);

        if (req.method === "PUT") {
            const { name, quantity, unit, location, description } = req.body;
            
            const result = await sql`
                UPDATE consumables 
                SET name = ${name}, quantity = ${quantity}, unit = ${unit}, location = ${location}, description = ${description}, updated_at = NOW()
                WHERE id = ${id}
                RETURNING *;
            `;
            return res.status(200).json(result[0]);
        }

        if (req.method === "DELETE") {
            await sql`DELETE FROM consumables WHERE id = ${id}`;
            return res.status(204).end();
        }

        res.setHeader("Allow", ["PUT", "DELETE"]);
        return res.status(405).end(`Method ${req.method} Not Allowed`);

    } catch (error) {
        console.error(error);
        return res.status(500).json({ error: "Hiba történt a szerveren." });
    }
}

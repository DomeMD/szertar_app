export default async function handler(req, res) {
    if (req.method !== "POST") return res.status(405).end();
    
    const { query, params = [] } = req.body;
    if (!query) return res.status(400).json({ error: "No query provided" });
    
    // Ignore leading comments to find the actual SQL command
    const cleanQuery = query.replace(/\/\*[\s\S]*?\*\//g, "").trim().toUpperCase();
    const isSelect = cleanQuery.startsWith("SELECT");
    
    // Auth Check for non-SELECT queries
    if (!isSelect) {
        const cookies = req.headers.cookie || "";
        const tokenCookie = cookies.split("; ").find(c => c.startsWith("ecset_token="));
        if (!tokenCookie) {
            return res.status(401).json({ error: "Nincs jogosultságod! Kérjük lépj be." });
        }
    }

    try {
        const neonUrl = process.env.DATABASE_URL;
        if (!neonUrl) {
             return res.status(500).json({ error: "DATABASE_URL nincs beállítva a Vercelen." });
        }
        
        // Parse the Neon connection string to build the SQL HTTP endpoint URL
        const urlObj = new URL(neonUrl);
        const neonSqlUrl = `https://${urlObj.hostname}/sql`;
        
        const response = await fetch(neonSqlUrl, {
            method: "POST",
            headers: {
                "Neon-Connection-String": neonUrl,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ query, params })
        });
        
        if (!response.ok) {
            const errText = await response.text();
            return res.status(response.status).json({ error: errText });
        }
        
        const data = await response.json();
        return res.status(200).json(data);
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
}

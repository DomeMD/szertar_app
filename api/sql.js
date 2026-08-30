export default async function handler(req, res) {
    if (req.method !== "POST") return res.status(405).end();
    
    const { query, params = [] } = req.body;
    if (!query) return res.status(400).json({ error: "No query provided" });
    
    // Ignore leading comments to find the actual SQL command
    const cleanQuery = query.replace(/\/\*[\s\S]*?\*\//g, "").trim().toUpperCase();
    const isSelect = cleanQuery.startsWith("SELECT");
    
    const cookies = req.headers.cookie || "";
    const tokenCookie = cookies.split("; ").find(c => c.startsWith("ecset_token="));
    if (!tokenCookie) {
        return res.status(401).json({ error: "Nincs jogosultságod! Kérjük lépj be." });
    }

    const token = tokenCookie.split("=")[1];
    
    const neonUrl = process.env.DATABASE_URL;
    if (!neonUrl) {
         return res.status(500).json({ error: "DATABASE_URL nincs beállítva a Vercelen." });
    }
    const urlObj = new URL(neonUrl);
    const neonSqlUrl = `https://${urlObj.hostname}/sql`;

    try {
        // 1. Verify token & get user info
        const userResponse = await fetch("https://ecset.cserkesz.hu/o/userinfo/", {
            headers: { "Authorization": `Bearer ${token}` }
        });
        
        if (!userResponse.ok) {
            return res.status(401).json({ error: "Érvénytelen vagy lejárt token. Kérjük lépj be újra." });
        }
        
        const userData = await userResponse.json();
        const ecsetKod = userData.preferred_username || userData.sub || userData.ecset_kod;

        // 2. Fetch role from DB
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

        // 3. Enforce RBAC
        if (role === "user") {
            if (!isSelect) {
                return res.status(403).json({ error: "Csak olvasási jogosultságod van." });
            }
            // Prevent stacked queries (SQL Injection) by forbidding semicolons 
            // except possibly at the very end of the string
            const checkQuery = cleanQuery.replace(/;$/, "");
            if (checkQuery.includes(";")) {
                return res.status(403).json({ error: "Érvénytelen lekérdezés." });
            }
        }

        // Prevent users from accessing other tables directly via SQL injection or custom queries, 
        // though we rely on the frontend, let's just make sure they don't query user_roles
        if (role !== "admin" && cleanQuery.includes("USER_ROLES")) {
            return res.status(403).json({ error: "Nincs jogosultságod ehhez a táblához." });
        }

        // 4. Execute actual query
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

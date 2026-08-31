export default async function handler(req, res) {
    const cookies = req.headers.cookie || "";
    const tokenCookie = cookies.split("; ").find(c => c.startsWith("ecset_token="));
    
    if (!tokenCookie) {
        return res.status(200).json({ loggedIn: false });
    }
    
    const token = tokenCookie.split("=")[1];
    try {
        const userResponse = await fetch("https://ecset.cserkesz.hu/o/userinfo/", {
            headers: { "Authorization": `Bearer ${token}` }
        });
        
        if (!userResponse.ok) {
            return res.status(200).json({ loggedIn: false });
        }
        
        const userData = await userResponse.json();
        const ecsetKod = userData.preferred_username || userData.sub || userData.ecset_kod;
        
        // --- Fetch role from Database ---
        let role = "user"; // default role
        const neonUrl = process.env.DATABASE_URL;
        
        if (neonUrl && ecsetKod) {
             const urlObj = new URL(neonUrl);
             const neonSqlUrl = `https://${urlObj.hostname}/sql`;
             
             // First, automatically bootstrap the admin if they match the ecset_kod
             if (ecsetKod === "AA5368-9") {
                 // Try to insert the admin if not exists
                 await fetch(neonSqlUrl, {
                     method: "POST",
                     headers: {
                         "Neon-Connection-String": neonUrl,
                         "Content-Type": "application/json"
                     },
                     body: JSON.stringify({ 
                         query: "INSERT INTO user_roles (ecset_kod, role) VALUES ($1, 'admin') ON CONFLICT (ecset_kod) DO NOTHING", 
                         params: [ecsetKod] 
                     })
                 });
             }
             
             // Query role
             const dbResponse = await fetch(neonSqlUrl, {
                 method: "POST",
                 headers: {
                     "Neon-Connection-String": neonUrl,
                     "Content-Type": "application/json"
                 },
                 body: JSON.stringify({ 
                     query: "SELECT role FROM user_roles WHERE ecset_kod = $1", 
                     params: [ecsetKod] 
                 })
             });
             
             if (dbResponse.ok) {
                 const dbData = await dbResponse.json();
                 if (dbData.rows && dbData.rows.length > 0) {
                     role = dbData.rows[0].role;
                 } else {
                     // Check if they are the hardcoded admin just in case table wasn't ready
                     if (ecsetKod === "AA5368-9") role = "admin";
                 }
             }
        }
        
        return res.status(200).json({ loggedIn: true, user: userData, role: role });
    } catch (error) {
        return res.status(500).json({ loggedIn: false, error: "Hiba történt" });
    }
}

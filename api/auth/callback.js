export default async function handler(req, res) {
    const { code } = req.query;
    const clientId = process.env.OIDC_CLIENT_ID;
    const clientSecret = process.env.OIDC_CLIENT_SECRET;
    
    const host = req.headers.host || 'localhost:3000';
    const protocol = host.includes('localhost') ? 'http' : 'https';
    const redirectUri = `${protocol}://${host}/api/auth/callback`;

    try {
        const tokenResponse = await fetch("https://ecset.cserkesz.hu/o/token/", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                client_id: clientId,
                client_secret: clientSecret,
                code: code,
                redirect_uri: redirectUri,
                grant_type: "authorization_code"
            })
        });

        if (!tokenResponse.ok) {
            const err = await tokenResponse.text();
            return res.status(400).send(`Hitelesítés sikertelen: ${err}`);
        }

        const tokenData = await tokenResponse.json();
        const accessToken = tokenData.access_token;
        
        // Fetch user info to store in DB
        try {
            const userResponse = await fetch("https://ecset.cserkesz.hu/o/userinfo/", {
                headers: { "Authorization": `Bearer ${accessToken}` }
            });
            if (userResponse.ok) {
                const userData = await userResponse.json();
                const ecsetKod = userData.preferred_username || userData.sub || userData.ecset_kod;
                const name = userData.name || `${userData.given_name || ''} ${userData.family_name || ''}`.trim() || "Ismeretlen";
                
                const neonUrl = process.env.DATABASE_URL;
                if (neonUrl && ecsetKod) {
                    const urlObj = new URL(neonUrl);
                    const neonSqlUrl = `https://${urlObj.hostname}/sql`;
                    
                    const query = `
                        INSERT INTO user_roles (ecset_kod, role, name, last_login) 
                        VALUES ($1, 'user', $2, NOW()) 
                        ON CONFLICT (ecset_kod) 
                        DO UPDATE SET name = $2, last_login = NOW()
                    `;
                    
                    await fetch(neonSqlUrl, {
                        method: "POST",
                        headers: {
                            "Neon-Connection-String": neonUrl,
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({ query, params: [ecsetKod, name] })
                    });
                }
            }
        } catch (e) {
            console.error("Hiba a felhasználói adatok mentésekor:", e);
        }
        
        res.setHeader("Set-Cookie", `ecset_token=${accessToken}; HttpOnly; Path=/; Max-Age=36000; Secure; SameSite=Lax`);
        res.redirect("/");
    } catch (error) {
        return res.status(500).send("Belső szerverhiba a hitelesítés során.");
    }
}

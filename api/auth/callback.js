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
        
        res.setHeader("Set-Cookie", `ecset_token=${tokenData.access_token}; HttpOnly; Path=/; Max-Age=36000; Secure; SameSite=Lax`);
        res.redirect("/");
    } catch (error) {
        return res.status(500).send("Belső szerverhiba a hitelesítés során.");
    }
}

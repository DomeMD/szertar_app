export default async function handler(req, res) {
    const cookies = req.headers.cookie || "";
    const tokenCookie = cookies.split("; ").find(c => c.startsWith("ecset_token="));
    
    if (!tokenCookie) {
        return res.status(401).json({ loggedIn: false });
    }
    
    const token = tokenCookie.split("=")[1];
    try {
        const userResponse = await fetch("https://ecset.cserkesz.hu/o/userinfo/", {
            headers: { "Authorization": `Bearer ${token}` }
        });
        
        if (!userResponse.ok) {
            return res.status(401).json({ loggedIn: false });
        }
        
        const userData = await userResponse.json();
        return res.status(200).json({ loggedIn: true, user: userData });
    } catch (error) {
        return res.status(500).json({ loggedIn: false, error: "Hiba történt" });
    }
}

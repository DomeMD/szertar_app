export default function handler(req, res) {
    const clientId = process.env.OIDC_CLIENT_ID;
    
    const host = req.headers.host || 'localhost:3000';
    const protocol = host.includes('localhost') ? 'http' : 'https';
    
    const redirectUri = `${protocol}://${host}/api/auth/callback`;
    const authUrl = `https://ecset.cserkesz.hu/o/authorize/?response_type=code&client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=openid email profile cserkesz`;
    
    res.redirect(authUrl);
}

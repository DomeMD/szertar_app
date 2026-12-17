// Az első admin Ecset-kódja. Nyilvános repóban nincs beégetett alapérték,
// ezért az ADMIN_ECSET_KOD környezeti változót kötelező beállítani.
const ADMIN_ECSET_KOD = process.env.ADMIN_ECSET_KOD || "";

// OIDC szolgáltató. Az alapértelmezés a cserkész Ecset; más szolgáltatóhoz
// (Keycloak, Google, Auth0, ...) állítsd be az OIDC_* környezeti változókat.
const OIDC_AUTHORIZE_URL =
    process.env.OIDC_AUTHORIZE_URL || "https://ecset.cserkesz.hu/o/authorize/";
const OIDC_TOKEN_URL =
    process.env.OIDC_TOKEN_URL || "https://ecset.cserkesz.hu/o/token/";
const OIDC_USERINFO_URL =
    process.env.OIDC_USERINFO_URL || "https://ecset.cserkesz.hu/o/userinfo/";
const OIDC_SCOPE = process.env.OIDC_SCOPE || "openid email profile cserkesz";
const OIDC_USERNAME_CLAIM = process.env.OIDC_USERNAME_CLAIM || "";

import { getTeamScope, hasTeamAccess } from "../_lib/team.js";

// A felhasználó azonosítója: előbb a beállított claim, majd a szolgáltató
// által adott alapértékek.
function getSubjectCode(userData) {
    if (OIDC_USERNAME_CLAIM && userData[OIDC_USERNAME_CLAIM]) {
        return String(userData[OIDC_USERNAME_CLAIM]);
    }
    return userData.preferred_username || userData.sub || userData.ecset_kod;
}

function handleLogin(req, res) {
    const clientId = process.env.OIDC_CLIENT_ID;

    const host = req.headers.host || "localhost:3000";
    const protocol = host.includes("localhost") ? "http" : "https";

    const redirectUri = `${protocol}://${host}/api/auth/callback`;
    const authUrl =
        `${OIDC_AUTHORIZE_URL}?response_type=code&client_id=${clientId}` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&scope=${encodeURIComponent(OIDC_SCOPE)}`;

    res.redirect(authUrl);
}

function handleLogout(req, res) {
    res.setHeader(
        "Set-Cookie",
        `ecset_token=; HttpOnly; Path=/; Max-Age=0; Secure; SameSite=Lax`,
    );
    res.redirect("/");
}

async function handleCallback(req, res) {
    const { code } = req.query;
    const clientId = process.env.OIDC_CLIENT_ID;
    const clientSecret = process.env.OIDC_CLIENT_SECRET;

    const host = req.headers.host || "localhost:3000";
    const protocol = host.includes("localhost") ? "http" : "https";
    const redirectUri = `${protocol}://${host}/api/auth/callback`;

    try {
        const tokenResponse = await fetch(OIDC_TOKEN_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                client_id: clientId,
                client_secret: clientSecret,
                code: code,
                redirect_uri: redirectUri,
                grant_type: "authorization_code",
            }),
        });

        if (!tokenResponse.ok) {
            const err = await tokenResponse.text();
            return res.status(400).send(`Hitelesítés sikertelen: ${err}`);
        }

        const tokenData = await tokenResponse.json();
        const accessToken = tokenData.access_token;

        // Fetch user info to store in DB
        try {
            const userResponse = await fetch(OIDC_USERINFO_URL, {
                headers: { Authorization: `Bearer ${accessToken}` },
            });
            if (userResponse.ok) {
                const userData = await userResponse.json();
                const ecsetKod = getSubjectCode(userData);
                const name =
                    userData.name ||
                    `${userData.given_name || ""} ${userData.family_name || ""}`.trim() ||
                    "Ismeretlen";

                const neonUrl = process.env.DATABASE_URL;
                if (neonUrl && ecsetKod) {
                    const urlObj = new URL(neonUrl);
                    const neonSqlUrl = `https://${urlObj.hostname}/sql`;

                    const query = `
                        INSERT INTO user_roles (ecset_kod, role, name, team, last_login) 
                        VALUES ($1, 'user', $2, $3, NOW()) 
                        ON CONFLICT (ecset_kod) 
                        DO UPDATE SET name = $2,
                            team = COALESCE(NULLIF($3, ''), user_roles.team),
                            last_login = NOW()
                    `;

                    await fetch(neonSqlUrl, {
                        method: "POST",
                        headers: {
                            "Neon-Connection-String": neonUrl,
                            "Content-Type": "application/json",
                        },
                        body: JSON.stringify({
                            query,
                            params: [ecsetKod, name, getTeamScope(userData)],
                        }),
                    });
                }
            }
        } catch (e) {
            console.error("Hiba a felhasználói adatok mentésekor:", e);
        }

        res.setHeader(
            "Set-Cookie",
            `ecset_token=${accessToken}; HttpOnly; Path=/; Max-Age=36000; Secure; SameSite=Lax`,
        );
        res.redirect("/");
    } catch (error) {
        return res.status(500).send("Belső szerverhiba a hitelesítés során.");
    }
}

async function handleMe(req, res) {
    const cookies = req.headers.cookie || "";
    const tokenCookie = cookies
        .split("; ")
        .find((c) => c.startsWith("ecset_token="));

    if (!tokenCookie) {
        return res.status(200).json({ loggedIn: false });
    }

    const token = tokenCookie.split("=")[1];
    try {
        const userResponse = await fetch(OIDC_USERINFO_URL, {
            headers: { Authorization: `Bearer ${token}` },
        });

        if (!userResponse.ok) {
            return res.status(200).json({ loggedIn: false });
        }

        const userData = await userResponse.json();
        const ecsetKod = getSubjectCode(userData);

        // --- Fetch role from Database ---
        let role = "user"; // default role
        let team = ""; // bejelentkezéskor mentett csapat (pl. mcssz/47)
        const neonUrl = process.env.DATABASE_URL;

        if (neonUrl && ecsetKod) {
            const urlObj = new URL(neonUrl);
            const neonSqlUrl = `https://${urlObj.hostname}/sql`;

            // First, automatically bootstrap the admin if they match the ecset_kod
            if (ecsetKod === ADMIN_ECSET_KOD) {
                // Try to insert the admin if not exists
                await fetch(neonSqlUrl, {
                    method: "POST",
                    headers: {
                        "Neon-Connection-String": neonUrl,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        query: "INSERT INTO user_roles (ecset_kod, role) VALUES ($1, 'admin') ON CONFLICT (ecset_kod) DO UPDATE SET role = 'admin'",
                        params: [ecsetKod],
                    }),
                });
            }

            // Query role
            const dbResponse = await fetch(neonSqlUrl, {
                method: "POST",
                headers: {
                    "Neon-Connection-String": neonUrl,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    query: "SELECT role, team FROM user_roles WHERE ecset_kod = $1",
                    params: [ecsetKod],
                }),
            });

            if (dbResponse.ok) {
                const dbData = await dbResponse.json();
                if (dbData.rows && dbData.rows.length > 0) {
                    role = dbData.rows[0].role;
                    team = dbData.rows[0].team || "";
                } else {
                    // Check if they are the hardcoded admin just in case table wasn't ready
                    if (ecsetKod === ADMIN_ECSET_KOD) role = "admin";
                }
            }
        }

        return res.status(200).json({
            loggedIn: true,
            user: userData,
            role: role,
            canSeeConsumables: hasTeamAccess(team, role),
        });
    } catch (error) {
        return res.status(500).json({ loggedIn: false, error: "Hiba történt" });
    }
}

const routes = {
    login: handleLogin,
    logout: handleLogout,
    callback: handleCallback,
    me: handleMe,
};

// Egy Vercel Function mind a négy auth végpontra:
//   /api/auth/login | /api/auth/logout | /api/auth/callback | /api/auth/me
export default function handler(req, res) {
    const action = [].concat(req.query.action || [])[0];
    const route = routes[action];
    if (!route) {
        return res.status(404).json({ error: "Ismeretlen auth művelet." });
    }
    return route(req, res);
}

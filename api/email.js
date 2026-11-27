// Az első admin Ecset-kódja. Nyilvános repóban nincs beégetett alapérték,
// ezért az ADMIN_ECSET_KOD környezeti változót kötelező beállítani.
const ADMIN_ECSET_KOD = process.env.ADMIN_ECSET_KOD || "";

// Az OIDC userinfo végpont. Alapértelmezés: Ecset; más szolgáltatónál állítsd
// be az OIDC_USERINFO_URL környezeti változót.
const OIDC_USERINFO_URL =
    process.env.OIDC_USERINFO_URL || "https://ecset.cserkesz.hu/o/userinfo/";

export default async function handler(req, res) {
    if (req.method !== "POST") return res.status(405).end();

    // Auth Check
    const cookies = req.headers.cookie || "";
    const tokenCookie = cookies
        .split("; ")
        .find((c) => c.startsWith("ecset_token="));
    if (!tokenCookie) {
        return res.status(401).json({ error: "Nincs jogosultságod!" });
    }

    const token = tokenCookie.split("=")[1];

    const neonUrl = process.env.DATABASE_URL;
    if (!neonUrl) {
        return res.status(500).json({ error: "DATABASE_URL nincs beállítva." });
    }
    const urlObj = new URL(neonUrl);
    const neonSqlUrl = `https://${urlObj.hostname}/sql`;

    try {
        // Verify token
        const userResponse = await fetch(OIDC_USERINFO_URL, {
            headers: { Authorization: `Bearer ${token}` },
        });
        if (!userResponse.ok)
            return res.status(401).json({ error: "Érvénytelen token." });

        const userData = await userResponse.json();
        const ecsetKod =
            userData.preferred_username || userData.sub || userData.ecset_kod;

        // Fetch role
        let role = "user";
        if (ecsetKod === ADMIN_ECSET_KOD) {
            role = "admin";
        } else {
            const roleRes = await fetch(neonSqlUrl, {
                method: "POST",
                headers: {
                    "Neon-Connection-String": neonUrl,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    query: "SELECT role FROM user_roles WHERE ecset_kod = $1",
                    params: [ecsetKod],
                }),
            });
            if (roleRes.ok) {
                const roleData = await roleRes.json();
                if (roleData.rows && roleData.rows.length > 0) {
                    role = roleData.rows[0].role;
                }
            }
        }

        if (role === "user") {
            return res
                .status(403)
                .json({ error: "Nincs jogosultságod emailt küldeni." });
        }

        const issuerName =
            userData.name || userData.preferred_username || "Ismeretlen";

        const { borrower, reason, duration, itemsListHtml } = req.body;

        const emailJsPayload = {
            service_id: process.env.EMAILJS_SERVICE_ID,
            template_id: process.env.EMAILJS_TEMPLATE_ID,
            user_id: process.env.EMAILJS_PUBLIC_KEY,
            accessToken: process.env.EMAILJS_PRIVATE_KEY,
            template_params: {
                borrower: borrower || "Ismeretlen",
                reason: reason || "Nincs megadva",
                duration: duration || "Ismeretlen",
                itemsListHtml: itemsListHtml,
                person: issuerName,
            },
        };

        const emailRes = await fetch(
            "https://api.emailjs.com/api/v1.0/email/send",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(emailJsPayload),
            },
        );

        if (!emailRes.ok) {
            const errText = await emailRes.text();
            throw new Error(errText);
        }

        return res.status(200).json({ success: true });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
}

// Közös HTTP segédek az API végpontokhoz.
//
// Az `_` előtagú fájlokat a Vercel nem teszi elérhetővé külön függvényként,
// így ezek nem növelik a függvények számát.

const ALLOW_HEADERS =
    "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version";

// CORS fejlécek beállítása. A `methods` értéke pl. "POST,OPTIONS".
export function setCorsHeaders(res, methods) {
    res.setHeader("Access-Control-Allow-Credentials", true);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", methods);
    res.setHeader("Access-Control-Allow-Headers", ALLOW_HEADERS);
}

// Az ecset_token cookie értéke, vagy null, ha nincs ilyen cookie.
export function getToken(req) {
    const cookies = req.headers.cookie || "";
    const tokenCookie = cookies
        .split("; ")
        .find((c) => c.startsWith("ecset_token="));
    if (!tokenCookie) return null;
    return tokenCookie.split("=")[1];
}

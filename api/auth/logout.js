export default function handler(req, res) {
    res.setHeader("Set-Cookie", `ecset_token=; HttpOnly; Path=/; Max-Age=0; Secure; SameSite=Lax`);
    res.redirect("/");
}

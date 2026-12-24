// GET /api/ics?key=...  — все записи как календарь (.ics): можно скачать или подписаться из Google Календаря
const L = require("./_lib");
module.exports = async (req, res) => {
  try {
    const key = String((req.query && req.query.key) || "");
    if (!process.env.ADMIN_PASSWORD || key !== L.icsKey()) return res.status(404).send("not found");
    const s = await L.load();
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", 'inline; filename="vstrechi.ics"');
    res.setHeader("Cache-Control", "no-store");
    res.status(200).send(L.ics(s.books));
  } catch (e) {
    console.error(e);
    res.status(500).send("error");
  }
};

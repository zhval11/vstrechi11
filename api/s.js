// Единственная точка API: POST /api/s  { a: "get" | "book" | "drop" | "login" | "aget" | "aset" | "adel", ... }
const L = require("./_lib");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isDay = (d) => typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d);
const isHour = (h) => Number.isInteger(h) && h >= 11 && h <= 24;

const pub = (s) => ({
  from: s.from,
  to: s.to,
  blocked: s.blocked,
  closed: s.closed,
  books: s.books.map(({ id, day, time, end }) => ({ id, day, time, end })),
});
const own = ({ token, ...rest }) => rest;

function shut(s, d, h) {
  return d in s.blocked || (s.closed[d] || []).includes(h);
}
// перед каждой встречей занят ещё один час (дорога); друзьям это не показывается
function free(s, d, time, end, exceptId) {
  const e = end || time + 1;
  for (let h = time; h < e; h++) if (shut(s, d, h)) return false;
  return !s.books.some((b) => b.id !== exceptId && b.day === d && time - 1 < L.endOf(b) && b.time - 1 < e);
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ e: "method" });
  let b = req.body;
  if (typeof b === "string") {
    try { b = JSON.parse(b); } catch (e) { b = null; }
  }
  if (!b || typeof b !== "object") return res.status(400).json({ e: "bad" });

  try {
    const admin = async () => {
      if (L.checkPw(b.pw)) return true;
      await sleep(800); // тормозим перебор пароля
      return false;
    };

    if (b.a === "login") {
      if (!(await admin())) return res.status(401).json({ e: "auth" });
      return res.json({ ok: true });
    }

    const s = await L.load();

    if (b.a === "get") {
      const tokens = b.tokens && typeof b.tokens === "object" ? b.tokens : {};
      const mine = s.books.filter((x) => tokens[x.id] && tokens[x.id] === x.token).map(own);
      return res.json({ state: pub(s), mine });
    }

    if (b.a === "book") {
      const name = String(b.name || "").trim().slice(0, 40);
      const day = b.day;
      const time = Number(b.time);
      const end = b.end ? Number(b.end) : null;
      if (!name || !isDay(day) || day < s.from || day > s.to || !isHour(time) || (end !== null && (!isHour(end) || end <= time)))
        return res.status(400).json({ e: "bad" });
      const act = L.ACTS.includes(b.act) ? b.act : null;
      const ownText = String(b.own || "").trim().slice(0, 80);

      let rec = null;
      if (b.id) {
        rec = s.books.find((x) => x.id === Number(b.id));
        if (!rec || !b.token || rec.token !== b.token) return res.status(403).json({ e: "auth" });
      } else if (s.books.length >= 300) {
        return res.status(429).json({ e: "full" });
      }
      if (!free(s, day, time, end, rec && rec.id)) return res.status(409).json({ e: "taken" });

      if (rec) Object.assign(rec, { name, act, own: ownText, day, time, end });
      else {
        rec = { id: s.next++, token: require("crypto").randomBytes(12).toString("hex"), name, act, own: ownText, day, time, end, created: Date.now() };
        s.books.push(rec);
      }
      await L.save(s);
      await L.notify(
        (b.id ? "Запись изменена: " : "Новая запись: ") + name,
        `${L.dayText(day)}, ${L.whenText(rec)}\n${L.actText(rec)}`,
        rec
      );
      return res.json({ booking: rec });
    }

    if (b.a === "drop") {
      const rec = s.books.find((x) => x.id === Number(b.id));
      if (!rec) return res.json({ ok: true });
      if (!b.token || rec.token !== b.token) return res.status(403).json({ e: "auth" });
      s.books = s.books.filter((x) => x !== rec);
      await L.save(s);
      await L.notify("Запись отменена: " + rec.name, `${L.dayText(rec.day)}, ${L.whenText(rec)}`);
      return res.json({ ok: true });
    }

    // дальше только для владельца
    if (!(await admin())) return res.status(401).json({ e: "auth" });

    if (b.a === "aget") {
      return res.json({
        state: { from: s.from, to: s.to, blocked: s.blocked, closed: s.closed, notes: s.notes, books: s.books.map(own) },
        ics: "/api/ics?key=" + L.icsKey(),
      });
    }

    if (b.a === "aset") {
      const p = b.patch || {};
      if (isDay(p.from) && isDay(p.to) && p.from <= p.to) {
        s.from = p.from;
        s.to = p.to;
      }
      if (p.blocked && typeof p.blocked === "object")
        s.blocked = Object.fromEntries(Object.keys(p.blocked).filter(isDay).map((d) => [d, true]));
      if (p.closed && typeof p.closed === "object")
        s.closed = Object.fromEntries(
          Object.entries(p.closed).filter(([d, l]) => isDay(d) && Array.isArray(l)).map(([d, l]) => [d, l.map(Number).filter(isHour)])
        );
      if (p.notes && typeof p.notes === "object")
        s.notes = Object.fromEntries(Object.entries(p.notes).filter(([d]) => isDay(d)).map(([d, t]) => [d, String(t).slice(0, 80)]));
      await L.save(s);
      return res.json({ ok: true });
    }

    if (b.a === "atest") {
      const [tg, ntfy] = await L.notify("Проверка уведомлений", "Если ты это видишь, всё настроено правильно.");
      return res.json({ tg, ntfy });
    }

    if (b.a === "adel") {
      s.books = s.books.filter((x) => x.id !== Number(b.id));
      await L.save(s);
      return res.json({ ok: true });
    }

    return res.status(400).json({ e: "bad" });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ e: "server" });
  }
};

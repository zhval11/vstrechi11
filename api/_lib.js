// Общий код для функций Vercel: хранилище (Upstash Redis по REST), пароль, время, календарь.
const crypto = require("crypto");

const KEY = "vstrechi:state";
const ACTS = ["bar", "food", "sport", "home", "own"];
const ACT_RU = { bar: "Сходить в бар", food: "Покушать где-то", sport: "Спорт", home: "Пригласить в гости", own: "Свой вариант" };
const TZ_SHIFT = 7; // Новосибирск, UTC+7, без перехода на летнее время

const DEFAULTS = () => ({
  from: "2027-01-06",
  to: "2027-01-12",
  blocked: {},
  closed: { "2027-01-10": [11, 12, 13, 14, 15, 16, 17, 18, 19, 20] },
  notes: {},
  books: [],
  next: 1,
});

async function kv(cmd) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("storage-not-configured");
  const r = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
  });
  if (!r.ok) throw new Error("storage-" + r.status);
  return (await r.json()).result;
}

async function load() {
  const v = await kv(["GET", KEY]);
  return v ? { ...DEFAULTS(), ...JSON.parse(v) } : DEFAULTS();
}
const save = (s) => kv(["SET", KEY, JSON.stringify(s)]);

const sha = (s) => crypto.createHash("sha256").update(s).digest();
function checkPw(pw) {
  const real = process.env.ADMIN_PASSWORD;
  if (!real || typeof pw !== "string") return false;
  return crypto.timingSafeEqual(sha(pw), sha(real));
}
// ссылка на календарь-подписку: ключ выводится из пароля, отдельной настройки не нужно
const icsKey = () => sha("ics:" + (process.env.ADMIN_PASSWORD || "")).toString("hex").slice(0, 24);

const endOf = (b) => b.end || b.time + 1;
const utc = (day, hour) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hour - TZ_SHIFT));
};
// «плавающее» новосибирское время для событий с TZID/ctz
const local = (day, hour) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hour)).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "");
};
const title = (b) => `Встреча: ${b.name} (${whenText(b)} нск)`;
const stamp = (dt) => dt.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
const actText = (b) => (b.act === "own" ? b.own || "Свой вариант" : ACT_RU[b.act] || "пока не решили");
const whenText = (b) => `${b.time}:00` + (b.end ? `–${b.end}:00` : "");
const dayText = (day) =>
  new Date(day + "T12:00:00Z").toLocaleDateString("ru-RU", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });

function gcal(b) {
  const p = new URLSearchParams({
    action: "TEMPLATE",
    text: title(b),
    dates: local(b.day, b.time) + "/" + local(b.day, endOf(b)),
    ctz: "Asia/Novosibirsk",
    details: actText(b) + "\nВремя новосибирское (UTC+7)",
  });
  return "https://calendar.google.com/calendar/render?" + p;
}

const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
function ics(books) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//vstrechi//RU", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Встречи в Новосибирске", "X-WR-TIMEZONE:Asia/Novosibirsk",
    "BEGIN:VTIMEZONE", "TZID:Asia/Novosibirsk", "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:+0700", "TZOFFSETTO:+0700", "TZNAME:+07", "END:STANDARD", "END:VTIMEZONE"];
  const now = stamp(new Date());
  for (const b of books) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:vstrechi-${b.id}@vstrechi`,
      `DTSTAMP:${now}`,
      `DTSTART;TZID=Asia/Novosibirsk:${local(b.day, b.time)}`,
      `DTEND;TZID=Asia/Novosibirsk:${local(b.day, endOf(b))}`,
      `SUMMARY:${esc(title(b))}`,
      `DESCRIPTION:${esc(actText(b))}`,
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

// уведомления: Telegram-бот (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID) и/или ntfy (NTFY_TOPIC)
async function viaTelegram(title, message, b) {
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return "не заданы TELEGRAM_BOT_TOKEN и/или TELEGRAM_CHAT_ID (или не сделан Redeploy после их добавления)";
  const base = (process.env.TELEGRAM_API_URL || "https://api.telegram.org").replace(/\/$/, "");
  const body = { chat_id: chat, text: title + "\n" + message, disable_web_page_preview: true };
  if (b) body.reply_markup = { inline_keyboard: [[{ text: "В Google Календарь", url: gcal(b) }]] };
  try {
    const r = await fetch(`${base}/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (r.ok) return true;
    let d = "";
    try { d = (await r.json()).description || ""; } catch (e) {}
    console.error("telegram", r.status, d);
    return "Telegram ответил " + r.status + ": " + d;
  } catch (e) {
    console.error("telegram", e);
    return "не удалось связаться с Telegram: " + e.message;
  }
}
async function viaNtfy(title, message, b) {
  const topic = process.env.NTFY_TOPIC;
  if (!topic) return null;
  const base = (process.env.NTFY_URL || "https://ntfy.sh").replace(/\/$/, "");
  const body = { topic, title, message, tags: ["calendar"], priority: 4 };
  if (b) body.actions = [{ action: "view", label: "В Google Календарь", url: gcal(b) }];
  try {
    const r = await fetch(base, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(4000) });
    return r.ok;
  } catch (e) {
    return false;
  }
}
const notify = (title, message, b) => Promise.all([viaTelegram(title, message, b), viaNtfy(title, message, b)]);

module.exports = { ACTS, load, save, checkPw, icsKey, ics, gcal, notify, endOf, actText, whenText, dayText };

// Day review for the owner and view-only admins: for each day picked (up to 7),
// each field user's Start/End day, fake-GPS count, route numbers and the same
// warnings the TV shows, worked out as if the day had just ended.
//   GET /api/review?from=YYYY-MM-DD&to=YYYY-MM-DD
import { store } from "../lib/store.js";
import { guard, loadUsers, fail } from "../lib/auth.js";
import { loadSettings, loadVisits } from "../lib/data.js";
import { nepal, isDate, addDays } from "../lib/time.js";
import { loadTracks } from "../lib/track.js";
import { watchDay } from "../shared/watch.js";

export default async function handler(req, res) {
  try {
    const me = await guard(req, res, ["admin", "viewer"]);
    if (!me) return;
    const { date: today } = nepal();
    let from = isDate(req.query.from) ? req.query.from : today;
    let to = isDate(req.query.to) ? req.query.to : today;
    if (from > to) [from, to] = [to, from];
    const span = [];
    for (let d = from; d <= to && span.length < 8; d = addDays(d, 1)) span.push(d);
    if (span.length > 7) return res.status(400).json({ error: "Pick 7 days or fewer." });

    const [users, settings, shops, visits] = await Promise.all([loadUsers(), loadSettings(), store.hall("field:shops"), loadVisits(from, to)]);
    const reps = Object.values(users).filter((u) => u.role === "rep" && u.active !== false);
    const out = [];
    for (const date of span) {
      const [days, tracks] = await Promise.all([store.hall("field:day:" + date), loadTracks(date)]);
      // A past day is judged at its end (21:00 Nepal), today at this moment.
      const nowSec = date === today ? Math.floor(Date.now() / 1000) : Math.floor(Date.parse(date + "T21:00:00+05:45") / 1000);
      const watch = watchDay({ date, nowSec, users: reps, visits: visits.filter((v) => v.date === date), days, tracks, shops: Object.values(shops), dailyVisits: settings.dailyVisits });
      const points = Object.fromEntries(Object.entries(tracks).map(([e, line]) => [e, { n: line.length, first: line[0] && line[0][2], last: line.length && line[line.length - 1][2] }]));
      out.push({ date, days, points, watch: { reps: watch.reps, alerts: watch.alerts, team: watch.team } });
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({ from, to, today, settings: { dailyVisits: settings.dailyVisits }, review: out });
  } catch (e) {
    fail(res, e);
  }
}

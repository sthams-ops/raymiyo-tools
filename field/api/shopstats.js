// Per-shop numbers for the Shops tab summary, from every check-in since the app went live:
// visits, live orders (cancelled CRM orders left out), sales, last visit and where the shop stands.
//   GET /api/shopstats
import { store } from "../lib/store.js";
import { guard, fail } from "../lib/auth.js";
import { loadVisits } from "../lib/data.js";
import { nepal } from "../lib/time.js";

export default async function handler(req, res) {
  try {
    const me = await guard(req, res, ["admin", "viewer"]);
    if (!me) return;
    const { date: today } = nepal();
    const launch = await store.get("field:launch");
    const from = (launch && launch.date) || "2026-01-01";
    const visits = await loadVisits(from, today);
    const stats = {};
    for (const v of visits) {
      const s = (stats[v.shopId] = stats[v.shopId] || { visits: 0, orders: 0, value: 0, cancelled: 0, first: v.date, last: "", lastOutcome: "", lastTalk: "" });
      s.visits += 1;
      s.last = v.date;
      s.lastOutcome = v.outcome;
      if (v.outcome === "order") {
        if (v.cancelled) s.cancelled += 1;
        else {
          s.orders += 1;
          s.value += Number(v.value) || 0;
        }
      } else {
        s.lastTalk = v.outcome; // what the shop said the last time no order was taken
      }
    }
    for (const s of Object.values(stats)) {
      s.value = Math.round(s.value * 100) / 100;
      // One place per shop: ordered beats everything; otherwise the latest answer.
      s.status = s.orders > 0 ? (s.orders > 1 ? "repeat" : "ordered") : s.lastTalk === "interested" ? "interested" : s.lastTalk === "no" ? "no" : s.lastTalk === "absent" ? "absent" : "cancelled";
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({ today, from, stats });
  } catch (e) {
    fail(res, e);
  }
}

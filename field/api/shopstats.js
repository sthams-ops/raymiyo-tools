// Per-shop numbers for the Shops tab, from every check-in since the app went live,
// with each order's latest state from CRM (Created / Approved / Delivered / Cancelled,
// refreshed at most every 10 minutes) and deliveries and payments recorded in the app.
//   GET /api/shopstats
import { store } from "../lib/store.js";
import { guard, fail } from "../lib/auth.js";
import { loadVisits } from "../lib/data.js";
import { nepal } from "../lib/time.js";
import { checkCancellations } from "../lib/cancels.js";

const r2 = (n) => Math.round(n * 100) / 100;

export default async function handler(req, res) {
  try {
    const me = await guard(req, res, ["admin", "viewer"]);
    if (!me) return;
    // Bring order states up to date with CRM first (skipped if done in the last 10 minutes).
    // Waits at most 6 seconds; a slow CRM finishes in the background and shows next time.
    await Promise.race([checkCancellations().catch(() => {}), new Promise((r) => setTimeout(r, 6000))]);
    const { date: today } = nepal();
    const launch = await store.get("field:launch");
    const from = (launch && launch.date) || "2026-01-01";
    const visits = await loadVisits(from, today);
    const stats = {};
    for (const v of visits) {
      const s = (stats[v.shopId] = stats[v.shopId] || { visits: 0, orders: 0, value: 0, delivered: 0, deliveredValue: 0, pending: 0, pendingValue: 0, pendingSince: "", lastDelivered: "", cancelled: 0, first: v.date, last: "", lastOutcome: "", lastTalk: "" });
      s.visits += 1;
      s.last = v.date;
      s.lastOutcome = v.outcome;
      if (v.outcome !== "order") {
        s.lastTalk = v.outcome; // what the shop said the last time no order was taken
        continue;
      }
      if (v.cancelled) {
        s.cancelled += 1;
        continue;
      }
      const value = Number(v.value) || 0;
      s.orders += 1;
      s.value += value;
      if (v.soStatus === "Delivered" || v.deliveredOn) {
        s.delivered += 1;
        s.deliveredValue += value;
        // The delivery date is known only when it was recorded in the app.
        if (v.deliveredOn && v.deliveredOn > s.lastDelivered) s.lastDelivered = v.deliveredOn;
      } else {
        s.pending += 1;
        s.pendingValue += value;
        if (!s.pendingSince || v.date < s.pendingSince) s.pendingSince = v.date;
        s.pendingState = v.soStatus || "Created";
      }
    }
    for (const s of Object.values(stats)) {
      s.value = r2(s.value);
      s.deliveredValue = r2(s.deliveredValue);
      s.pendingValue = r2(s.pendingValue);
      // One place per shop, newest state first: an order still to deliver, then a delivered
      // customer, then the shop's latest answer.
      s.status = s.pending > 0 ? "pending" : s.delivered > 0 ? "customer" : s.lastTalk === "interested" ? "interested" : s.lastTalk === "no" ? "no" : s.lastTalk === "absent" ? "absent" : "cancelled";
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({ today, from, stats });
  } catch (e) {
    fail(res, e);
  }
}

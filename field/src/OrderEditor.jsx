// Change an order's products, margin or payment while it is still open in CRM
// (Created or Approved, not delivered, not invoiced). CRM is changed first; the
// app only saves when CRM took the change, so both always show the same order.
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { api } from "./api.js";
import { fmtDay } from "./ui.jsx";
import { money, orderTotals, orderLock } from "../shared/rules.js";

export function OpenOrders({ orders, shops, users, showRep, products, settings, reload, say }) {
  const [editing, setEditing] = useState(null);
  if (!orders.length) return <p className="muted">No open orders. Orders stay here until they are delivered.</p>;
  return (
    <div className="rows">
      {orders
        .slice()
        .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
        .map((v) =>
          editing === v.id ? (
            <OrderEditor key={v.id} visit={v} products={products} settings={settings} close={() => setEditing(null)} reload={reload} say={say} />
          ) : (
            <div key={v.id} className="row plain acts order-open">
              <span className="what">
                <b>{(shops[v.shopId] && shops[v.shopId].name) || v.shopName}</b>
                <small>
                  {fmtDay(v.date)} {v.time}
                  {showRep && users[v.rep] ? " · " + users[v.rep].name.split(" ")[0] : ""} · {money(v.value)} · {v.terms || "Cash"} · {v.soStatus ? "CRM: " + v.soStatus : v.soId ? "In CRM" : "Not in CRM yet"}
                  {v.edits && v.edits.length ? ` · edited ${v.edits.length}×` : ""}
                </small>
                {v.items && v.items.length ? <small className="items">{v.items.map((i) => `${i.qty} × ${i.name}`).join(" · ")}</small> : null}
              </span>
              {v.items && v.items.length ? (
                <button className="btn small" onClick={() => setEditing(v.id)}>Edit order</button>
              ) : null}
            </div>
          )
        )}
    </div>
  );
}

export default function OrderEditor({ visit, products, settings, close, reload, say }) {
  const [qty, setQty] = useState(() => Object.fromEntries((visit.items || []).map((i) => [i.id, i.qty])));
  const [margin, setMargin] = useState(String(visit.margin ?? 0));
  const [terms, setTerms] = useState(visit.terms || "Cash");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const lock = orderLock(visit);

  // Products on the order first, then the rest of the list.
  const list = useMemo(() => {
    const known = new Map(products.map((p) => [p.id, p]));
    // A product no longer on the CRM list still shows, so it can be removed.
    for (const i of visit.items || []) if (!known.has(i.id)) known.set(i.id, { id: i.id, name: i.name, price: i.price, category: "On this order" });
    const all = [...known.values()];
    const needle = q.trim().toLowerCase();
    return all
      .filter((p) => !needle || p.name.toLowerCase().includes(needle) || qty[p.id] > 0)
      .sort((a, b) => (qty[b.id] > 0) - (qty[a.id] > 0) || (a.category || "").localeCompare(b.category || "") || a.name.localeCompare(b.name));
  }, [products, visit.items, q, qty]);
  const priceOf = (id) => (list.find((p) => p.id === id) || {}).price || 0;
  const picked = Object.entries(qty)
    .map(([id, n]) => ({ id, qty: Number(n) || 0, price: priceOf(id) }))
    .filter((i) => i.qty > 0);
  const totals = orderTotals(picked, Number(margin) || 0);
  const key = (items) => JSON.stringify(items.map((i) => [i.id, Number(i.qty)]).sort());
  const changed = key(picked) !== key(visit.items || []) || (Number(margin) || 0) !== (Number(visit.margin) || 0) || terms !== (visit.terms || "Cash");
  const set = (id, n) => setQty((x) => ({ ...x, [id]: Math.max(0, Math.min(9999, Number(n) || 0)) }));

  async function save() {
    setErr("");
    if (!picked.length) return setErr("Keep at least one product. To drop the whole order, ask the office to cancel it in CRM.");
    const m = Number(margin) || 0;
    if (m < 0 || m > settings.maxMargin) return setErr(`Margin must be between 0 and ${settings.maxMargin}%.`);
    setBusy(true);
    try {
      await api.updateVisit({ action: "editOrder", id: visit.id, items: picked.map(({ id, qty }) => ({ id, qty })), margin: m, terms });
      say(`Order changed to ${money(totals.total)}. CRM is updated.`);
      await reload();
      close();
    } catch (e) {
      setErr(e.message);
      if (/delivered|invoiced|cancelled|no longer/i.test(e.message)) await reload();
    } finally {
      setBusy(false);
    }
  }

  if (lock) {
    return (
      <div className="card editbox">
        <p className="warnbox">{lock}</p>
        <button className="btn" onClick={close}>Close</button>
      </div>
    );
  }
  return (
    <div className="editbox order-edit">
      <div className="head">
        <h3>Edit order · {visit.shopName}</h3>
        <button className="btn small" onClick={close} disabled={busy}>Cancel</button>
      </div>
      <p className="muted small">
        Taken {fmtDay(visit.date)} at {money(visit.value)}. {visit.soStatus === "Approved" ? "It is Approved in CRM: after this change it goes back to Created for the office to approve again." : "Saved straight to the Sales Order in CRM."}
      </p>
      <label className="search">
        <Search size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products to add" aria-label="Search products" />
      </label>
      <div className="prodList">
        {list.map((p) => (
          <div key={p.id} className={"prod" + (qty[p.id] > 0 ? " on" : "")}>
            <span>
              <b>{p.name}</b>
              <small>{money(p.price)}</small>
            </span>
            <span className="step">
              <button type="button" aria-label={"Less " + p.name} onClick={() => set(p.id, (qty[p.id] || 0) - 1)}>−</button>
              <input inputMode="numeric" aria-label={"Quantity of " + p.name} value={qty[p.id] || ""} placeholder="0" onChange={(e) => set(p.id, e.target.value.replace(/[^0-9]/g, ""))} />
              <button type="button" aria-label={"More " + p.name} onClick={() => set(p.id, (qty[p.id] || 0) + 1)}>+</button>
            </span>
          </div>
        ))}
      </div>
      <label className="field">
        Shop's margin, % off our price
        <input value={margin} inputMode="decimal" onChange={(e) => setMargin(e.target.value.replace(/[^0-9.]/g, ""))} />
        <small>Maximum {settings.maxMargin}%.</small>
      </label>
      <div className="chips" role="group" aria-label="Payment">
        {["Cash", "Credit (Cheque)"].map((t) => (
          <button key={t} className="chip" aria-pressed={terms === t} onClick={() => setTerms(t)}>{t}</button>
        ))}
      </div>
      <div className="totals">
        <div><span>{picked.reduce((a, p) => a + p.qty, 0)} items</span><span>{money(totals.subtotal)}</span></div>
        <div><span>Margin {Number(margin) || 0}%</span><span>− {money(totals.discount)}</span></div>
        <div className="grand"><span>Shop pays</span><span>{money(totals.total)}</span></div>
        {totals.total !== visit.value && <div className="muted"><span>Was</span><span>{money(visit.value)}</span></div>}
      </div>
      {err && <p className="error">{err}</p>}
      <button className="btn solid wide" onClick={save} disabled={busy || !changed}>
        {busy ? "Saving to CRM…" : "Save changes"}
      </button>
    </div>
  );
}

"use client";

import { useState } from "react";
import { toast } from "@ui-sdk/react/toast";
import { LiveWait } from "@/components/live-wait";
import { BoxStepper, Card, Choose, Label, Page, Row, Sheet, Tag, btn } from "@/components/ui";
import { addIncomingLive, retireProductLive } from "@/app/live-actions";
import { incomingOpen, productName, sellingProducts, vendorName } from "@/lib/derive";
import { day, money, qty } from "@/lib/format";
import { save, useLive } from "@/lib/live";
import type { DemoState, Product } from "@/lib/types";

type Draft = { key: string; productId: string | null; n: number | null; unit: string; cost: string };

function blank(): Draft {
  return { key: Math.random().toString(36).slice(2), productId: null, n: null, unit: "box", cost: "" };
}

function unitChoices(p: Product | undefined) {
  if (!p) return ["box"];
  return p.altUnit ? [p.unit || "box", p.altUnit] : [p.unit || "box"];
}

function lineText(s: DemoState, o: DemoState["incoming"][number]) {
  const price = o.cost === undefined ? "TBD" : money(o.cost);
  return `${qty(o.boxes, o.unit)} · ${price}`;
}

export default function LauraIncoming() {
  const { s, error } = useLive();
  const [adding, setAdding] = useState(false);
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [due, setDue] = useState("");
  const [lines, setLines] = useState<Draft[]>([blank()]);
  const [flipped, setFlipped] = useState(false);
  const [destination, setDestination] = useState("");
  const [po, setPo] = useState("");
  const [busy, setBusy] = useState(false);

  if (!s) return <LiveWait title="Incoming" error={error} />;

  const catalog = sellingProducts(s);
  const cheese = catalog.filter((p) => p.kind === "cheese");
  const open = incomingOpen(s);
  const groups = [...new Map(open.map((o) => [o.orderKey, o])).values()];
  const received = s.incoming.filter((o) => o.receivedAt).sort((a, b) => b.receivedAt!.localeCompare(a.receivedAt!)).slice(0, 8);
  const priced = lines.every((l) => l.cost.trim() !== "" && Number(l.cost) >= 0);
  const ready =
    vendorId &&
    due &&
    lines.length > 0 &&
    lines.every((l) => l.productId && l.n && l.n > 0) &&
    (!flipped || (destination.trim() && po.trim() && priced));

  function setLine(key: string, patch: Partial<Draft>) {
    setLines((rows) => rows.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function pickProduct(key: string, productId: string) {
    const p = catalog.find((x) => x.id === productId);
    setLine(key, { productId, unit: p?.unit || "box" });
  }

  function reset() {
    setLines([blank()]);
    setProductSafe();
    setDue("");
    setFlipped(false);
    setDestination("");
    setPo("");
  }

  function setProductSafe() {
    setVendorId(null);
  }

  async function submit() {
    if (!s || !vendorId || !due || !ready) return;
    setBusy(true);
    const ok = await save(() =>
      addIncomingLive({
        vendorId,
        due,
        flipped,
        destination,
        po,
        lines: lines.map((l) => ({
          productId: l.productId!,
          boxes: l.n!,
          unit: l.unit,
          cost: l.cost.trim() === "" ? null : Number(l.cost),
        })),
      })
    );
    setBusy(false);
    if (!ok) return;
    toast(flipped ? "Flipped load added" : "Order added", {
      description: flipped
        ? `${lines.length} product${lines.length === 1 ? "" : "s"} to ${destination.trim()}. PO ${po.trim()}.`
        : `${lines.length} product${lines.length === 1 ? "" : "s"} from ${vendorName(s, vendorId)}, ${day(due)}.`,
    });
    setAdding(false);
    reset();
  }

  async function retire(id: string) {
    const ok = await save(() => retireProductLive(id));
    if (ok && s) toast("Taken off the list", { description: `${productName(s, id)} won’t show on new orders.` });
  }

  return (
    <Page
      title="Incoming"
      sub="Orders that haven’t come in yet. A flipped load goes straight to the customer."
      action={
        <button className={btn.secondary} onClick={() => setAdding(true)}>
          Add order
        </button>
      }
    >
      <Card>
        <Label>On the way</Label>
        {groups.length ? (
          <div className="mt-1">
            {groups.map((head) => {
              const rows = open.filter((o) => o.orderKey === head.orderKey);
              return (
                <div key={head.orderKey} className="border-b border-line/70 py-2.5 last:border-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">{vendorName(s, head.vendorId)}</p>
                    <span className="flex items-center gap-2">
                      {head.flipped ? <Tag tone="yolk">Flipped</Tag> : null}
                      {head.due < s.today ? <Tag tone="warn">Late</Tag> : head.due === s.today ? <Tag tone="yolk">Today</Tag> : null}
                      <span className="text-xs text-muted">{day(head.due)}</span>
                    </span>
                  </div>
                  {head.flipped ? (
                    <p className="mt-0.5 text-xs text-muted">
                      To {head.destination} · PO {head.po}
                    </p>
                  ) : null}
                  {rows.map((o) => (
                    <div key={o.id} className="mt-1.5 flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate text-[15px]">{productName(s, o.productId)}</span>
                      <span className="shrink-0 text-sm tabular-nums">{lineText(s, o)}</span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">Nothing on order.</p>
        )}
      </Card>

      {received.length ? (
        <Card>
          <Label>Came in</Label>
          <div className="mt-1">
            {received.map((o) => (
              <Row
                key={o.id}
                left={productName(s, o.productId)}
                sub={`${vendorName(s, o.vendorId)} · received ${day(o.receivedAt!)}`}
                right={<span className="text-good">{qty(o.boxes, o.unit)}</span>}
              />
            ))}
          </div>
        </Card>
      ) : null}

      <Card>
        <Label>Cheese we sell</Label>
        <p className="mt-1 text-xs text-muted">Take one off the list when you stop selling it. Old orders keep the name.</p>
        <div className="mt-1">
          {cheese.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 border-b border-line/70 py-2.5 last:border-0">
              <span className="min-w-0">
                <span className="block text-[15px]">{p.name}</span>
                <span className="block text-xs text-muted">
                  {p.altUnit ? `${p.unit} or ${p.altUnit}` : p.unit}
                  {p.note ? ` · ${p.note}` : ""}
                </span>
              </span>
              <button className={btn.ghost} onClick={() => retire(p.id)}>
                Remove
              </button>
            </div>
          ))}
        </div>
      </Card>

      <Sheet open={adding} onOpenChange={setAdding} title="Add an order" description="One vendor, as many products as the order has. Leave price blank when it’s still TBD.">
        <div className="flex flex-col gap-4">
          <Choose label="Vendor" value={vendorId} onChange={setVendorId} placeholder="Who did you order from?" options={s.vendors.map((v) => ({ value: v.id, label: v.name }))} />
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Arriving</span>
            <input
              type="date"
              value={due}
              min={s.today}
              onChange={(e) => setDue(e.target.value)}
              className="h-12 rounded-2xl border border-line bg-card px-4 text-[16px] outline-none focus:border-shell"
            />
          </label>

          <label className="flex items-center justify-between gap-3">
            <span>
              <span className="block text-sm font-medium">Flipped</span>
              <span className="block text-xs text-muted">Ships straight to the customer. It never hits the cooler.</span>
            </span>
            <input type="checkbox" checked={flipped} onChange={(e) => setFlipped(e.target.checked)} className="size-5" />
          </label>

          {flipped ? (
            <>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">Destination</span>
                <input
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="Where is it going?"
                  className="h-12 rounded-2xl border border-line bg-card px-4 text-[16px] outline-none focus:border-shell"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">PO number</span>
                <input
                  value={po}
                  onChange={(e) => setPo(e.target.value)}
                  placeholder="PO"
                  className="h-12 rounded-2xl border border-line bg-card px-4 text-[16px] outline-none focus:border-shell"
                />
              </label>
            </>
          ) : null}

          {lines.map((l, i) => {
            const product = catalog.find((p) => p.id === l.productId);
            const units = unitChoices(product);
            return (
              <div key={l.key} className="flex flex-col gap-3 rounded-2xl border border-line p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">Product {i + 1}</p>
                  {lines.length > 1 ? (
                    <button className={btn.ghost} onClick={() => setLines((rows) => rows.filter((row) => row.key !== l.key))}>
                      Remove
                    </button>
                  ) : null}
                </div>
                <Choose
                  label="Product"
                  value={l.productId}
                  onChange={(v) => { if (v) pickProduct(l.key, v); }}
                  placeholder="Choose a product"
                  options={catalog.map((p) => ({ value: p.id, label: p.name }))}
                />
                {product?.note ? <p className="text-xs text-muted">{product.note}</p> : null}
                {units.length > 1 ? (
                  <Choose
                    label="Sold by"
                    value={l.unit}
                    onChange={(v) => { if (v) setLine(l.key, { unit: v }); }}
                    options={units.map((u) => ({ value: u, label: u }))}
                  />
                ) : null}
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">{units.length === 1 && units[0] === "box" ? "Boxes" : "Quantity"}</p>
                  <BoxStepper value={l.n} onChange={(n) => setLine(l.key, { n })} label="quantity" min={1} />
                </div>
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium">{flipped ? "Price" : "Price, if you have it"}</span>
                  <input
                    inputMode="decimal"
                    value={l.cost}
                    onChange={(e) => setLine(l.key, { cost: e.target.value })}
                    placeholder={flipped ? "Required" : "Leave blank for TBD"}
                    className="h-12 rounded-2xl border border-line bg-card px-4 text-[16px] outline-none focus:border-shell"
                  />
                </label>
              </div>
            );
          })}

          <button className={btn.secondary} onClick={() => setLines((rows) => [...rows, blank()])}>
            Add another product
          </button>
          <button className={btn.primary} disabled={!ready || busy} onClick={submit}>
            {busy ? "Saving…" : "Add order"}
          </button>
        </div>
      </Sheet>
    </Page>
  );
}

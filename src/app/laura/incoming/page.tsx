"use client";

import { useState } from "react";
import { toast } from "@ui-sdk/react/toast";
import { LiveWait } from "@/components/live-wait";
import { BoxStepper, Card, Choose, Label, Page, Row, Sheet, Tag, btn } from "@/components/ui";
import { addIncomingLive } from "@/app/live-actions";
import { incomingOpen, productName, vendorName } from "@/lib/derive";
import { day } from "@/lib/format";
import { save, useLive } from "@/lib/live";

export default function LauraIncoming() {
  const { s, error } = useLive();
  const [adding, setAdding] = useState(false);
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [productId, setProductId] = useState<string | null>(null);
  const [n, setN] = useState<number | null>(null);
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);

  if (!s) return <LiveWait title="Incoming" error={error} />;

  const open = incomingOpen(s);
  const received = s.incoming.filter((o) => o.receivedAt).sort((a, b) => b.receivedAt!.localeCompare(a.receivedAt!)).slice(0, 6);
  const ready = vendorId && productId && n && due;

  async function submit() {
    if (!s || !vendorId || !productId || !n || !due) return;
    setBusy(true);
    const ok = await save(() => addIncomingLive({ vendorId, productId, boxes: n, due }));
    setBusy(false);
    if (!ok) return;
    toast("Order added", { description: `${n} ${productName(s, productId)} from ${vendorName(s, vendorId)}, ${day(due)}. Alejandro will see it on Receive.` });
    setAdding(false);
    setProductId(null);
    setN(null);
    setDue("");
  }

  return (
    <Page
      title="Incoming"
      sub="Eggs you ordered that haven’t come in yet."
      action={
        <button className={btn.secondary} onClick={() => setAdding(true)}>
          Add order
        </button>
      }
    >
      <Card>
        <Label>On the way</Label>
        {open.length ? (
          <div className="mt-1">
            {open.map((o) => (
              <Row
                key={o.id}
                left={productName(s, o.productId)}
                sub={`${vendorName(s, o.vendorId)} · ${day(o.due)}`}
                right={
                  <span className="flex items-center gap-2">
                    {o.due < s.today ? <Tag tone="warn">Late</Tag> : o.due === s.today ? <Tag tone="yolk">Today</Tag> : null}
                    <span className="font-semibold">{o.boxes}</span>
                  </span>
                }
              />
            ))}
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
              <Row key={o.id} left={productName(s, o.productId)} sub={`${vendorName(s, o.vendorId)} · received ${day(o.receivedAt!)}`} right={<span className="text-good">{o.boxes}</span>} />
            ))}
          </div>
        </Card>
      ) : null}

      <Sheet open={adding} onOpenChange={setAdding} title="Add an order" description="Alejandro sees it on Receive, without the price.">
        <div className="flex flex-col gap-4">
          <Choose label="Vendor" value={vendorId} onChange={setVendorId} placeholder="Who did you order from?" options={s.vendors.map((v) => ({ value: v.id, label: v.name }))} />
          <Choose label="Product" value={productId} onChange={setProductId} placeholder="Choose a product" options={s.products.map((p) => ({ value: p.id, label: p.name }))} />
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">Boxes</p>
            <BoxStepper value={n} onChange={setN} label="boxes ordered" min={1} />
          </div>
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
          <button className={btn.primary} disabled={!ready || busy} onClick={submit}>
            {busy ? "Saving…" : "Add order"}
          </button>
        </div>
      </Sheet>
    </Page>
  );
}

"use client";

import { useState } from "react";
import { toast } from "@ui-sdk/react/toast";
import { LiveWait } from "@/components/live-wait";
import { BoxStepper, Card, Choose, Label, Page, Row, Tag, btn, cx } from "@/components/ui";
import { receiveLive } from "@/app/live-actions";
import { incomingOpen, onHand, productName, sellingProducts, vendorName } from "@/lib/derive";
import { boxes as boxesText, day, qty, time } from "@/lib/format";
import { save, useLive } from "@/lib/live";

export default function Receive() {
  const { s, error } = useLive();
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [productId, setProductId] = useState<string | null>(null);
  const [n, setN] = useState<number | null>(null);
  const [incomingId, setIncomingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!s) return <LiveWait title="Receive" error={error} />;

  const today = s.moves.filter((m) => m.kind === "receive" && m.at.startsWith(s.today)).sort((a, b) => b.at.localeCompare(a.at));
  const expected = incomingOpen(s, { stock: true });
  const ready = vendorId && productId && n;

  function pick(id: string) {
    const o = s!.incoming.find((x) => x.id === id)!;
    setIncomingId(id);
    setVendorId(o.vendorId);
    setProductId(o.productId);
    setN(o.boxes);
  }

  async function submit() {
    if (!s || !vendorId || !productId || !n) return;
    const before = onHand(s, productId);
    setBusy(true);
    const ok = await save(() => receiveLive({ productId, vendorId, boxes: n, incomingId: incomingId ?? undefined }));
    setBusy(false);
    if (!ok) return;
    toast(`Received ${boxesText(n)}`, {
      description: `${productName(s, productId)} from ${vendorName(s, vendorId)}. Cooler now ${before + n}.`,
    });
    setN(null);
    setProductId(null);
    setIncomingId(null);
  }

  return (
    <Page title="Receive" sub="A delivery comes in. Pick who it’s from, what it is, and how many boxes.">
      {expected.length ? (
        <Card>
          <Label>Expected deliveries</Label>
          <div className="mt-1">
            {expected.map((o) => (
              <button
                key={o.id}
                onClick={() => pick(o.id)}
                className={cx(
                  "flex w-full items-center justify-between gap-3 border-b border-line/70 py-2.5 text-left last:border-0",
                  incomingId === o.id && "font-semibold"
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate text-[15px]">{productName(s, o.productId)}</span>
                  <span className="block truncate text-xs text-muted">
                    {vendorName(s, o.vendorId)} · {o.due === s.today ? "today" : day(o.due)}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {o.due <= s.today ? <Tag tone="yolk">Due</Tag> : null}
                  <span className="text-[15px] font-semibold tabular-nums">{qty(o.boxes, o.unit)}</span>
                </span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">Tap one when the truck shows up. Change the boxes if the count is different.</p>
        </Card>
      ) : null}

      <Card className="flex flex-col gap-4">
        <Choose label="Vendor" value={vendorId} onChange={(v) => { setVendorId(v); setIncomingId(null); }} placeholder="Who is it from?" options={s.vendors.map((v) => ({ value: v.id, label: v.name }))} />
        <Choose
          label="Product"
          value={productId}
          onChange={(v) => { setProductId(v); setIncomingId(null); }}
          placeholder="Choose a product"
          options={sellingProducts(s).map((p) => ({ value: p.id, label: p.name }))}
        />
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">Boxes</p>
            {productId ? <p className="text-xs text-muted">{onHand(s, productId)} in the cooler now</p> : null}
          </div>
          <BoxStepper value={n} onChange={setN} label="boxes received" min={1} size="lg" />
        </div>
        <button className={btn.primary} disabled={!ready || busy} onClick={submit}>
          {busy ? "Saving…" : "Add to cooler"}
        </button>
      </Card>

      {today.length ? (
        <Card>
          <Label>Received today</Label>
          <div className="mt-1">
            {today.map((m) => (
              <Row
                key={m.id}
                left={productName(s, m.productId)}
                sub={[vendorName(s, m.vendorId), time(m.at), m.note].filter(Boolean).join(" · ")}
                right={<span className="font-semibold text-good">+{m.boxes}</span>}
              />
            ))}
          </div>
        </Card>
      ) : null}
    </Page>
  );
}

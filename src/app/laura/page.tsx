"use client";

import { useState } from "react";
import { toast } from "@ui-sdk/react/toast";
import { LiveWait } from "@/components/live-wait";
import { Card, Choose, Label, MoneyField, Notice, Page, Row, Sheet, Tag, btn } from "@/components/ui";
import { priceLive } from "@/app/live-actions";
import { productName, vendorName } from "@/lib/derive";
import { day, money, time } from "@/lib/format";
import { save, useLive } from "@/lib/live";
import type { DemoState, Move } from "@/lib/types";

function lastPaid(s: DemoState, productId: string, vendorId?: string) {
  return s.moves
    .filter((m) => (m.kind === "receive" || m.kind === "count") && m.boxes > 0 && m.cost !== undefined && m.productId === productId && (!vendorId || m.vendorId === vendorId))
    .sort((a, b) => b.at.localeCompare(a.at))[0];
}

export default function LauraPrices() {
  const { s, error } = useLive();
  const [openId, setOpenId] = useState<string | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!s) return <LiveWait title="Prices" error={error} />;

  const waiting = s.moves
    .filter((m) => (m.kind === "receive" || m.kind === "count") && m.boxes > 0 && m.cost === undefined)
    .sort((a, b) => a.at.localeCompare(b.at));
  const priced = s.moves
    .filter((m) => (m.kind === "receive" || m.kind === "count") && m.boxes > 0 && m.cost !== undefined)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 8);
  const open = waiting.find((m) => m.id === openId);
  const vendor = open?.vendorId ?? vendorId ?? undefined;
  const before = open ? lastPaid(s, open.productId, vendor) : undefined;

  function start(m: Move) {
    setOpenId(m.id);
    setVendorId(m.vendorId ?? null);
    setCost(lastPaid(s!, m.productId, m.vendorId)?.cost ?? null);
  }

  async function submit() {
    if (!s || !open || !cost || !vendor) return;
    setBusy(true);
    const ok = await save(() => priceLive({ moveId: open.id, cost, vendorId: vendor }));
    setBusy(false);
    if (!ok) return;
    toast("Price saved", {
      description:
        open.kind === "receive"
          ? `${money(open.boxes * cost)} owed to ${vendorName(s, vendor)}. It’s on Payables.`
          : `${open.boxes} boxes of ${productName(s, open.productId)} at ${money(cost)} from ${vendorName(s, vendor)}.`,
    });
    setOpenId(null);
  }

  return (
    <Page title="Prices" sub="Boxes in the cooler without a price. Add the cost from the vendor’s email.">
      {waiting.length ? (
        <Card>
          <Label>Waiting for a price</Label>
          <div className="mt-1">
            {waiting.map((m) => (
              <button key={m.id} onClick={() => start(m)} className="flex w-full items-center justify-between gap-3 border-b border-line/70 py-3 text-left last:border-0">
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-semibold">{productName(s, m.productId)}</span>
                  <span className="block truncate text-xs text-muted">
                    {m.vendorId ? vendorName(s, m.vendorId) : "Vendor not picked"} · {m.kind === "count" ? "from the count" : "delivery"} ·{" "}
                    {m.at.startsWith(s.today) ? `today ${time(m.at)}` : day(m.at)}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-[15px] font-semibold tabular-nums">{m.boxes} boxes</span>
                  <Tag tone="yolk">Add price</Tag>
                </span>
              </button>
            ))}
          </div>
        </Card>
      ) : s.lots.length ? (
        <Notice tone="good">Every box has a price. The cooler value is real.</Notice>
      ) : (
        <Notice tone="neutral">Nothing to price yet. Lines show up here after Colin approves Alejandro’s count or a delivery comes in.</Notice>
      )}

      {priced.length ? (
        <Card>
          <Label>Recently priced</Label>
          <div className="mt-1">
            {priced.map((m) => (
              <Row
                key={m.id}
                left={productName(s, m.productId)}
                sub={`${vendorName(s, m.vendorId)} · ${day(m.at)} · ${m.boxes} boxes`}
                right={<span className="font-semibold">{money(m.cost!)}</span>}
              />
            ))}
          </div>
        </Card>
      ) : null}

      <Sheet
        open={!!open}
        onOpenChange={(o) => !o && setOpenId(null)}
        title={open ? productName(s, open.productId) : ""}
        description={open ? `${open.boxes} boxes · ${open.kind === "count" ? "from the count" : "delivered"} ${day(open.at)}` : ""}
      >
        {open ? (
          <div className="flex flex-col gap-4">
            {!open.vendorId ? (
              <Choose label="Vendor" value={vendorId} onChange={setVendorId} placeholder="Who did these come from?" options={s.vendors.map((v) => ({ value: v.id, label: v.name }))} />
            ) : null}
            <MoneyField
              label="Cost per box"
              value={cost}
              onChange={setCost}
              hint={before ? `Last time ${vendorName(s, before.vendorId)} charged ${money(before.cost!)} (${day(before.at)}).` : vendor ? "First price from this vendor for this product." : undefined}
            />
            {cost ? (
              <p className="rounded-2xl bg-yolk/15 px-4 py-3 text-sm">
                {open.boxes} boxes at {money(cost)} = <strong>{money(open.boxes * cost)}</strong>
                {before && Math.abs(cost - before.cost!) > 0.004 ? (
                  <>
                    {" "}· {cost > before.cost! ? "up" : "down"} {money(Math.abs(cost - before.cost!))} a box from last time
                  </>
                ) : null}
              </p>
            ) : null}
            {open.kind === "count" ? <p className="text-xs text-muted">Boxes from the count are already paid for, so this doesn’t add a bill.</p> : null}
            <button className={btn.primary} disabled={!cost || !vendor || busy} onClick={submit}>
              {busy ? "Saving…" : "Save price"}
            </button>
          </div>
        ) : null}
      </Sheet>
    </Page>
  );
}

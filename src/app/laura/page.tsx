"use client";

import { useState } from "react";
import { toast } from "@ui-sdk/react/toast";
import { Card, Label, MoneyField, Notice, Page, Row, Sheet, Tag, btn } from "@/components/ui";
import { lastCost, productName, unpricedDeliveries, vendorName } from "@/lib/derive";
import { day, money, time } from "@/lib/format";
import { actions, useDemo } from "@/lib/store";

export default function LauraPrices() {
  const s = useDemo();
  const waiting = unpricedDeliveries(s);
  const priced = s.moves
    .filter((m) => m.kind === "receive" && m.cost !== undefined)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 8);
  const [openId, setOpenId] = useState<string | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const open = waiting.find((m) => m.id === openId);
  const before = open ? s.moves.filter((m) => m.kind === "receive" && m.cost !== undefined && m.productId === open.productId && m.vendorId === open.vendorId).sort((a, b) => b.at.localeCompare(a.at))[0] : undefined;

  function start(id: string) {
    const m = waiting.find((x) => x.id === id)!;
    setOpenId(id);
    setCost(lastCost(s, m.productId, m.vendorId));
  }

  function save() {
    if (!open || !cost) return;
    actions.priceDelivery(open.id, cost);
    toast("Price saved", { description: `${money(open.boxes * cost)} owed to ${vendorName(s, open.vendorId)}. It’s on Payables.` });
    setOpenId(null);
  }

  return (
    <Page title="Prices" sub="Alejandro received these without a price. Add the cost from the vendor’s email.">
      {waiting.length ? (
        <Card>
          <Label>Waiting for a price</Label>
          <div className="mt-1">
            {waiting.map((m) => (
              <button key={m.id} onClick={() => start(m.id)} className="flex w-full items-center justify-between gap-3 border-b border-line/70 py-3 text-left last:border-0">
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-semibold">{productName(s, m.productId)}</span>
                  <span className="block truncate text-xs text-muted">
                    {vendorName(s, m.vendorId)} · {m.at.startsWith(s.today) ? `today ${time(m.at)}` : day(m.at)}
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
      ) : (
        <Notice tone="good">Every delivery has a price. The cooler value is real.</Notice>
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
        description={open ? `${open.boxes} boxes from ${vendorName(s, open.vendorId)} · ${day(open.at)}` : ""}
      >
        {open ? (
          <div className="flex flex-col gap-4">
            <MoneyField label="Cost per box" value={cost} onChange={setCost} hint={before ? `Last time ${vendorName(s, open.vendorId)} charged ${money(before.cost!)} (${day(before.at)}).` : "First price from this vendor for this product."} />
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
            <button className={btn.primary} disabled={!cost} onClick={save}>
              Save price
            </button>
          </div>
        ) : null}
      </Sheet>
    </Page>
  );
}

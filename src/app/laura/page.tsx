"use client";

import { useState } from "react";
import { toast } from "@ui-sdk/react/toast";
import { LiveWait } from "@/components/live-wait";
import { BoxStepper, Card, Choose, Label, MoneyField, Notice, Page, Sheet, Tag, btn } from "@/components/ui";
import { priceLive, revisePriceLive, splitPriceLive } from "@/app/live-actions";
import { productName, vendorName } from "@/lib/derive";
import { day, money, time } from "@/lib/format";
import { save, useLive } from "@/lib/live";
import type { DemoState, Move } from "@/lib/types";

type Slice = { key: string; vendorId: string | null; boxes: number | null; cost: number | null };

function blankSlice(): Slice {
  return { key: crypto.randomUUID(), vendorId: null, boxes: null, cost: null };
}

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
  const [slices, setSlices] = useState<Slice[]>([]);
  const [busy, setBusy] = useState(false);

  if (!s) return <LiveWait title="Prices" error={error} />;

  const waiting = s.moves
    .filter((m) => (m.kind === "receive" || m.kind === "count") && m.boxes > 0 && m.cost === undefined)
    .sort((a, b) => a.at.localeCompare(b.at));
  const priced = s.moves
    .filter((m) => (m.kind === "receive" || m.kind === "count") && m.boxes > 0 && m.cost !== undefined)
    .sort((a, b) => a.productId.localeCompare(b.productId) || a.at.localeCompare(b.at));
  const open = s.moves.find((m) => m.id === openId);
  const editing = !!open && open.cost !== undefined;
  const vendor = open?.vendorId ?? vendorId ?? undefined;
  const before = open ? lastPaid(s, open.productId, vendor) : undefined;

  const splitting = !!open && !open.vendorId;
  const productKind = open ? s.products.find((p) => p.id === open.productId)?.kind : undefined;
  const vendorOptions = s.vendors
    .filter((v) => !productKind || !v.kind || v.kind === productKind)
    .map((v) => ({ value: v.id, label: v.name }));
  const placed = slices.reduce((n, slice) => n + (slice.boxes ?? 0), 0);
  const splitReady =
    !!open &&
    slices.length > 0 &&
    placed === open.boxes &&
    slices.every((slice) => slice.vendorId && slice.boxes && slice.boxes > 0 && slice.cost && slice.cost > 0);

  function start(m: Move) {
    setOpenId(m.id);
    setVendorId(m.vendorId ?? null);
    setCost(m.cost ?? lastPaid(s!, m.productId, m.vendorId)?.cost ?? null);
    setSlices(m.vendorId ? [] : [blankSlice()]);
  }

  function patchSlice(key: string, patch: Partial<Slice>) {
    setSlices((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  async function submit() {
    if (!s || !open) return;
    setBusy(true);
    const ok = splitting
      ? await save(() => {
          if (slices.length === 1) {
            const only = slices[0];
            return priceLive({ moveId: open.id, cost: only.cost!, vendorId: only.vendorId! });
          }
          return splitPriceLive({
            moveId: open.id,
            slices: slices.map((slice) => ({ vendorId: slice.vendorId!, boxes: slice.boxes!, cost: slice.cost! })),
          });
        })
      : await save(() => (editing ? revisePriceLive({ moveId: open.id, cost: cost! }) : priceLive({ moveId: open.id, cost: cost!, vendorId: vendor! })));
    setBusy(false);
    if (!ok) return;
    const splitTotal = slices.reduce((n, slice) => n + (slice.boxes ?? 0) * (slice.cost ?? 0), 0);
    toast(editing ? "Price updated" : "Price saved", {
      description: splitting
        ? slices.length === 1
          ? `${open.boxes} boxes of ${productName(s, open.productId)} at ${money(slices[0].cost!)} from ${vendorName(s, slices[0].vendorId ?? undefined)}. No bill — already in the cooler.`
          : `${productName(s, open.productId)} split across ${slices.length} vendors, ${money(splitTotal)} at cost. No bill — already in the cooler.`
        : open.kind === "receive"
          ? `${money(open.boxes * cost!)} owed to ${vendorName(s, vendor)}. It’s on Payables.`
          : `${open.boxes} boxes of ${productName(s, open.productId)} at ${money(cost!)} from ${vendorName(s, vendor)}.`,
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
          <Label>Priced</Label>
          <div className="mt-1">
            {priced.map((m) => (
              <div key={m.id} className="flex w-full items-center justify-between gap-3 border-b border-line/70 py-3 last:border-0">
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-semibold">{productName(s, m.productId)}</span>
                  <span className="block truncate text-xs text-muted">
                    {vendorName(s, m.vendorId)} · {day(m.at)} · {m.boxes} boxes at {money(m.cost!)} = {money(m.boxes * m.cost!)}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <button className="press inline-flex h-8 items-center rounded-lg px-2.5 text-sm font-medium text-muted" onClick={() => start(m)}>
                    Edit
                  </button>
                  <span className="text-[15px] font-semibold tabular-nums">{money(m.cost!)}</span>
                </span>
              </div>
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
        {open && splitting ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">These came in on the count. If they came from more than one vendor, split the boxes. They have to add up to {open.boxes}.</p>
            {slices.map((slice, i) => {
              const hint = slice.vendorId ? lastPaid(s, open.productId, slice.vendorId) : undefined;
              return (
                <div key={slice.key} className="flex flex-col gap-3 rounded-2xl bg-paper p-3">
                  <div className="flex items-center justify-between">
                    <Label>Vendor {i + 1}</Label>
                    {slices.length > 1 ? (
                      <button className={btn.ghost} onClick={() => setSlices((rows) => rows.filter((row) => row.key !== slice.key))}>
                        Remove
                      </button>
                    ) : null}
                  </div>
                  <Choose
                    label="Vendor"
                    value={slice.vendorId}
                    onChange={(vendorId) => patchSlice(slice.key, { vendorId, cost: lastPaid(s, open.productId, vendorId ?? undefined)?.cost ?? slice.cost })}
                    placeholder="Who did these come from?"
                    options={vendorOptions}
                  />
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium">Boxes</p>
                    <BoxStepper value={slice.boxes} onChange={(boxes) => patchSlice(slice.key, { boxes })} label="boxes" min={1} max={open.boxes} size="sm" />
                  </div>
                  <MoneyField
                    label="Cost per box"
                    value={slice.cost}
                    onChange={(cost) => patchSlice(slice.key, { cost })}
                    hint={hint ? `Last time ${vendorName(s, hint.vendorId)} charged ${money(hint.cost!)} (${day(hint.at)}).` : slice.vendorId ? "First price from this vendor for this product." : undefined}
                  />
                </div>
              );
            })}
            <button className={btn.secondary} onClick={() => setSlices((rows) => [...rows, blankSlice()])}>
              Add a vendor
            </button>
            <p className={`rounded-2xl px-4 py-3 text-sm ${placed === open.boxes ? "bg-good/10" : "bg-yolk/15"}`}>
              {placed} of {open.boxes} boxes
              {placed === open.boxes ? (
                <>
                  {" "}· <strong>{money(slices.reduce((n, slice) => n + (slice.boxes ?? 0) * (slice.cost ?? 0), 0))}</strong> at cost
                </>
              ) : (
                <span> · {placed < open.boxes ? `${open.boxes - placed} still to place` : `${placed - open.boxes} too many`}</span>
              )}
            </p>
            <p className="text-xs text-muted">The first vendor goes out next. Boxes from the count are already paid for, so this doesn’t add a bill.</p>
            <button className={btn.primary} disabled={!splitReady || busy} onClick={submit}>
              {busy ? "Saving…" : "Save price"}
            </button>
          </div>
        ) : open ? (
          <div className="flex flex-col gap-4">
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
              {busy ? "Saving…" : editing ? "Update price" : "Save price"}
            </button>
          </div>
        ) : null}
      </Sheet>
    </Page>
  );
}

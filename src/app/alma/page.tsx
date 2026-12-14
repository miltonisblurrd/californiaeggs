"use client";

import { useRef, useState } from "react";
import { toast } from "@ui-sdk/react/toast";
import { LiveWait } from "@/components/live-wait";
import { Bar, BoxStepper, Card, CautionSheet, Choose, Label, Notice, Page, Tag, btn, cx } from "@/components/ui";
import { addOffDayLive, reorderStopsLive, saveOrderLive, sendInvoicesLive } from "@/app/live-actions";
import { customerBalance, customerOf, dayRoutes, nextServiceDay, productName, routeDates, routeOrders, routeTally, statusLabel } from "@/lib/derive";
import { LIVE_DRIVERS, SCHEDULE } from "@/lib/data";
import { day } from "@/lib/format";
import { save, useLive } from "@/lib/live";
import { actions, lastOrder } from "@/lib/store";
import type { DemoState, Line, Order } from "@/lib/types";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";

const OUTCOME = { "no-order": "No order", "no-delivery": "Talked, no delivery" };

export default function CallSheet() {
  const { s, error } = useLive();
  const [addPick, setAddPick] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!s) return <LiveWait title="Call sheet" error={error} />;

  const dates = routeDates(s);
  const sheetDate = s.almaDate && dates.includes(s.almaDate) ? s.almaDate : dates.find((d) => d > s.today) ?? nextServiceDay(s.today);
  const routes = dayRoutes(s, sheetDate);
  const route = routes.find((r) => r.id === s.almaRoute) ?? routes[0];
  if (!route) {
    return (
      <Page title="Call sheet">
        <Notice>No trucks go out on {day(sheetDate)}. Pick another day at the top.</Notice>
      </Page>
    );
  }
  const orders = routeOrders(s, route.id);
  const editable = route.status === "calling";
  const tally = routeTally(s, route.id);
  const toCall = orders.filter((o) => !customerOf(s, o.customerId).standing || o.extra);
  const called = toCall.filter((o) => o.called).length;
  const withOrder = orders.filter((o) => o.lines.some((l) => l.boxes > 0)).length;
  const left = toCall.length - called;

  const juniorRoutes = new Set(Object.values(SCHEDULE).flat().filter((r) => LIVE_DRIVERS.includes(r.driver)).map((r) => r.number));
  const offDayOptions = s.customers
    .filter((c) => juniorRoutes.has(c.routeNo) && c.routeNo !== route.number && !orders.some((o) => o.customerId === c.id))
    .map((c) => ({ value: c.id, label: `${c.name} · ${c.city}` }));

  async function sendInvoices() {
    setBusy(true);
    const ok = await save(() => sendInvoicesLive(route.id));
    setBusy(false);
    if (!ok) return;
    toast("Invoices sent", { description: `Alejandro has the load and ${route.driver} has his stops.` });
    const next = routes.find((r) => r.status === "calling" && r.id !== route.id);
    if (next) actions.pickAlmaRoute(next.id);
  }

  return (
    <Page title="Call sheet" sub={`One sheet per route, ${statusLabel(route.status)}.`}>
      <CautionSheet
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Send out invoices?"
        description={`This creates ${withOrder} ${withOrder === 1 ? "invoice" : "invoices"} for ${route.driver} on ${day(sheetDate)} and locks this call sheet.${left ? ` ${left} ${left === 1 ? "customer wasn’t" : "customers weren’t"} reached and won’t get an invoice.` : ""}`}
        confirmLabel="Send Out Invoices"
        onConfirm={sendInvoices}
      />
      <Choose
        label="Drivers"
        value={route.id}
        onChange={(v) => v && actions.pickAlmaRoute(v)}
        options={routes.map((r) => ({ value: r.id, label: r.driver }))}
      />

      {editable ? (
        <Card>
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">
              {called} of {toCall.length} orders ready
            </p>
            <p className="text-sm text-muted">{orders.length - toCall.length} standing orders already filled</p>
          </div>
          <div className="mt-2">
            <Bar value={called} max={toCall.length} label="Orders ready" tone={called === toCall.length ? "good" : "ink"} />
          </div>
        </Card>
      ) : (
        <Notice tone="good">
          Sent. Alejandro has the load and {route.driver} has his stops.
        </Notice>
      )}

      {editable ? <p className="-mb-2 text-xs text-muted">Press and hold a customer to move them in the route order.</p> : null}
      <SortableStops s={s} orders={orders} routeNo={route.number} editable={editable} />

      {editable ? (
        <Card className="flex flex-col gap-3">
          <Label>Off-day stop</Label>
          <p className="text-sm text-muted">A customer from another day called in. Add them to {route.driver}’s truck for this date. Their usual day stays the same.</p>
          <Choose label="Customer" value={addPick} onChange={setAddPick} placeholder="Find a customer" options={offDayOptions} />
          <button
            className={btn.secondary}
            disabled={!addPick}
            onClick={async () => {
              if (!addPick) return;
              const name = customerOf(s, addPick).name;
              if (!(await save(() => addOffDayLive(route.id, addPick)))) return;
              toast("Off-day stop added", { description: `${name} is on ${route.driver}’s truck for ${day(sheetDate)}.` });
              setAddPick(null);
            }}
          >
            Add to {day(sheetDate)}
          </button>
        </Card>
      ) : null}

      <Card>
        <Label>Tally for the warehouse</Label>
        <p className="mt-0.5 text-xs text-muted">The bottom of the paper sheet. Alejandro loads from this.</p>
        <div className="mt-2 grid grid-cols-2 gap-x-6">
          {tally.length ? (
            tally.map((t) => (
              <div key={t.productId} className="flex justify-between border-b border-line/70 py-2 text-[15px]">
                <span>{t.name}</span>
                <span className="font-bold tabular-nums">{t.boxes}</span>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted">No orders yet.</p>
          )}
        </div>
        <p className="mt-3 text-right text-sm font-semibold">{tally.reduce((n, t) => n + t.boxes, 0)} boxes total</p>
      </Card>

      {editable ? (
        <button className={btn.primary} disabled={busy} onClick={() => setConfirmOpen(true)}>
          {busy ? "Sending…" : "Send Out Invoices"}
        </button>
      ) : null}
    </Page>
  );
}

function SortableStops({ s, orders, routeNo, editable }: { s: DemoState; orders: Order[]; routeNo: number; editable: boolean }) {
  const [moved, setMoved] = useState<string[] | null>(null);
  const extras = orders.filter((o) => o.extra);
  const base = orders.filter((o) => !o.extra);
  const regular = moved ? moved.map((id) => base.find((o) => o.customerId === id)).filter((o): o is Order => !!o) : base;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  async function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const ids = regular.map((o) => o.customerId);
    const next = arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id)));
    setMoved(next);
    const c = customerOf(s, String(e.active.id));
    const ok = await save(() => reorderStopsLive(routeNo, next));
    setMoved(null);
    if (ok) toast(`${c.name} is now stop ${next.indexOf(c.id) + 1}`, { description: "The driver’s route follows this order." });
  }

  return (
    <>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={regular.map((o) => o.customerId)} strategy={verticalListSortingStrategy} disabled={!editable}>
          <div className="flex flex-col gap-4">
            {regular.map((o, i) => (
              <SortableRow key={o.customerId} s={s} order={o} stop={i + 1} editable={editable} />
            ))}
          </div>
        </SortableContext>
      </DndContext>
      {extras.map((o) => (
        <CustomerRow key={o.customerId} s={s} order={o} editable={editable} />
      ))}
    </>
  );
}

function SortableRow({ s, order, stop, editable }: { s: DemoState; order: Order; stop: number; editable: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: order.customerId, disabled: !editable });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cx("touch-manipulation", isDragging && "relative z-10 scale-[1.02] opacity-95 shadow-xl")}
      {...attributes}
      {...listeners}
    >
      <CustomerRow s={s} order={order} stop={stop} editable={editable} />
    </div>
  );
}

function CustomerRow({ s, order, stop, editable }: { s: DemoState; order: Order; stop?: number; editable: boolean }) {
  const c = customerOf(s, order.customerId);
  const [adding, setAdding] = useState<string | null>(null);
  const [draft, setDraft] = useState<Line[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const seq = useRef(0);
  const lines = draft ?? order.lines;
  const isCallNeeded = !c.standing || order.extra;
  const last = lastOrder(s, c.id);
  const empty = !lines.some((l) => l.boxes > 0);
  const owes = customerBalance(s, c.id).balance > 0;
  const outcome = order.outcome && empty && !draft ? OUTCOME[order.outcome] : null;
  const ready = order.called || !!draft;

  function commit(next: Line[]) {
    setDraft(next);
    const mine = ++seq.current;
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      await save(() => saveOrderLive({ routeId: order.routeId, customerId: c.id, lines: next, called: true, outcome: null }));
      if (seq.current === mine) setDraft(null);
    }, 450);
  }

  function setBoxes(productId: string, n: number | null) {
    commit(n ? lines.map((l) => (l.productId === productId ? { ...l, boxes: n } : l)) : lines.filter((l) => l.productId !== productId));
  }

  return (
    <Card className={cx(ready && empty && isCallNeeded && "opacity-60")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[17px] font-bold leading-tight">
            {stop ? `${stop}. ` : ""}
            {c.name}
          </p>
          <p className="text-sm text-muted">{c.city}</p>
        </div>
        <div className="flex shrink-0 items-start gap-1">
          <div className="flex flex-wrap justify-end gap-1">
            {order.extra ? <Tag tone="yolk">Off-day</Tag> : null}
            {c.standing && !order.extra ? <Tag>Standing</Tag> : null}
            {owes ? <Tag tone="warn">Still Owes Balance</Tag> : null}
            {outcome ? <Tag>{outcome}</Tag> : isCallNeeded && ready ? <Tag tone="good">Ready</Tag> : null}
          </div>
          {editable ? (
            <Menu>
              <MenuTrigger
                aria-label={`More for ${c.name}`}
                onPointerDown={(e) => e.stopPropagation()}
                className="-mr-2 -mt-1 grid h-9 w-9 place-items-center rounded-full text-xl leading-none text-muted active:bg-line/60"
              >
                ⋯
              </MenuTrigger>
              <MenuContent className="overlay-surface min-w-56 overflow-auto rounded-[18px] bg-card p-1.5">
                <MenuItem
                  disabled={!lines[0] && !order.swap}
                  onClick={() => save(() => saveOrderLive({ routeId: order.routeId, customerId: c.id, swap: order.swap ? null : lines[0] }))}
                  className="flex min-h-11 items-center rounded-xl px-3 text-[15px] data-highlighted:bg-line/60 data-disabled:opacity-40"
                >
                  {order.swap ? "Remove expired swap" : "Expired swap"}
                </MenuItem>
                {(["no-order", "no-delivery"] as const).map((o) => (
                  <MenuItem
                    key={o}
                    onClick={() => {
                      clearTimeout(timer.current);
                      seq.current++;
                      setDraft(null);
                      save(() => saveOrderLive({ routeId: order.routeId, customerId: c.id, lines: [], swap: null, called: true, outcome: o }));
                    }}
                    className="flex min-h-11 items-center rounded-xl px-3 text-[15px] data-highlighted:bg-line/60"
                  >
                    {o === "no-order" ? "No order" : "Talked to them, no delivery"}
                  </MenuItem>
                ))}
              </MenuContent>
            </Menu>
          ) : null}
        </div>
      </div>

      <p className="mt-2 text-xs text-muted">
        Last Order: {last.lines.map((l) => `${productName(s, l.productId)} ${l.boxes}`).join(", ") || "None yet"}
        {last.date ? ` · ${day(last.date)}` : ""}
      </p>

      <div className="mt-2 flex flex-col">
        {lines.map((l) => (
          <div key={l.productId} className="flex items-center justify-between gap-2 border-b border-line/60 py-2 last:border-0">
            <span className="text-[15px] font-medium">{productName(s, l.productId)}</span>
            {editable ? (
              <div className="flex flex-col items-center" onPointerDown={(e) => e.stopPropagation()}>
                <BoxStepper value={l.boxes} onChange={(n) => setBoxes(l.productId, n)} label={`${productName(s, l.productId)} boxes for ${c.name}`} size="sm" />
                <span className="mt-0.5 text-[11px] text-muted">boxes</span>
              </div>
            ) : (
              <span className="text-lg font-bold tabular-nums">
                {l.boxes} <span className="text-xs font-normal text-muted">boxes</span>
              </span>
            )}
          </div>
        ))}
        {order.swap ? (
          <div className="flex items-center justify-between border-b border-line/60 py-2 last:border-0">
            <span className="text-[15px] font-medium text-bad">Swap 1 expired {productName(s, order.swap.productId)}</span>
          </div>
        ) : null}
      </div>

      {editable ? (
        <div className="mt-3 flex flex-col gap-2" onPointerDown={(e) => e.stopPropagation()}>
          {empty ? (
            <button className={btn.secondary} onClick={() => commit(last.lines.filter((l) => s.products.some((p) => p.id === l.productId && p.active !== false)).map((l) => ({ ...l })))}>
              Same as last order
            </button>
          ) : null}
          <Choose
            label="Add a product"
            value={adding}
            onChange={(v) => {
              if (!v) return;
              commit([...lines, { productId: v, boxes: 1 }]);
              setAdding(null);
            }}
            placeholder="Choose"
            options={s.products.filter((p) => p.active !== false && !lines.some((l) => l.productId === p.id)).map((p) => ({ value: p.id, label: p.name }))}
          />
        </div>
      ) : null}
    </Card>
  );
}

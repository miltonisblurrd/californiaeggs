"use server";

import { cookies } from "next/headers";
import type { PoolClient } from "pg";
import { db } from "@/lib/db";
import { readSession, SESSION_COOKIE, type Seat } from "@/lib/session";
import { LIVE_DRIVERS, SCHEDULE } from "@/lib/data";
import { nextServiceDay, weekday } from "@/lib/derive";
import type { Audit, Bill, Count, Customer, Deposit, Incoming, Invoice, Line, Lot, Move, Order, PayMethod, Payment, Product, Route, VendorCheck } from "@/lib/types";

const TZ = "America/Los_Angeles";
const local = (col: string) => `to_char(${col} at time zone '${TZ}', 'YYYY-MM-DD"T"HH24:MI:SS')`;

const NAME: Record<Seat, string> = { warehouse: "Alejandro", laura: "Laura", colin: "Colin", alma: "Alma", driver: "Driver" };

export type LiveVendor = { id: string; name: string; kind: "egg" | "cheese" };

export type Live = {
  today: string;
  products: Product[];
  vendors: LiveVendor[];
  lots: Lot[];
  moves: Move[];
  incoming: Incoming[];
  bills: Bill[];
  checks: VendorCheck[];
  counts: Count[];
  customers: Customer[];
  routes: Route[];
  orders: Order[];
  invoices: Invoice[];
  payments: Payment[];
  audits: Audit[];
  deposits: Deposit[];
};

class Problem extends Error {}

export type Result = { error?: string };

async function attempt(run: () => Promise<void>): Promise<Result> {
  try {
    await run();
    return {};
  } catch (e) {
    if (e instanceof Problem) return { error: e.message };
    console.error(e);
    return { error: "Couldn’t save. Try again." };
  }
}

async function seat(allowed: Seat[]) {
  const s = readSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!s || !allowed.includes(s)) throw new Problem("Sign in again to save this.");
  return s;
}

async function tx<T>(run: (c: PoolClient) => Promise<T>) {
  const c = await db.connect();
  try {
    await c.query("begin");
    const out = await run(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}

const num = (v: string | null) => (v === null ? undefined : Number(v));

export async function loadLive(): Promise<Live | { error: string }> {
  try {
    return await loadLiveRun();
  } catch (e) {
    if (e instanceof Problem) return { error: e.message };
    console.error(e);
    return { error: "Couldn’t reach the cooler." };
  }
}

async function ensureRoutes(today: string) {
  const dates: string[] = [];
  let d = weekday(today) === 0 || weekday(today) === 6 ? nextServiceDay(today) : today;
  while (dates.length < 5) {
    dates.push(d);
    d = nextServiceDay(d);
  }
  const { rows } = await db.query<{ id: string }>("select id from public.routes where date = any($1::date[])", [dates]);
  const have = new Set(rows.map((r) => r.id));
  const missing = dates.flatMap((date) => (SCHEDULE[weekday(date)] ?? []).filter((p) => LIVE_DRIVERS.includes(p.driver)).map((p) => ({ ...p, date, id: `r${p.number}-${date}` }))).filter((r) => !have.has(r.id));
  if (!missing.length) return;
  await tx(async (c) => {
    for (const r of missing) {
      const made = await c.query("insert into public.routes (id, number, date, driver) values ($1, $2, $3, $4) on conflict do nothing", [r.id, r.number, r.date, r.driver]);
      if (!made.rowCount) continue;
      await c.query(
        `insert into public.orders (route_id, customer_id, lines)
         select $1, id, case when standing then usual_order else '[]'::jsonb end from public.customers where route_no = $2
         on conflict do nothing`,
        [r.id, r.number]
      );
    }
  });
}

async function loadLiveRun(): Promise<Live> {
  await seat(["warehouse", "laura", "colin", "alma", "driver"]);
  const now = await db.query<{ d: string }>(`select to_char(now() at time zone '${TZ}', 'YYYY-MM-DD') d`);
  await ensureRoutes(now.rows[0].d);
  const drivers = `driver in (${LIVE_DRIVERS.map((d) => `'${d.replace(/'/g, "''")}'`).join(",")})`;
  const [today, products, vendors, lots, moves, incoming, bills, checks, counts, customers, routes, orders, invoices, payments, audits, deposits] = await Promise.all([
    Promise.resolve(now),
    db.query(`select id, name, kind, sell_price, unit, alt_unit, note, active from public.products order by
      array_position(array['jumbo-carton','jumbo-loose','jl-brown','xl-loose','xl-carton','xl-ow','xl-owb','xl-brown','large-loose','large-carton','large-brown','large-bc','medium-loose','medium-c','m-5doz','small-loose','xl-4x5'], id), kind, name`),
    db.query(`select id, name, kind from public.vendors order by kind desc, name`),
    db.query(`select id, product_id, vendor_id, boxes, cost, ${local("received_at")} received_at, move_id from public.lots where boxes > 0`),
    db.query(`select id, ${local("at")} at, kind, product_id, vendor_id, boxes, cost, who, note from public.moves order by at desc limit 500`),
    db.query(`select id, order_key, vendor_id, product_id, boxes, unit, cost, flipped, destination, po_number, to_char(due, 'YYYY-MM-DD') due, ${local("received_at")} received_at from public.incoming order by due`),
    db.query(`select b.id, b.vendor_id, to_char(b.billed_on, 'YYYY-MM-DD') billed_on, b.amount, b.check_id,
      coalesce(array_agg(bm.move_id) filter (where bm.move_id is not null), '{}') move_ids
      from public.bills b left join public.bill_moves bm on bm.bill_id = b.id group by b.id order by b.billed_on`),
    db.query(`select c.id, c.vendor_id, c.number, c.amount, to_char(c.written, 'YYYY-MM-DD') written, to_char(c.cashed_at, 'YYYY-MM-DD') cashed_at,
      coalesce(array_agg(b.id) filter (where b.id is not null), '{}') bill_ids
      from public.vendor_checks c left join public.bills b on b.check_id = c.id group by c.id order by c.written`),
    db.query(`select id, ${local("at")} at, by, typed, expected, status, ${local("approved_at")} approved_at from public.counts
      where kind = 'friday' and status <> 'replaced' order by at desc limit 20`),
    db.query(`select id, name, city, phone, route_no, stop, standing, usual, terms, usual_order, prices, opening_balance,
      to_char(opening_since, 'YYYY-MM-DD') opening_since, open_tally from public.customers order by route_no, stop, name`),
    db.query(`select id, number, to_char(date, 'YYYY-MM-DD') date, driver, status, roa_count, roa_amount, driver_signed, driver_signature,
      manager_signed, manager_signature, ${local("loaded_at")} loaded_at, ${local("back_at")} back_at from public.routes where ${drivers} order by date, number`),
    db.query(`select route_id, customer_id, lines, swap, called, extra, outcome from public.orders where route_id in (select id from public.routes where ${drivers})`),
    db.query(`select number, route_id, customer_id, to_char(date, 'YYYY-MM-DD') date, lines, prices, swap, status, result, entered_count from public.invoices where route_id in (select id from public.routes where ${drivers}) order by number`),
    db.query(`select id, customer_id, amount, method, check_no, ${local("at")} at, by, route_id from public.payments order by at`),
    db.query(`select route_id, cash, checks, check_amount, note, ${local("at")} at from public.audits`),
    db.query(`select d.id, to_char(d.date, 'YYYY-MM-DD') date, d.cash, d.check_count, d.check_amount,
      coalesce(json_agg(json_build_object('routeId', r.id, 'driver', r.driver, 'date', to_char(r.date, 'YYYY-MM-DD'))) filter (where r.id is not null), '[]') bags
      from public.deposits d left join public.deposit_routes dr on dr.deposit_id = d.id left join public.routes r on r.id = dr.route_id
      group by d.id order by d.date`),
  ]);

  return {
    today: today.rows[0].d,
    products: products.rows.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      price: Number(r.sell_price ?? 0),
      unit: r.unit ?? "box",
      altUnit: r.alt_unit ?? undefined,
      note: r.note ?? undefined,
      active: r.active !== false,
    })),
    vendors: vendors.rows,
    lots: lots.rows.map((r) => ({
      id: String(r.id),
      productId: r.product_id,
      vendorId: r.vendor_id ?? "",
      boxes: r.boxes,
      cost: num(r.cost),
      receivedAt: r.received_at,
      moveId: r.move_id ? String(r.move_id) : undefined,
    })),
    moves: moves.rows.map((r) => ({
      id: String(r.id),
      at: r.at,
      kind: r.kind,
      productId: r.product_id,
      vendorId: r.vendor_id ?? undefined,
      boxes: r.boxes,
      cost: num(r.cost),
      who: r.who,
      note: r.note ?? undefined,
    })),
    incoming: incoming.rows.map((r) => ({
      id: String(r.id),
      orderKey: r.order_key || String(r.id),
      vendorId: r.vendor_id,
      productId: r.product_id,
      boxes: r.boxes,
      unit: r.unit || "box",
      due: r.due,
      cost: num(r.cost),
      flipped: r.flipped === true,
      destination: r.destination ?? undefined,
      po: r.po_number ?? undefined,
      receivedAt: r.received_at ?? undefined,
    })),
    bills: bills.rows.map((r) => ({
      id: String(r.id),
      vendorId: r.vendor_id,
      date: r.billed_on,
      amount: Number(r.amount),
      moveIds: r.move_ids.map(String),
      checkId: r.check_id ? String(r.check_id) : undefined,
    })),
    checks: checks.rows.map((r) => ({
      id: String(r.id),
      vendorId: r.vendor_id,
      number: r.number,
      amount: Number(r.amount),
      written: r.written,
      cashedAt: r.cashed_at ?? undefined,
      billIds: r.bill_ids.map(String),
    })),
    counts: counts.rows.map((r) => ({
      id: String(r.id),
      at: r.at,
      by: r.by,
      typed: r.typed,
      expected: r.expected,
      status: r.status === "waiting" ? "submitted" : "approved",
      approvedAt: r.approved_at ?? undefined,
    })),
    customers: customers.rows.map((r) => ({
      id: r.id,
      name: r.name,
      city: r.city,
      phone: r.phone ?? undefined,
      routeNo: r.route_no,
      stop: r.stop,
      standing: r.standing,
      usual: r.usual,
      terms: r.terms,
      usualOrder: r.usual_order,
      prices: r.prices,
      openingBalance: Number(r.opening_balance),
      openingSince: r.opening_since ?? undefined,
      openTally: r.open_tally || undefined,
    })),
    routes: routes.rows.map((r) => ({
      id: r.id,
      number: r.number,
      date: r.date,
      driver: r.driver,
      status: r.status,
      roa: { count: r.roa_count, amount: Number(r.roa_amount) },
      driverSigned: r.driver_signed ?? undefined,
      driverSignature: r.driver_signature ?? undefined,
      managerSigned: r.manager_signed ?? undefined,
      managerSignature: r.manager_signature ?? undefined,
      loadedAt: r.loaded_at ?? undefined,
      backAt: r.back_at ?? undefined,
    })),
    orders: orders.rows.map((r) => ({
      routeId: r.route_id,
      customerId: r.customer_id,
      lines: r.lines,
      swap: r.swap ?? undefined,
      called: r.called,
      extra: r.extra || undefined,
      outcome: r.outcome ?? undefined,
    })),
    invoices: invoices.rows.map((r) => ({
      number: Number(r.number),
      routeId: r.route_id,
      customerId: r.customer_id,
      date: r.date,
      lines: r.lines,
      prices: r.prices,
      swap: r.swap ?? undefined,
      status: r.status,
      result: r.result ?? undefined,
      enteredCount: r.entered_count,
    })),
    payments: payments.rows.map((r) => ({
      id: String(r.id),
      customerId: r.customer_id,
      amount: Number(r.amount),
      method: r.method,
      checkNo: r.check_no ?? undefined,
      at: r.at,
      by: r.by,
      routeId: r.route_id ?? undefined,
    })),
    audits: audits.rows.map((r) => ({
      routeId: r.route_id,
      cash: Number(r.cash),
      checks: r.checks,
      checkAmount: Number(r.check_amount),
      note: r.note,
      at: r.at,
    })),
    deposits: deposits.rows.map((r) => ({
      id: String(r.id),
      date: r.date,
      bags: r.bags,
      cash: Number(r.cash),
      checkCount: r.check_count,
      checkAmount: Number(r.check_amount),
    })),
  };
}

async function onHand(c: PoolClient) {
  const { rows } = await c.query<{ product_id: string; n: string }>(
    "select product_id, sum(boxes) n from public.lots where boxes > 0 group by product_id"
  );
  return Object.fromEntries(rows.map((r) => [r.product_id, Number(r.n)])) as Record<string, number>;
}

async function takeOldest(c: PoolClient, productId: string, boxes: number) {
  const { rows } = await c.query<{ id: string; vendor_id: string | null; boxes: number; cost: string | null }>(
    "select id, vendor_id, boxes, cost from public.lots where product_id = $1 and boxes > 0 order by received_at, id for update",
    [productId]
  );
  const taken: { lotId: string; vendorId: string | null; boxes: number; cost: number | null }[] = [];
  let left = boxes;
  for (const lot of rows) {
    if (left <= 0) break;
    const n = Math.min(lot.boxes, left);
    await c.query("update public.lots set boxes = boxes - $2 where id = $1", [lot.id, n]);
    taken.push({ lotId: lot.id, vendorId: lot.vendor_id, boxes: n, cost: lot.cost === null ? null : Number(lot.cost) });
    left -= n;
  }
  return taken;
}

async function insertMove(
  c: PoolClient,
  m: { kind: Move["kind"]; productId: string; vendorId: string | null; boxes: number; cost: number | null; who: string; note: string | null; lotId?: string | null; routeId?: string | null }
) {
  const { rows } = await c.query<{ id: string }>(
    "insert into public.moves (kind, product_id, vendor_id, boxes, cost, who, note, lot_id, route_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id",
    [m.kind, m.productId, m.vendorId, m.boxes, m.cost, m.who, m.note, m.lotId ?? null, m.routeId ?? null]
  );
  return rows[0].id;
}

async function adjust(c: PoolClient, productId: string, diff: number, who: string, note: string) {
  if (diff < 0) {
    const taken = await takeOldest(c, productId, -diff);
    for (const t of taken) {
      await insertMove(c, { kind: "count", productId, vendorId: t.vendorId, boxes: -t.boxes, cost: t.cost, who, note, lotId: t.lotId });
    }
    return;
  }
  const { rows } = await c.query<{ id: string; vendor_id: string; cost: string }>(
    "select id, vendor_id, cost from public.lots where product_id = $1 and boxes > 0 and cost is not null and vendor_id is not null order by received_at desc, id desc limit 1 for update",
    [productId]
  );
  const priced = rows[0];
  if (priced) {
    await c.query("update public.lots set boxes = boxes + $2 where id = $1", [priced.id, diff]);
    await insertMove(c, { kind: "count", productId, vendorId: priced.vendor_id, boxes: diff, cost: Number(priced.cost), who, note, lotId: priced.id });
    return;
  }
  const moveId = await insertMove(c, { kind: "count", productId, vendorId: null, boxes: diff, cost: null, who, note });
  const lot = await c.query<{ id: string }>(
    "insert into public.lots (product_id, vendor_id, boxes, cost, move_id) values ($1, null, $2, null, $3) returning id",
    [productId, diff, moveId]
  );
  await c.query("update public.moves set lot_id = $2 where id = $1", [moveId, lot.rows[0].id]);
}

function cleanCounts(typed: Record<string, number>) {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(typed)) {
    const n = Math.floor(Number(v));
    if (!Number.isFinite(n) || n < 0) throw new Problem("Counts must be whole boxes.");
    out[k] = n;
  }
  return out;
}

async function receiveLiveRun(input: { productId: string; vendorId: string; boxes: number; incomingId?: string }) {
  const s = await seat(["warehouse"]);
  const boxes = Math.floor(input.boxes);
  if (!(boxes > 0)) throw new Problem("Boxes must be more than zero.");
  await tx(async (c) => {
    let note: string | null = null;
    let knownCost: number | null = null;
    if (input.incomingId) {
      const o = await c.query<{ boxes: number; flipped: boolean; cost: string | null }>(
        "update public.incoming set received_at = now() where id = $1 and received_at is null returning boxes, flipped, cost",
        [input.incomingId]
      );
      const row = o.rows[0];
      if (row?.flipped) throw new Problem("That load ships to the customer. It does not come into the cooler.");
      if (row) {
        note = row.boxes !== boxes ? `Ordered ${row.boxes}, ${boxes} came in` : "Expected order";
        knownCost = row.cost === null ? null : Number(row.cost);
      }
    }
    const moveId = await insertMove(c, { kind: "receive", productId: input.productId, vendorId: input.vendorId, boxes, cost: knownCost, who: NAME[s], note });
    const lot = await c.query<{ id: string }>(
      "insert into public.lots (product_id, vendor_id, boxes, cost, move_id) values ($1, $2, $3, $4, $5) returning id",
      [input.productId, input.vendorId, boxes, knownCost, moveId]
    );
    await c.query("update public.moves set lot_id = $2 where id = $1", [moveId, lot.rows[0].id]);
    if (knownCost !== null && knownCost > 0) {
      const bill = await c.query<{ id: string }>(
        `insert into public.bills (vendor_id, billed_on, amount) values ($1, (now() at time zone '${TZ}')::date, $2) returning id`,
        [input.vendorId, Math.round(boxes * knownCost * 100) / 100]
      );
      await c.query("insert into public.bill_moves (bill_id, move_id) values ($1, $2)", [bill.rows[0].id, moveId]);
    }
  });
}

async function pullLiveRun(input: { productId: string; boxes: number; reason: string }) {
  const s = await seat(["warehouse"]);
  const boxes = Math.floor(input.boxes);
  if (!(boxes > 0)) throw new Problem("Boxes must be more than zero.");
  await tx(async (c) => {
    const taken = await takeOldest(c, input.productId, boxes);
    for (const t of taken) {
      await insertMove(c, { kind: "pull", productId: input.productId, vendorId: t.vendorId, boxes: -t.boxes, cost: t.cost, who: NAME[s], note: `${input.reason}. No invoice.`, lotId: t.lotId });
    }
  });
}

async function correctCountLiveRun(typed: Record<string, number>, reason: string) {
  const s = await seat(["warehouse"]);
  const counts = cleanCounts(typed);
  await tx(async (c) => {
    const have = await onHand(c);
    const expected = Object.fromEntries(Object.keys(counts).map((k) => [k, have[k] ?? 0]));
    await c.query(
      "insert into public.counts (by, kind, typed, expected, note, status, approved_at, approved_by) values ($1, 'morning', $2, $3, $4, 'approved', now(), $1)",
      [NAME[s], counts, expected, reason]
    );
    for (const [productId, n] of Object.entries(counts)) {
      const diff = n - (have[productId] ?? 0);
      if (diff) await adjust(c, productId, diff, NAME[s], `Morning count. ${reason}.`);
    }
  });
}

async function submitFridayLiveRun(typed: Record<string, number>) {
  const s = await seat(["warehouse"]);
  const counts = cleanCounts(typed);
  await tx(async (c) => {
    const have = await onHand(c);
    const { rows } = await c.query<{ id: string }>("select id from public.products");
    const expected = Object.fromEntries(rows.map((r) => [r.id, have[r.id] ?? 0]));
    await c.query("update public.counts set status = 'replaced' where kind = 'friday' and status = 'waiting'");
    await c.query("insert into public.counts (by, kind, typed, expected, status) values ($1, 'friday', $2, $3, 'waiting')", [NAME[s], counts, expected]);
  });
}

async function approveFridayLiveRun(countId: string) {
  const s = await seat(["colin"]);
  await tx(async (c) => {
    const { rows } = await c.query<{ typed: Record<string, number> }>(
      "select typed from public.counts where id = $1 and kind = 'friday' and status = 'waiting' for update",
      [countId]
    );
    if (!rows[0]) throw new Problem("That count was already approved or replaced.");
    const have = await onHand(c);
    for (const id of Object.keys(rows[0].typed)) {
      const diff = (rows[0].typed[id] ?? 0) - (have[id] ?? 0);
      if (diff) await adjust(c, id, diff, NAME[s], `Friday count approved. ${Math.abs(diff)} ${diff < 0 ? "short" : "over"}.`);
    }
    await c.query("update public.counts set status = 'approved', approved_at = now(), approved_by = $2 where id = $1", [countId, NAME[s]]);
  });
}

async function priceLiveRun(input: { moveId: string; cost: number; vendorId?: string }) {
  await seat(["laura"]);
  const cost = Math.round(Number(input.cost) * 100) / 100;
  if (!(cost > 0)) throw new Problem("Cost must be more than zero.");
  await tx(async (c) => {
    const { rows } = await c.query<{ kind: string; vendor_id: string | null; boxes: number; billed_on: string }>(
      `select kind, vendor_id, boxes, to_char(at at time zone '${TZ}', 'YYYY-MM-DD') billed_on from public.moves
       where id = $1 and kind in ('receive', 'count') and boxes > 0 and cost is null for update`,
      [input.moveId]
    );
    const m = rows[0];
    if (!m) throw new Problem("That line was already priced.");
    const vendorId = m.vendor_id ?? input.vendorId;
    if (!vendorId) throw new Problem("Pick the vendor first.");
    await c.query("update public.moves set cost = $2, vendor_id = $3 where id = $1", [input.moveId, cost, vendorId]);
    await c.query("update public.lots set cost = $2, vendor_id = $3 where move_id = $1", [input.moveId, cost, vendorId]);
    if (m.kind === "receive") {
      const bill = await c.query<{ id: string }>(
        "insert into public.bills (vendor_id, billed_on, amount) values ($1, $2, $3) returning id",
        [vendorId, m.billed_on, Math.round(m.boxes * cost * 100) / 100]
      );
      await c.query("insert into public.bill_moves (bill_id, move_id) values ($1, $2)", [bill.rows[0].id, input.moveId]);
    }
  });
}

async function addIncomingLiveRun(input: {
  vendorId: string;
  due: string;
  flipped: boolean;
  destination: string;
  po: string;
  lines: { productId: string; boxes: number; unit: string; cost: number | null }[];
}) {
  await seat(["laura"]);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.due)) throw new Problem("Pick the arrival date.");
  const destination = input.destination.trim();
  const po = input.po.trim();
  if (input.flipped && !destination) throw new Problem("Where is this load going?");
  if (input.flipped && !po) throw new Problem("Add the PO number.");
  const lines = input.lines.map((l) => ({
    productId: l.productId,
    boxes: Math.floor(Number(l.boxes)),
    unit: l.unit || "box",
    cost: l.cost === null || l.cost === undefined || Number.isNaN(Number(l.cost)) ? null : Math.round(Number(l.cost) * 100) / 100,
  }));
  if (!lines.length) throw new Problem("Add a product.");
  if (lines.some((l) => !l.productId || !(l.boxes > 0))) throw new Problem("Each product needs a quantity.");
  if (lines.some((l) => l.cost !== null && !(l.cost >= 0))) throw new Problem("Price can’t be negative.");
  if (input.flipped && lines.some((l) => l.cost === null)) throw new Problem("A flipped load needs a price on every product.");
  const orderKey = crypto.randomUUID();
  await tx(async (c) => {
    for (const l of lines) {
      await c.query(
        `insert into public.incoming (order_key, vendor_id, product_id, boxes, unit, due, cost, flipped, destination, po_number)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [orderKey, input.vendorId, l.productId, l.boxes, l.unit, input.due, l.cost, input.flipped, input.flipped ? destination : null, input.flipped ? po : null]
      );
    }
  });
}

async function retireProductLiveRun(productId: string) {
  await seat(["laura"]);
  const { rowCount } = await db.query(
    "update public.products set active = false where id = $1 and kind = 'cheese' and active",
    [productId]
  );
  if (!rowCount) throw new Problem("That cheese is already off the list.");
}

async function writeCheckLiveRun(input: { vendorId: string; number: string; billIds: string[] }) {
  await seat(["laura"]);
  const number = input.number.trim();
  if (!number || !input.billIds.length) throw new Problem("Pick bills and a check number.");
  await tx(async (c) => {
    const bills = await c.query<{ id: string; amount: string }>(
      "select id, amount from public.bills where id = any($1::bigint[]) and vendor_id = $2 and check_id is null for update",
      [input.billIds, input.vendorId]
    );
    if (bills.rows.length !== input.billIds.length) throw new Problem("One of those bills was already paid.");
    const amount = Math.round(bills.rows.reduce((n, b) => n + Number(b.amount), 0) * 100) / 100;
    const chk = await c.query<{ id: string }>(
      `insert into public.vendor_checks (vendor_id, number, amount, written) values ($1, $2, $3, (now() at time zone '${TZ}')::date) returning id`,
      [input.vendorId, number, amount]
    );
    await c.query("update public.bills set check_id = $1 where id = any($2::bigint[])", [chk.rows[0].id, input.billIds]);
  });
}

async function markCashedLiveRun(checkId: string, cashed: boolean) {
  await seat(["laura"]);
  await db.query(`update public.vendor_checks set cashed_at = case when $2 then (now() at time zone '${TZ}')::date else null end where id = $1`, [checkId, cashed]);
}

export async function receiveLive(input: { productId: string; vendorId: string; boxes: number; incomingId?: string }): Promise<Result> {
  return attempt(() => receiveLiveRun(input));
}

export async function pullLive(input: { productId: string; boxes: number; reason: string }): Promise<Result> {
  return attempt(() => pullLiveRun(input));
}

export async function correctCountLive(typed: Record<string, number>, reason: string): Promise<Result> {
  return attempt(() => correctCountLiveRun(typed, reason));
}

export async function submitFridayLive(typed: Record<string, number>): Promise<Result> {
  return attempt(() => submitFridayLiveRun(typed));
}

export async function approveFridayLive(countId: string): Promise<Result> {
  return attempt(() => approveFridayLiveRun(countId));
}

async function splitPriceLiveRun(input: { moveId: string; slices: { vendorId: string; boxes: number; cost: number }[] }) {
  await seat(["laura"]);
  const slices = input.slices.map((s) => ({
    vendorId: s.vendorId,
    boxes: Math.floor(Number(s.boxes)),
    cost: Math.round(Number(s.cost) * 100) / 100,
  }));
  if (slices.length < 2) throw new Problem("Add another vendor, or save this as one price.");
  if (slices.some((s) => !(s.boxes > 0) || !(s.cost > 0) || !s.vendorId)) throw new Problem("Each vendor needs boxes and a cost.");
  await tx(async (c) => {
    const { rows } = await c.query<{ product_id: string; boxes: number; who: string; note: string | null }>(
      `select product_id, boxes, who, note from public.moves
       where id = $1 and kind = 'count' and boxes > 0 and cost is null and vendor_id is null for update`,
      [input.moveId]
    );
    const m = rows[0];
    if (!m) throw new Problem("That line was already priced.");
    const sum = slices.reduce((n, s) => n + s.boxes, 0);
    if (sum !== m.boxes) throw new Problem(`Those boxes add up to ${sum}. The count was ${m.boxes}.`);
    const known = await c.query<{ id: string }>("select id from public.vendors where id = any($1::text[])", [slices.map((s) => s.vendorId)]);
    const knownIds = new Set(known.rows.map((row) => row.id));
    if (slices.some((s) => !knownIds.has(s.vendorId))) throw new Problem("Pick a vendor from the list.");
    const first = slices[0];
    await c.query("update public.moves set cost = $2, vendor_id = $3, boxes = $4 where id = $1", [input.moveId, first.cost, first.vendorId, first.boxes]);
    const lot = await c.query("update public.lots set cost = $2, vendor_id = $3, boxes = $4 where move_id = $1", [input.moveId, first.cost, first.vendorId, first.boxes]);
    if (!lot.rowCount) throw new Problem("That count isn’t in the cooler anymore.");
    for (let i = 1; i < slices.length; i++) {
      const slice = slices[i];
      const moveId = await insertMove(c, {
        kind: "count",
        productId: m.product_id,
        vendorId: slice.vendorId,
        boxes: slice.boxes,
        cost: slice.cost,
        who: m.who,
        note: m.note,
      });
      const lotRow = await c.query<{ id: string }>(
        "insert into public.lots (product_id, vendor_id, boxes, cost, move_id, received_at) values ($1, $2, $3, $4, $5, now() + make_interval(secs => $6)) returning id",
        [m.product_id, slice.vendorId, slice.boxes, slice.cost, moveId, i]
      );
      await c.query("update public.moves set lot_id = $2 where id = $1", [moveId, lotRow.rows[0].id]);
    }
  });
}

export async function priceLive(input: { moveId: string; cost: number; vendorId?: string }): Promise<Result> {
  return attempt(() => priceLiveRun(input));
}

async function revisePriceLiveRun(input: { moveId: string; cost: number }) {
  await seat(["laura"]);
  const cost = Math.round(Number(input.cost) * 100) / 100;
  if (!(cost > 0)) throw new Problem("Cost must be more than zero.");
  await tx(async (c) => {
    const { rows } = await c.query<{ kind: string; boxes: number }>(
      "select kind, boxes from public.moves where id = $1 and kind in ('receive', 'count') and boxes > 0 and cost is not null for update",
      [input.moveId]
    );
    const m = rows[0];
    if (!m) throw new Problem("That line doesn’t have a price yet.");
    const bill = await c.query<{ id: string; check_id: string | null }>(
      "select b.id, b.check_id from public.bills b join public.bill_moves bm on bm.bill_id = b.id where bm.move_id = $1 for update",
      [input.moveId]
    );
    if (bill.rows.some((b) => b.check_id)) throw new Problem("That price is already on a check.");
    await c.query("update public.moves set cost = $2 where id = $1", [input.moveId, cost]);
    await c.query("update public.lots set cost = $2 where move_id = $1", [input.moveId, cost]);
    for (const b of bill.rows) {
      await c.query("update public.bills set amount = $2 where id = $1", [b.id, Math.round(m.boxes * cost * 100) / 100]);
    }
  });
}

export async function revisePriceLive(input: { moveId: string; cost: number }): Promise<Result> {
  return attempt(() => revisePriceLiveRun(input));
}

export async function splitPriceLive(input: { moveId: string; slices: { vendorId: string; boxes: number; cost: number }[] }): Promise<Result> {
  return attempt(() => splitPriceLiveRun(input));
}

export async function addIncomingLive(input: {
  vendorId: string;
  due: string;
  flipped: boolean;
  destination: string;
  po: string;
  lines: { productId: string; boxes: number; unit: string; cost: number | null }[];
}): Promise<Result> {
  return attempt(() => addIncomingLiveRun(input));
}

export async function retireProductLive(productId: string): Promise<Result> {
  return attempt(() => retireProductLiveRun(productId));
}

export async function writeCheckLive(input: { vendorId: string; number: string; billIds: string[] }): Promise<Result> {
  return attempt(() => writeCheckLiveRun(input));
}

export async function markCashedLive(checkId: string, cashed: boolean): Promise<Result> {
  return attempt(() => markCashedLiveRun(checkId, cashed));
}

const METHODS: PayMethod[] = ["cash", "check", "charge", "zelle", "money-order"];

function cleanLines(lines: Line[]) {
  const out: Line[] = [];
  for (const l of lines) {
    const boxes = Math.floor(Number(l.boxes));
    if (!l.productId || !Number.isFinite(boxes) || boxes < 0) throw new Problem("Boxes must be whole numbers.");
    if (boxes > 0) out.push({ productId: l.productId, boxes });
  }
  return out;
}

async function lockRoute(c: PoolClient, routeId: string, status: Route["status"], wrong: string) {
  const { rows } = await c.query<{ number: number; driver: string; status: string; date: string }>(
    "select number, driver, status, to_char(date, 'YYYY-MM-DD') date from public.routes where id = $1 for update",
    [routeId]
  );
  if (!rows[0]) throw new Problem("That route isn’t in the app.");
  if (rows[0].status !== status) throw new Problem(wrong);
  return rows[0];
}

async function saveOrderLiveRun(input: { routeId: string; customerId: string; lines?: Line[]; swap?: Line | null; called?: boolean; outcome?: "no-order" | "no-delivery" | null }) {
  await seat(["alma"]);
  await tx(async (c) => {
    await lockRoute(c, input.routeId, "calling", "Invoices for this route already went out.");
    const sets: string[] = [];
    const vals: unknown[] = [input.routeId, input.customerId];
    const put = (col: string, v: unknown) => {
      vals.push(v);
      sets.push(`${col} = $${vals.length}`);
    };
    if (input.lines) put("lines", JSON.stringify(cleanLines(input.lines)));
    if (input.swap !== undefined) put("swap", input.swap ? JSON.stringify({ productId: input.swap.productId, boxes: 1 }) : null);
    if (input.called !== undefined) put("called", input.called);
    if (input.outcome !== undefined) put("outcome", input.outcome);
    if (!sets.length) return;
    const { rowCount } = await c.query(`update public.orders set ${sets.join(", ")} where route_id = $1 and customer_id = $2`, vals);
    if (!rowCount) throw new Problem("That customer isn’t on this route.");
  });
}

async function addOffDayLiveRun(routeId: string, customerId: string) {
  await seat(["alma"]);
  await tx(async (c) => {
    await lockRoute(c, routeId, "calling", "Invoices for this route already went out.");
    await c.query("insert into public.orders (route_id, customer_id, called, extra) values ($1, $2, true, true) on conflict do nothing", [routeId, customerId]);
  });
}

async function reorderStopsLiveRun(routeNo: number, customerIds: string[]) {
  await seat(["alma"]);
  await tx(async (c) => {
    for (let i = 0; i < customerIds.length; i++) {
      await c.query("update public.customers set stop = $3 where id = $1 and route_no = $2", [customerIds[i], routeNo, i + 1]);
    }
  });
}

async function sendInvoicesLiveRun(routeId: string) {
  await seat(["alma"]);
  await tx(async (c) => {
    const route = await lockRoute(c, routeId, "calling", "Invoices for this route already went out.");
    const { rows } = await c.query<{ customer_id: string; lines: Line[]; swap: Line | null; prices: Record<string, number> }>(
      `select o.customer_id, o.lines, o.swap, cu.prices from public.orders o join public.customers cu on cu.id = o.customer_id
       where o.route_id = $1 order by o.extra, cu.stop, cu.name`,
      [routeId]
    );
    const list = await c.query<{ id: string; sell_price: string | null }>("select id, sell_price from public.products");
    const listPrice = Object.fromEntries(list.rows.map((p) => [p.id, Number(p.sell_price ?? 0)]));
    for (const o of rows) {
      const lines = o.lines.filter((l) => l.boxes > 0);
      if (!lines.length) continue;
      const prices = Object.fromEntries(lines.map((l) => [l.productId, Number(o.prices?.[l.productId] ?? listPrice[l.productId] ?? 0)]));
      await c.query(
        "insert into public.invoices (route_id, customer_id, date, lines, prices, swap) values ($1, $2, $3, $4, $5, $6)",
        [routeId, o.customer_id, route.date, JSON.stringify(lines), JSON.stringify(prices), o.swap ? JSON.stringify(o.swap) : null]
      );
    }
    await c.query("update public.routes set status = 'ready' where id = $1", [routeId]);
  });
}

async function saveCustomerLiveRun(input: Customer) {
  await seat(["alma", "colin"]);
  const name = input.name.trim();
  const city = input.city.trim();
  if (!name || !city) throw new Problem("Add a name and a city.");
  const routeNo = Math.floor(Number(input.routeNo));
  if (!Object.values(SCHEDULE).flat().some((r) => r.number === routeNo && LIVE_DRIVERS.includes(r.driver))) throw new Problem("Pick a driver.");
  if (!METHODS.includes(input.usual)) throw new Problem("Pick how they usually pay.");
  const usual = cleanLines(input.usualOrder);
  const prices: Record<string, number> = {};
  for (const [k, v] of Object.entries(input.prices ?? {})) {
    const n = Math.round(Number(v) * 100) / 100;
    if (!(n >= 0)) throw new Problem("Prices can’t be negative.");
    prices[k] = n;
  }
  const id = input.id || `c-${crypto.randomUUID().slice(0, 8)}`;
  await tx(async (c) => {
    const before = await c.query<{ stop: number; route_no: number }>("select stop, route_no from public.customers where id = $1 for update", [id]);
    let stop = Math.max(1, Math.floor(Number(input.stop) || 1));
    if (!before.rows[0] || before.rows[0].route_no !== routeNo) {
      const last = await c.query<{ n: number | null }>("select max(stop) n from public.customers where route_no = $1", [routeNo]);
      stop = (last.rows[0].n ?? 0) + 1;
    }
    await c.query(
      `insert into public.customers (id, name, city, phone, route_no, stop, standing, usual, terms, usual_order, prices)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       on conflict (id) do update set name = excluded.name, city = excluded.city, phone = excluded.phone, route_no = excluded.route_no,
         stop = excluded.stop, standing = excluded.standing, usual = excluded.usual, terms = excluded.terms,
         usual_order = excluded.usual_order, prices = excluded.prices`,
      [id, name, city, input.phone?.trim() || null, routeNo, stop, !!input.standing, input.usual, input.usual === "charge" ? "Net 30" : "COD", JSON.stringify(usual), JSON.stringify(prices)]
    );
    await c.query(
      `delete from public.orders o using public.routes r
       where o.route_id = r.id and r.status = 'calling' and o.customer_id = $1 and not o.extra and r.number <> $2`,
      [id, routeNo]
    );
    await c.query(
      `insert into public.orders (route_id, customer_id, lines)
       select r.id, $1, $3 from public.routes r where r.status = 'calling' and r.number = $2
       on conflict do nothing`,
      [id, routeNo, input.standing ? JSON.stringify(usual) : "[]"]
    );
  });
}

function routeTallyOf(invoices: { lines: Line[]; swap: Line | null }[]) {
  const tally: Record<string, number> = {};
  for (const i of invoices) for (const l of i.swap ? [...i.lines, i.swap] : i.lines) tally[l.productId] = (tally[l.productId] ?? 0) + l.boxes;
  return tally;
}

async function loadRouteLiveRun(routeId: string) {
  const s = await seat(["warehouse"]);
  await tx(async (c) => {
    const route = await lockRoute(c, routeId, "ready", "That truck was already loaded, or Alma hasn’t sent its invoices.");
    const inv = await c.query<{ lines: Line[]; swap: Line | null }>("select lines, swap from public.invoices where route_id = $1 and status <> 'void'", [routeId]);
    const note = `Route ${route.number}, ${route.driver}`;
    for (const [productId, boxes] of Object.entries(routeTallyOf(inv.rows))) {
      const taken = await takeOldest(c, productId, boxes);
      for (const t of taken) {
        await insertMove(c, { kind: "load", productId, vendorId: t.vendorId, boxes: -t.boxes, cost: t.cost, who: NAME[s], note, lotId: t.lotId, routeId });
      }
      const short = boxes - taken.reduce((n, t) => n + t.boxes, 0);
      if (short > 0) {
        await insertMove(c, { kind: "load", productId, vendorId: null, boxes: 0, cost: null, who: NAME[s], note: `Route ${route.number} needed ${short} more than the cooler showed`, routeId });
      }
    }
    await c.query("update public.routes set status = 'loaded', loaded_at = now() where id = $1", [routeId]);
  });
}

async function putBack(c: PoolClient, productId: string, boxes: number, who: string, note: string, routeId: string) {
  const loaded = await c.query<{ lot_id: string; vendor_id: string | null; cost: string | null; out: number; back: number }>(
    `select m.lot_id, m.vendor_id, m.cost, -sum(m.boxes) filter (where m.kind = 'load') out, coalesce(sum(m.boxes) filter (where m.kind = 'return'), 0) back
     from public.moves m where m.route_id = $1 and m.product_id = $2 and m.lot_id is not null and m.kind in ('load', 'return')
     group by m.lot_id, m.vendor_id, m.cost order by m.lot_id desc`,
    [routeId, productId]
  );
  for (const l of loaded.rows) {
    const n = Math.min(boxes, Number(l.out ?? 0) - Number(l.back));
    if (n <= 0) continue;
    await c.query("update public.lots set boxes = boxes + $2 where id = $1", [l.lot_id, n]);
    await insertMove(c, { kind: "return", productId, vendorId: l.vendor_id, boxes: n, cost: l.cost === null ? null : Number(l.cost), who, note, lotId: l.lot_id, routeId });
    boxes -= n;
    if (!boxes) return;
  }
  const { rows } = await c.query<{ id: string; vendor_id: string | null; cost: string | null }>(
    "select id, vendor_id, cost from public.lots where product_id = $1 order by (boxes > 0) desc, received_at desc, id desc limit 1 for update",
    [productId]
  );
  const lot = rows[0];
  if (lot) {
    await c.query("update public.lots set boxes = boxes + $2 where id = $1", [lot.id, boxes]);
    await insertMove(c, { kind: "return", productId, vendorId: lot.vendor_id, boxes, cost: lot.cost === null ? null : Number(lot.cost), who, note, lotId: lot.id, routeId });
    return;
  }
  const moveId = await insertMove(c, { kind: "return", productId, vendorId: null, boxes, cost: null, who, note, routeId });
  const made = await c.query<{ id: string }>("insert into public.lots (product_id, vendor_id, boxes, cost, move_id) values ($1, null, $2, null, $3) returning id", [productId, boxes, moveId]);
  await c.query("update public.moves set lot_id = $2 where id = $1", [moveId, made.rows[0].id]);
}

async function checkInLiveRun(routeId: string, signature: string) {
  const s = await seat(["warehouse"]);
  if (!signature) throw new Problem("Sign to check in.");
  await tx(async (c) => {
    const route = await lockRoute(c, routeId, "back", "That truck was already checked in, or the bag isn’t turned in yet.");
    const inv = await c.query<{ status: string; lines: Line[]; swap: Line | null; result: { delivered: Line[] } | null }>(
      "select status, lines, swap, result from public.invoices where route_id = $1",
      [routeId]
    );
    for (const i of inv.rows) {
      for (const l of i.lines) {
        const got = i.status === "void" ? 0 : i.result?.delivered.find((d) => d.productId === l.productId)?.boxes ?? l.boxes;
        if (got < l.boxes) {
          await putBack(c, l.productId, l.boxes - got, NAME[s], `Back from route ${route.number} (${i.status === "void" ? "voided stop" : "short at the door"})`, routeId);
        }
      }
      if (i.status === "delivered" && i.swap) {
        await insertMove(c, { kind: "expired", productId: i.swap.productId, vendorId: null, boxes: 0, cost: null, who: NAME[s], note: `${i.swap.boxes} expired box back from route ${route.number}. Not added to the cooler.`, routeId });
      }
    }
    await c.query("update public.routes set status = 'checkedIn', manager_signed = $2, manager_signature = $3 where id = $1", [routeId, NAME[s], signature]);
  });
}

async function startRouteLiveRun(routeId: string) {
  await seat(["driver"]);
  await tx(async (c) => {
    await lockRoute(c, routeId, "loaded", "Alejandro hasn’t loaded this truck yet.");
    await c.query("update public.routes set status = 'out' where id = $1", [routeId]);
  });
}

async function lockStop(c: PoolClient, number: number) {
  const { rows } = await c.query<{ route_id: string; status: string; lines: Line[]; prices: Record<string, number> }>(
    "select route_id, status, lines, prices from public.invoices where number = $1 for update",
    [number]
  );
  if (!rows[0]) throw new Problem("That invoice isn’t on any route.");
  await lockRoute(c, rows[0].route_id, "out", "This route isn’t on the road.");
  return rows[0];
}

async function saveStopLiveRun(number: number, input: { delivered: Line[]; method: PayMethod; checkNo?: string; signature?: string; signedBy?: string }) {
  await seat(["driver"]);
  if (!METHODS.includes(input.method)) throw new Problem("Pick how they paid.");
  if (input.method === "check" && !input.checkNo?.trim()) throw new Problem("Add the check number.");
  await tx(async (c) => {
    const inv = await lockStop(c, number);
    if (inv.status !== "open") throw new Problem("That stop was already saved.");
    const delivered = inv.lines.map((l) => {
      const n = Math.floor(Number(input.delivered.find((d) => d.productId === l.productId)?.boxes ?? 0));
      if (!(n >= 0) || n > l.boxes) throw new Problem("Delivered can’t be more than what was ordered.");
      return { productId: l.productId, boxes: n };
    });
    const amount = Math.round(delivered.reduce((n, l) => n + l.boxes * Number(inv.prices[l.productId] ?? 0), 0) * 100) / 100;
    const at = await c.query<{ at: string }>(`select ${local("now()")} at`);
    const result = {
      delivered,
      method: input.method,
      amount,
      checkNo: input.method === "check" ? input.checkNo!.trim() : undefined,
      signature: input.signature || undefined,
      signedBy: input.signedBy?.trim() || undefined,
      at: at.rows[0].at,
    };
    await c.query("update public.invoices set status = 'delivered', result = $2 where number = $1", [number, JSON.stringify(result)]);
  });
}

async function voidStopLiveRun(number: number) {
  await seat(["driver"]);
  await tx(async (c) => {
    const inv = await lockStop(c, number);
    if (inv.status !== "open") throw new Problem("That stop was already saved.");
    await c.query("update public.invoices set status = 'void', result = null where number = $1", [number]);
  });
}

async function reopenStopLiveRun(number: number) {
  await seat(["driver"]);
  await tx(async (c) => {
    await lockStop(c, number);
    await c.query("update public.invoices set status = 'open', result = null where number = $1", [number]);
  });
}

async function submitBagLiveRun(routeId: string, roa: { customerId: string; amount: number; checkNo?: string }[], signature: string) {
  await seat(["driver"]);
  if (!signature) throw new Problem("Sign the route sheet first.");
  const clean = roa.map((p) => ({ customerId: p.customerId, amount: Math.round(Number(p.amount) * 100) / 100, checkNo: p.checkNo?.trim() || null }));
  if (clean.some((p) => !(p.amount > 0))) throw new Problem("Each R.O.A. payment needs an amount.");
  await tx(async (c) => {
    const route = await lockRoute(c, routeId, "out", "This route isn’t on the road.");
    const open = await c.query("select 1 from public.invoices where route_id = $1 and status = 'open' limit 1", [routeId]);
    if (open.rowCount) throw new Problem("Finish every stop first.");
    for (const p of clean) {
      await c.query("insert into public.payments (customer_id, amount, method, check_no, by, route_id) values ($1, $2, $3, $4, $5, $6)", [
        p.customerId,
        p.amount,
        p.checkNo ? "check" : "cash",
        p.checkNo,
        route.driver,
        routeId,
      ]);
    }
    await c.query(
      "update public.routes set status = 'back', back_at = now(), roa_count = $2, roa_amount = $3, driver_signed = driver, driver_signature = $4 where id = $1",
      [routeId, clean.length, clean.reduce((n, p) => n + p.amount, 0), signature]
    );
  });
}

export async function saveOrderLive(input: { routeId: string; customerId: string; lines?: Line[]; swap?: Line | null; called?: boolean; outcome?: "no-order" | "no-delivery" | null }): Promise<Result> {
  return attempt(() => saveOrderLiveRun(input));
}

export async function addOffDayLive(routeId: string, customerId: string): Promise<Result> {
  return attempt(() => addOffDayLiveRun(routeId, customerId));
}

export async function reorderStopsLive(routeNo: number, customerIds: string[]): Promise<Result> {
  return attempt(() => reorderStopsLiveRun(routeNo, customerIds));
}

export async function sendInvoicesLive(routeId: string): Promise<Result> {
  return attempt(() => sendInvoicesLiveRun(routeId));
}

export async function saveCustomerLive(input: Customer): Promise<Result> {
  return attempt(() => saveCustomerLiveRun(input));
}

export async function loadRouteLive(routeId: string): Promise<Result> {
  return attempt(() => loadRouteLiveRun(routeId));
}

export async function checkInLive(routeId: string, signature: string): Promise<Result> {
  return attempt(() => checkInLiveRun(routeId, signature));
}

export async function startRouteLive(routeId: string): Promise<Result> {
  return attempt(() => startRouteLiveRun(routeId));
}

export async function saveStopLive(number: number, input: { delivered: Line[]; method: PayMethod; checkNo?: string; signature?: string; signedBy?: string }): Promise<Result> {
  return attempt(() => saveStopLiveRun(number, input));
}

export async function voidStopLive(number: number): Promise<Result> {
  return attempt(() => voidStopLiveRun(number));
}

export async function reopenStopLive(number: number): Promise<Result> {
  return attempt(() => reopenStopLiveRun(number));
}

export async function submitBagLive(routeId: string, roa: { customerId: string; amount: number; checkNo?: string }[], signature: string): Promise<Result> {
  return attempt(() => submitBagLiveRun(routeId, roa, signature));
}

async function auditRouteLiveRun(routeId: string, audit: { cash: number; checks: number; checkAmount: number; note: string }) {
  await seat(["colin"]);
  const cash = Math.round(Number(audit.cash) * 100) / 100;
  const checks = Math.floor(Number(audit.checks));
  const checkAmount = Math.round(Number(audit.checkAmount) * 100) / 100;
  if (!(cash >= 0) || !(checks >= 0) || !(checkAmount >= 0)) throw new Problem("Counts can’t be negative.");
  await tx(async (c) => {
    const route = await c.query<{ status: string }>("select status from public.routes where id = $1 for update", [routeId]);
    if (!route.rows[0]) throw new Problem("That route isn’t in the app.");
    if (!["back", "checkedIn"].includes(route.rows[0].status)) throw new Problem("That bag was already audited.");
    await c.query(
      `insert into public.audits (route_id, cash, checks, check_amount, note) values ($1,$2,$3,$4,$5)
       on conflict (route_id) do update set cash = excluded.cash, checks = excluded.checks, check_amount = excluded.check_amount, note = excluded.note, at = now()`,
      [routeId, cash, checks, checkAmount, audit.note.trim()]
    );
    await c.query("update public.routes set status = 'audited' where id = $1", [routeId]);
  });
}

async function recordPaymentLiveRun(input: { customerId: string; amount: number; method: "cash" | "check"; checkNo?: string }) {
  const s = await seat(["colin"]);
  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!(amount > 0)) throw new Problem("Amount must be more than zero.");
  if (input.method === "check" && !input.checkNo?.trim()) throw new Problem("Add the check number.");
  await db.query("insert into public.payments (customer_id, amount, method, check_no, by) values ($1,$2,$3,$4,$5)", [
    input.customerId,
    amount,
    input.method,
    input.method === "check" ? input.checkNo!.trim() : null,
    NAME[s],
  ]);
}

async function fixDuplicateLiveRun(number: number) {
  await seat(["colin"]);
  const { rowCount } = await db.query("update public.invoices set entered_count = 1 where number = $1 and entered_count > 1", [number]);
  if (!rowCount) throw new Problem("That invoice isn’t entered twice.");
}

async function makeDepositLiveRun(routeIds: string[]) {
  await seat(["colin"]);
  if (!routeIds.length) throw new Problem("Pick at least one bag.");
  await tx(async (c) => {
    const audits = await c.query<{ route_id: string; cash: string; checks: number; check_amount: string }>(
      "select route_id, cash, checks, check_amount from public.audits where route_id = any($1::text[])",
      [routeIds]
    );
    if (audits.rows.length !== routeIds.length) throw new Problem("One of those bags hasn’t been audited.");
    const already = await c.query("select 1 from public.deposit_routes where route_id = any($1::text[]) limit 1", [routeIds]);
    if (already.rowCount) throw new Problem("One of those bags is already in a deposit.");
    const cash = Math.round(audits.rows.reduce((n, a) => n + Number(a.cash), 0) * 100) / 100;
    const checkCount = audits.rows.reduce((n, a) => n + a.checks, 0);
    const checkAmount = Math.round(audits.rows.reduce((n, a) => n + Number(a.check_amount), 0) * 100) / 100;
    const dep = await c.query<{ id: string }>(
      `insert into public.deposits (date, cash, check_count, check_amount) values ((now() at time zone '${TZ}')::date, $1, $2, $3) returning id`,
      [cash, checkCount, checkAmount]
    );
    for (const id of routeIds) await c.query("insert into public.deposit_routes (deposit_id, route_id) values ($1, $2)", [dep.rows[0].id, id]);
  });
}

export async function auditRouteLive(routeId: string, audit: { cash: number; checks: number; checkAmount: number; note: string }): Promise<Result> {
  return attempt(() => auditRouteLiveRun(routeId, audit));
}

export async function recordPaymentLive(input: { customerId: string; amount: number; method: "cash" | "check"; checkNo?: string }): Promise<Result> {
  return attempt(() => recordPaymentLiveRun(input));
}

export async function fixDuplicateLive(number: number): Promise<Result> {
  return attempt(() => fixDuplicateLiveRun(number));
}

export async function makeDepositLive(routeIds: string[]): Promise<Result> {
  return attempt(() => makeDepositLiveRun(routeIds));
}

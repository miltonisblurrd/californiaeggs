"use server";

import { cookies } from "next/headers";
import type { PoolClient } from "pg";
import { db } from "@/lib/db";
import { readSession, SESSION_COOKIE, type Seat } from "@/lib/session";
import type { Bill, Count, Incoming, Lot, Move, Product, VendorCheck } from "@/lib/types";

const TZ = "America/Los_Angeles";
const local = (col: string) => `to_char(${col} at time zone '${TZ}', 'YYYY-MM-DD"T"HH24:MI:SS')`;

const NAME: Record<Seat, string> = { warehouse: "Alejandro", laura: "Laura", colin: "Colin" };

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

async function loadLiveRun(): Promise<Live> {
  await seat(["warehouse", "laura", "colin"]);
  const [today, products, vendors, lots, moves, incoming, bills, checks, counts] = await Promise.all([
    db.query<{ d: string }>(`select to_char(now() at time zone '${TZ}', 'YYYY-MM-DD') d`),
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
  m: { kind: Move["kind"]; productId: string; vendorId: string | null; boxes: number; cost: number | null; who: string; note: string | null; lotId?: string | null }
) {
  const { rows } = await c.query<{ id: string }>(
    "insert into public.moves (kind, product_id, vendor_id, boxes, cost, who, note, lot_id) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id",
    [m.kind, m.productId, m.vendorId, m.boxes, m.cost, m.who, m.note, m.lotId ?? null]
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

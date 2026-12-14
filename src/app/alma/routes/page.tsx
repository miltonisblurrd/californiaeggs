"use client";

import Link from "next/link";
import { LiveWait } from "@/components/live-wait";
import { Bar, Card, Label, Page, Tag, btn } from "@/components/ui";
import { dayRoutes, nextServiceDay, routeInvoices, routeOrders, routeTally, statusLabel } from "@/lib/derive";
import { day } from "@/lib/format";
import { useLive } from "@/lib/live";
import { actions } from "@/lib/store";
import type { DemoState, Route } from "@/lib/types";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function AlmaRoutes() {
  const { s, error } = useLive();
  if (!s) return <LiveWait title="Routes" error={error} />;
  const dates = [...new Set(s.routes.map((r) => r.date))].sort();
  const selected = s.almaDate && dates.includes(s.almaDate) ? s.almaDate : dates.find((d) => d > s.today) ?? nextServiceDay(s.today);
  const [y, mo, d] = selected.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  const next = dayRoutes(s, selected);
  const today = dayRoutes(s, s.today);
  const sent = next.filter((r) => r.status !== "calling").length;

  return (
    <Page
      title={`${weekday}’s trucks`}
      sub={
        <>
          Which trucks am I done with, and which still need calls?
          <span className="mt-1 block text-ink">
            <b>{next.length} {next.length === 1 ? "route" : "routes"}</b>
            {" · "}
            {sent} of {next.length} sent
          </span>
        </>
      }
    >
      {next.map((r) => (
        <RouteCard key={r.id} s={s} route={r} />
      ))}
      {selected === s.today || !today.length ? null : (
        <section className="flex flex-col gap-2">
          <Label>On the road today, {day(s.today)}</Label>
          {today.map((r) => (
            <RouteCard key={r.id} s={s} route={r} compact />
          ))}
        </section>
      )}
    </Page>
  );
}

function RouteCard({ s, route: r, compact }: { s: DemoState; route: Route; compact?: boolean }) {
  const tally = routeTally(s, r.id);
  const invoices = routeInvoices(s, r.id);
  const orders = routeOrders(s, r.id);
  const done = invoices.filter((i) => i.status !== "open").length;
  const called = orders.filter((o) => o.called).length;

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-lg font-bold">
            {r.driver}
          </p>
          <p className="text-sm text-muted">
            {invoices.length ? `${invoices.length} invoices` : `${called} of ${orders.length} customers done`} · {tally.reduce((n, t) => n + t.boxes, 0)} boxes
          </p>
        </div>
        <Tag tone={r.status === "calling" ? "warn" : r.status === "out" ? "yolk" : "neutral"}>{statusLabel(r.status)}</Tag>
      </div>
      {r.status === "out" ? (
        <div className="mt-3">
          <p className="mb-1.5 text-xs text-muted">
            {done} of {invoices.length} stops done
          </p>
          <Bar value={done} max={invoices.length} label={`${r.driver} stops done`} tone="good" />
        </div>
      ) : null}
      {!compact ? <p className="mt-3 text-sm text-muted">{tally.map((t) => `${t.name} ${t.boxes}`).join(" · ") || "No orders yet"}</p> : null}
      {r.status === "calling" ? (
        <Link href="/alma" onClick={() => actions.pickAlmaRoute(r.id)} className={`${btn.secondary} mt-3 w-full`}>
          Open call sheet
        </Link>
      ) : null}
    </Card>
  );
}

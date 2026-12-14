"use client";

import { useState } from "react";
import { confirm } from "@ui-sdk/react/alert-dialog";
import { toast } from "@ui-sdk/react/toast";
import { LiveWait } from "@/components/live-wait";
import { Card, Label, Notice, Page, Tag, btn, cx } from "@/components/ui";
import { loadRouteLive } from "@/app/live-actions";
import { LIVE_DRIVERS } from "@/lib/data";
import { dayRoutes, nextServiceDay, onHand, routeInvoices, routeTally, statusLabel } from "@/lib/derive";
import { day, time } from "@/lib/format";
import { save, useLive } from "@/lib/live";

export default function Load() {
  const { s, error } = useLive();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  if (!s) return <LiveWait title="Load" error={error} />;
  const behind = s.routes.filter((r) => LIVE_DRIVERS.includes(r.driver) && r.date < s.today && r.status === "ready");
  const ahead: typeof behind = [];
  let cursor = s.today;
  for (let i = 0; i < 6; i++) {
    ahead.push(...dayRoutes(s, cursor).filter((r) => cursor === s.today || r.status !== "calling"));
    cursor = nextServiceDay(cursor);
  }
  const routes = [...behind, ...ahead];

  async function load(routeId: string) {
    if (!s) return;
    const r = routes.find((x) => x.id === routeId)!;
    const tally = routeTally(s, routeId);
    const total = tally.reduce((n, t) => n + t.boxes, 0);
    const yes = await confirm({
      title: `${r.driver}'s truck loaded?`,
      description: `${total} boxes come out of the cooler for ${r.driver}. Oldest boxes go first.`,
      confirmLabel: "Truck is loaded",
    });
    if (!yes) return;
    setBusy(routeId);
    const ok = await save(() => loadRouteLive(routeId));
    setBusy(null);
    if (!ok) return;
    toast(`${r.driver}'s truck loaded`, { description: `${total} boxes out of the cooler.` });
  }

  return (
    <Page title="Load" sub="Alma’s tally for each truck. Check each line as it goes on.">
      {!routes.length ? <Notice tone="neutral">No trucks go out today.</Notice> : null}
      {routes.map((r) => {
        const tally = routeTally(s, r.id);
        const invoices = routeInvoices(s, r.id).length;
        const total = tally.reduce((n, t) => n + t.boxes, 0);
        const canLoad = r.status === "ready";
        const done = tally.filter((t) => checked[`${r.id}:${t.productId}`]).length;
        return (
          <Card key={r.id} className={cx(!canLoad && "opacity-90")}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-lg font-bold">
                  {r.driver}
                </p>
                <p className="text-sm text-muted">
                  {r.date !== s.today ? `${day(r.date)} · ` : ""}
                  {invoices ? `${invoices} invoices · ` : ""}
                  {total} boxes
                  {r.loadedAt ? ` · loaded ${time(r.loadedAt)}` : ""}
                </p>
              </div>
              <Tag tone={canLoad ? "yolk" : r.status === "calling" ? "warn" : "good"}>{statusLabel(r.status)}</Tag>
            </div>

            {r.status === "calling" ? (
              <Notice tone="warn">
                Alma is still calling this route. The tally shows up here when she sends the invoices.
              </Notice>
            ) : null}

            {canLoad ? (
              <>
                <div className="mt-3 flex flex-col">
                  {tally.map((t) => {
                    const key = `${r.id}:${t.productId}`;
                    const have = onHand(s, t.productId);
                    const short = have < t.boxes;
                    return (
                      <button
                        key={key}
                        onClick={() => setChecked((c) => ({ ...c, [key]: !c[key] }))}
                        className="flex items-center gap-3 border-b border-line/70 py-3 text-left last:border-0"
                        aria-pressed={!!checked[key]}
                      >
                        <span
                          className={cx(
                            "grid h-7 w-7 shrink-0 place-items-center rounded-lg border-2 text-sm font-bold",
                            checked[key] ? "border-ink bg-ink text-paper" : "border-line"
                          )}
                        >
                          {checked[key] ? "✓" : ""}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={cx("block text-[15px] font-semibold", checked[key] && "text-muted line-through")}>{t.name}</span>
                          <span className={cx("block text-xs", short ? "font-semibold text-bad" : "text-muted")}>
                            {short ? `Only ${have} in the cooler` : `${have} in the cooler`}
                          </span>
                        </span>
                        <span className="text-2xl font-bold tabular-nums">{t.boxes}</span>
                      </button>
                    );
                  })}
                </div>
                <button className={cx(btn.primary, "mt-3 w-full")} disabled={busy === r.id} onClick={() => load(r.id)}>
                  {busy === r.id ? "Saving…" : done === tally.length ? "Truck is loaded" : `Confirm load (${done} of ${tally.length} checked)`}
                </button>
              </>
            ) : null}

            {!canLoad && r.status !== "calling" && tally.length ? (
              <div className="mt-3">
                <Label>Went out</Label>
                <p className="mt-1 text-sm text-muted">{tally.map((t) => `${t.name} ${t.boxes}`).join(" · ")}</p>
              </div>
            ) : null}
          </Card>
        );
      })}
    </Page>
  );
}

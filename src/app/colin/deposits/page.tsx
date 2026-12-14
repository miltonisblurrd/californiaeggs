"use client";

import { useState } from "react";
import { toast } from "@ui-sdk/react/toast";
import { Big, Card, Label, Notice, Page, Row, btn, cx } from "@/components/ui";
import { day, money } from "@/lib/format";
import { LiveWait } from "@/components/live-wait";
import { makeDepositLive } from "@/app/live-actions";
import { save, useLive } from "@/lib/live";

export default function Deposits() {
  const { s, error } = useLive();
  const [picked, setPicked] = useState<string[] | null>(null);
  if (!s) return <LiveWait title="Deposits" error={error} />;
  const deposited = new Set(s.deposits.flatMap((d) => d.bags.map((b) => b.routeId)));
  const ready = s.routes
    .filter((r) => (r.status === "audited" || r.status === "entered") && !deposited.has(r.id))
    .sort((a, b) => a.date.localeCompare(b.date));
  const chosen = picked ?? ready.map((r) => r.id);
  const audits = s.audits.filter((a) => chosen.includes(a.routeId));
  const cash = audits.reduce((n, a) => n + a.cash, 0);
  const checks = audits.reduce((n, a) => n + a.checkAmount, 0);
  const history = [...s.deposits].sort((a, b) => b.date.localeCompare(a.date));
  const last = history[0];
  const since = last ? Math.round((new Date(`${s.today}T12:00:00`).getTime() - new Date(`${last.date}T12:00:00`).getTime()) / 86400000) : 0;

  async function deposit() {
    if (!(await save(() => makeDepositLive(chosen)))) return;
    toast("Deposit recorded", { description: `${money(cash + checks)} · ${chosen.length} ${chosen.length === 1 ? "bag" : "bags"}.` });
    setPicked(null);
  }

  return (
    <Page title="Deposits" sub="Which bags went to the bank, and what was in them.">
      <Card>
        <Label>Ready to deposit</Label>
        {ready.length ? (
          <>
            <div className="mt-1">
              {ready.map((r) => {
                const a = s.audits.find((x) => x.routeId === r.id);
                const on = chosen.includes(r.id);
                return (
                  <button
                    key={r.id}
                    onClick={() => setPicked(on ? chosen.filter((x) => x !== r.id) : [...chosen, r.id])}
                    className="flex w-full items-center justify-between gap-3 border-b border-line/70 py-3 text-left last:border-0"
                  >
                    <span className="flex items-center gap-3">
                      <span className={cx("grid h-6 w-6 place-items-center rounded-lg border text-sm", on ? "border-ink bg-ink text-paper" : "border-line")}>{on ? "✓" : ""}</span>
                      <span>
                        <span className="block text-[15px] font-semibold">{r.driver} · {day(r.date)}</span>
                        <span className="block text-xs text-muted">
                          {money(a?.cash ?? 0)} cash · {a?.checks ?? 0} checks {money(a?.checkAmount ?? 0)}
                        </span>
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">{money((a?.cash ?? 0) + (a?.checkAmount ?? 0))}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 border-t border-line/70 pt-3">
              <Big value={money(cash)} label="Cash" />
              <Big value={money(checks)} label="Checks and money orders" />
            </div>
            <button className={`${btn.primary} mt-4 w-full`} disabled={!chosen.length} onClick={deposit}>
              Deposit {money(cash + checks)} today
            </button>
          </>
        ) : (
          <p className="mt-2 text-sm text-muted">No audited bags waiting. Bags show up here after you audit them.</p>
        )}
      </Card>

      {last && since >= 3 ? <Notice>Last deposit was {since} days ago ({day(last.date)}).</Notice> : null}

      <section className="flex flex-col gap-2">
        <Label>Past deposits</Label>
        {history.map((d, i) => {
          const prev = history[i + 1];
          return (
            <Card key={d.id}>
              <div className="flex items-center justify-between">
                <p className="text-lg font-bold">{day(d.date)}</p>
                <p className="text-lg font-bold tabular-nums">{money(d.cash + d.checkAmount)}</p>
              </div>
              <p className="text-xs text-muted">
                {prev ? `${Math.round((new Date(`${d.date}T12:00:00`).getTime() - new Date(`${prev.date}T12:00:00`).getTime()) / 86400000)} days after the last one` : `${d.bags.length} bags`}
              </p>
              <div className="mt-2">
                <Row left="Cash" right={money(d.cash)} />
                <Row left={`Checks and money orders · ${d.checkCount}`} right={money(d.checkAmount)} />
              </div>
              <p className="mt-2 text-xs text-muted">{d.bags.map((b) => `${b.driver} ${day(b.date)}`).join(" · ")}</p>
            </Card>
          );
        })}
      </section>
    </Page>
  );
}

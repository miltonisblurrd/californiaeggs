"use client";

import { useState } from "react";
import { toast } from "@ui-sdk/react/toast";
import { LiveWait } from "@/components/live-wait";
import { Big, Card, Label, Page, Sheet, Tag, TextField, btn, cx } from "@/components/ui";
import { markCashedLive, writeCheckLive } from "@/app/live-actions";
import { vendorPayables } from "@/lib/derive";
import { day, money } from "@/lib/format";
import { save, useLive } from "@/lib/live";

export default function Payables() {
  const { s, error } = useLive();
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);

  if (!s) return <LiveWait title="Payables" error={error} />;

  const rows = vendorPayables(s);
  const open = rows.reduce((n, r) => n + r.openAmount, 0);
  const pending = rows.reduce((n, r) => n + r.pendingAmount, 0);
  const writing = rows.find((r) => r.vendor.id === vendorId);
  const total = writing ? writing.open.filter((b) => picked.includes(b.id)).reduce((n, b) => n + b.amount, 0) : 0;

  function start(id: string) {
    const r = rows.find((x) => x.vendor.id === id)!;
    setVendorId(id);
    setPicked(r.open.map((b) => b.id));
    setNumber(String(Math.max(3300, ...s!.checks.map((c) => Number(c.number) || 0)) + 1));
  }

  async function write() {
    if (!writing || !picked.length || !number) return;
    setBusy(true);
    const ok = await save(() => writeCheckLive({ vendorId: writing.vendor.id, number, billIds: picked }));
    setBusy(false);
    if (!ok) return;
    toast(`Check ${number} written`, { description: `${money(total)} to ${writing.vendor.name}. Pending until they cash it.` });
    setVendorId(null);
  }

  return (
    <Page title="Payables" sub="What we owe each vendor, and which checks haven’t cleared.">
      <Card>
        <div className="grid grid-cols-2 gap-3">
          <Big value={money(open)} label="Bills not paid yet" tone={open ? "warn" : undefined} />
          <Big value={money(pending)} label="Checks not cashed" />
        </div>
        <p className="mt-3 border-t border-line/70 pt-3 text-sm text-muted">
          <strong className="text-ink">{money(open + pending)}</strong> still leaves the bank once every check clears.
        </p>
      </Card>

      {rows.map((r) => (
        <Card key={r.vendor.id} className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-lg font-bold">{r.vendor.name}</p>
              <p className="text-xs text-muted">
                {money(r.openAmount)} open · {money(r.pendingAmount)} pending
              </p>
            </div>
            {r.open.length ? (
              <button className={btn.secondary} onClick={() => start(r.vendor.id)}>
                Write check
              </button>
            ) : null}
          </div>

          {r.open.length ? (
            <div>
              <Label>Open bills</Label>
              {r.open.map((b) => (
                <div key={b.id} className="flex items-center justify-between border-b border-line/70 py-2 text-[15px] last:border-0">
                  <span>{day(b.date)}</span>
                  <span className="font-semibold tabular-nums">{money(b.amount)}</span>
                </div>
              ))}
            </div>
          ) : null}

          {r.pending.length ? (
            <div>
              <Label>Checks waiting to clear</Label>
              {r.pending.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 border-b border-line/70 py-2 last:border-0">
                  <div>
                    <p className="text-[15px] font-semibold">
                      #{c.number} · {money(c.amount)}
                    </p>
                    <p className="text-xs text-muted">Written {day(c.written)}</p>
                  </div>
                  <button
                    className={btn.ghost}
                    onClick={async () => {
                      if (!(await save(() => markCashedLive(c.id, true)))) return;
                      toast(`Check ${c.number} cashed`, { description: `${r.vendor.name} cashed ${money(c.amount)}.` });
                    }}
                  >
                    Mark cashed
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {r.cashed.length ? (
            <div className="flex flex-wrap gap-2">
              {r.cashed.map((c) => (
                <Tag key={c.id} tone="good">
                  #{c.number} cashed {day(c.cashedAt!)}
                </Tag>
              ))}
            </div>
          ) : null}

          {!r.open.length && !r.pending.length && !r.cashed.length ? <p className="text-sm text-muted">Nothing owed.</p> : null}
        </Card>
      ))}

      <Sheet open={!!writing} onOpenChange={(o) => !o && setVendorId(null)} title={writing ? `Check to ${writing.vendor.name}` : ""} description="Pick the bills this check pays.">
        {writing ? (
          <div className="flex flex-col gap-4">
            <div>
              {writing.open.map((b) => {
                const on = picked.includes(b.id);
                return (
                  <button
                    key={b.id}
                    onClick={() => setPicked((p) => (on ? p.filter((x) => x !== b.id) : [...p, b.id]))}
                    className="flex w-full items-center justify-between gap-3 border-b border-line/70 py-3 text-left last:border-0"
                  >
                    <span className="flex items-center gap-3">
                      <span className={cx("grid h-6 w-6 place-items-center rounded-lg border text-sm", on ? "border-ink bg-ink text-paper" : "border-line")}>{on ? "✓" : ""}</span>
                      <span className="text-[15px]">Bill {day(b.date)}</span>
                    </span>
                    <span className="font-semibold tabular-nums">{money(b.amount)}</span>
                  </button>
                );
              })}
            </div>
            <TextField label="Check number" value={number} onChange={setNumber} inputMode="numeric" />
            <button className={btn.primary} disabled={!picked.length || !number || busy} onClick={write}>
              Write check for {money(total)}
            </button>
          </div>
        ) : null}
      </Sheet>
    </Page>
  );
}

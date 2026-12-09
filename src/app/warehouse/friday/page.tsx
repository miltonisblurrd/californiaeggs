"use client";

import { useState } from "react";
import { confirm } from "@ui-sdk/react/alert-dialog";
import { toast } from "@ui-sdk/react/toast";
import { LiveWait } from "@/components/live-wait";
import { BoxStepper, Card, Notice, Page, btn } from "@/components/ui";
import { submitFridayLive } from "@/app/live-actions";
import { sellingProducts } from "@/lib/derive";
import { when } from "@/lib/format";
import { save, useLive } from "@/lib/live";

export default function FridayCount() {
  const { s, error } = useLive();
  const [typed, setTyped] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState(false);

  if (!s) return <LiveWait title="Friday count" error={error} />;

  const pending = s.counts.find((c) => c.status === "submitted");
  const lastApproved = s.counts.find((c) => c.status === "approved");
  const products = sellingProducts(s);
  const filled = products.filter((p) => typed[p.id] !== undefined && typed[p.id] !== null).length;

  async function submit() {
    if (!s) return;
    const yes = await confirm({
      title: pending ? "Send this recount to Colin?" : "Send the count to Colin?",
      description: `${filled} of ${products.length} lines counted. Lines left blank count as zero.${pending ? " It replaces the count he hasn’t approved yet." : ""}`,
      confirmLabel: "Send to Colin",
    });
    if (!yes) return;
    const out: Record<string, number> = {};
    products.forEach((p) => (out[p.id] = typed[p.id] ?? 0));
    setBusy(true);
    const ok = await save(() => submitFridayLive(out));
    setBusy(false);
    if (!ok) return;
    setTyped({});
    toast("Count sent", { description: "The cooler changes once Colin approves it." });
  }

  return (
    <Page title="Friday count" sub="Count what you see. The app hides what it expects until you send it.">
      {pending ? (
        <Notice tone="good">
          Count sent {when(pending.at, s.today)}. Waiting on Colin to approve. You can send a new one if you recount.
        </Notice>
      ) : lastApproved ? (
        <Notice tone="neutral">
          Last count approved by Colin {lastApproved.approvedAt ? when(lastApproved.approvedAt, s.today) : ""}.
        </Notice>
      ) : (
        <Notice tone="neutral">This is the first count. Once Colin approves it, these numbers become the cooler.</Notice>
      )}

      <Card className="p-0">
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
          <span>Cooler inventory</span>
          <span>Boxes</span>
        </div>
        {products.map((p) => (
          <div key={p.id} className="flex items-center justify-between gap-3 border-b border-line/70 px-4 py-2.5 last:border-0">
            <p className="text-[15px] font-semibold">{p.name}</p>
            <BoxStepper value={typed[p.id] ?? null} onChange={(n) => setTyped((t) => ({ ...t, [p.id]: n }))} label={`${p.name} boxes`} size="sm" />
          </div>
        ))}
      </Card>

      <button className={btn.primary} disabled={filled === 0 || busy} onClick={submit}>
        {busy ? "Sending…" : `Send count to Colin (${filled} of ${products.length})`}
      </button>
    </Page>
  );
}

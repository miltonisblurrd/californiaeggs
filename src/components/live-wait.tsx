"use client";

import { refreshLive } from "@/lib/live";
import { Notice, Page, btn } from "./ui";

export function LiveWait({ title, error }: { title: string; error: string | null }) {
  return (
    <Page title={title}>
      {error ? (
        <>
          <Notice tone="bad">{error}</Notice>
          <button className={btn.secondary} onClick={() => refreshLive()}>
            Try again
          </button>
        </>
      ) : (
        <p className="text-sm text-muted">Opening the cooler…</p>
      )}
    </Page>
  );
}

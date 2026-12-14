"use client";

import { useEffect, useSyncExternalStore } from "react";
import { toast } from "@ui-sdk/react/toast";
import { loadLive, type Live, type Result } from "@/app/live-actions";
import { useDemo } from "./store";
import type { DemoState } from "./types";

let live: Live | null = null;
let error: string | null = null;
let inflight: Promise<void> | null = null;
let queued: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export function refreshLive(): Promise<void> {
  if (inflight) {
    queued ??= inflight.then(() => {
      queued = null;
      return refreshLive();
    });
    return queued;
  }
  inflight = loadLive()
    .then((next) => {
      if ("error" in next) error = next.error;
      else {
        live = next;
        error = null;
      }
    })
    .catch(() => {
      error = "Couldn’t reach the cooler. Check the signal and try again.";
    })
    .finally(() => {
      inflight = null;
      emit();
    });
  return inflight;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useLive(): { s: DemoState | null; error: string | null } {
  const demo = useDemo();
  const snap = useSyncExternalStore(subscribe, () => live, () => null);
  const err = useSyncExternalStore(subscribe, () => error, () => null);

  useEffect(() => {
    refreshLive();
    const onFocus = () => document.visibilityState === "visible" && refreshLive();
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, []);

  return { s: snap ? { ...demo, ...snap } : null, error: err };
}

export async function save(run: () => Promise<Result>) {
  let out: Result;
  try {
    out = await run();
  } catch {
    out = { error: "Couldn’t save. Check the signal and try again." };
  }
  await refreshLive();
  if (out.error) {
    toast("Not saved", { description: out.error });
    return false;
  }
  return true;
}

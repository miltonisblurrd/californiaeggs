"use client";

import { useActionState, useState } from "react";
import { Page, Segments, btn, Notice } from "@/components/ui";
import type { Seat } from "@/lib/session";
import { signIn } from "./actions";

export function SignInForm({ initial, next }: { initial: Seat; next: string }) {
  const [seat, setSeat] = useState<Seat>(initial);
  const [state, action, pending] = useActionState(signIn, undefined);

  return (
    <Page title="Sign in" sub="Pick your name and type your password.">
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="seat" value={seat} />
        <input type="hidden" name="next" value={next} />
        <Segments
          label="Who is signing in"
          value={seat}
          onChange={setSeat}
          options={[
            { value: "warehouse", label: "Alejandro" },
            { value: "laura", label: "Laura" },
            { value: "colin", label: "Colin" },
            { value: "alma", label: "Alma" },
            { value: "driver", label: "Driver" },
          ]}
        />
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">Password</span>
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            autoFocus
            className="h-12 rounded-2xl border border-line bg-card px-4 text-[16px] outline-none focus:border-shell"
          />
        </label>
        {state?.error ? <Notice tone="bad">{state.error}</Notice> : null}
        <button type="submit" disabled={pending} className={`${btn.primary} w-full`}>
          {pending ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </Page>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { OverlayHost } from "@ui-sdk/react/overlays";
import { confirm } from "@ui-sdk/react/alert-dialog";
import { toast } from "@ui-sdk/react/toast";
import { actions, useDemo, useLoaded } from "@/lib/store";
import { day } from "@/lib/format";
import { dayRoutes, driverNames, nextServiceDay, pickedDriverRoute } from "@/lib/derive";
import { useLive } from "@/lib/live";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ui-sdk/react/select";
import { signOut } from "@/app/sign-in/actions";
import { btn, cx } from "./ui";

export type SeatKey = "colin" | "laura" | "alma" | "warehouse" | "driver" | "inputter";

export const SEATS: { key: SeatKey; name: string; role: string; home: string; tabs: { href: string; label: string }[] }[] = [
  {
    key: "colin",
    name: "Colin",
    role: "Owner",
    home: "/colin",
    tabs: [
      { href: "/colin", label: "Home" },
      { href: "/colin/cooler", label: "Cooler" },
      { href: "/colin/audit", label: "Audit" },
      { href: "/colin/invoices", label: "Invoices" },
      { href: "/colin/owed", label: "Owed" },
      { href: "/colin/friday", label: "Count" },
    ],
  },
  {
    key: "laura",
    name: "Laura",
    role: "Vendor prices and payables",
    home: "/laura",
    tabs: [
      { href: "/laura", label: "Prices" },
      { href: "/laura/incoming", label: "Incoming" },
      { href: "/laura/payables", label: "Payables" },
    ],
  },
  {
    key: "alma",
    name: "Alma",
    role: "Sales and invoices",
    home: "/alma",
    tabs: [
      { href: "/alma", label: "Call sheet" },
      { href: "/alma/routes", label: "Routes" },
      { href: "/alma/customers", label: "Customers" },
    ],
  },
  {
    key: "warehouse",
    name: "Alejandro",
    role: "Warehouse",
    home: "/warehouse",
    tabs: [
      { href: "/warehouse", label: "Count" },
      { href: "/warehouse/load", label: "Load" },
      { href: "/warehouse/receive", label: "Receive" },
      { href: "/warehouse/check-in", label: "Check in" },
      { href: "/warehouse/friday", label: "Friday" },
    ],
  },
  {
    key: "driver",
    name: "Driver",
    role: "On the route",
    home: "/driver",
    tabs: [
      { href: "/driver", label: "My route" },
      { href: "/driver/bag", label: "Route bag" },
    ],
  },
  {
    key: "inputter",
    name: "Kelly",
    role: "QuickBooks entry",
    home: "/inputter",
    tabs: [{ href: "/inputter", label: "Enter in QuickBooks" }],
  },
];

function seatFor(path: string) {
  return SEATS.find((s) => path === s.home || path.startsWith(`${s.home}/`));
}

function activeTab(path: string, tabs: { href: string }[]) {
  return [...tabs].sort((a, b) => b.href.length - a.href.length).find((t) => path === t.href || path.startsWith(`${t.href}/`))?.href;
}

function ColinRange() {
  const s = useDemo();
  const dates = [...new Set(s.routes.map((r) => r.date))].sort();
  const value = s.colinRange && (s.colinRange === "30" || s.colinRange === "90" || s.colinRange === "ytd" || s.colinRange === "mom" || s.colinRange === "yoy" || dates.includes(s.colinRange)) ? s.colinRange : s.today;
  const presets = [
    { value: "30", label: "Last 30 days" },
    { value: "90", label: "Last 90 days" },
    { value: "ytd", label: "Year to date" },
    { value: "mom", label: "Month over month" },
    { value: "yoy", label: "Year over year" },
  ];
  return (
    <Select
      items={[{ value: s.today, label: day(s.today) }, ...presets, ...dates.filter((d) => d !== s.today).map((d) => ({ value: d, label: day(d) }))]}
      value={value}
      onValueChange={(v) => v && actions.pickColinRange(v)}
    >
      <SelectTrigger className="press surface inline-flex h-10 max-w-[11rem] items-center gap-2 rounded-2xl bg-card px-3 text-sm font-semibold">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="overlay-surface max-h-72 min-w-48 overflow-auto rounded-[18px] bg-card p-1.5">
        {dates.map((d) => (
          <SelectItem key={d} value={d} className="flex min-h-11 items-center rounded-xl px-3 text-[15px] data-highlighted:bg-line/60 data-selected:font-semibold">
            {day(d)}
          </SelectItem>
        ))}
        {presets.map((p) => (
          <SelectItem key={p.value} value={p.value} className="flex min-h-11 items-center rounded-xl px-3 text-[15px] data-highlighted:bg-line/60 data-selected:font-semibold">
            {p.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const pickerTrigger = "press surface inline-flex h-10 items-center gap-2 rounded-2xl bg-card px-3 text-sm font-semibold";
const pickerItem = "flex min-h-11 items-center rounded-xl px-3 text-[15px] data-highlighted:bg-line/60 data-selected:font-semibold";

function DriverPick() {
  const { s } = useLive();
  if (!s) return null;
  const names = driverNames(s);
  const { name, mine, route } = pickedDriverRoute(s);
  const dates = [...new Set(mine.map((r) => r.date))].sort();
  const value = s.driverDate === "week" ? "week" : route?.date;
  return (
    <div className="flex items-center gap-2">
      <Select items={names.map((n) => ({ value: n, label: n }))} value={name ?? null} onValueChange={(v) => v && actions.pickDriverName(v)}>
        <SelectTrigger className={pickerTrigger}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="overlay-surface max-h-72 min-w-36 overflow-auto rounded-[18px] bg-card p-1.5">
          {names.map((n) => (
            <SelectItem key={n} value={n} className={pickerItem}>
              {n}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select items={[{ value: "week", label: "This week" }, ...dates.map((d) => ({ value: d, label: day(d) }))]} value={value ?? null} onValueChange={(v) => v && actions.pickDriverDate(v)}>
        <SelectTrigger className={pickerTrigger}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="overlay-surface max-h-72 min-w-44 overflow-auto rounded-[18px] bg-card p-1.5">
          <SelectItem value="week" className={pickerItem}>
            This week
          </SelectItem>
          {dates.map((d) => (
            <SelectItem key={d} value={d} className={pickerItem}>
              {day(d)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function AlmaDate() {
  const { s } = useLive();
  if (!s) return null;
  const dates = [...new Set(s.routes.map((r) => r.date))].sort();
  const value = s.almaDate && dates.includes(s.almaDate) ? s.almaDate : dates.find((d) => d > s.today) ?? dates[dates.length - 1];
  return (
    <Select items={dates.map((d) => ({ value: d, label: day(d) }))} value={value ?? null} onValueChange={(v) => v && actions.pickAlmaDate(v)}>
      <SelectTrigger className={pickerTrigger}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="overlay-surface max-h-72 min-w-44 overflow-auto rounded-[18px] bg-card p-1.5">
        {dates.map((d) => (
          <SelectItem key={d} value={d} className={pickerItem}>
            {day(d)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function shakeEgg(egg: Element) {
  egg.animate(
    [
      { transform: "rotate(0deg)" },
      { transform: "rotate(-16deg)", offset: 0.2 },
      { transform: "rotate(14deg)", offset: 0.4 },
      { transform: "rotate(-10deg)", offset: 0.6 },
      { transform: "rotate(6deg)", offset: 0.8 },
      { transform: "rotate(0deg)" },
    ],
    { duration: 450, easing: "ease-in-out" },
  );
}

function BootScreen() {
  const egg = useRef<HTMLSpanElement>(null);
  const [on, setOn] = useState(true);

  useEffect(() => {
    const shake = window.setTimeout(() => {
      if (egg.current) shakeEgg(egg.current);
    }, 700);
    const done = window.setTimeout(() => setOn(false), 1200);
    return () => {
      window.clearTimeout(shake);
      window.clearTimeout(done);
    };
  }, []);

  if (!on) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-paper">
      <span className="grid h-16 w-16 place-items-center rounded-2xl bg-ink text-4xl">
        <span ref={egg} className="inline-block" style={{ transformOrigin: "center bottom" }}>
          🥚
        </span>
      </span>
    </div>
  );
}

function realToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const seat = seatFor(path);
  const s = useDemo();
  const loaded = useLoaded();
  const current = activeTab(path, seat?.tabs ?? []);

  async function closeDay() {
    const tomorrow = nextServiceDay(s.today);
    const unprinted = dayRoutes(s, tomorrow).filter((r) => r.status === "calling");
    const stillOut = dayRoutes(s, s.today).filter((r) => ["ready", "loaded", "out"].includes(r.status));
    const notes = [
      unprinted.length && `Alma hasn’t printed ${unprinted.map((r) => `route ${r.number}`).join(", ")}. They print now with what’s on the sheet.`,
      stillOut.length && `${stillOut.map((r) => `Route ${r.number}`).join(", ")} ${stillOut.length === 1 ? "hasn’t" : "haven’t"} turned in a bag. ${stillOut.length === 1 ? "It stays" : "They stay"} open.`,
    ].filter(Boolean);
    const yes = await confirm({
      title: `Close ${day(s.today)}?`,
      description: `${notes.join(" ")} Tomorrow is ${day(tomorrow)}, and Alma starts calling ${day(nextServiceDay(tomorrow))}.`.trim(),
      confirmLabel: "Close the day",
    });
    if (!yes) return;
    actions.closeDay();
    toast(`Good morning, ${day(tomorrow)}`, { description: "New trucks are on the load screen." });
  }

  async function reset() {
    const yes = await confirm({
      title: "Start the demo day over?",
      description: "Every count, load, stop, and audit you entered goes back to the sample morning.",
      confirmLabel: "Start over",
    });
    if (yes) {
      actions.reset();
      toast("Demo day reset", { description: "Back to Tuesday morning." });
    }
  }

  const sales = path.startsWith("/alma") || path.startsWith("/driver");
  const live = path.startsWith("/warehouse") || path.startsWith("/laura") || path === "/colin/friday" || path === "/colin/cooler" || path === "/colin/customers";

  return (
    <>
      <BootScreen />
      <header className="print:hidden sticky top-0 z-20 border-b border-line/80 bg-paper/90 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-4">
          <Link href="/" className="flex items-center gap-3 no-underline">
            <span
              onPointerDown={(e) => {
                const egg = e.currentTarget.firstElementChild;
                if (egg) shakeEgg(egg);
              }}
              className="grid h-8 w-8 place-items-center rounded-xl bg-ink text-lg"
            >
              <span className="inline-block" style={{ transformOrigin: "center bottom" }}>🥚</span>
            </span>
            {live ? <span className="text-sm font-medium text-ink">{day(realToday())}</span> : path.startsWith("/alma") || path.startsWith("/driver") || path.startsWith("/colin") || path === "/sign-in" ? null : <span className="text-sm font-medium text-ink">{day(s.today)}</span>}
          </Link>
          {sales ? (
            <div className="flex items-center gap-1">
              {path.startsWith("/alma") ? <AlmaDate /> : <DriverPick />}
              <form action={signOut}>
                <button type="submit" className={btn.ghost}>Sign out</button>
              </form>
            </div>
          ) : live ? (
            <form action={signOut}>
              <button type="submit" className={btn.ghost}>Sign out</button>
            </form>
          ) : path.startsWith("/colin") ? <ColinRange /> : path === "/" || path === "/sign-in" || path.startsWith("/inputter") ? null : (
          <Menu>
            <MenuTrigger className="press surface inline-flex h-10 items-center gap-2 rounded-2xl bg-card px-3 text-sm font-semibold">
              {seat ? seat.name : "Choose seat"}
              <span aria-hidden className="text-muted">▾</span>
            </MenuTrigger>
            <MenuContent className="overlay-surface min-w-56 overflow-auto rounded-[18px] bg-card p-1.5">
              {SEATS.map((st) => (
                <MenuItem
                  key={st.key}
                  render={<Link href={st.home} />}
                  className="flex min-h-11 flex-col justify-center rounded-xl px-3 py-1.5 data-highlighted:bg-line/60"
                >
                  <span className="text-[15px] font-semibold">{st.name}</span>
                  <span className="text-xs text-muted">{st.role}</span>
                </MenuItem>
              ))}
              <MenuSeparator className="my-1 h-px bg-line" />
              <MenuItem onClick={closeDay} className="flex min-h-11 flex-col justify-center rounded-xl px-3 py-1.5 data-highlighted:bg-line/60">
                <span className="text-[15px] font-semibold">Close the day</span>
                <span className="text-xs text-muted">Move to {day(nextServiceDay(s.today))}</span>
              </MenuItem>
              <MenuItem onClick={reset} className="flex min-h-11 items-center rounded-xl px-3 text-[15px] font-medium text-bad data-highlighted:bg-bad/10">
                Reset demo day
              </MenuItem>
            </MenuContent>
          </Menu>
          )}
        </div>
      </header>

      <main className="min-h-[calc(100dvh-3.5rem)]">{loaded ? children : null}</main>

      {seat && seat.tabs.length > 1 ? (
        <nav
          aria-label={`${seat.name} screens`}
          className="print:hidden fixed inset-x-0 bottom-0 z-20 border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
        >
          <div className="mx-auto grid max-w-3xl" style={{ gridTemplateColumns: `repeat(${seat.tabs.length}, minmax(0, 1fr))` }}>
            {seat.tabs.map((t) => (
              <Link
                key={t.href}
                href={t.href}
                aria-current={current === t.href ? "page" : undefined}
                className={cx(
                  "flex h-16 flex-col items-center justify-center gap-1 text-[12px] font-semibold",
                  current === t.href ? "text-ink" : "text-muted"
                )}
              >
                <span className={cx("h-1.5 w-1.5 rounded-full", current === t.href ? "bg-shell" : "bg-transparent")} />
                {t.label}
              </Link>
            ))}
          </div>
        </nav>
      ) : null}

      <OverlayHost toast={{ side: "top", align: "center" }} />
    </>
  );
}

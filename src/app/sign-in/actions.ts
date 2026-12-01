"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { checkPassword, SEAT_HOME, SESSION_COOKIE, SESSION_MAX_AGE, sessionValue, type Seat } from "@/lib/session";

export async function signIn(_prev: { error?: string } | undefined, form: FormData) {
  const seat = form.get("seat");
  const password = String(form.get("password") ?? "");
  if (seat !== "warehouse" && seat !== "laura") return { error: "Pick who you are." };
  if (!password) return { error: "Type your password." };

  const { rows } = await db.query<{ password_hash: string }>("select password_hash from public.seat_logins where seat = $1", [seat]);
  if (!rows[0] || !checkPassword(password, rows[0].password_hash)) return { error: "That password didn’t match." };

  (await cookies()).set(SESSION_COOKIE, sessionValue(seat as Seat), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  redirect(SEAT_HOME[seat as Seat]);
}

export async function signOut() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/sign-in");
}

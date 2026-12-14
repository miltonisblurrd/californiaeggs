import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";

export type Seat = "warehouse" | "laura" | "colin" | "alma" | "driver";

export const SEATS: Seat[] = ["warehouse", "laura", "colin", "alma", "driver"];

export function isSeat(value: unknown): value is Seat {
  return SEATS.includes(value as Seat);
}

export const SESSION_COOKIE = "cal_seat";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

export const SEAT_HOME: Record<Seat, string> = { warehouse: "/warehouse", laura: "/laura", colin: "/colin/friday", alma: "/alma", driver: "/driver" };

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return s;
}

function sign(value: string) {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

export function sessionValue(seat: Seat) {
  const body = `${seat}.${Date.now() + SESSION_MAX_AGE * 1000}`;
  return `${body}.${sign(body)}`;
}

export function readSession(value: string | undefined): Seat | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const [seat, expires, mac] = parts;
  const expected = Buffer.from(sign(`${seat}.${expires}`));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (Number(expires) < Date.now()) return null;
  return isSeat(seat) ? seat : null;
}

export function hashPassword(password: string, salt: string) {
  return `${salt}:${scryptSync(password, salt, 32).toString("base64url")}`;
}

export function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash);
  const given = Buffer.from(scryptSync(password, salt, 32).toString("base64url"));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

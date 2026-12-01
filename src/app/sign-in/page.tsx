import { isSeat } from "@/lib/session";
import { SignInForm } from "./sign-in-form";

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { seat, next } = await searchParams;
  return <SignInForm initial={isSeat(seat) ? seat : "warehouse"} next={typeof next === "string" ? next : ""} />;
}

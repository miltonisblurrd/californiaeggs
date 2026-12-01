import { SignInForm } from "./sign-in-form";

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { seat } = await searchParams;
  return <SignInForm initial={seat === "laura" ? "laura" : "warehouse"} />;
}

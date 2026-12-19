import { redirect } from "next/navigation";

// Email sign-up was removed: accounts live on your devices now.
export default function RegisterPage() {
  redirect("/welcome");
}

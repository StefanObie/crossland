import { redirect } from "next/navigation";

// The old League list is gone: bare /leagues lands the same place bare
// /associations does.
export default function LeaguesPage() {
  redirect("/associations");
}

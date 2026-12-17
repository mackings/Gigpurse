import { redirect } from "next/navigation";

// Proposals moved to Find Gigs. Notifications link here too.
export default function MyJobsRedirect() {
  redirect("/jobs?tab=proposals");
}

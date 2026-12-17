import { redirect } from "next/navigation";

// Proposals moved to Find Gigs. Old links still land there.
export default function ProposalsRedirect() {
  redirect("/jobs?tab=proposals");
}

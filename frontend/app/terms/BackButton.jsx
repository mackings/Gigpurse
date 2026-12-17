"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { hasInAppHistory } from "@/components/SiteChrome";
import styles from "./terms.module.css";

// Sign-up opens the terms in a new tab, where there's nothing to go back to:
// from there it goes to the homepage.
export default function BackButton() {
  const router = useRouter();
  return (
    <button type="button" className={styles.back} onClick={() => (hasInAppHistory() ? router.back() : router.push("/"))}>
      <ArrowLeft aria-hidden="true" />
      Back
    </button>
  );
}

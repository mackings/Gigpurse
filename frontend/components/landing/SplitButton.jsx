import Link from "next/link";
import { ArrowRight } from "lucide-react";
import styles from "./landing.module.css";

// One outlined button with two destinations. The slanted divider slides
// towards whichever half you point at, like the sides on /role-selection.
export default function SplitButton({ talentLabel }) {
  return (
    <div className={styles.split}>
      <Link href="/browse" className={styles.hireLink}>
        Hire Talent
        <ArrowRight aria-hidden="true" />
      </Link>
      <Link href="/role-selection" className={styles.talentLink}>
        {talentLabel}
      </Link>
    </div>
  );
}

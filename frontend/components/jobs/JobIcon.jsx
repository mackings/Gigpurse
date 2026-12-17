import styles from "@/app/jobs/jobs.module.css";

// The square icon that marks a gig by its instrument (see lib/instrument-icons).
export default function JobIcon({ icon: Icon }) {
  return (
    <span className={styles.icon} aria-hidden="true">
      <Icon />
    </span>
  );
}

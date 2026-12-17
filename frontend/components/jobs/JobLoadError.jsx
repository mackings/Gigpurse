import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import styles from "@/app/jobs/jobs.module.css";

// Something on the job board didn't load. Says so, rather than looking empty or
// loading forever, and lets them try again when trying again could help.
export default function JobLoadError({ title, children, onRetry, retrying }) {
  return (
    <div className={styles.failed} role="alert">
      <h2>{title}</h2>
      <p>{children}</p>
      {onRetry && (
        <Button variant="outline" className={styles.button} onClick={() => onRetry()} disabled={retrying}>
          {retrying && <Loader2 className="animate-spin" aria-hidden="true" />}
          Try again
        </Button>
      )}
    </div>
  );
}

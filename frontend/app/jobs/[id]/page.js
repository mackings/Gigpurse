"use client";

import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import JobDetailContent from "@/components/jobs/JobDetailContent";
import { ArrowLeft } from "lucide-react";
import { LogoLoader } from "@/components/ui/logo-loader";
import JobLoadError from "@/components/jobs/JobLoadError";
import { hasInAppHistory } from "@/components/SiteChrome";
import { posterFont } from "@/lib/poster-font";
import account from "@/components/account/account.module.css";
import styles from "../jobs.module.css";

export default function JobDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, isAuthenticated } = useCurrentUser();
  const isMusician = user?.role === "musician";

  const jobQuery = useQuery({
    queryKey: ["job", id],
    queryFn: () => apiGet(`/jobs?id=${id}`),
    enabled: !!id,
  });

  const job = jobQuery.data;

  const { data: myApplications } = useQuery({
    queryKey: ["applications", "mine"],
    queryFn: () => apiGet("/jobs/applications"),
    enabled: isMusician,
  });

  const { data: savedJobs } = useQuery({
    queryKey: ["saved-jobs"],
    queryFn: () => apiGet("/jobs/saved"),
    enabled: isMusician,
  });

  const onApplied = () => queryClient.invalidateQueries({ queryKey: ["applications", "mine"] });

  // Opened straight from a link there's no page to go back to, so go to the board.
  const back = (
    <button type="button" onClick={() => (hasInAppHistory() ? router.back() : router.push("/jobs"))} className={account.back}>
      <ArrowLeft aria-hidden="true" />
      Back
    </button>
  );
  const page = `${account.page} ${posterFont.className}`;

  if (!job) {
    return (
      <div className={page}>
        <div className={`${account.hero} ${styles.jobHero}`}>{back}</div>
        <div className={styles.body}>
          {!jobQuery.isError ? (
            <div className={account.loading}>
              <LogoLoader />
            </div>
          ) : jobQuery.error.status === 404 ? (
            <JobLoadError title="Gig not found">It may have been taken down by the client.</JobLoadError>
          ) : (
            <JobLoadError title="This gig didn't load" onRetry={jobQuery.refetch} retrying={jobQuery.isFetching}>
              Check your connection, then try again.
            </JobLoadError>
          )}
        </div>
      </div>
    );
  }

  // A withdrawn application doesn't count: the talent can apply again.
  const myApplication = (myApplications || []).find((a) => a.job_id === job.id && a.status !== "withdrawn");
  const alreadyApplied = !!myApplication;
  const saved = (savedJobs || []).some((j) => j.id === job.id);

  return (
    <div className={page}>
      <JobDetailContent
        job={job}
        currentUser={user}
        isAuthenticated={isAuthenticated}
        alreadyApplied={alreadyApplied}
        myApplication={myApplication}
        saved={saved}
        onApplied={onApplied}
        layout="split"
        back={back}
      />
    </div>
  );
}

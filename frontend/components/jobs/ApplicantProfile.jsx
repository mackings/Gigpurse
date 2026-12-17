"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import MediaThumb from "@/components/portfolio/MediaThumb";
import PortfolioLightbox from "@/components/portfolio/PortfolioLightbox";
import { formatMoney, initials, plural } from "@/lib/utils";
import { ArrowLeft, ExternalLink, MapPin, Music, Star } from "lucide-react";
import { LogoLoader } from "@/components/ui/logo-loader";
import { posterFont } from "@/lib/poster-font";
import account from "@/components/account/account.module.css";
import jobs from "@/app/jobs/jobs.module.css";
import styles from "@/app/dashboard/client/dashboard.module.css";

// An applicant's profile, shown inside the applicants panel so the client
// can look someone over and go straight back to the list, instead of leaving
// the page and having to find the gig again.
export default function ApplicantProfile({ musicianId, application, onBack }) {
  const [preview, setPreview] = useState(null);
  const { data: musician, isLoading } = useQuery({
    queryKey: ["musician", musicianId],
    queryFn: () => apiGet(`/musicians/${musicianId}`),
  });
  const { data: reviews } = useQuery({
    queryKey: ["reviews", musicianId],
    queryFn: () => apiGet(`/reviews?user_id=${musicianId}`),
  });
  const { data: average } = useQuery({
    queryKey: ["reviews-average", musicianId],
    queryFn: () => apiGet(`/reviews/average?user_id=${musicianId}`),
  });

  const back = (
    <button type="button" onClick={onBack} className={styles.backLink}>
      <ArrowLeft aria-hidden="true" />
      Back to applicants
    </button>
  );

  if (isLoading) {
    return (
      <div className={styles.profile}>
        {back}
        <div className={styles.loading}>
          <LogoLoader size="sm" />
        </div>
      </div>
    );
  }
  if (!musician) {
    return (
      <div className={styles.profile}>
        {back}
        <p>This profile couldn&apos;t be loaded.</p>
      </div>
    );
  }

  const mp = musician.musician_profile || {};
  const name = mp.stage_name || musician.name;
  const portfolio = mp.portfolio || [];
  const hasPrice = mp.price_min || mp.price_max;
  const count = reviews?.length || 0;

  return (
    <div className={styles.profile}>
      {back}

      <div className={styles.person}>
        <span className={styles.photo}>
          {musician.avatar_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={musician.avatar_url} alt="" />
          ) : (
            <span aria-hidden="true">{initials(name)}</span>
          )}
        </span>
        <div>
          {/* The panel's heading already says who it is, unless it's their stage name. */}
          {name !== application?.applicant?.name && <h3>{name}</h3>}
          <ul className={jobs.facts}>
            <li className={jobs.rating}>
              <Star aria-hidden="true" />
              <strong>{average?.average_rating ? average.average_rating.toFixed(1) : "New"}</strong>
              <span>· {plural(count, "review")}</span>
            </li>
            {musician.location && (
              <li>
                <MapPin aria-hidden="true" />
                {musician.location}
              </li>
            )}
          </ul>
        </div>
      </div>

      {application && (
        <section className={jobs.application}>
          <h3>Their application</h3>
          <p className="whitespace-pre-line wrap-anywhere">{application.proposal}</p>
          <p>
            Bid <strong>{formatMoney(application.price_bid)}</strong>
          </p>
        </section>
      )}

      <dl className={jobs.specs}>
        <div>
          <dt>Usually charges</dt>
          <dd>{hasPrice ? `${formatMoney(mp.price_min || 0)}${mp.price_max ? ` – ${formatMoney(mp.price_max)}` : "+"}` : "On request"}</dd>
        </div>
        <div>
          <dt>Experience</dt>
          <dd>{mp.experience_years ? `${mp.experience_years}+ years` : "Not given"}</dd>
        </div>
      </dl>

      {((mp.genres || []).length > 0 || (mp.instruments || []).length > 0) && (
        <ul className={jobs.chips}>
          {(mp.genres || []).map((g) => (
            <li key={g}>{g}</li>
          ))}
          {(mp.instruments || []).map((i) => (
            <li key={i} className={styles.outlined}>
              <Music aria-hidden="true" />
              {i}
            </li>
          ))}
        </ul>
      )}

      {musician.bio && (
        <section>
          <h3>About</h3>
          <p className="whitespace-pre-line wrap-anywhere">{musician.bio}</p>
        </section>
      )}

      {portfolio.length > 0 && (
        <section>
          <h3>Portfolio</h3>
          <div className={styles.portfolio}>
            {portfolio.map((item, i) => (
              <button key={item.id || i} type="button" onClick={() => setPreview(item)} title={item.title} aria-label={item.title || "Portfolio piece"}>
                <MediaThumb item={item} className="rounded-none" />
              </button>
            ))}
          </div>
        </section>
      )}

      <section>
        <h3>Reviews</h3>
        {count ? (
          <ul className={styles.reviews}>
            {reviews.map((r) => (
              <li key={r.id}>
                <p className={styles.stars} role="img" aria-label={`${r.rating} out of 5`}>
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star key={i} aria-hidden="true" data-lit={i < r.rating || undefined} />
                  ))}
                </p>
                {r.comment && <p>{r.comment}</p>}
                <time dateTime={r.created_at}>{new Date(r.created_at).toLocaleDateString()}</time>
              </li>
            ))}
          </ul>
        ) : (
          <p>No reviews yet.</p>
        )}
      </section>

      <a href={`/talent/${musicianId}`} target="_blank" rel="noreferrer" className={styles.external}>
        Open full profile in a new tab
        <ExternalLink aria-hidden="true" />
      </a>

      <PortfolioLightbox
        item={preview}
        open={!!preview}
        onOpenChange={(o) => !o && setPreview(null)}
        contentClassName={`${account.dialog} ${account.lightbox} ${posterFont.className}`}
      />
    </div>
  );
}

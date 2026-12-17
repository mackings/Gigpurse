"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import ReviewCard from "@/components/reviews/ReviewCard";
import MediaThumb from "@/components/portfolio/MediaThumb";
import PortfolioLightbox from "@/components/portfolio/PortfolioLightbox";
import { formatMoney, initials, plural } from "@/lib/utils";
import { ArrowLeft, ExternalLink, MapPin, Music, Star } from "lucide-react";
import { LogoLoader } from "@/components/ui/logo-loader";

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
    <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">
      <ArrowLeft className="w-4 h-4" />
      Back to applicants
    </button>
  );

  if (isLoading) {
    return (
      <div className="space-y-6">
        {back}
        <div className="flex justify-center py-12">
          <LogoLoader size="sm" />
        </div>
      </div>
    );
  }
  if (!musician) {
    return (
      <div className="space-y-4">
        {back}
        <p className="text-sm text-muted-foreground">This profile couldn&apos;t be loaded.</p>
      </div>
    );
  }

  const mp = musician.musician_profile || {};
  const name = mp.stage_name || musician.name;
  const portfolio = mp.portfolio || [];
  const hasPrice = mp.price_min || mp.price_max;
  const count = reviews?.length || 0;

  return (
    <div className="space-y-5">
      {back}

      <div className="flex items-start gap-4">
        <div className="w-16 h-16 rounded-2xl bg-primary flex items-center justify-center text-primary-foreground text-xl font-bold shrink-0 overflow-hidden">
          {musician.avatar_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={musician.avatar_url} alt={name} className="w-full h-full object-cover" />
          ) : (
            initials(name)
          )}
        </div>
        <div className="min-w-0">
          <h3 className="text-lg font-semibold text-foreground truncate">{name}</h3>
          {musician.location && (
            <p className="text-sm text-muted-foreground flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              {musician.location}
            </p>
          )}
          <p className="text-sm text-foreground flex items-center gap-1 mt-0.5">
            <Star className="w-3.5 h-3.5 text-status-warning fill-status-warning" />
            {average?.average_rating ? average.average_rating.toFixed(1) : "New"}
            <span className="text-muted-foreground">· {plural(count, "review")}</span>
          </p>
        </div>
      </div>

      {application && (
        <div className="rounded-xl bg-muted/50 p-3 space-y-1">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Their application</p>
          <p className="text-sm text-foreground whitespace-pre-line">{application.proposal}</p>
          <p className="text-sm text-muted-foreground">
            Bid <span className="font-semibold text-foreground tabular-nums">{formatMoney(application.price_bid)}</span>
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-xl border border-border p-3">
          <p className="text-xs text-muted-foreground">Usually charges</p>
          <p className="font-semibold text-foreground tabular-nums">
            {hasPrice ? `${formatMoney(mp.price_min || 0)}${mp.price_max ? ` – ${formatMoney(mp.price_max)}` : "+"}` : "On request"}
          </p>
        </div>
        <div className="rounded-xl border border-border p-3">
          <p className="text-xs text-muted-foreground">Experience</p>
          <p className="font-semibold text-foreground">{mp.experience_years ? `${mp.experience_years}+ years` : "Not given"}</p>
        </div>
      </div>

      {((mp.genres || []).length > 0 || (mp.instruments || []).length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {(mp.genres || []).map((g) => (
            <Badge key={g} variant="secondary">
              {g}
            </Badge>
          ))}
          {(mp.instruments || []).map((i) => (
            <Badge key={i} variant="outline" className="gap-1">
              <Music className="w-3 h-3" />
              {i}
            </Badge>
          ))}
        </div>
      )}

      {musician.bio && (
        <div>
          <h4 className="font-semibold text-foreground mb-1">About</h4>
          <p className="text-sm text-foreground whitespace-pre-line">{musician.bio}</p>
        </div>
      )}

      {portfolio.length > 0 && (
        <div>
          <h4 className="font-semibold text-foreground mb-2">Portfolio</h4>
          <div className="grid grid-cols-3 gap-2">
            {portfolio.map((item, i) => (
              <button
                key={item.id || i}
                type="button"
                onClick={() => setPreview(item)}
                className="aspect-square rounded-lg overflow-hidden border border-border"
                title={item.title}
              >
                <MediaThumb item={item} className="rounded-none" />
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <h4 className="font-semibold text-foreground mb-2">Reviews</h4>
        {count ? (
          <div className="space-y-3">
            {reviews.map((r) => (
              <ReviewCard key={r.id} review={r} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No reviews yet.</p>
        )}
      </div>

      <a
        href={`/talent/${musicianId}`}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
      >
        Open full profile in a new tab
        <ExternalLink className="w-3.5 h-3.5" />
      </a>

      <PortfolioLightbox item={preview} open={!!preview} onOpenChange={(o) => !o && setPreview(null)} />
    </div>
  );
}

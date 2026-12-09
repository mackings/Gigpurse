import Link from "next/link";
import { MapPin, Music, Star, ArrowRight, ShieldCheck } from "lucide-react";
import { formatMoney, initials } from "@/lib/utils";

// A musician in Browse Talent: who they are, what they play, what they charge,
// and that booking them is paid through escrow.
export default function TalentCard({ musician }) {
  const mp = musician.musician_profile || {};
  const displayName = mp.stage_name || musician.name;
  const genres = (mp.genres || []).slice(0, 2);
  const instrument = (mp.instruments || [])[0];
  const hasPrice = mp.price_min || mp.price_max;

  return (
    <Link href={`/talent/${musician.id}`} className="group block h-full rounded-2xl focus-visible:outline-2 focus-visible:outline-primary">
      <article className="h-full flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-all duration-200 hover:shadow-lg hover:shadow-black/5 hover:border-primary/30 hover:-translate-y-0.5 motion-reduce:hover:translate-y-0">
        <div className="relative h-44 overflow-hidden bg-primary/10">
          {musician.avatar_url ? (
            // Backend-uploaded media is served from a per-environment host
            // (localhost in dev, the Render URL in prod), so it isn't a
            // fixed next/image remotePattern — plain <img> matches how every
            // other uploaded-media surface (MediaThumb, AvatarUpload) does this.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={musician.avatar_url}
              alt={displayName}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:group-hover:scale-100"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-5xl font-bold text-primary">{initials(displayName)}</div>
          )}
          <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/60 to-transparent" aria-hidden />
          {musician.average_rating > 0 && (
            <div className="absolute top-3 right-3 flex items-center gap-1 bg-background/90 backdrop-blur-sm rounded-full px-2.5 py-1 text-xs font-semibold shadow-sm">
              <Star className="w-3.5 h-3.5 text-status-warning fill-status-warning" />
              {musician.average_rating.toFixed(1)}
              <span className="font-normal text-muted-foreground">({musician.total_reviews || 0})</span>
            </div>
          )}
          <div className="absolute left-3 right-3 bottom-2.5 text-white">
            <h3 className="font-semibold text-lg leading-tight truncate drop-shadow-sm">{displayName}</h3>
            {musician.location && (
              <p className="flex items-center gap-1 text-xs text-white/85 truncate">
                <MapPin className="w-3 h-3 shrink-0" />
                {musician.location}
              </p>
            )}
          </div>
        </div>

        <div className="flex-1 flex flex-col gap-3 p-4">
          <div className="flex items-end justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{hasPrice ? "Charges" : "Price"}</p>
              <p className="font-bold text-foreground tabular-nums truncate">
                {hasPrice ? (
                  <>
                    {formatMoney(mp.price_min || 0)}
                    {mp.price_max ? ` – ${formatMoney(mp.price_max)}` : "+"}
                  </>
                ) : (
                  "On request"
                )}
              </p>
            </div>
            {mp.experience_years > 0 && (
              <span className="text-xs text-muted-foreground shrink-0">{mp.experience_years}+ yrs</span>
            )}
          </div>

          {musician.bio && <p className="text-sm text-muted-foreground line-clamp-2">{musician.bio}</p>}

          {(genres.length > 0 || instrument) && (
            <div className="flex flex-wrap gap-1.5">
              {genres.map((g) => (
                <span key={g} className="px-2 py-0.5 bg-accent text-accent-foreground text-xs rounded-full font-medium">
                  {g}
                </span>
              ))}
              {instrument && (
                <span className="px-2 py-0.5 bg-muted text-muted-foreground text-xs rounded-full flex items-center gap-1">
                  <Music className="w-3 h-3" />
                  {instrument}
                </span>
              )}
            </div>
          )}

          <div className="mt-auto pt-3 border-t border-border/70 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-xs text-muted-foreground" title="Bookings are paid into escrow and released when the work is done">
              <ShieldCheck className="w-3.5 h-3.5 text-status-success" />
              Escrow-protected
            </span>
            <span className="flex items-center gap-1 text-xs font-medium text-primary">
              View profile
              <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform motion-reduce:group-hover:translate-x-0" />
            </span>
          </div>
        </div>
      </article>
    </Link>
  );
}

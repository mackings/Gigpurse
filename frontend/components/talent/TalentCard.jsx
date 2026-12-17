import Link from "next/link";
import { MapPin, Music, Star, ArrowRight, ShieldCheck } from "lucide-react";
import { formatMoney, initials } from "@/lib/utils";
import styles from "./TalentCard.module.css";

// Enough of the bio to get a feel for them, ending on a whole word. The rest is
// on their profile, so a long one never stretches the card.
const BIO_LIMIT = 100;
function shortBio(bio) {
  const text = bio.trim().replace(/\s+/g, " ");
  if (text.length <= BIO_LIMIT) return text;
  const cut = text.slice(0, BIO_LIMIT + 1);
  const end = cut.lastIndexOf(" ");
  return `${cut.slice(0, end > 0 ? end : BIO_LIMIT).replace(/[\s.,;:!?–—-]+$/, "")}…`;
}

// A musician in Browse Talent: who they are, what they play, what they charge,
// and that booking them is paid through escrow.
export default function TalentCard({ musician, index = 0 }) {
  const mp = musician.musician_profile || {};
  const displayName = mp.stage_name || musician.name;
  const genres = (mp.genres || []).slice(0, 2);
  const instrument = (mp.instruments || [])[0];
  const hasPrice = mp.price_min || mp.price_max;

  return (
    <Link href={`/talent/${musician.id}`} className={styles.card} style={{ "--i": Math.min(index, 9) }}>
      <article>
        <div className={styles.photo}>
          {musician.avatar_url ? (
            // Backend-uploaded media is served from a per-environment host
            // (localhost in dev, the Render URL in prod), so it isn't a
            // fixed next/image remotePattern — plain <img> matches how every
            // other uploaded-media surface (MediaThumb, AvatarUpload) does this.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={musician.avatar_url} alt="" />
          ) : (
            <span className={styles.initials} aria-hidden="true">
              {initials(displayName)}
            </span>
          )}
        </div>
        <div className={styles.body}>
          <div>
            <div className={styles.name}>
              <h2>{displayName}</h2>
              <p className={styles.rating}>
                <Star aria-hidden="true" />
                {musician.average_rating > 0 ? (
                  <>
                    <strong aria-label={`Rated ${musician.average_rating.toFixed(1)} out of 5`}>{musician.average_rating.toFixed(1)}</strong>
                    <span>({musician.total_reviews || 0})</span>
                  </>
                ) : (
                  "New"
                )}
              </p>
            </div>
            {musician.location && (
              <p className={styles.location}>
                <MapPin aria-hidden="true" />
                <span>{musician.location}</span>
              </p>
            )}
          </div>

          <div className={styles.terms}>
            <p>
              <span>{hasPrice ? "Charges" : "Price"}</span>
              <strong>
                {hasPrice ? (
                  <>
                    {formatMoney(mp.price_min || 0)}
                    {mp.price_max ? ` – ${formatMoney(mp.price_max)}` : "+"}
                  </>
                ) : (
                  "On request"
                )}
              </strong>
            </p>
            {mp.experience_years > 0 && <span className={styles.years}>{mp.experience_years}+ yrs</span>}
          </div>

          {musician.bio && <p className={styles.bio}>{shortBio(musician.bio)}</p>}

          {(genres.length > 0 || instrument) && (
            <ul className={styles.plays}>
              {genres.map((g) => (
                <li key={g}>{g}</li>
              ))}
              {instrument && (
                <li className={styles.instrument}>
                  <Music aria-hidden="true" />
                  {instrument}
                </li>
              )}
            </ul>
          )}

          <div className={styles.foot}>
            <span title="Bookings are paid into escrow and released when the work is done">
              <ShieldCheck aria-hidden="true" />
              Escrow-protected
            </span>
            <ArrowRight className={styles.view} aria-hidden="true" />
          </div>
        </div>
      </article>
    </Link>
  );
}

export function TalentCardSkeleton() {
  return (
    <div className={`${styles.card} ${styles.skeleton}`} aria-hidden="true">
      <article>
        <div className={styles.photo} />
        <div className={styles.body}>
          <span style={{ width: "70%", height: "1.25rem" }} />
          <span style={{ width: "40%" }} />
          <span style={{ width: "85%" }} />
        </div>
      </article>
    </div>
  );
}

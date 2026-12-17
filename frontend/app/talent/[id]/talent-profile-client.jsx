"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import { hasInAppHistory } from "@/components/SiteChrome";
import BookingModal from "@/components/booking/BookingModal";
import ShareLinkButton from "@/components/ShareLinkButton";
import MediaThumb from "@/components/portfolio/MediaThumb";
import PortfolioLightbox from "@/components/portfolio/PortfolioLightbox";
import { posterFont } from "@/lib/poster-font";
import { formatMoney, initials, plural } from "@/lib/utils";
import { ArrowLeft, MapPin, MessageCircle, Music, Star } from "lucide-react";
import styles from "./talent-profile.module.css";
import { LogoLoader } from "@/components/ui/logo-loader";

// Detects a YouTube/Vimeo URL and returns its embeddable player src; any
// other URL (or a malformed one) falls back to a plain link in the caller.
function videoEmbedUrl(url) {
  try {
    const u = new URL(url);
    if (u.hostname.includes("youtube.com")) {
      const id = u.searchParams.get("v");
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (u.hostname === "youtu.be") {
      const id = u.pathname.slice(1);
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (u.hostname.includes("vimeo.com")) {
      const id = u.pathname.split("/").filter(Boolean)[0];
      return id ? `https://player.vimeo.com/video/${id}` : null;
    }
  } catch {
    return null;
  }
  return null;
}

export default function TalentProfileClient({ id }) {
  const { user, isAuthenticated } = useCurrentUser();
  const router = useRouter();
  const [previewItem, setPreviewItem] = useState(null);

  const { data: musician, isLoading } = useQuery({
    queryKey: ["musician", id],
    queryFn: () => apiGet(`/musicians/${id}`),
    enabled: !!id,
  });

  const { data: reviews } = useQuery({
    queryKey: ["reviews", id],
    queryFn: () => apiGet(`/reviews?user_id=${id}`),
    enabled: !!id,
  });

  const { data: averageRating } = useQuery({
    queryKey: ["reviews-average", id],
    queryFn: () => apiGet(`/reviews/average?user_id=${id}`),
    enabled: !!id,
  });

  // router.back() silently lands on a blank page when there's no prior
  // in-app history (a direct link, a fresh tab) — fall back to somewhere
  // useful instead of a dead end.
  function handleBack() {
    if (hasInAppHistory()) {
      router.back();
    } else {
      router.push("/browse");
    }
  }

  const backButton = (
    <button type="button" onClick={handleBack} className={styles.back}>
      <ArrowLeft aria-hidden="true" />
      Back
    </button>
  );

  if (isLoading || !musician) {
    return (
      <div className={`${styles.page} ${posterFont.className}`}>
        <section className={`${styles.hero} ${styles.blank}`}>
          <div className={styles.copy}>
            {backButton}
            {isLoading ? (
              <LogoLoader className={styles.loader} />
            ) : (
              <h1>Talent not found.</h1>
            )}
          </div>
        </section>
      </div>
    );
  }

  const mp = musician.musician_profile || {};
  const canBook = isAuthenticated && user?.role === "client";
  const isOwnProfile = isAuthenticated && user?.id === musician.id;
  const displayName = mp.stage_name || musician.name;
  const portfolio = mp.portfolio || [];
  const featured = portfolio.filter((item) => item.is_featured);
  const rest = portfolio.filter((item) => !item.is_featured);
  const profileURL = typeof window !== "undefined" ? window.location.href : "";
  const embedUrl = mp.intro_video_url ? videoEmbedUrl(mp.intro_video_url) : null;
  const tags = [...(mp.genres || []), ...(mp.instruments || [])];

  return (
    <div className={`${styles.page} ${posterFont.className}`}>
      <section className={styles.hero}>
        <div className={styles.panel} aria-hidden="true" />
        <div className={styles.copy}>
          {backButton}
          <h1 className={displayName?.length > 18 ? styles.longName : undefined}>{displayName}</h1>
          <div className={styles.facts}>
            <p className={styles.rating}>
              <Star aria-hidden="true" />
              {averageRating?.average_rating ? averageRating.average_rating.toFixed(1) : "New"}
              <span>· {plural(reviews?.length || 0, "review")}</span>
            </p>
            {musician.location && (
              <p className={styles.location}>
                <MapPin aria-hidden="true" />
                {musician.location}
              </p>
            )}
          </div>
          {tags.length > 0 && (
            <ul className={styles.tags}>
              {(mp.genres || []).map((g) => (
                <li key={g}>{g}</li>
              ))}
              {(mp.instruments || []).map((i) => (
                <li key={i} className={styles.instrument}>
                  <Music aria-hidden="true" />
                  {i}
                </li>
              ))}
            </ul>
          )}
          {profileURL && <ShareLinkButton url={profileURL} className={styles.share} />}
        </div>
        <div className={styles.photo}>
          <PhotoOrInitials key={musician.avatar_url} src={musician.avatar_url} name={displayName} />
        </div>
      </section>

      <div className={styles.body}>
        <BookingPanel
          musician={musician}
          mp={mp}
          isOwnProfile={isOwnProfile}
          canBook={canBook}
          isAuthenticated={isAuthenticated}
          displayName={displayName}
        />

        <div className={styles.sections}>
          {(musician.bio || isOwnProfile) && (
            <section>
              <h2>About</h2>
              {musician.bio ? (
                <p className={styles.bio}>{musician.bio}</p>
              ) : (
                <p>No bio yet — add one from your profile settings so clients know more about you.</p>
              )}
            </section>
          )}

          {mp.intro_video_url && (
            <section>
              <h2>Intro video</h2>
              {embedUrl ? (
                <div className={styles.video}>
                  <iframe
                    src={embedUrl}
                    title={`${displayName} intro video`}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              ) : (
                <a href={mp.intro_video_url} target="_blank" rel="noreferrer" className={styles.videoLink}>
                  {mp.intro_video_url}
                </a>
              )}
            </section>
          )}

          {featured.length > 0 && (
            <section>
              <h2>Featured work</h2>
              <div className={styles.featured}>
                {featured.map((item, idx) => (
                  <PortfolioTile key={idx} item={item} onClick={() => setPreviewItem(item)} />
                ))}
              </div>
            </section>
          )}

          {rest.length > 0 && (
            <section>
              <h2>Portfolio</h2>
              <div className={styles.portfolio}>
                {rest.map((item, idx) => (
                  <PortfolioTile key={idx} item={item} onClick={() => setPreviewItem(item)} />
                ))}
              </div>
            </section>
          )}

          <section>
            <h2>Reviews</h2>
            {reviews?.length ? (
              <ul className={styles.reviews}>
                {reviews.map((review) => (
                  <Review key={review.id} review={review} />
                ))}
              </ul>
            ) : (
              <p>No reviews yet.</p>
            )}
          </section>
        </div>
      </div>

      {!isOwnProfile && (
        <div className={styles.bar}>
          <MobileCta musician={musician} canBook={canBook} isAuthenticated={isAuthenticated} displayName={displayName} />
        </div>
      )}

      <PortfolioLightbox
        item={previewItem}
        open={!!previewItem}
        onOpenChange={(o) => !o && setPreviewItem(null)}
        contentClassName={`${styles.dialog} ${posterFont.className}`}
      />
    </div>
  );
}

function BookingPanel({ musician, mp, isOwnProfile, canBook, isAuthenticated, displayName }) {
  const hasPrice = !!(mp.price_min || mp.price_max);
  const hasRecord = musician.completed_contracts > 0;
  const hasAvailability = mp.availability?.length > 0;
  // Phones get the buttons in the bottom bar, so with nothing else to say the
  // panel is left out there.
  const isBare = !hasPrice && !hasRecord && !hasAvailability && !isOwnProfile;

  return (
    <aside className={`${styles.booking} ${isBare ? styles.bare : ""}`}>
      {hasPrice && (
        <div>
          <p>Typical price range</p>
          <p className={styles.price}>
            {formatMoney(mp.price_min || 0)}
            {mp.price_max ? ` - ${formatMoney(mp.price_max)}` : "+"}
          </p>
        </div>
      )}

      {hasRecord && (
        <div>
          <p>Track record</p>
          <dl className={styles.record}>
            <div>
              <dd>{musician.completed_contracts}</dd>
              <dt>completed</dt>
            </div>
            <div>
              <dd>{formatMoney(musician.total_earned)}</dd>
              <dt>earned</dt>
            </div>
          </dl>
        </div>
      )}

      {hasAvailability && (
        <div>
          <p>Availability</p>
          <ul className={styles.tags}>
            {mp.availability.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      )}

      {isOwnProfile ? (
        <p>This is your public profile.</p>
      ) : (
        <div className={styles.actions}>
          {canBook ? (
            <BookingModal
              targetUserId={musician.id}
              targetName={displayName}
              contentClassName={`${styles.dialog} ${posterFont.className}`}
              trigger={<button type="button" className={styles.button}>Request booking</button>}
            />
          ) : isAuthenticated ? (
            <p>Only client accounts can request bookings.</p>
          ) : (
            <Link href="/login" className={styles.button}>
              Log in to book
            </Link>
          )}

          {isAuthenticated && (
            <Link href={`/messages?with=${musician.id}`} className={styles.button}>
              <MessageCircle aria-hidden="true" />
              Message
            </Link>
          )}
        </div>
      )}
    </aside>
  );
}

function MobileCta({ musician, canBook, isAuthenticated, displayName }) {
  if (canBook) {
    return (
      <>
        <BookingModal
          targetUserId={musician.id}
          targetName={displayName}
          contentClassName={`${styles.dialog} ${posterFont.className}`}
          trigger={<button type="button" className={styles.button}>Request booking</button>}
        />
        <Link href={`/messages?with=${musician.id}`} aria-label="Message" className={`${styles.button} ${styles.iconOnly}`}>
          <MessageCircle aria-hidden="true" />
        </Link>
      </>
    );
  }
  if (isAuthenticated) {
    return (
      <Link href={`/messages?with=${musician.id}`} className={styles.button}>
        <MessageCircle aria-hidden="true" />
        Message
      </Link>
    );
  }
  return (
    <Link href="/login" className={styles.button}>
      Log in to book
    </Link>
  );
}

function PortfolioTile({ item, onClick }) {
  return (
    <button type="button" onClick={onClick} className={styles.tile}>
      <span className={styles.media}>
        <MediaThumb item={item} />
      </span>
      <span className={styles.tileTitle}>{item.title}</span>
    </button>
  );
}

function Review({ review }) {
  return (
    <li>
      <p className={styles.stars} role="img" aria-label={`${review.rating} out of 5`}>
        {Array.from({ length: 5 }).map((_, i) => (
          <Star key={i} aria-hidden="true" className={i < review.rating ? styles.lit : undefined} />
        ))}
      </p>
      {review.comment && <p>{review.comment}</p>}
      <time dateTime={review.created_at}>{new Date(review.created_at).toLocaleDateString()}</time>
    </li>
  );
}

// Initials stand in for a missing photo, and for one whose file no longer loads.
function PhotoOrInitials({ src, name }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <span aria-hidden="true">{initials(name)}</span>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={name}
      onError={() => setFailed(true)}
      // It can fail before React is listening, on a page rendered by the server
      ref={(img) => {
        if (img?.complete && !img.naturalWidth) setFailed(true);
      }}
    />
  );
}

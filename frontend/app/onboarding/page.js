"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, Check, MapPin, Video, Link as LinkIcon } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPut } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import AccountSettingsHeader from "@/components/account/AccountSettingsHeader";
import AccountStatusSettings from "@/components/account/AccountStatusSettings";
import AvatarUpload from "@/components/profile/AvatarUpload";
import ChipPicker from "@/components/ui/chip-picker";
import { posterFont } from "@/lib/poster-font";
import { LogoLoader } from "@/components/ui/logo-loader";
import styles from "./onboarding.module.css";

const genresList = [
  "Afrobeats", "Gospel", "R&B", "Jazz", "Classical", "Hip-Hop", "Reggae",
  "Highlife", "Juju", "Fuji", "Rock", "Pop", "Traditional", "Contemporary",
];

const instrumentsList = [
  "Piano/Keyboard", "Guitar", "Bass", "Drums", "Saxophone", "Trumpet",
  "Violin", "Cello", "Flute", "Talking Drum", "Shekere", "Voice",
];

const availabilityOptions = ["Weekdays", "Weekends", "Evenings", "Mornings", "Full-time", "Part-time"];

const socialPlatforms = [
  "instagram", "twitter", "facebook", "youtube", "tiktok", "spotify", "soundcloud", "apple_music",
];

const stepLabels = ["Personal", "Musical Profile", "Pricing", "Social Links"];

const emptySocialLinks = Object.fromEntries(socialPlatforms.map((p) => [p, ""]));

// The Profile tab of a talent's account settings.
export default function TalentOnboarding() {
  const { user: authUser } = useCurrentUser();
  const [step, setStep] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [form, setForm] = useState({
    name: "",
    bio: "",
    location: "",
    avatar_url: "",
    stage_name: "",
    genres: [],
    instruments: [],
    experience_years: "",
    price_min: "",
    price_max: "",
    availability: [],
    intro_video_url: "",
    social_links: emptySocialLinks,
  });

  useEffect(() => {
    apiGet("/users/profile")
      .then((user) => {
        const mp = user.musician_profile || {};
        setForm((prev) => ({
          ...prev,
          name: user.name || "",
          bio: user.bio || "",
          location: user.location || "",
          avatar_url: user.avatar_url || "",
          stage_name: mp.stage_name || "",
          genres: mp.genres || [],
          instruments: mp.instruments || [],
          experience_years: mp.experience_years || "",
          price_min: mp.price_min || "",
          price_max: mp.price_max || "",
          availability: mp.availability || [],
          intro_video_url: mp.intro_video_url || "",
          social_links: { ...emptySocialLinks, ...(mp.social_links || {}) },
        }));
      })
      // Saving sends every field, so an empty form must never stand in for a
      // profile that did not load: it would wipe the real one.
      .catch(() => setLoadFailed(true))
      .finally(() => setIsLoading(false));
  }, []);

  function toggle(field, value) {
    setForm((prev) => ({
      ...prev,
      [field]: prev[field].includes(value) ? prev[field].filter((v) => v !== value) : [...prev[field], value],
    }));
  }

  function setSocialLink(platform, value) {
    setForm((prev) => ({ ...prev, social_links: { ...prev.social_links, [platform]: value } }));
  }

  async function handleSubmit() {
    setIsSubmitting(true);
    try {
      await apiPut("/users/profile", {
        name: form.name,
        bio: form.bio,
        location: form.location,
        avatar_url: form.avatar_url,
        musician_profile: {
          stage_name: form.stage_name,
          genres: form.genres,
          instruments: form.instruments,
          experience_years: parseInt(form.experience_years) || 0,
          price_min: parseFloat(form.price_min) || 0,
          price_max: parseFloat(form.price_max) || 0,
          availability: form.availability,
          intro_video_url: form.intro_video_url,
          social_links: form.social_links,
        },
      });
      toast.success("Profile saved!");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  const stepComplete = [
    Boolean(form.stage_name.trim() && form.bio.trim() && form.location.trim()),
    form.genres.length > 0 && form.instruments.length > 0,
    Boolean(form.price_min && form.price_max),
    Boolean(form.intro_video_url.trim() || Object.values(form.social_links).some((v) => v.trim())),
  ];
  const completionPct = Math.round((stepComplete.filter(Boolean).length / stepLabels.length) * 100);

  if (isLoading || loadFailed) {
    return (
      <div className={`${styles.page} ${styles.blank} ${posterFont.className}`}>
        {isLoading ? (
          <LogoLoader />
        ) : (
          <>
            <h1>We couldn&apos;t load your profile</h1>
            <p>Check your connection, then try again.</p>
            <button type="button" className={styles.save} onClick={() => window.location.reload()}>
              Try again
            </button>
          </>
        )}
      </div>
    );
  }

  const set = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }));

  return (
    <div className={`${styles.page} ${posterFont.className}`}>
      <header className={styles.hero}>
        <div className={styles.art} aria-hidden="true">
          <span className={styles.mark} />
          <span className={styles.performers} />
        </div>
        <AccountSettingsHeader look={styles} />
      </header>

      <div className={styles.body}>
        <div className={styles.progress}>
          <p>Profile completeness</p>
          <p>{completionPct}%</p>
        </div>
        {/* Any step opens directly: this is a settings tab that people come
            back to, not a one-way wizard. */}
        <div className={styles.steps}>
          {stepLabels.map((label, idx) => (
            <button
              key={label}
              type="button"
              aria-current={step === idx + 1 ? "step" : undefined}
              data-done={stepComplete[idx] || undefined}
              onClick={() => setStep(idx + 1)}
            >
              <span>
                {stepComplete[idx] && <Check role="img" aria-label="Done" />}
                <span>{idx + 1}.</span> <span>{label}</span>
              </span>
            </button>
          ))}
        </div>

        <div key={step} className={styles.step}>
          {step === 1 && (
            <>
              <div className={styles.heading}>
                <h2>Let&apos;s set up your profile</h2>
                <p>Tell us about yourself and your musical journey</p>
              </div>
              <div className={styles.fields}>
                <div className={styles.photoPicker}>
                  <AvatarUpload
                    value={form.avatar_url}
                    onChange={(url) => setForm((prev) => ({ ...prev, avatar_url: url }))}
                    name={form.stage_name || form.name}
                  />
                </div>
                <div className={styles.field}>
                  <Label htmlFor="stage_name">Stage Name / Artist Name</Label>
                  <Input id="stage_name" placeholder="Your stage name" value={form.stage_name} onChange={set("stage_name")} />
                </div>
                <div className={styles.field}>
                  <Label htmlFor="bio">Bio</Label>
                  <Textarea
                    id="bio"
                    placeholder="Tell clients about yourself, your musical background, and what makes you unique..."
                    value={form.bio}
                    onChange={set("bio")}
                  />
                </div>
                <div className={styles.field}>
                  <Label htmlFor="location">Location</Label>
                  <div className={styles.withIcon}>
                    <MapPin aria-hidden="true" />
                    <Input id="location" placeholder="City, State (e.g., Lagos, Nigeria)" value={form.location} onChange={set("location")} />
                  </div>
                </div>
                {authUser && (
                  <div className={styles.status}>
                    <AccountStatusSettings user={authUser} dialogClassName={`${styles.dialog} ${posterFont.className}`} />
                  </div>
                )}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className={styles.heading}>
                <h2>Your Musical Profile</h2>
                <p>Help clients find you by describing your musical expertise</p>
              </div>
              <div className={styles.fields}>
                <div className={`${styles.field} ${styles.chips}`} role="group" aria-labelledby="genres-label">
                  <Label id="genres-label">Genres you perform</Label>
                  <ChipPicker options={genresList} value={form.genres} onChange={(v) => setForm((prev) => ({ ...prev, genres: v }))} addLabel="Add a genre" />
                </div>
                <div className={`${styles.field} ${styles.chips}`} role="group" aria-labelledby="instruments-label">
                  <Label id="instruments-label">Instruments you play</Label>
                  <ChipPicker options={instrumentsList} value={form.instruments} onChange={(v) => setForm((prev) => ({ ...prev, instruments: v }))} addLabel="Add an instrument" />
                </div>
                <div className={styles.field}>
                  <Label htmlFor="experience">Years of Experience</Label>
                  <Input id="experience" type="number" min="0" value={form.experience_years} onChange={set("experience_years")} />
                </div>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div className={styles.heading}>
                <h2>Pricing &amp; Availability</h2>
                <p>Set your rates and when you&apos;re available for gigs</p>
              </div>
              <div className={styles.fields}>
                <div className={styles.field} role="group" aria-labelledby="price-label">
                  <Label id="price-label">Your Price Range (per gig)</Label>
                  <div className={styles.pair}>
                    <div className={styles.withIcon}>
                      <span aria-hidden="true">₦</span>
                      <Input type="number" aria-label="Minimum price" placeholder="Minimum" value={form.price_min} onChange={set("price_min")} />
                    </div>
                    <div className={styles.withIcon}>
                      <span aria-hidden="true">₦</span>
                      <Input type="number" aria-label="Maximum price" placeholder="Maximum" value={form.price_max} onChange={set("price_max")} />
                    </div>
                  </div>
                </div>
                <div className={styles.field} role="group" aria-labelledby="availability-label">
                  <Label id="availability-label">Your Availability</Label>
                  <div className={styles.options}>
                    {availabilityOptions.map((option) => (
                      <label key={option}>
                        <Checkbox checked={form.availability.includes(option)} onCheckedChange={() => toggle("availability", option)} />
                        {option}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <div className={styles.heading}>
                <h2>Video &amp; Social Links</h2>
                <p>Add a video intro and connect your social profiles</p>
              </div>
              <div className={styles.fields}>
                <div className={styles.field}>
                  <Label htmlFor="intro_video">
                    <Video aria-hidden="true" />
                    Intro video link
                  </Label>
                  <Input id="intro_video" placeholder="https://youtube.com/watch?v=..." value={form.intro_video_url} onChange={set("intro_video_url")} />
                </div>
                <div className={styles.field} role="group" aria-labelledby="social-label">
                  <Label id="social-label">
                    <LinkIcon aria-hidden="true" />
                    Social Media &amp; Music Platforms
                  </Label>
                  <div className={styles.links}>
                    {socialPlatforms.map((platform) => (
                      <div key={platform}>
                        <Label htmlFor={`social-${platform}`}>{platform.replace("_", " ")}</Label>
                        <Input
                          id={`social-${platform}`}
                          placeholder={`https://${platform}.com/yourprofile`}
                          value={form.social_links[platform]}
                          onChange={(e) => setSocialLink(platform, e.target.value)}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        <Button onClick={handleSubmit} disabled={isSubmitting} className={styles.save}>
          {isSubmitting ? <Loader2 className="animate-spin" aria-label="Saving" /> : <>Save changes <Check aria-hidden="true" /></>}
        </Button>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { apiGet, apiPut } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import PortfolioComposer from "@/components/portfolio/PortfolioComposer";
import PortfolioItemCard from "@/components/portfolio/PortfolioItemCard";
import PortfolioLightbox from "@/components/portfolio/PortfolioLightbox";
import ShareLinkButton from "@/components/ShareLinkButton";
import { LogoLoader } from "@/components/ui/logo-loader";
import { ProfileLoadFailed } from "@/components/account/AccountShell";
import { posterFont } from "@/lib/poster-font";
import account from "@/components/account/account.module.css";
import styles from "../tabs.module.css";

export default function TalentPortfolio() {
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [profile, setProfile] = useState(null);
  const [items, setItems] = useState([]);
  const [previewItem, setPreviewItem] = useState(null);
  const [profileURL, setProfileURL] = useState("");

  useEffect(() => {
    apiGet("/users/profile")
      .then((user) => {
        setProfile(user);
        setItems(user.musician_profile?.portfolio || []);
        if (typeof window !== "undefined") {
          setProfileURL(`${window.location.origin}/talent/${user.id}`);
        }
      })
      .catch(() => {})
      .finally(() => setIsLoading(false));
  }, []);

  function addItems(newItems) {
    setItems((prev) => [...prev, ...newItems]);
  }

  function updateItem(index, next) {
    setItems((prev) => prev.map((it, i) => (i === index ? next : it)));
  }

  function removeItem(index) {
    setItems((prev) => prev.filter((_, i) => i !== index).map((it, i) => ({ ...it, order: i })));
  }

  function moveItem(index, dir) {
    return () => {
      setItems((prev) => {
        const next = [...prev];
        const target = index + dir;
        if (target < 0 || target >= next.length) return prev;
        [next[index], next[target]] = [next[target], next[index]];
        return next.map((it, i) => ({ ...it, order: i }));
      });
    };
  }

  async function save() {
    setIsSaving(true);
    try {
      await apiPut("/users/profile", {
        name: profile.name,
        bio: profile.bio,
        location: profile.location,
        musician_profile: { ...profile.musician_profile, portfolio: items },
      });
      toast.success("Portfolio saved!");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setIsSaving(false);
    }
  }

  if (isLoading) {
    return (
      <div className={styles.loading}>
        <LogoLoader />
      </div>
    );
  }
  if (!profile) return <ProfileLoadFailed />;

  const featuredCount = items.filter((i) => i.is_featured).length;

  return (
    <div className={account.step}>
      <div className={styles.side}>
        <div className={account.heading}>
          <h2>Your Portfolio</h2>
          <p>
            Show clients your best work — photos, videos, tracks, anything you&apos;re proud of.
            {featuredCount > 0 && ` ${featuredCount} featured.`}
          </p>
        </div>
        <div className={styles.actions}>
          <Button onClick={save} disabled={isSaving} className={`${styles.button} ${styles.solid}`}>
            {isSaving ? <Loader2 className="animate-spin" aria-label="Saving" /> : "Save changes"}
          </Button>
          {profileURL && <ShareLinkButton url={profileURL} label="Share profile" className={styles.button} />}
        </div>
      </div>

      <div className={styles.list}>
        <PortfolioComposer onAdd={addItems} nextOrder={items.length} />

        {items.length > 0 ? (
          items.map((item, idx) => (
            <PortfolioItemCard
              key={idx}
              item={item}
              onChange={(next) => updateItem(idx, next)}
              onRemove={() => removeItem(idx)}
              onMove={(dir) => moveItem(idx, dir)}
              onPreview={setPreviewItem}
              canMoveUp={idx > 0}
              canMoveDown={idx < items.length - 1}
            />
          ))
        ) : (
          <p className="py-6 text-center">No portfolio items yet — add your first one above.</p>
        )}
      </div>

      <PortfolioLightbox
        item={previewItem}
        open={!!previewItem}
        onOpenChange={(o) => !o && setPreviewItem(null)}
        contentClassName={`${account.dialog} ${account.lightbox} ${posterFont.className}`}
      />
    </div>
  );
}

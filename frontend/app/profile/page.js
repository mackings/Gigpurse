"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { LIMITS } from "@/lib/text-limits";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Loader2, MapPin, Check } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPut } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import AccountStatusSettings from "@/components/account/AccountStatusSettings";
import AvatarUpload from "@/components/profile/AvatarUpload";
import { LogoLoader } from "@/components/ui/logo-loader";
import { ProfileLoadFailed } from "@/components/account/AccountShell";
import { posterFont } from "@/lib/poster-font";
import styles from "@/components/account/account.module.css";

export default function ProfilePage() {
  const router = useRouter();
  const { user: authUser } = useCurrentUser();
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [form, setForm] = useState({ name: "", bio: "", location: "", company_name: "", avatar_url: "" });

  useEffect(() => {
    if (authUser?.role === "musician") {
      router.replace("/onboarding");
      return;
    }
    if (authUser?.role !== "client") return;
    apiGet("/users/profile")
      .then((user) => {
        setForm({
          name: user.name || "",
          bio: user.bio || "",
          location: user.location || "",
          company_name: user.client_profile?.company_name || "",
          avatar_url: user.avatar_url || "",
        });
      })
      .catch(() => setLoadFailed(true))
      .finally(() => setIsLoading(false));
  }, [authUser, router]);

  async function handleSubmit(e) {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await apiPut("/users/profile", {
        name: form.name,
        bio: form.bio,
        location: form.location,
        avatar_url: form.avatar_url,
        client_profile: { company_name: form.company_name },
      });
      toast.success("Profile saved!");
      router.push("/dashboard/client");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  if (loadFailed) return <ProfileLoadFailed />;
  if (!authUser || authUser.role === "musician" || isLoading) {
    return (
      <div className={styles.loading}>
        <LogoLoader />
      </div>
    );
  }

  const set = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }));

  return (
    <div className={styles.step}>
      <div className={styles.heading}>
        <h2>Your details</h2>
        <p>This information is visible to talent you contact or hire.</p>
      </div>
      <div className={styles.fields}>
        <form onSubmit={handleSubmit} className={styles.fields}>
          <div className={styles.photoPicker}>
            <AvatarUpload
              value={form.avatar_url}
              onChange={(url) => setForm((prev) => ({ ...prev, avatar_url: url }))}
              name={form.name}
            />
          </div>
          <div className={styles.field}>
            <Label htmlFor="name">Full name</Label>
            <Input id="name" maxLength={LIMITS.name} value={form.name} onChange={set("name")} />
          </div>
          <div className={styles.field}>
            <Label htmlFor="company_name">Company / organization (optional)</Label>
            <Input id="company_name" maxLength={LIMITS.name} placeholder="e.g. Sunset Events Co." value={form.company_name} onChange={set("company_name")} />
          </div>
          <div className={styles.field}>
            <Label htmlFor="bio">Bio</Label>
            <Textarea id="bio" maxLength={LIMITS.bio} placeholder="Tell talent a bit about you or your organization..." value={form.bio} onChange={set("bio")} />
          </div>
          <div className={styles.field}>
            <Label htmlFor="location">Location</Label>
            <div className={styles.withIcon}>
              <MapPin aria-hidden="true" />
              <Input id="location" maxLength={LIMITS.location} placeholder="City, State (e.g., Lagos, Nigeria)" value={form.location} onChange={set("location")} />
            </div>
          </div>
          <Button type="submit" disabled={isSubmitting} className={styles.save}>
            {isSubmitting ? <Loader2 className="animate-spin" aria-label="Saving" /> : <>Save changes <Check aria-hidden="true" /></>}
          </Button>
        </form>

        <div className={styles.status}>
          <AccountStatusSettings user={authUser} dialogClassName={`${styles.dialog} ${posterFont.className}`} />
        </div>
      </div>
    </div>
  );
}

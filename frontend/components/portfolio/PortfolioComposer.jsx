"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { UploadCloud, Link2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiUpload } from "@/lib/api";
import { LogoLoader } from "@/components/ui/logo-loader";
import account from "@/components/account/account.module.css";
import styles from "@/app/profile/tabs.module.css";

// Two ways in: drop/browse for files (uploaded straight away, one item per
// file) or paste a link (previewed via the backend's oEmbed/Open Graph
// unfurl before it's added). Either path hands finished PortfolioItem
// objects to onAdd — the parent just appends them to its list.
export default function PortfolioComposer({ onAdd, nextOrder }) {
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [linkURL, setLinkURL] = useState("");
  const [isPreviewing, setIsPreviewing] = useState(false);

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []).slice(0, 10);
    if (!files.length) return;
    setIsUploading(true);
    try {
      const data = await apiUpload("/media/upload", files);
      const uploaded = data.files || [{ url: data.url, media_type: data.media_type, filename: "" }];
      const items = uploaded.map((f, i) => ({
        title: (f.filename || "Untitled").replace(/\.[^/.]+$/, ""),
        description: "",
        url: f.url,
        media_type: f.media_type,
        external_url: "",
        thumbnail_url: "",
        is_featured: false,
        order: nextOrder + i,
      }));
      onAdd(items);
      toast.success(items.length > 1 ? `${items.length} files added.` : "File added.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setIsUploading(false);
    }
  }

  async function handleAddLink(e) {
    e.preventDefault();
    if (!linkURL.trim()) return;
    setIsPreviewing(true);
    try {
      const preview = await apiGet(`/link-preview?url=${encodeURIComponent(linkURL.trim())}`);
      onAdd([
        {
          title: preview.title || linkURL,
          description: preview.description || "",
          url: preview.url,
          media_type: preview.media_type,
          external_url: preview.embed_url || "",
          thumbnail_url: preview.thumbnail_url || "",
          is_featured: false,
          order: nextOrder,
        },
      ]);
      setLinkURL("");
      toast.success("Link added.");
    } catch (err) {
      toast.error(err.message || "Couldn't preview that link.");
    } finally {
      setIsPreviewing(false);
    }
  }

  return (
    <Tabs defaultValue="upload" className={`${styles.filters} ${styles.composer}`}>
      <TabsList>
        <TabsTrigger value="upload">
          <UploadCloud aria-hidden="true" />
          Upload file
        </TabsTrigger>
        <TabsTrigger value="link">
          <Link2 aria-hidden="true" />
          Paste a link
        </TabsTrigger>
      </TabsList>

      <TabsContent value="upload">
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          data-over={isDragging || undefined}
          className={styles.drop}
        >
          <input
            type="file"
            multiple
            accept="image/*,audio/*,video/*"
            onChange={(e) => {
              handleFiles(e.target.files);
              // So the same file can be picked again after removing it
              e.target.value = "";
            }}
            className="sr-only"
          />
          {isUploading ? (
            <LogoLoader size="sm" label="Uploading" />
          ) : (
            <>
              <UploadCloud aria-hidden="true" />
              <p>Drop photos, videos, or audio here</p>
              <p>or click to browse — up to 10 files, 25MB each</p>
            </>
          )}
        </label>
      </TabsContent>

      <TabsContent value="link">
        <form onSubmit={handleAddLink} className={styles.linkForm}>
          <div className={account.withIcon}>
            <Link2 aria-hidden="true" />
            <Input
              aria-label="Link to your work"
              placeholder="Paste a YouTube, Vimeo, SoundCloud, Spotify link — or any project URL"
              value={linkURL}
              onChange={(e) => setLinkURL(e.target.value)}
              autoFocus
            />
          </div>
          <Button type="submit" disabled={isPreviewing || !linkURL.trim()}>
            {isPreviewing ? <Loader2 className="animate-spin" aria-label="Adding" /> : "Add link"}
          </Button>
        </form>
      </TabsContent>
    </Tabs>
  );
}

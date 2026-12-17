"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Star, Trash2, ArrowUp, ArrowDown, Maximize2 } from "lucide-react";
import MediaThumb from "@/components/portfolio/MediaThumb";
import styles from "@/app/profile/tabs.module.css";

export default function PortfolioItemCard({ item, onChange, onRemove, onMove, onPreview, canMoveUp, canMoveDown }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className={styles.item}>
      <button type="button" onClick={() => onPreview(item)} className={styles.thumb} aria-label={`Preview ${item.title || "this piece"}`}>
        <MediaThumb item={item} />
        <Maximize2 aria-hidden="true" />
      </button>

      <div className={styles.itemBody}>
        <div className={styles.titleRow}>
          <Input
            aria-label="Title"
            value={item.title}
            onChange={(e) => onChange({ ...item, title: e.target.value })}
            placeholder="Give this piece a title"
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => onChange({ ...item, is_featured: !item.is_featured })}
            className={styles.square}
            aria-pressed={!!item.is_featured}
            aria-label="Featured"
            title={item.is_featured ? "Remove from featured" : "Feature this piece"}
          >
            <Star fill={item.is_featured ? "currentColor" : "none"} />
          </Button>
        </div>

        {expanded ? (
          <Textarea
            aria-label="Description"
            value={item.description}
            onChange={(e) => onChange({ ...item, description: e.target.value })}
            placeholder="What was this project — the gig, the role, the moment?"
            rows={2}
            onBlur={() => !item.description && setExpanded(false)}
          />
        ) : (
          <button type="button" onClick={() => setExpanded(true)} className={styles.describe}>
            {item.description || "Add a description…"}
          </button>
        )}

        <div className={styles.foot}>
          <p className={styles.kind}>{item.media_type}</p>
          <div className={styles.tools}>
            <Button type="button" variant="outline" className={styles.square} repeatable disabled={!canMoveUp} onClick={onMove(-1)} aria-label="Move up">
              <ArrowUp />
            </Button>
            <Button type="button" variant="outline" className={styles.square} repeatable disabled={!canMoveDown} onClick={onMove(1)} aria-label="Move down">
              <ArrowDown />
            </Button>
            <Button type="button" variant="outline" className={styles.square} onClick={onRemove} aria-label="Remove">
              <Trash2 />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

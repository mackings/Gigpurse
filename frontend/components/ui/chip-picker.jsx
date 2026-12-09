"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";

// Pick any number of options from a list, or add your own when yours isn't
// there. Anything already picked that isn't in the list (added earlier, or
// saved before the list changed) shows up as a chip you can remove.
export default function ChipPicker({ options, value, onChange, addLabel = "Add your own", placeholder = "Type and press Enter" }) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const extras = value.filter((v) => !options.some((o) => o.toLowerCase() === v.toLowerCase()));

  function toggle(option) {
    onChange(value.includes(option) ? value.filter((v) => v !== option) : [...value, option]);
  }

  function add() {
    const name = draft.trim().replace(/\s+/g, " ");
    if (!name) return setAdding(false);
    const known = options.find((o) => o.toLowerCase() === name.toLowerCase());
    const picked = value.find((v) => v.toLowerCase() === name.toLowerCase());
    if (!picked) onChange([...value, known || name]);
    setDraft("");
    setAdding(false);
  }

  const chip = "px-3 py-1.5 rounded-full text-sm font-medium transition-all";
  const on = "bg-primary text-primary-foreground";
  const off = "bg-muted text-muted-foreground hover:bg-accent hover:text-accent-foreground";

  return (
    <div className="flex flex-wrap gap-2 mt-2">
      {options.map((option) => (
        <button key={option} type="button" aria-pressed={value.includes(option)} onClick={() => toggle(option)} className={`${chip} ${value.includes(option) ? on : off}`}>
          {option}
        </button>
      ))}
      {extras.map((extra) => (
        <button key={extra} type="button" onClick={() => toggle(extra)} className={`${chip} ${on} flex items-center gap-1`} aria-label={`Remove ${extra}`}>
          {extra}
          <X className="w-3.5 h-3.5" />
        </button>
      ))}
      {adding ? (
        <input
          autoFocus
          value={draft}
          maxLength={40}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            } else if (e.key === "Escape") {
              setDraft("");
              setAdding(false);
            }
          }}
          placeholder={placeholder}
          className="px-3 py-1.5 rounded-full text-sm border border-primary bg-background outline-none w-48"
        />
      ) : (
        <button type="button" onClick={() => setAdding(true)} className={`${chip} border border-dashed border-border text-muted-foreground hover:text-foreground hover:border-primary flex items-center gap-1`}>
          <Plus className="w-3.5 h-3.5" />
          {addLabel}
        </button>
      )}
    </div>
  );
}

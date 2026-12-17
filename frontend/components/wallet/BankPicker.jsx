"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Check, Landmark, Loader2, Search } from "lucide-react";

// Choose a bank by typing part of its name. A plain dropdown of several
// hundred banks can only be scrolled on a phone (there's no keyboard to jump
// with), so the list here is filtered as you type, and works the same on
// every screen.
export default function BankPicker({ id, banks, loading, value, onChange }) {
  const [query, setQuery] = useState("");
  const [browsing, setBrowsing] = useState(!value);
  const selected = banks?.find((b) => b.code === value);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = banks || [];
    if (!q) return list;
    return list.filter((b) => b.name.toLowerCase().includes(q));
  }, [banks, query]);

  if (selected && !browsing) {
    return (
      <div data-picker="" className="mt-1.5 flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
        <span className="flex items-center gap-2 min-w-0 text-sm text-foreground">
          <Landmark className="w-4 h-4 text-primary shrink-0" />
          <span className="truncate">{selected.name}</span>
        </span>
        <button
          type="button"
          onClick={() => {
            setQuery("");
            setBrowsing(true);
          }}
          className="text-sm font-medium text-primary shrink-0"
        >
          Change
        </button>
      </div>
    );
  }

  return (
    <div data-picker="" className="mt-1.5 rounded-lg border border-border">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          id={id}
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          placeholder={loading ? "Loading banks..." : "Search for your bank"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // Enter picks the only match rather than submitting the form.
            if (e.key === "Enter") {
              e.preventDefault();
              if (matches.length === 1) {
                onChange(matches[0].code);
                setBrowsing(false);
              }
            }
          }}
          className="pl-9 border-0 border-b rounded-b-none shadow-none focus-visible:ring-0"
        />
      </div>
      <ul role="listbox" aria-label="Banks" className="max-h-56 overflow-y-auto overscroll-contain py-1">
        {loading ? (
          <li className="flex justify-center py-4">
            <Loader2 className="w-4 h-4 animate-spin text-primary" />
          </li>
        ) : matches.length ? (
          matches.map((bank) => (
            <li key={bank.code}>
              <button
                type="button"
                role="option"
                aria-selected={bank.code === value}
                onClick={() => {
                  onChange(bank.code);
                  setBrowsing(false);
                }}
                className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left text-sm text-foreground hover:bg-muted"
              >
                <span className="truncate">{bank.name}</span>
                {bank.code === value && <Check className="w-4 h-4 text-primary shrink-0" />}
              </button>
            </li>
          ))
        ) : (
          <li className="px-3 py-4 text-sm text-muted-foreground">No bank matches &ldquo;{query}&rdquo;.</li>
        )}
      </ul>
    </div>
  );
}

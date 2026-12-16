"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import TalentCard, { TalentCardSkeleton } from "@/components/talent/TalentCard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { posterFont } from "@/lib/poster-font";
import styles from "./browse.module.css";

const EMPTY_FILTERS = { genre: "", instrument: "", location: "", sort_by: "" };

function activeFilterCount(filters) {
  return Object.values(filters).filter(Boolean).length;
}

function buildQuery(filters) {
  const params = new URLSearchParams();
  if (filters.genre) params.set("genre", filters.genre);
  if (filters.instrument) params.set("instrument", filters.instrument);
  if (filters.location) params.set("location", filters.location);
  if (filters.sort_by) params.set("sort_by", filters.sort_by);
  return params.toString();
}

export default function BrowseTalents() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  const filterCount = activeFilterCount(filters);

  const { data: musicians, isLoading } = useQuery({
    queryKey: ["musicians", filters],
    queryFn: () => apiGet(`/musicians?${buildQuery(filters)}`),
  });

  return (
    <div className={`${styles.page} ${posterFont.className}`}>
      <section className={styles.hero}>
        <div className={styles.panel} aria-hidden="true">
          <span className={styles.mark} />
          <span className={styles.performers} />
        </div>

        <div className={styles.copy}>
          <h1>Browse Talent</h1>
          <p>Find the perfect talent for your next event.</p>

          <div className={styles.controls}>
            <label className={styles.search}>
              <Search aria-hidden="true" />
              <input
                aria-label="Search by genre"
                placeholder="Search by genre — e.g. Afrobeats"
                value={filters.genre}
                onChange={(e) => setFilters({ ...filters, genre: e.target.value })}
              />
            </label>
            <Popover open={filterPopoverOpen} onOpenChange={setFilterPopoverOpen}>
              <PopoverTrigger className={styles.filtersButton}>
                <SlidersHorizontal aria-hidden="true" />
                Filters
                {filterCount > 0 && <span className={styles.count}>{filterCount}</span>}
              </PopoverTrigger>
              <PopoverContent align="end" sideOffset={8} className={`${styles.popover} ${posterFont.className}`}>
                <div className={styles.popoverHead}>
                  <p>Filters</p>
                  {filterCount > 0 && (
                    <button type="button" onClick={() => setFilters({ ...EMPTY_FILTERS, genre: filters.genre })}>
                      <X aria-hidden="true" />
                      Clear
                    </button>
                  )}
                </div>
                <div>
                  <Label htmlFor="filter-instrument">Instrument</Label>
                  <Input
                    id="filter-instrument"
                    placeholder="e.g. Guitar"
                    value={filters.instrument}
                    onChange={(e) => setFilters({ ...filters, instrument: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="filter-location">Location</Label>
                  <Input
                    id="filter-location"
                    placeholder="e.g. Lagos"
                    value={filters.location}
                    onChange={(e) => setFilters({ ...filters, location: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="filter-sort">Sort by</Label>
                  <Select value={filters.sort_by} onValueChange={(v) => setFilters({ ...filters, sort_by: v })}>
                    <SelectTrigger id="filter-sort" className="w-full">
                      <SelectValue placeholder="Sort by" />
                    </SelectTrigger>
                    <SelectContent className={`${styles.options} ${posterFont.className}`}>
                      <SelectItem value="rating">Top Rated</SelectItem>
                      <SelectItem value="experience">Most Experienced</SelectItem>
                      <SelectItem value="newest">Newest</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <button type="button" className={styles.show} onClick={() => setFilterPopoverOpen(false)}>
                  Show results
                </button>
              </PopoverContent>
            </Popover>
          </div>
        </div>
      </section>

      <section className={styles.results} aria-label="Talent" aria-busy={isLoading}>
        {isLoading ? (
          <div className={styles.grid}>
            {Array.from({ length: 12 }).map((_, i) => (
              <TalentCardSkeleton key={i} />
            ))}
          </div>
        ) : musicians?.length ? (
          <div className={styles.grid}>
            {musicians.map((musician, index) => (
              <TalentCard key={musician.id} musician={musician} index={index} />
            ))}
          </div>
        ) : (
          <p className={styles.empty}>No Talent match your search yet.</p>
        )}
      </section>
    </div>
  );
}

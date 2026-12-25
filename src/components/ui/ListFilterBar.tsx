"use client";

import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ListFilterBar({
  search,
  onSearchChange,
  searchPlaceholder = "Search...",
  fromDate,
  onFromDateChange,
  toDate,
  onToDateChange,
  hasMore,
  loadingMore,
  onLoadMore,
  countLabel,
}: {
  search: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  fromDate?: string;
  onFromDateChange?: (val: string) => void;
  toDate?: string;
  onToDateChange?: (val: string) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  countLabel?: string;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-[var(--q-ink-subtle)]"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="pl-8"
          />
        </div>
        {onFromDateChange ? (
          <Input
            type="date"
            aria-label="From date"
            value={fromDate ?? ""}
            onChange={(e) => onFromDateChange(e.target.value)}
            className="w-40"
          />
        ) : null}
        {onToDateChange ? (
          <Input
            type="date"
            aria-label="To date"
            value={toDate ?? ""}
            onChange={(e) => onToDateChange(e.target.value)}
            className="w-40"
          />
        ) : null}
        {countLabel ? (
          <span className="ml-auto font-mono text-xs text-[var(--q-ink-subtle)]">{countLabel}</span>
        ) : null}
      </div>

      {hasMore && onLoadMore ? (
        <div className="flex justify-center pt-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loadingMore}
            onClick={onLoadMore}
          >
            {loadingMore ? "Loading..." : "Load More"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

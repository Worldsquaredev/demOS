'use client';

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Filter, ArrowDownUp } from "lucide-react";

const ELECTION_STATUS_OPTIONS = [
  { value: "all", label: "All Statuses" },
  { value: "upcoming", label: "Upcoming" },
  { value: "active", label: "Active" },
  { value: "nomination", label: "Accepting Nominations" },
  { value: "voting", label: "Voting Open" },
  { value: "completed", label: "Completed" },
  { value: "draft", label: "My Drafts" },
];

const SORT_OPTIONS = [
  { value: "newest", label: "Newest First" },
  { value: "oldest", label: "Oldest First" },
  { value: "votes", label: "Most Votes" },
  { value: "candidates", label: "Most Candidates" },
];

interface ElectionFiltersProps {
  status: string;
  sortBy: string;
  onStatusChange: (value: string) => void;
  onSortChange: (value: string) => void;
}

export function ElectionFilters({
  status,
  sortBy,
  onStatusChange,
  onSortChange,
}: ElectionFiltersProps) {
  const [isStatusOpen, setIsStatusOpen] = useState(false);
  const [isSortOpen, setIsSortOpen] = useState(false);

  const selectedStatusLabel = ELECTION_STATUS_OPTIONS.find(
    (option) => option.value === status
  )?.label || "Status";

  const selectedSortLabel = SORT_OPTIONS.find(
    (option) => option.value === sortBy
  )?.label || "Sort";

  return (
    <div className="flex gap-2">
      <DropdownMenu open={isStatusOpen} onOpenChange={setIsStatusOpen}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="gap-1">
            <Filter className="h-4 w-4" />
            <span className="hidden sm:inline">{selectedStatusLabel}</span>
            <span className="sr-only">Filter by status</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuRadioGroup
            value={status}
            onValueChange={(value) => {
              onStatusChange(value);
              setIsStatusOpen(false);
            }}
          >
            {ELECTION_STATUS_OPTIONS.map((option) => (
              <DropdownMenuRadioItem
                key={option.value}
                value={option.value}
                className="cursor-pointer"
              >
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu open={isSortOpen} onOpenChange={setIsSortOpen}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="gap-1">
            <ArrowDownUp className="h-4 w-4" />
            <span className="hidden sm:inline">{selectedSortLabel}</span>
            <span className="sr-only">Sort by</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuRadioGroup
            value={sortBy}
            onValueChange={(value) => {
              onSortChange(value);
              setIsSortOpen(false);
            }}
          >
            {SORT_OPTIONS.map((option) => (
              <DropdownMenuRadioItem
                key={option.value}
                value={option.value}
                className="cursor-pointer"
              >
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

'use client';

import { Loader2, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';

/** Search box for a server-paged table; shows a spinner while the search is on its way. */
export function TableSearch({
  value,
  onChange,
  busy,
  placeholder,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  busy: boolean;
  placeholder: string;
  label: string;
}) {
  return (
    <div className="relative max-w-sm">
      <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        className="pl-8 pr-8"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
      />
      {busy && (
        <Loader2
          className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground"
          aria-label="Searching"
        />
      )}
    </div>
  );
}

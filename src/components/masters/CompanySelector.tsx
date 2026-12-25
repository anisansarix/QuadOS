"use client";

import { usePathname, useRouter } from "next/navigation";

import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

export function CompanySelector({
  companies,
  selectedCompanyId,
}: {
  companies: Array<{ id: string; name: string }>;
  selectedCompanyId: string;
}) {
  const router = useRouter();
  const pathname = usePathname();

  if (companies.length <= 1) {
    return null;
  }

  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="masters-company-selector" className="text-xs text-[var(--q-ink-subtle)]">
        Company
      </Label>
      <Select
        id="masters-company-selector"
        value={selectedCompanyId}
        onChange={(e) => {
          router.push(`${pathname}?companyId=${encodeURIComponent(e.target.value)}`);
        }}
        className="w-52"
      >
        {companies.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
    </div>
  );
}

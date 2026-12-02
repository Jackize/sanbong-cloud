"use client";

import { useRouter } from "next/navigation";
import { inputCls } from "@/components/fields";

export function VenueSelect({
  venues,
  value,
  allowNew = false,
}: {
  venues: { id: string; name: string }[];
  value: string;
  allowNew?: boolean;
}) {
  const router = useRouter();
  return (
    <select
      aria-label="Cơ sở"
      value={value}
      onChange={(e) => router.push(`?venue=${e.target.value}`)}
      className={`${inputCls} max-w-xs`}
    >
      {venues.map((v) => (
        <option key={v.id} value={v.id}>
          {v.name}
        </option>
      ))}
      {allowNew ? <option value="new">+ Thêm cơ sở</option> : null}
    </select>
  );
}

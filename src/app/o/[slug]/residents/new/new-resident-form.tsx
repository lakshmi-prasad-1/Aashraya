"use client";

import { useState } from "react";
import { createResident } from "@/features/residents/actions";
import { CustomFieldInputs, ResidentFields, type ResidentTypeOption } from "@/features/residents/form-fields";
import type { FieldDef } from "@/features/residents/custom-fields";
import { ActionForm, Select, SubmitButton } from "@/components/ui";

type Building = { id: string; name: string };
export type FreeBed = { bed_id: string; building_id: string; floor_label: string; room_label: string; bed_label: string };

export function NewResidentForm({
  slug, buildings, types, defs, freeBeds, today,
}: { slug: string; buildings: Building[]; types: ResidentTypeOption[]; defs: FieldDef[]; freeBeds: FreeBed[]; today: string }) {
  const [buildingId, setBuildingId] = useState(buildings[0]?.id ?? "");
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  const type = types.find((t) => t.id === typeId);
  const beds = freeBeds.filter((b) => b.building_id === buildingId);

  return (
    <ActionForm action={createResident} hidden={{ slug }} className="space-y-4">
      <Select label="Building" name="buildingId" value={buildingId} onChange={(e) => setBuildingId(e.target.value)}>
        {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </Select>

      <div onChange={(e) => {
        const t = e.target as unknown as HTMLSelectElement;
        if (t.name === "residentTypeId") setTypeId(t.value);
      }} className="space-y-3">
        <ResidentFields types={types} today={today} />
      </div>

      <CustomFieldInputs defs={defs} />

      {type?.includes_stay ? (
        <Select label="Give a bed now (optional, you can do it later)" name="bedId" defaultValue="">
          <option value="">Don&apos;t assign a bed yet</option>
          {beds.map((b) => (
            <option key={b.bed_id} value={b.bed_id}>{b.floor_label} · Room {b.room_label} · Bed {b.bed_label}</option>
          ))}
        </Select>
      ) : (
        <p className="text-sm text-zinc-500">This resident type has no accommodation, so no bed is needed.</p>
      )}
      {type?.includes_stay && beds.length === 0 ? <p className="text-sm text-amber-700">No free beds in this building right now.</p> : null}

      <SubmitButton pendingText="Saving…">Save resident</SubmitButton>
    </ActionForm>
  );
}

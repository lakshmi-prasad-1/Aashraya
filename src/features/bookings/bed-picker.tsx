"use client";

import { useEffect, useState } from "react";
import { Select } from "@/components/ui";
import { findFreeBeds, type FreeBed } from "./actions";

/** A list of the beds that are free for the chosen dates. It reloads whenever the building or the dates change. */
export function BedPicker({ buildingId, from, to, reservationId, residentId, initialBedId = "", label = "Bed" }: {
  buildingId: string; from: string; to?: string | null; reservationId?: string; residentId?: string; initialBedId?: string; label?: string;
}) {
  const key = [buildingId, from, to ?? ""].join("|");
  const [loaded, setLoaded] = useState<{ key: string; beds: FreeBed[]; error?: string } | null>(null);
  const [bedId, setBedId] = useState(initialBedId);

  useEffect(() => {
    if (!buildingId || !from) return;
    let current = true;   // an older answer must never replace a newer one
    findFreeBeds({ buildingId, from, to: to || null, reservationId, residentId })
      .then((r) => { if (current) setLoaded({ key, ...r }); })
      .catch(() => { if (current) setLoaded({ key, beds: [], error: "Could not load the beds. Check your internet and try again." }); });
    return () => { current = false; };
  }, [key, buildingId, from, to, reservationId, residentId]);

  const ready = loaded?.key === key;
  const beds = ready ? loaded.beds : [];
  const chosen = beds.some((b) => b.id === bedId) ? bedId : "";
  const hint = !from ? "Choose the date first." : !ready ? "Looking for free beds…" : loaded.error ?? (beds.length === 0 ? "No bed is free for these dates." : `${beds.length} free for these dates`);

  return (
    <Select label={label} name="bedId" value={chosen} onChange={(e) => setBedId(e.target.value)} required hint={hint}>
      <option value="" disabled>Choose a free bed…</option>
      {beds.map((b) => <option key={b.id} value={b.id}>{b.name}{b.note ? ` (${b.note})` : ""}</option>)}
    </Select>
  );
}

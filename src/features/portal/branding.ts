import "server-only";
import { cache } from "react";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const brandingSchema = z.object({
  org_id: z.string(), org_logo: z.string().nullable(), building_id: z.string(), building_logo: z.string().nullable(),
});

/** The signed-in resident's organization and building with their logo versions. Null for anyone who is not a resident. Cached per request. */
export const getBranding = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_branding");
  if (error || !data) return null;
  const parsed = brandingSchema.safeParse(data);
  if (!parsed.success) return null;
  const b = parsed.data;
  return { orgId: b.org_id, orgLogo: b.org_logo, buildingId: b.building_id, buildingLogo: b.building_logo };
});

import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { parseMess, type Mess } from "@/features/mess/menu";

/** The resident's food for the next 7 days, in the building they live in now. Null when it is not shared or there is no menu. */
export const getMyMess = cache(async (): Promise<Mess | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_mess", { p_days: 7 });
  if (error) { if (error.code !== "42501") console.error("my_mess failed", error); return null; }
  const mess = parseMess(data);
  return mess && mess.days.some((d) => d.meals.length > 0) ? mess : null;
});

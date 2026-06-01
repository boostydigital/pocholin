import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const form = await request.formData();
  const fieldId = form.get("response_custom_field_id")?.toString().trim();
  const enabled = form.get("publishing_enabled") === "on";
  const agentEnabled = form.get("agent_enabled") === "on";
  const bypassReview = form.get("bypass_review") === "on" && enabled;
  const autoMode = form.get("auto_reply_mode")?.toString() ?? "auto";

  // Pocholin: un salesbot por canal
  const botWa = form.get("salesbot_wa_id")?.toString().trim();
  const botIg = form.get("salesbot_ig_id")?.toString().trim();
  const botFb = form.get("salesbot_fb_id")?.toString().trim();
  const botTt = form.get("salesbot_tt_id")?.toString().trim();

  const update = {
    response_custom_field_id: fieldId ? Number(fieldId) : 805149,
    salesbot_wa_id: botWa ? Number(botWa) : null,
    salesbot_ig_id: botIg ? Number(botIg) : null,
    salesbot_fb_id: botFb ? Number(botFb) : null,
    salesbot_tt_id: botTt ? Number(botTt) : null,
    publishing_enabled: enabled,
    agent_enabled: agentEnabled,
    bypass_review: bypassReview,
    auto_reply_mode: autoMode === "review_only" ? "review_only" : "auto",
  };

  const { error } = await supabase.from("kommo_publish_config").update(update).eq("is_active", true);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.redirect(new URL("/settings?saved=1", request.url), { status: 303 });
}

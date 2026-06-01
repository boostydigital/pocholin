import { createSupabaseServerClient } from "@/lib/supabase/server";
import { MobileNav, SidebarNav } from "./nav";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { count: alertsCount } = await supabase
    .from("alerts")
    .select("*", { count: "exact", head: true })
    .is("acknowledged_at", null);

  const email = user?.email ?? "";
  const alerts = alertsCount ?? 0;

  return (
    <div className="flex h-dvh overflow-hidden bg-neutral-50">
      <SidebarNav email={email} alertsCount={alerts} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileNav email={email} alertsCount={alerts} />
        <main className="flex-1 min-w-0 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}

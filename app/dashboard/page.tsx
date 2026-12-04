import { createClient } from "@/lib/supabase/server";
import ProviderSummary from "@/components/dashboard/ProviderSummary";
import ClientSummary from "@/components/dashboard/ClientSummary";
import { rolEfectivo } from "@/lib/admin/vista";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ a?: string; t?: string }>;
}) {
  const sp = await searchParams;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null; // el layout ya redirige a /login antes de esto

  const { data: profile } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .single();

  if ((await rolEfectivo(user.email, profile?.role)) === "provider") {
    return <ProviderSummary userId={user.id} sp={sp} />;
  }

  return <ClientSummary userId={user.id} />;
}

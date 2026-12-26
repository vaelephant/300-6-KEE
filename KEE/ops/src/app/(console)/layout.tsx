import { redirect } from "next/navigation";
import { ConsoleShell } from "@/components/ConsoleShell";
import { requireOpsAdmin } from "@/server/auth";
import { OpsError } from "@/server/errors";

export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  let displayName = "";
  try {
    const admin = await requireOpsAdmin();
    displayName = admin.displayName;
  } catch (error) {
    if (error instanceof OpsError && error.status === 403) redirect("/login?reason=forbidden");
    if (error instanceof OpsError && error.status === 503) redirect("/login?reason=unavailable");
    redirect("/login?reason=expired");
  }
  return <ConsoleShell displayName={displayName}>{children}</ConsoleShell>;
}

import { cookies } from "next/headers";
import { authenticateToken, SESSION_COOKIE } from "@/lib/auth";
import { getWorkspace } from "@/lib/services/commerce";
import GenieApp from "@/components/genie-app";
import { landingWorkspace } from "@/lib/landing";
export const dynamic = "force-dynamic";
export default async function HomePage() {
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  let initialWorkspace = landingWorkspace();
  if (cookie) {
    try {
      const identity = await authenticateToken(cookie);
      initialWorkspace = await getWorkspace(identity.user.id);
    } catch { /* An expired cookie can still explore as a guest. */ }
  }
  return <GenieApp initialWorkspace={initialWorkspace}/>;
}

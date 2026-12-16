import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { DemoOnly, siteOrigin } from "../gate";
import PracticeShell from "@/app/components/practice/practice-shell";
import { PrivacySettingsView } from "@/app/components/practice/data-rights-views";
import { LoadFailed, PageSkeleton, resolvePractice } from "@/app/components/practice/practice-gate";
import { logError } from "@/app/lib/log";
import { contactFromSettings, getPrivacySettings } from "@/app/lib/server/data-rights";
import { isAdmin } from "@/app/lib/server/practice-data";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";

export const metadata = { title: "Privacy settings" };

export default function PrivacySettingsPage() {
  if (!TENANCY_ENABLED) return <DemoOnly />;
  return (
    <PracticeShell active="privacy">
      <Suspense fallback={<PageSkeleton />}>
        <Settings />
      </Suspense>
    </PracticeShell>
  );
}

async function Settings() {
  const gate = await resolvePractice("/data-requests/settings");
  if ("fallback" in gate) return gate.fallback;
  const { practice } = gate;
  const loaded = await Promise.all([getPrivacySettings(practice), siteOrigin()]).catch((error) => {
    unstable_rethrow(error);
    logError("privacy.settings_load_failed", error, { tenant_id: practice.tenantId });
    return null;
  });
  if (!loaded) return <LoadFailed what="privacy settings" />;
  const [settings, origin] = loaded;
  return <PrivacySettingsView settings={settings} contact={contactFromSettings(settings)} origin={origin} canEdit={isAdmin(practice)} />;
}

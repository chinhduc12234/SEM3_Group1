"use client";

import { DashboardHeading } from "@/shared/dashboard/DashboardUI";
import { useWorkspace } from "@/features/organizations/workspace/WorkspaceContext";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import OrganizationLegalChanges from "@/features/organizations/legal/OrganizationLegalChanges";
export default function WorkspaceLegalScreen() {
  const { data } = useWorkspace();
  if (!data.canManageMembers)
    return (
      <LocalizedTree>
        <p className="notice">Chỉ OWNER được quản lý hồ sơ pháp lý.</p>
      </LocalizedTree>
    );
  return (
    <LocalizedTree>
      <>
        <DashboardHeading title="Hồ sơ pháp lý" />
        <OrganizationLegalChanges id={data.id} canRequest />
      </>
    </LocalizedTree>
  );
}

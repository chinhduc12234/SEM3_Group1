"use client";
import { useWorkspace } from "@/features/organizations/workspace/WorkspaceContext";
import WorkspaceMembers from "@/features/organizations/workspace/members/WorkspaceMembers";
import OwnerPersonnelWorkload from "./OwnerPersonnelWorkload";
export default function WorkspaceMembersScreen() {
  const { data, reload } = useWorkspace();
  return (
    <><WorkspaceMembers
      id={data.id}
      canManage={data.canManageMembers}
      inviteRoles={data.invitableRoles}
      ownerStats={data.statistics}
      onChange={reload}
      heading="h1"
    />
    {data.roles.includes("OWNER") && <OwnerPersonnelWorkload id={data.id} />}
    </>
  );
}

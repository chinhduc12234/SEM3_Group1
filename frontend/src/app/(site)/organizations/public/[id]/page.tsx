import { notFound } from "next/navigation";
import PublicOrganizationScreen from "@/features/organizations/screens/PublicOrganizationScreen";

export default async function PublicOrganizationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) notFound();
  return <PublicOrganizationScreen key={id} id={id} />;
}

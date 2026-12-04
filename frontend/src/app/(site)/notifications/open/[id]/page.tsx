import NotificationOpenScreen from "@/features/notifications/inbox/NotificationOpenScreen";

export default async function NotificationOpenPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <NotificationOpenScreen id={id} />;
}

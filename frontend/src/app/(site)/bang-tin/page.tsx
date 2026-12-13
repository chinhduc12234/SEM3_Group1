import type { Metadata } from "next";
import CommunityFeed from "@/features/public-site/feed/CommunityFeed";

export const metadata: Metadata = { title: "Bảng tin | Give-AID" };

export default function FeedPage() {
  return <CommunityFeed />;
}

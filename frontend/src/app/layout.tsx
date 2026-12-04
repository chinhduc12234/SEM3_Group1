import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import "@/shared/styles/globals.css";
import "@/shared/styles/site-theme.css";
import { AuthProvider } from "@/features/auth/components/AuthProvider";
import NotificationProvider from "@/features/notifications/components/NotificationProvider";
import { LocaleProvider } from "@/shared/i18n/LocaleProvider";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import { AutomaticTranslation } from "@/shared/i18n/AutomaticTranslation";
import { detectLocale } from "@/shared/i18n/translate";
import AppToaster from "@/shared/ui/AppToaster";

async function getRequestLocale() {
  const cookieStore = await cookies();
  const saved = cookieStore.get("giveaid-locale")?.value;
  if (saved === "en" || saved === "vi") return saved;
  return detectLocale((await headers()).get("accept-language") ?? "");
}

export async function generateMetadata(): Promise<Metadata> {
  const isEnglish = (await getRequestLocale()) === "en";
  return {
    title: "Give-AID",
    other: { google: "notranslate" },
    description: isEnglish
      ? "Give-AID connects caring people with community organizations and causes."
      : "Give-AID kết nối những tấm lòng với các tổ chức và hoạt động vì cộng đồng.",
    openGraph: {
      title: "Give-AID",
      description: isEnglish
        ? "Discover community campaigns, organizations, and ways to get involved."
        : "Khám phá chiến dịch cộng đồng, tổ chức và những cách cùng chung tay.",
    },
    icons: {
      icon: "/giveaid-favicon.png",
    },
  };
}

// The root layout is the shared document shell for all public and dashboard pages.
export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const initialLocale = await getRequestLocale();
  return (
    <html lang={initialLocale} data-scroll-behavior="smooth">
      <body>
        <LocaleProvider initialLocale={initialLocale}>
          <AutomaticTranslation />
          <AppToaster />
          <AuthProvider>
            <NotificationProvider><LocalizedTree>{children}</LocalizedTree></NotificationProvider>
          </AuthProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}

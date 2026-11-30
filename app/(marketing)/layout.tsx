import { SiteHeader, SiteFooter } from "@/components/site-chrome";
import { CookieConsent } from "@/components/cookie-consent";

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
      <CookieConsent />
    </>
  );
}

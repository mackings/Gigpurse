"use client";

import { Suspense, useEffect } from "react";
import { usePathname } from "next/navigation";
import NavBar from "@/components/NavBar";
import SideRail from "@/components/SideRail";
import { useCurrentUser } from "@/hooks/use-current-user";
import Footer from "@/components/Footer";
import { isContractRoute, isJobBoardRoute, isPaymentReturnRoute } from "@/lib/job-routes";
import { AUTH_ROUTES } from "@/components/auth/auth-routes";

const NO_CHROME_ROUTES = ["/role-selection"];
const PUBLIC_ROUTES_WITH_FOOTER = ["/", "/browse", "/pricing"];
const REDESIGNED_ROUTES = ["/", "/browse", "/pricing", "/onboarding", "/messages", "/wallet", "/jobs/post", "/disputes", "/terms", ...AUTH_ROUTES];

// window.history.length is useless for "is there somewhere to go back to" —
// Chromium seeds an about:blank entry in every fresh tab, so it reads >1
// even on a visitor's very first page load. Track real in-app navigations
// ourselves instead, so pages with a "Back" button (e.g. talent profiles)
// can tell a direct/shared link apart from an actual click-through.
export function hasInAppHistory() {
  if (typeof window === "undefined") return false;
  return parseInt(sessionStorage.getItem("gp_nav_count") || "0", 10) > 1;
}

// Signed-in client and talent accounts get the side rail on wider screens.
// The choice is remembered, so the next visit lays the page out for it
// before anything loads (see the script in app/layout.js).
const RAIL_KEY = "gp_rail";

export default function SiteChrome({ children }) {
  const pathname = usePathname();
  const { user, isLoading } = useCurrentUser();
  const isStaff = user?.role === "admin" || user?.role === "moderator";
  const hasRail = !!user && !isStaff;
  // Pages a signed-in account is sent away from keep the top bar.
  const railRoute = !AUTH_ROUTES.includes(pathname) && pathname !== "/";

  useEffect(() => {
    if (isLoading) return;
    try {
      if (hasRail) localStorage.setItem(RAIL_KEY, "1");
      else localStorage.removeItem(RAIL_KEY);
    } catch {
      // Private browsing: the rail just appears once the account loads.
    }
    if (hasRail) document.documentElement.dataset.rail = "";
    else delete document.documentElement.dataset.rail;
  }, [hasRail, isLoading]);

  const isRedesigned = REDESIGNED_ROUTES.includes(pathname) || pathname.startsWith("/talent/") || pathname.startsWith("/profile") || isJobBoardRoute(pathname) || isContractRoute(pathname) || isPaymentReturnRoute(pathname) || pathname === "/dashboard/client";
  const showChrome = !NO_CHROME_ROUTES.includes(pathname);
  const showFooter =
    PUBLIC_ROUTES_WITH_FOOTER.includes(pathname) || pathname.startsWith("/talent/");

  useEffect(() => {
    const count = parseInt(sessionStorage.getItem("gp_nav_count") || "0", 10);
    sessionStorage.setItem("gp_nav_count", String(count + 1));
  }, [pathname]);

  if (!showChrome) {
    return <>{children}</>;
  }

  // Redesigned pages run on a single accent: orange in light mode, amber in dark.
  const accent = isRedesigned ? "dark:[--primary:#faaa1f] dark:[--ring:#faaa1f]" : "";

  return (
    <div data-chrome="" data-norail={railRoute ? undefined : ""} className={`min-h-screen bg-background ${accent}`}>
      {hasRail && railRoute && (
        <Suspense>
          <SideRail user={user} />
        </Suspense>
      )}
      <div className="min-h-screen min-w-0 flex flex-col">
        <NavBar />
        <main className="flex-1">{children}</main>
        {/* The homepage has no cream in dark mode either. */}
        {showFooter && <Footer poster={isRedesigned} white={pathname === "/"} />}
      </div>
    </div>
  );
}

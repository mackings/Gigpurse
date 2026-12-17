"use client";

import { isContractRoute, isJobBoardRoute, isPaymentReturnRoute } from "@/lib/job-routes";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useRealtime } from "@/lib/RealtimeProvider";
import { signOut } from "@/lib/client-session";
import { Button } from "@/components/ui/button";
import ThemeToggle from "@/components/ThemeToggle";
import { AUTH_ROUTES } from "@/components/auth/auth-routes";
import styles from "./NavBar.module.css";
import NotificationBell from "@/components/notifications/NotificationBell";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Menu,
  X,
  User,
  UserCog,
  LogOut,
  LayoutDashboard,
  Search,
  MessageCircle,
  Wallet,
  Briefcase,
  FolderOpen,
  ClipboardList,
  CalendarCheck,
  Handshake,
  ShieldAlert,
  ShieldCheck,
  Tag,
} from "lucide-react";

export default function NavBar() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const { user, isLoading, isAuthenticated } = useCurrentUser();
  const { unreadMessageCount } = useRealtime();
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();

  // NavBar lives in the shared layout and never remounts between routes, so
  // isMenuOpen otherwise survives a client-side navigation — e.g. open the
  // mobile menu, tap "Sign in", log in, land on /jobs with the drawer still
  // covering the page. Closing on every route change is a hard guarantee,
  // not dependent on every link inside the drawer remembering to do it.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsMenuOpen(false);
  }, [pathname]);

  // On redesigned pages the bar lies straight on the hero until the page scrolls.
  // Signed-in visitors never see the homepage's hero, so they keep the regular bar there.
  const isHomeHero = pathname === "/" && !isAuthenticated;
  const isAuthPage = AUTH_ROUTES.includes(pathname);
  const isPoster = isHomeHero || isAuthPage || ["/browse", "/pricing", "/onboarding", "/messages", "/wallet", "/jobs/post", "/disputes", "/terms"].includes(pathname) || pathname.startsWith("/talent/") || pathname.startsWith("/profile") || isJobBoardRoute(pathname) || isContractRoute(pathname) || isPaymentReturnRoute(pathname) || pathname === "/dashboard/client";
  // No hero to lie on: the bar is always filled, or its white links would vanish.
  const isPlain = pathname === "/terms";
  const [isScrolled, setIsScrolled] = useState(false);
  useEffect(() => {
    if (!isPoster) return;
    const update = () => setIsScrolled(window.scrollY > 16);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [isPoster]);
  const outlined = isPoster ? styles.outlined : "";

  const isTalent = user?.role === "musician";
  // Talent land on the job board, not the stats dashboard — it's their
  // entry point for browsing, saving, and applying to gigs.
  const dashboardUrl = isTalent ? "/jobs" : "/dashboard/client";
  // Talent edit their extended profile through the onboarding wizard;
  // clients get the simpler single-page form at /profile itself.
  const profileHref = isTalent ? "/onboarding" : "/profile";
  // A client's bookings live on their dashboard.
  const bookingsHref = isTalent ? "/profile/bookings" : "/dashboard/client?show=bookings";
  // Moderators only have access to /admin/disputes; admins get the full dashboard.
  const canSeeAdminLink = user?.role === "admin" || user?.role === "moderator";
  const adminHref = user?.role === "moderator" ? "/admin/disputes" : "/admin";
  const adminLabel = user?.role === "moderator" ? "Disputes queue" : "Admin dashboard";
  // Admin/moderator are staff accounts, not client/talent ones — they don't
  // have bookings, a wallet, a portfolio, or a company profile, so none of
  // that nav belongs to them. Their whole nav collapses to "go to the admin
  // area" plus account basics.
  const isStaff = canSeeAdminLink;

  async function handleLogout() {
    await signOut(queryClient);
    router.push("/");
  }

  return (
    <nav
      data-topbar=""
      className={`sticky top-0 z-50 bg-background/90 backdrop-blur-md border-b border-border ${
        isPoster ? `${styles.poster} ${isHomeHero ? styles.overWhite : ""} ${isAuthPage ? styles.overForm : ""} ${isScrolled || isMenuOpen || isPlain ? styles.filled : ""}` : ""
      }`}
    >
      <div className="px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          <Link href={isAuthenticated ? (isStaff ? adminHref : dashboardUrl) : "/"} className="flex items-center">
            {isPoster ? (
              <>
                <Image
                  src="/brand/gigpurse-wordmark-teal.webp"
                  alt="GigPurse"
                  width={1825}
                  height={502}
                  loading="eager"
                  unoptimized
                  className={`h-8 md:h-9 w-auto ${styles.onWhite}`}
                />
                <Image
                  src="/brand/gigpurse-wordmark-white.webp"
                  alt="GigPurse"
                  width={1825}
                  height={502}
                  loading="eager"
                  unoptimized
                  className={`h-8 md:h-9 w-auto ${styles.onDark}`}
                />
              </>
            ) : (
              <>
                <Image
                  src="/brand/gigpurse-wordmark-teal.png"
                  alt="GigPurse"
                  width={140}
                  height={40}
                  priority
                  className="h-7 w-auto dark:hidden"
                />
                <Image
                  src="/brand/gigpurse-wordmark-white-on-black.png"
                  alt="GigPurse"
                  width={140}
                  height={40}
                  priority
                  className="h-7 w-auto hidden dark:block"
                />
              </>
            )}
          </Link>

          <div className="hidden md:flex items-center gap-1">
            <Link
              href="/browse"
              className={`px-3 py-2 rounded-lg text-sm text-muted-foreground hover:text-foreground hover:bg-accent font-medium transition-colors ${styles.first}`}
            >
              Browse Talent
            </Link>
            <Link
              href="/pricing"
              className={`px-3 py-2 rounded-lg text-sm text-muted-foreground hover:text-foreground hover:bg-accent font-medium transition-colors ${styles.second}`}
            >
              Pricing
            </Link>

            {!isLoading && (
              <>
                {isAuthenticated ? (
                  <div className="flex items-center gap-1 ml-2">
                    {isStaff ? (
                      <Link href={adminHref}>
                        <Button variant="ghost" className="gap-2 text-muted-foreground hover:text-foreground">
                          <ShieldCheck className="w-4 h-4" />
                          {adminLabel}
                        </Button>
                      </Link>
                    ) : (
                      <>
                        <Link href={dashboardUrl}>
                          <Button variant="ghost" className="gap-2 text-muted-foreground hover:text-foreground">
                            {isTalent ? <Briefcase className="w-4 h-4" /> : <LayoutDashboard className="w-4 h-4" />}
                            {isTalent ? "Find Gigs" : "Dashboard"}
                          </Button>
                        </Link>

                        <Link href="/messages">
                          <Button variant="ghost" size="icon" className="relative text-muted-foreground hover:text-foreground">
                            <MessageCircle className="w-4 h-4" />
                            {unreadMessageCount > 0 && (
                              <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-primary text-primary-foreground text-[10px] font-semibold flex items-center justify-center">
                                {unreadMessageCount > 9 ? "9+" : unreadMessageCount}
                              </span>
                            )}
                          </Button>
                        </Link>

                        <Link href="/wallet">
                          <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground">
                            <Wallet className="w-4 h-4" />
                          </Button>
                        </Link>
                      </>
                    )}

                    <NotificationBell className="text-muted-foreground hover:text-foreground" />
                    <ThemeToggle className="text-muted-foreground hover:text-foreground" />

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="icon" className="ml-1 rounded-full">
                          <User className="w-4 h-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        <div className="px-2 py-1.5">
                          <p className="text-sm font-medium">{user?.name}</p>
                          <p className="text-xs text-muted-foreground">{user?.email}</p>
                          <p className="text-xs text-primary capitalize mt-0.5 font-medium">{isTalent ? "Talent" : user?.role}</p>
                        </div>
                        <DropdownMenuSeparator />
                        {!isStaff && (
                          <DropdownMenuItem asChild>
                            <Link href={profileHref}>
                              <UserCog className="w-4 h-4 mr-2" />
                              Profile
                            </Link>
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem asChild>
                          <Link href="/pricing">
                            <Tag className="w-4 h-4 mr-2" />
                            Pricing
                          </Link>
                        </DropdownMenuItem>
                        {isTalent && (
                          <DropdownMenuItem asChild>
                            <Link href="/profile/portfolio">
                              <FolderOpen className="w-4 h-4 mr-2" />
                              Portfolio
                            </Link>
                          </DropdownMenuItem>
                        )}
                        {isTalent && (
                          <DropdownMenuItem asChild>
                            <Link href="/jobs?tab=proposals">
                              <ClipboardList className="w-4 h-4 mr-2" />
                              Proposals
                            </Link>
                          </DropdownMenuItem>
                        )}
                        {isTalent && (
                          <DropdownMenuItem asChild>
                            <Link href="/profile/contracts">
                              <Handshake className="w-4 h-4 mr-2" />
                              Contracts
                            </Link>
                          </DropdownMenuItem>
                        )}
                        {!isStaff && (
                          <DropdownMenuItem asChild>
                            <Link href={bookingsHref}>
                              <CalendarCheck className="w-4 h-4 mr-2" />
                              Bookings
                            </Link>
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        {!isStaff && (
                          <DropdownMenuItem asChild>
                            <Link href="/disputes">
                              <ShieldAlert className="w-4 h-4 mr-2" />
                              Disputes
                            </Link>
                          </DropdownMenuItem>
                        )}
                        {canSeeAdminLink && (
                          <DropdownMenuItem asChild>
                            <Link href={adminHref}>
                              <ShieldCheck className="w-4 h-4 mr-2" />
                              {adminLabel}
                            </Link>
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={handleLogout} className="text-destructive focus:text-destructive">
                          <LogOut className="w-4 h-4 mr-2" />
                          Logout
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 ml-2">
                    <ThemeToggle className="text-muted-foreground hover:text-foreground" />
                    <Link href="/login">
                      <Button variant="ghost" className="text-muted-foreground hover:text-foreground">
                        Sign in
                      </Button>
                    </Link>
                    <Link href="/role-selection">
                      <Button className={outlined}>Create account</Button>
                    </Link>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-1 md:hidden">
            {isAuthenticated && <NotificationBell className="text-muted-foreground" />}
            <ThemeToggle className="text-muted-foreground" />
            <button className="p-2 text-foreground" onClick={() => setIsMenuOpen(!isMenuOpen)}>
              {isMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {isMenuOpen && (
        <div className="md:hidden border-t border-border bg-background">
          <div className="px-4 py-4 space-y-1">
            <Link
              href="/browse"
              className="flex items-center gap-2 p-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent"
              onClick={() => setIsMenuOpen(false)}
            >
              <Search className="w-4 h-4" />
              Browse Talent
            </Link>
            <Link
              href="/pricing"
              className="flex items-center gap-2 p-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent"
              onClick={() => setIsMenuOpen(false)}
            >
              <Tag className="w-4 h-4" />
              Pricing
            </Link>

            {isAuthenticated ? (
              <>
                {isStaff ? (
                  <Link
                    href={adminHref}
                    className="flex items-center gap-2 p-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent"
                    onClick={() => setIsMenuOpen(false)}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {adminLabel}
                  </Link>
                ) : (
                  <>
                    <Link
                      href={dashboardUrl}
                      className="flex items-center gap-2 p-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent"
                      onClick={() => setIsMenuOpen(false)}
                    >
                      {isTalent ? <Briefcase className="w-4 h-4" /> : <LayoutDashboard className="w-4 h-4" />}
                      {isTalent ? "Find Gigs" : "Dashboard"}
                    </Link>
                    {isTalent && (
                      <Link
                        href="/jobs?tab=proposals"
                        className="flex items-center gap-2 p-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent"
                        onClick={() => setIsMenuOpen(false)}
                      >
                        <ClipboardList className="w-4 h-4" />
                        Proposals
                      </Link>
                    )}
                    <Link
                      href="/messages"
                      className="flex items-center gap-2 p-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent"
                      onClick={() => setIsMenuOpen(false)}
                    >
                      <MessageCircle className="w-4 h-4" />
                      Messages
                      {unreadMessageCount > 0 && (
                        <span className="ml-auto w-5 h-5 rounded-full bg-primary text-primary-foreground text-[10px] font-semibold flex items-center justify-center">
                          {unreadMessageCount > 9 ? "9+" : unreadMessageCount}
                        </span>
                      )}
                    </Link>
                    <Link
                      href="/wallet"
                      className="flex items-center gap-2 p-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent"
                      onClick={() => setIsMenuOpen(false)}
                    >
                      <Wallet className="w-4 h-4" />
                      Wallet
                    </Link>
                    <Link
                      href={profileHref}
                      className="flex items-center gap-2 p-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent"
                      onClick={() => setIsMenuOpen(false)}
                    >
                      <UserCog className="w-4 h-4" />
                      Profile
                    </Link>
                  </>
                )}
                {isTalent && (
                  <Link
                    href="/profile/portfolio"
                    className="flex items-center gap-2 p-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent"
                    onClick={() => setIsMenuOpen(false)}
                  >
                    <FolderOpen className="w-4 h-4" />
                    Portfolio
                  </Link>
                )}
                {isTalent && (
                  <Link
                    href="/profile/contracts"
                    className="flex items-center gap-2 p-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent"
                    onClick={() => setIsMenuOpen(false)}
                  >
                    <Handshake className="w-4 h-4" />
                    Contracts
                  </Link>
                )}
                {!isStaff && (
                  <Link
                    href={bookingsHref}
                    className="flex items-center gap-2 p-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent"
                    onClick={() => setIsMenuOpen(false)}
                  >
                    <CalendarCheck className="w-4 h-4" />
                    Bookings
                  </Link>
                )}
                {!isStaff && (
                  <Link
                    href="/disputes"
                    className="flex items-center gap-2 p-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent"
                    onClick={() => setIsMenuOpen(false)}
                  >
                    <ShieldAlert className="w-4 h-4" />
                    Disputes
                  </Link>
                )}
                <button
                  onClick={handleLogout}
                  className="flex items-center gap-2 p-2.5 rounded-lg text-destructive hover:bg-accent w-full text-left"
                >
                  <LogOut className="w-4 h-4" />
                  Logout
                </button>
              </>
            ) : (
              <div className="space-y-2 pt-2">
                <Link href="/login" className="block" onClick={() => setIsMenuOpen(false)}>
                  <Button variant="outline" className={`w-full ${outlined}`}>
                    Sign in
                  </Button>
                </Link>
                <Link href="/role-selection" className="block" onClick={() => setIsMenuOpen(false)}>
                  <Button className={`w-full ${outlined}`}>Create account</Button>
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}

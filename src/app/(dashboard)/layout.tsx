"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useUser, UserButton } from "@clerk/nextjs";
import { DashboardNavigationEnhancer } from "@/components/layout/DashboardNavigationEnhancer";
import { MadeByCredit } from "@/components/layout/MadeByCredit";
import { FigmaIcon, FigmaIconName, FigmaLogo } from "@/components/ui/FigmaIcon";
import { fetchBankEntriesCached, getCachedVaultSnapshot, setClientCacheUserScope } from "@/lib/cache/vaultClientCache";
import { X, MessageSquareText, Briefcase, Mail, UploadCloud, Lock, User } from "lucide-react";

const navItems: Array<{
  label: string;
  mobileLabel?: string;
  href: string;
  icon: FigmaIconName;
  badge?: boolean;
}> = [
  { label: "Overview", mobileLabel: "Home", href: "/", icon: "grid" },
  { label: "Career Vault", mobileLabel: "Vault", href: "/bank", icon: "bank", badge: true },
  { label: "Chat w/ Skills", href: "/chat", icon: "message" },
  { label: "Target a job", mobileLabel: "Tailor", href: "/jobs", icon: "target" },
  { label: "My resumes", mobileLabel: "Resumes", href: "/resumes", icon: "file" },
  { label: "Profile", href: "/profile", icon: "user" },
];

const MORE_MENU_ITEMS: Array<{
  title: string;
  subtitle: string;
  href: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  {
    title: "Interview Coach",
    subtitle: "Practice role questions grounded in your projects",
    href: "/chat",
    Icon: MessageSquareText,
  },
  {
    title: "Applications Tracker",
    subtitle: "Track stages, deadlines & follow-up drafts",
    href: "/applications",
    Icon: Briefcase,
  },
  {
    title: "Cover Letters",
    subtitle: "Write honest role-matched cover letters",
    href: "/cover-letters",
    Icon: Mail,
  },
  {
    title: "Profile & Links",
    subtitle: "Edit GitHub, LinkedIn, website & bio",
    href: "/profile",
    Icon: User,
  },
  {
    title: "Import Resume",
    subtitle: "Parse an existing PDF/DOCX into your Vault",
    href: "/bank/intake",
    Icon: UploadCloud,
  },
  {
    title: "Workspace Settings",
    subtitle: "Default template, page size & privacy",
    href: "/settings",
    Icon: Lock,
  },
];

function isRouteActive(pathname: string | null, href: string) {
  if (!pathname) return false;
  if (href === "/") return pathname === "/";
  if (href === "/bank") return pathname === "/bank" || pathname.startsWith("/bank/");
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user } = useUser();
  const [factCount, setFactCount] = useState<number>(0);
  const [mounted, setMounted] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  useEffect(() => {
    setClientCacheUserScope(user?.id);
  }, [user?.id]);

  useEffect(() => {
    setMoreMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    setMounted(true);
    const computeCount = (items: Array<{ bullets?: Array<unknown> }>) =>
      items.reduce(
        (acc, entry) => acc + Math.max(1, entry.bullets?.length || 1),
        0,
      );

    const cached = getCachedVaultSnapshot();
    if (cached?.items) {
      setFactCount(computeCount(cached.items));
    }

    fetchBankEntriesCached()
      .then((snapshot) => {
        setFactCount(computeCount(snapshot.items));
      })
      .catch(() => {});
  }, []);

  const now = new Date();
  const dateStr = mounted
    ? now
        .toLocaleDateString("en-US", {
          weekday: "long",
          day: "numeric",
          month: "short",
        })
        .toUpperCase()
    : "TODAY";
  const hour = now.getHours();
  const greeting = !mounted
    ? "Welcome"
    : hour < 12
      ? "Good morning"
      : hour < 18
        ? "Good afternoon"
        : "Good evening";
  const firstName = user?.firstName || "there";

  const isEditorRoute = Boolean(pathname?.startsWith("/resumes/") && pathname?.endsWith("/edit"));
  const isMoreMenuRoute =
    !isRouteActive(pathname, "/") &&
    !(pathname === "/bank") &&
    !isRouteActive(pathname, "/jobs") &&
    !isRouteActive(pathname, "/resumes");

  const mobileTabs: Array<{
    label: string;
    href: string;
    icon: FigmaIconName;
    badge?: boolean;
  }> = [
    { label: "Home", href: "/", icon: "grid" },
    { label: "Vault", href: "/bank", icon: "bank", badge: true },
    { label: "Tailor", href: "/jobs", icon: "target" },
    { label: "Resumes", href: "/resumes", icon: "file" },
  ];

  return (
    <div className="dashboard" data-editor-route={isEditorRoute ? "true" : undefined}>
      {/* Figma Sidebar */}
      <aside className="sidebar">
        <FigmaLogo inverse onClick={() => {}} />

        <nav aria-label="Sidebar navigation">
          {navItems.map(({ label, href, icon, badge }) => {
            const active = isRouteActive(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                className={active ? "active" : ""}
                aria-current={active ? "page" : undefined}
              >
                <FigmaIcon name={icon} size={18} />
                <span>{label}</span>
                {badge && factCount > 0 && <small>{factCount}</small>}
              </Link>
            );
          })}
        </nav>

        <div className="side-bottom">
          <div className="vault-health">
            <div>
              <span>VAULT HEALTH</span>
              <b>{factCount > 0 ? "82%" : "READY"}</b>
            </div>
            <i>
              <em style={{ width: factCount > 0 ? "82%" : "15%" }} />
            </i>
            <p>
              {factCount > 0
                ? "Add 2 project metrics to improve your matches."
                : "Add your first real project or experience to start matching."}
            </p>
          </div>

          <Link href="/settings">
            <FigmaIcon name="lock" size={17} />
            <span>Settings</span>
          </Link>
        </div>
      </aside>

      {/* Main Workspace Column */}
      <div className="dash-main">
        <DashboardNavigationEnhancer />
        {/* Top Header */}
        <header className="dash-top">
          <div>
            <span>{dateStr}</span>
            <h1>
              {greeting}, {firstName}.
            </h1>
          </div>

          <div className="dash-actions">
            <Link href="/bank" className="dash-search-btn" aria-label="Search Vault">
              <FigmaIcon name="search" size={17} />
            </Link>
            <UserButton />
          </div>
        </header>

        <main className="dash-content">
          {children}
        </main>

        <footer className="dash-footer print:hidden">
          <span className="dash-footer-meta">Adaptive Resume · Truth-backed career workspace</span>
          <MadeByCredit className="dash-footer-link" />
        </footer>
      </div>

      {/* Clear, labeled 5-tab Mobile Bottom Navigation (<= 768px) */}
      <nav className="mobile-bottom-nav print:hidden" aria-label="Primary mobile navigation">
        {mobileTabs.map(({ label, href, icon, badge }) => {
          const active = href === "/bank" ? pathname === "/bank" : isRouteActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              className="mobile-nav-item"
              data-active={active ? "true" : undefined}
              aria-current={active ? "page" : undefined}
            >
              <FigmaIcon name={icon} size={19} />
              <span>{label}</span>
              {badge && factCount > 0 && (
                <small className="mobile-nav-badge">{factCount > 99 ? "99+" : factCount}</small>
              )}
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setMoreMenuOpen((v) => !v)}
          className="mobile-nav-item"
          data-active={moreMenuOpen || isMoreMenuRoute ? "true" : undefined}
          aria-expanded={moreMenuOpen}
          aria-label="Open More tools menu"
        >
          <FigmaIcon name="menu" size={19} />
          <span>More</span>
        </button>
      </nav>

      {moreMenuOpen && (
        <div
          className="mobile-more-backdrop fixed inset-0 z-[60] bg-ink/45 backdrop-blur-[1px] flex items-end print:hidden"
          onClick={() => setMoreMenuOpen(false)}
        >
          <div
            className="w-full max-h-[82dvh] overflow-y-auto rounded-t-2xl border-t border-rule bg-paper px-4 pt-3 pb-[calc(20px+env(safe-area-inset-bottom,0px))] shadow-plate"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="More workspace tools"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-rule-strong" />
            <div className="flex items-center justify-between border-b border-rule pb-3 mb-3">
              <div>
                <h2 className="font-display text-[17px] font-semibold text-ink">Workspace Tools</h2>
                <p className="text-[11.5px] text-graphite">
                  {factCount > 0 ? `${factCount} verified records in Vault` : "Build your Vault to get stronger matches"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoreMenuOpen(false)}
                className="p-2 rounded-lg text-graphite hover:bg-paper-deep hover:text-ink"
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              {MORE_MENU_ITEMS.map(({ title, subtitle, href, Icon }) => {
                const active = isRouteActive(pathname, href);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setMoreMenuOpen(false)}
                    className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 transition-colors ${
                      active
                        ? "border-ink bg-sheet text-ink"
                        : "border-rule bg-sheet hover:bg-paper-alt text-ink"
                    }`}
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-paper-deep text-ink">
                      <Icon className="h-4 w-4" strokeWidth={1.8} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-semibold leading-tight text-ink">{title}</div>
                      <p className="mt-0.5 text-[11.5px] leading-snug text-graphite">{subtitle}</p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

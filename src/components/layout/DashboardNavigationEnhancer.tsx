"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

const TOP_IDLE_ROUTES = ["/", "/bank", "/resumes"] as const;

export const ROUTE_NAV_START_EVENT = "ar:navigation-start";

export function emitRouteNavigationStart(href?: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ROUTE_NAV_START_EVENT, { detail: { href: href || "" } }));
}

function clearPendingAttributes() {
  if (typeof document === "undefined") return;
  document
    .querySelectorAll('.sidebar nav a[data-pending="true"], .side-bottom a[data-pending="true"], .mobile-bottom-nav a[data-pending="true"]')
    .forEach((el) => el.removeAttribute("data-pending"));
}

export function DashboardNavigationEnhancer() {
  const pathname = usePathname();
  const router = useRouter();
  const [navigating, setNavigating] = useState(false);
  const prefetchedRef = useRef<Set<string>>(new Set());
  const safetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerNavigating = (targetHref?: string) => {
    if (safetyTimerRef.current) clearTimeout(safetyTimerRef.current);
    setNavigating(true);
    clearPendingAttributes();
    if (targetHref && typeof document !== "undefined") {
      const normalized = targetHref.split("?")[0].split("#")[0];
      const match = document.querySelector(
        `.sidebar nav a[href="${normalized}"], .side-bottom a[href="${normalized}"], .mobile-bottom-nav a[href="${normalized}"]`,
      );
      if (match) {
        match.setAttribute("data-pending", "true");
      }
    }
    safetyTimerRef.current = setTimeout(() => {
      setNavigating(false);
      clearPendingAttributes();
    }, 6000);
  };

  useEffect(() => {
    if (safetyTimerRef.current) clearTimeout(safetyTimerRef.current);
    setNavigating(false);
    clearPendingAttributes();
  }, [pathname]);

  useEffect(() => {
    const prefetchRoute = (route: string) => {
      if (!route || route === pathname || prefetchedRef.current.has(route)) return;
      prefetchedRef.current.add(route);
      try {
        router.prefetch(route);
      } catch {
        // Ignore prefetch failures in unsupported environments
      }
    };

    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    let idleId: number | undefined;
    let timerId: ReturnType<typeof setTimeout> | undefined;

    const runIdlePrefetch = () => {
      TOP_IDLE_ROUTES.forEach((route, idx) => {
        setTimeout(() => prefetchRoute(route), idx * 350);
      });
    };

    if (typeof w.requestIdleCallback === "function") {
      idleId = w.requestIdleCallback(runIdlePrefetch, { timeout: 2200 });
    } else {
      timerId = setTimeout(runIdlePrefetch, 1500);
    }

    const handlePointerOver = (event: Event) => {
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest?.('a[href^="/"]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (href && href.startsWith("/")) {
        prefetchRoute(href.split("?")[0].split("#")[0]);
      }
    };

    const handleLinkClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest?.('a[href^="/"]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.getAttribute("target") === "_blank" || anchor.hasAttribute("download")) return;

      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("/api/") || href.startsWith("/u/")) return;
      const targetPath = href.split("?")[0].split("#")[0];
      if (!targetPath || targetPath === pathname) return;

      triggerNavigating(href);
    };

    const handleCustomNavStart = (event: Event) => {
      const custom = event as CustomEvent<{ href?: string }>;
      triggerNavigating(custom.detail?.href);
    };

    document.addEventListener("mouseover", handlePointerOver, { passive: true });
    document.addEventListener("focusin", handlePointerOver, { passive: true });
    document.addEventListener("click", handleLinkClick, true);
    window.addEventListener(ROUTE_NAV_START_EVENT, handleCustomNavStart);

    return () => {
      if (idleId !== undefined && typeof w.cancelIdleCallback === "function") {
        w.cancelIdleCallback(idleId);
      }
      if (timerId !== undefined) clearTimeout(timerId);
      if (safetyTimerRef.current) clearTimeout(safetyTimerRef.current);
      document.removeEventListener("mouseover", handlePointerOver);
      document.removeEventListener("focusin", handlePointerOver);
      document.removeEventListener("click", handleLinkClick, true);
      window.removeEventListener(ROUTE_NAV_START_EVENT, handleCustomNavStart);
    };
  }, [pathname, router]);

  if (!navigating) return null;

  return (
    <div className="ar-nav-progress" role="progressbar" aria-label="Loading page">
      <div className="ar-nav-progress-bar" />
    </div>
  );
}

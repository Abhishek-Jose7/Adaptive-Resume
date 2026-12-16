"use client";

import React, { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const PWA_STATE_EVENT = "ar:pwa-install-state";
let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let pwaIsInstalled = false;

function dispatchPwaUpdate() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(PWA_STATE_EVENT));
  }
}

export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    pwaIsInstalled = standalone;

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      deferredInstallPrompt = e as BeforeInstallPromptEvent;
      dispatchPwaUpdate();
    };

    const handleAppInstalled = () => {
      deferredInstallPrompt = null;
      pwaIsInstalled = true;
      dispatchPwaUpdate();
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        // Non-blocking in restricted environments
      });
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  return null;
}

export function usePwaInstall() {
  const [canPromptInstall, setCanPromptInstall] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIosSafariHint, setIsIosSafariHint] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const sync = () => {
      const standalone =
        window.matchMedia?.("(display-mode: standalone)").matches ||
        Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
      setIsInstalled(pwaIsInstalled || standalone);
      setCanPromptInstall(Boolean(deferredInstallPrompt));

      const ua = window.navigator.userAgent || "";
      const isIos = /iPhone|iPad|iPod/i.test(ua);
      const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
      setIsIosSafariHint(isIos && isSafari && !standalone);
    };

    sync();
    window.addEventListener(PWA_STATE_EVENT, sync);
    return () => {
      window.removeEventListener(PWA_STATE_EVENT, sync);
    };
  }, []);

  const triggerInstall = async (): Promise<boolean> => {
    if (!deferredInstallPrompt) return false;
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      dispatchPwaUpdate();
      return choice.outcome === "accepted";
    } catch {
      return false;
    }
  };

  return {
    canPromptInstall,
    isInstalled,
    isIosSafariHint,
    triggerInstall,
  };
}

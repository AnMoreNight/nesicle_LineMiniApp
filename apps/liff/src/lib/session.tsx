"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api } from "./api";
import { completeLiffLoginIfPossible } from "./liff";
import { useCartStore } from "./cartStore";

export interface SessionUser {
  id: string;
  displayName: string;
  pictureUrl: string | null;
  hasCompleteProfile: boolean;
  hasBankAccount: boolean;
  // 現在の利用規約に同意済みか。未同意なら同意画面(/agree)へ案内する。古いAPIは返さないため任意項目。
  hasAgreedTerms?: boolean;
}

interface SessionContextValue {
  user: SessionUser | null;
  loading: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

// Auto-logout after this long with no interaction (mouse/touch/keyboard/scroll), so a
// forgotten/shared device doesn't stay logged in indefinitely.
const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const IDLE_EVENTS = ["mousedown", "mousemove", "keydown", "touchstart", "scroll"] as const;

export function SessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchMe = useCallback(async (): Promise<SessionUser | null> => {
    try {
      const me = await api.get<SessionUser>("/api/auth/me");
      setUser(me);
      // Load the server-persisted selection (cases checked but not yet issued as a link)
      // now that we know who's logged in — covers both initial load and a fresh login.
      useCartStore.getState().hydrate();
      return me;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  const refresh = useCallback(async () => {
    await fetchMe();
  }, [fetchMe]);

  useEffect(() => {
    // 紹介URLを受け取った方(申込者)向けのページ(/r/...)はパートナーのログインを使わないため、
    // LIFFの初期化もログイン確認も行わない(LINEのログイン後の戻り先はルート"/"なので影響しない)。
    // 広告主向けの成果確認ページ(/outcome/...、メールのリンクから開く)も同じ。
    const path = window.location.pathname;
    // 退会の完了画面(/withdrawn)も、ログインし直さない(開くと再登録になってしまうため)
    // 広告主向けの掲載内容のプレビュー(/preview/...)と、記入シートの画面イメージ(/guide/...)も同じ。
    if (
      path.startsWith("/r/") ||
      path.startsWith("/outcome/") ||
      path.startsWith("/withdrawn") ||
      path.startsWith("/preview/") ||
      path.startsWith("/guide/")
    ) {
      setLoading(false);
      return;
    }
    (async () => {
      try {
        // Runs on every page load, globally — see completeLiffLoginIfPossible's own comment
        // for why this can't just live on the /login page.
        await completeLiffLoginIfPossible();
      } catch (err) {
        console.error("[session] LIFF login completion attempt failed:", err);
      }
      await fetchMe();
      setLoading(false);
    })();
  }, [fetchMe]);

  const logout = useCallback(async () => {
    await api.post("/api/auth/logout");
    setUser(null);
  }, []);

  // Idle-timeout auto-logout — only active while actually logged in.
  const logoutRef = useRef(logout);
  logoutRef.current = logout;
  useEffect(() => {
    if (!user) return;

    let timeoutId: ReturnType<typeof setTimeout>;
    const handleIdle = () => {
      logoutRef.current().then(() => router.replace("/login"));
    };
    const resetTimer = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(handleIdle, IDLE_TIMEOUT_MS);
    };

    resetTimer();
    IDLE_EVENTS.forEach((event) => window.addEventListener(event, resetTimer));
    return () => {
      clearTimeout(timeoutId);
      IDLE_EVENTS.forEach((event) => window.removeEventListener(event, resetTimer));
    };
  }, [user, router]);

  return <SessionContext.Provider value={{ user, loading, refresh, logout }}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used within SessionProvider");
  return ctx;
}

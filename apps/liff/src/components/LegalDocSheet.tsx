"use client";

import { useEffect, useRef, useState } from "react";
import { LEGAL_URLS } from "@/lib/legal";
import type { LegalDoc } from "@/lib/viewedDocs";
import { card } from "@/lib/ui";
import { ExternalLink } from "./ExternalLink";
import { IconChevronRight, IconClose } from "./icons";
import { Spinner } from "./Spinner";
import clsx from "clsx";

export const LEGAL_TITLES: Record<LegalDoc, string> = {
  terms: "利用規約",
  privacy: "プライバシーポリシー",
};

const LEGAL_DOCS: LegalDoc[] = ["terms", "privacy"];

/**
 * 利用規約・プライバシーポリシーを、今の画面の上にポップアップで表示する(「×」で閉じる)。
 * 内容は運営会社のWebサイトの正式版(optas.co.jp)をそのまま埋め込むため、改定後の内容もそのまま表示される。
 * 申込や同意の画面から離れずに確認でき、端末やブラウザによる開き方の違いもない。
 */
export function LegalDocSheet({ doc, onClose }: { doc: LegalDoc; onClose: () => void }) {
  const [loaded, setLoaded] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // 開いている間は後ろの画面をスクロールさせない。PCでは Esc でも閉じる。
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={LEGAL_TITLES[doc]}
        className="sheet-tall flex w-full max-w-[480px] flex-col overflow-hidden rounded-t-lg bg-surface"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border py-1.5 pl-5 pr-2">
          <p className="text-lg font-bold">{LEGAL_TITLES[doc]}</p>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-11 w-11 items-center justify-center rounded-full text-ink active:bg-surface-muted"
          >
            <IconClose className="h-6 w-6" />
          </button>
        </div>
        <div className="relative flex-1">
          {!loaded && (
            <div className="absolute inset-0 flex items-center justify-center text-ink-muted">
              <Spinner />
            </div>
          )}
          {/* 埋め込んだページから、アプリの画面自体を移動させない(allow-top-navigation を付けない) */}
          <iframe
            src={LEGAL_URLS[doc]}
            title={LEGAL_TITLES[doc]}
            onLoad={() => setLoaded(true)}
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            className="absolute inset-0 h-full w-full border-0"
          />
        </div>
        <div className="safe-bottom border-t border-border">
          <p className="px-4 py-2 text-center text-xs text-ink-muted">
            表示されない場合は
            <ExternalLink href={LEGAL_URLS[doc]} unstyled icon={false} className="font-bold text-primary underline">
              こちら
            </ExternalLink>
            から開いてください
          </p>
        </div>
      </div>
    </div>
  );
}

/** 利用規約・プライバシーポリシーの一覧。押すとポップアップで開き、確認したものに「確認済み」を表示する。 */
export function LegalDocRows({
  viewed,
  onOpen,
  className,
}: {
  viewed: Record<LegalDoc, boolean>;
  onOpen: (doc: LegalDoc) => void;
  className?: string;
}) {
  return (
    <div className={clsx(card, "divide-y divide-border !p-0", className)}>
      {LEGAL_DOCS.map((doc) => (
        <button
          key={doc}
          type="button"
          onClick={() => onOpen(doc)}
          className="flex w-full items-center justify-between px-4 py-3.5 text-left text-base font-bold text-ink"
        >
          {LEGAL_TITLES[doc]}
          <span className="flex items-center gap-1.5">
            {viewed[doc] && <span className="text-xs font-bold text-success">確認済み</span>}
            <IconChevronRight className="h-4 w-4 text-ink-muted" />
          </span>
        </button>
      ))}
    </div>
  );
}

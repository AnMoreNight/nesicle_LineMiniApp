import Link from "next/link";
import type { CaseSummaryDto } from "@nesicle/shared";
import { RewardText } from "./RewardText";
import { GuideMark } from "./GuideMark";
import { rewardGuideNos } from "@/lib/guide";
import { card, btnSecondary } from "@/lib/ui";
import clsx from "clsx";

export function CaseCard({
  item,
  showCheckbox = false,
  showAddButton = false,
  inCart = false,
  onToggleCart,
  detailHref,
}: {
  item: CaseSummaryDto;
  showCheckbox?: boolean;
  showAddButton?: boolean;
  inCart?: boolean;
  onToggleCart?: (item: CaseSummaryDto) => void;
  // 「詳細」の行き先。既定は案件詳細ページ。"#..." ならページ内の移動(プレビュー・画面イメージ)
  detailHref?: string;
}) {
  const href = detailHref ?? `/cases/${item.id}`;
  const detailClass = clsx(btnSecondary, "flex-1 !py-2 text-sm");
  return (
    <div className={clsx(card, "relative", showCheckbox && "pr-12")}>
      {showCheckbox && (
        <label className="absolute right-4 top-4 flex cursor-pointer items-center" aria-label="この案件を紹介対象として選択">
          <input
            type="checkbox"
            checked={inCart}
            onChange={() => onToggleCart?.(item)}
            className="h-6 w-6 accent-primary"
          />
        </label>
      )}
      <div className="flex flex-wrap gap-1.5">
        <GuideMark no={2} inline>
          <span className="rounded-md bg-primary-soft px-2 py-0.5 text-sm font-bold text-primary-ink">{item.category}</span>
        </GuideMark>
        <GuideMark no={4} inline>
          <span className="rounded-md bg-surface-muted px-2 py-0.5 text-sm font-bold text-ink-muted">{item.area}</span>
        </GuideMark>
      </div>
      <GuideMark no={3}>
        <p className="mt-2 text-lg font-bold leading-snug">{item.title}</p>
      </GuideMark>
      <GuideMark no={5}>
        <p className="mt-1 text-base leading-relaxed text-ink-muted">{item.summary}</p>
      </GuideMark>
      <GuideMark no={rewardGuideNos(item)}>
        <div className="mt-2.5">
          <p className="text-xs text-ink-muted">紹介報酬</p>
          <RewardText item={item} className="text-xl" />
        </div>
      </GuideMark>
      <div className="mt-2.5 flex gap-2">
        {href.startsWith("#") ? (
          <a href={href} className={detailClass}>
            詳細
          </a>
        ) : (
          <Link href={href} className={detailClass}>
            詳細
          </Link>
        )}
        {showAddButton ? (
          <button
            type="button"
            onClick={() => onToggleCart?.(item)}
            className={clsx(
              "flex-1 rounded-md py-2 text-sm font-bold transition",
              inCart ? "bg-primary text-white" : "border border-primary text-primary",
            )}
          >
            {inCart ? "選択中 ✓" : "選択する"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

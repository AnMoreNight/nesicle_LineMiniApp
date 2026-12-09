import { formatYmdJa } from "@nesicle/shared";

// 広告主(掲載企業)向けのメール。送信先は掲載企業の担当者メール(管理画面の「掲載企業」で登録)。

const CONTACT_URL = "https://optas.co.jp/contact.html";

function greeting(companyName: string, contactName: string): string {
  return contactName.trim() ? `${companyName}\n${contactName.trim()} 様` : `${companyName}\nご担当者様`;
}

const footer = [
  "※このメールは送信専用のアドレスからお送りしています。",
  `※ご不明な点は ${CONTACT_URL} からお問い合わせください。`,
  "",
  "株式会社OPTAS",
];

interface ApplicationSummary {
  companyName: string;
  contactName: string;
  inquiryNumber: string;
  caseTitle: string;
  applicantName: string;
  appliedOn: string; // YYYY-MM-DD
}

function summaryLines(p: Omit<ApplicationSummary, "companyName" | "contactName">): string[] {
  return [
    `■ お問い合わせ番号: ${p.inquiryNumber}`,
    `■ 案件: ${p.caseTitle}`,
    `■ お申し込みの方: ${p.applicantName} 様`,
    `■ お申し込み日: ${formatYmdJa(p.appliedOn)}`,
  ];
}

/**
 * 成果の確認(または報告)のお願い。パートナーから成果報告があったときは自動で送り、運営が管理画面から送ることもできる。
 * 広告主向け利用規約 第7条第2項: 成果発生日から3日以内(案件ごとの定めがあればその期限)に報告・承認(または承認しない旨の通知)。
 */
export function buildOutcomeRequestEmail(
  p: ApplicationSummary & {
    partnerReported: boolean;
    referrerOutcomeDate: string | null;
    approvalDeadline: string | null;
    approvalDays: number;
    url: string;
    // 割合報酬の案件で、承認時に入力していただく算定対象(例: "仲介手数料(税別)")
    rewardBaseText?: string | null;
  },
): { subject: string; text: string } {
  const intro = p.partnerReported
    ? [
        "下記のお申し込みについて、OPTASのパートナー(紹介者)から成果の報告がありました。",
        "成果条件を満たしているかをご確認のうえ、下記のページから「成果を承認する」または「承認しない」のご回答をお願いいたします。",
      ]
    : [
        "下記のお申し込みについて、成果条件を達成した場合は、下記のページから成果のご報告・ご承認をお願いいたします。",
        "成果の対象外となった場合も、同じページからご連絡いただけます。",
      ];
  const reportLines = [
    ...(p.partnerReported && p.referrerOutcomeDate
      ? [`■ パートナーが報告した成果発生日: ${formatYmdJa(p.referrerOutcomeDate)}`]
      : []),
    ...(p.approvalDeadline ? [`■ ご回答の期限: ${formatYmdJa(p.approvalDeadline)}`] : []),
  ];
  const rule = p.approvalDeadline
    ? `※広告主向け利用規約 第7条第2項に基づき、成果の報告および承認(または承認しない旨の通知)をお願いしております。ご回答の期限までにご回答がない場合は、成果を承認したものとみなされます。`
    : `※広告主向け利用規約 第7条第2項に基づき、成果発生日から${p.approvalDays}日以内に、成果の報告および承認をお願いしております。期限までにご承認がない場合は、成果を承認したものとみなされます。`;

  return {
    subject: p.partnerReported
      ? `【OPTAS】成果のご確認のお願い(${p.inquiryNumber})`
      : `【OPTAS】成果のご報告のお願い(${p.inquiryNumber})`,
    text: [
      greeting(p.companyName, p.contactName),
      "",
      "いつもOPTASをご利用いただき、ありがとうございます。",
      ...intro,
      "",
      ...summaryLines(p),
      ...reportLines,
      "",
      "▼ 成果のご確認・ご回答はこちら",
      p.url,
      "",
      rule,
      ...(p.rewardBaseText
        ? [`※この案件の成果報酬は割合で計算します。承認の際に、算定対象の金額(${p.rewardBaseText})をご入力ください(広告主向け利用規約 第7条第3項)。`]
        : []),
      "※承認しない場合は、その理由をご入力ください。",
      ...footer,
    ].join("\n"),
  };
}

/** 承認期限までに回答がなく、みなし承認になったときのお知らせ */
export function buildDeemedApprovalEmail(
  p: ApplicationSummary & {
    approvalDeadline: string;
    outcomeDate: string;
    paymentDueDate: string;
    // 割合報酬で算定対象の金額が未報告のときは、入力のお願いを添える
    amountRequest?: { url: string; rewardBaseText: string } | null;
  },
): { subject: string; text: string } {
  return {
    subject: `【OPTAS】成果の確定のお知らせ(${p.inquiryNumber})`,
    text: [
      greeting(p.companyName, p.contactName),
      "",
      "いつもOPTASをご利用いただき、ありがとうございます。",
      `下記のお申し込みの成果について、ご回答の期限(${formatYmdJa(p.approvalDeadline)})までにご回答がなかったため、広告主向け利用規約 第7条第2項に基づき、成果を承認したものとみなしました。`,
      "",
      ...summaryLines(p),
      `■ 成果発生日: ${formatYmdJa(p.outcomeDate)}`,
      "",
      `この成果の成果報酬は、成果発生日の月末で締め、${formatYmdJa(p.paymentDueDate)}までにお支払いください(広告主向け利用規約 第7条第6項)。`,
      ...(p.amountRequest
        ? [
            "",
            `この案件の成果報酬は割合で計算するため、算定対象の金額(${p.amountRequest.rewardBaseText})のご入力をお願いいたします(広告主向け利用規約 第7条第3項)。`,
            "▼ 金額のご入力はこちら",
            p.amountRequest.url,
          ]
        : []),
      "",
      ...footer,
    ].join("\n"),
  };
}

/** まとめて送る確認のお願いの1件分 */
export interface CheckEmailItem {
  // PROGRESS: 進捗の確認 / PARTNER_CANCELLED: パートナーのキャンセル報告の確認 / AMOUNT: 算定対象の金額の入力
  kind: "PROGRESS" | "PARTNER_CANCELLED" | "AMOUNT";
  inquiryNumber: string;
  caseTitle: string;
  applicantName: string;
  appliedOn: string;
  url: string;
  // パートナーからの情報(例: 「実施予定日: 2026年12月20日」「キャンセルの理由: …」)
  note?: string;
  rewardBaseText?: string;
}

const KIND_HEADING: Record<CheckEmailItem["kind"], string> = {
  PROGRESS: "進捗のご確認",
  PARTNER_CANCELLED: "パートナーからキャンセルの報告がありました。状況のご確認をお願いします",
  AMOUNT: "算定対象の金額のご入力",
};

/**
 * 進捗確認・キャンセル報告の確認・金額入力のお願い(掲載企業ごとに、1回の送信でまとめる)。
 * 回答は、1件ずつのリンク先のページから(ログイン不要)。
 */
export function buildChecksEmail(
  p: { companyName: string; contactName: string; items: CheckEmailItem[] },
): { subject: string; text: string } {
  const count = p.items.length;
  const blocks = p.items.flatMap((it, i) => [
    `【${i + 1}】${KIND_HEADING[it.kind]}`,
    ...summaryLines(it),
    ...(it.note ? [`■ ${it.note}`] : []),
    ...(it.kind === "AMOUNT" && it.rewardBaseText ? [`■ ご入力いただく金額: ${it.rewardBaseText}`] : []),
    `▼ ご回答はこちら`,
    it.url,
    "",
  ]);
  const onlyAmount = p.items.every((it) => it.kind === "AMOUNT");
  return {
    subject: onlyAmount
      ? `【OPTAS】算定対象の金額のご入力のお願い(${count}件)`
      : `【OPTAS】お申し込みの進捗のご確認のお願い(${count}件)`,
    text: [
      greeting(p.companyName, p.contactName),
      "",
      "いつもOPTASをご利用いただき、ありがとうございます。",
      onlyAmount
        ? "下記の成果について、成果報酬の計算に必要な算定対象の金額のご入力をお願いいたします。"
        : "OPTASのパートナー(紹介者)からお申し込みいただいた方について、現在の状況のご確認をお願いいたします。",
      "それぞれのリンク先のページから、現在の状況(成果発生済み・実施予定日確定・日程調整中/進行中・キャンセル/成果条件未達)をご回答いただけます。",
      "",
      ...blocks,
      "※成果条件を達成した場合は、広告主向け利用規約 第7条第2項に基づき、成果発生日から所定の期限内に成果の報告および承認をお願いいたします。",
      ...footer,
    ].join("\n"),
  };
}

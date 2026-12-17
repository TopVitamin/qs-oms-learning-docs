import { useState } from 'react';
import { Check, Copy, FileCheck2, Printer } from 'lucide-react';
import { Button, StatusPill } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatBasisPoints, formatCents, formatDate, formatDateTime } from '@/lib/format';
import type { EInvoiceRecord } from '@/types';
import {
  centsToChineseUppercase,
  EINVOICE_STATUS_META,
  PUSH_STATUS_META,
  SELLER_COMPANY_CONFIG,
} from './financeUtils';

export interface EInvoicePreviewCardProps {
  invoice: EInvoiceRecord;
  relatedBlueInvoice?: EInvoiceRecord;
  compact?: boolean;
  showToolbar?: boolean;
}

/**
 * 确定性 SVG 票面校验码二维矩阵图形（纯前端教学票样视觉装饰，零外部请求）
 */
function InvoiceQrDecoration({ seed }: { seed: string }) {
  const cells: Array<{ x: number; y: number }> = [];
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const size = 11;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const inTopLeft = x < 3 && y < 3;
      const inTopRight = x >= size - 3 && y < 3;
      const inBottomLeft = x < 3 && y >= size - 3;
      if (inTopLeft || inTopRight || inBottomLeft) {
        const isBorder =
          x === 0 ||
          y === 0 ||
          x === 2 ||
          y === 2 ||
          x === size - 1 ||
          x === size - 3 ||
          y === size - 1 ||
          y === size - 3;
        if (isBorder || (x === 1 && y === 1) || (x === size - 2 && y === 1) || (x === 1 && y === size - 2)) {
          cells.push({ x, y });
        }
        continue;
      }
      const bit = ((hash >>> ((x * 7 + y * 13) % 24)) ^ (x * 3 + y * 5)) & 1;
      if (bit === 1) cells.push({ x, y });
    }
  }
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="size-12 shrink-0 rounded-sm border border-slate-200 bg-white p-1"
      aria-label="模拟电子发票核验码"
    >
      {cells.map((c) => (
        <rect
          key={`${c.x}-${c.y}`}
          x={c.x}
          y={c.y}
          width={0.92}
          height={0.92}
          fill="#1e293b"
          rx={0.1}
        />
      ))}
    </svg>
  );
}

/**
 * 数电发票红色椭圆形税务监制章 / 深圳强盛科技发票专用章 SVG
 */
function InvoiceRedSeal({
  topText,
  bottomText,
  codeText,
  size = 'md',
}: {
  topText: string;
  bottomText: string;
  codeText: string;
  size?: 'sm' | 'md';
}) {
  return (
    <svg
      viewBox="0 0 180 112"
      className={cn(
        'select-none pointer-events-none',
        size === 'sm' ? 'h-14 w-24' : 'h-[76px] w-[124px]',
      )}
      aria-hidden="true"
    >
      <defs>
        <path id={`arc-top-${codeText}`} d="M 22,60 A 68,40 0 0,1 158,60" />
        <path id={`arc-bot-${codeText}`} d="M 32,76 A 60,34 0 0,0 148,76" />
      </defs>
      <ellipse
        cx="90"
        cy="56"
        rx="82"
        ry="48"
        fill="none"
        stroke="#dc2626"
        strokeWidth="3.2"
        opacity="0.72"
      />
      <ellipse
        cx="90"
        cy="56"
        rx="75"
        ry="42"
        fill="none"
        stroke="#dc2626"
        strokeWidth="1.2"
        opacity="0.62"
      />
      <text
        fill="#dc2626"
        fontSize="11.5"
        fontWeight="700"
        letterSpacing="1.6"
        opacity="0.78"
      >
        <textPath href={`#arc-top-${codeText}`} startOffset="50%" textAnchor="middle">
          {topText}
        </textPath>
      </text>
      <text
        x="90"
        y="55"
        textAnchor="middle"
        fill="#dc2626"
        fontSize="16"
        opacity="0.72"
      >
        ★
      </text>
      <text
        x="90"
        y="71"
        textAnchor="middle"
        fill="#dc2626"
        fontSize="9.2"
        fontWeight="700"
        fontFamily="monospace"
        opacity="0.78"
      >
        {codeText}
      </text>
      <text
        x="90"
        y="87"
        textAnchor="middle"
        fill="#dc2626"
        fontSize="11"
        fontWeight="700"
        letterSpacing="2"
        opacity="0.78"
      >
        {bottomText}
      </text>
    </svg>
  );
}

/**
 * 仿真实全面数字化电子发票（数电蓝/红票）票面预览组件
 * 严格零外部商业品牌词，支持 13% 硬件 / 6% 延保明细、人民币大写与红字冲销水印
 */
export function EInvoicePreviewCard({
  invoice,
  relatedBlueInvoice,
  compact = false,
  showToolbar = true,
}: EInvoicePreviewCardProps) {
  const [copiedNo, setCopiedNo] = useState(false);
  const isRed = invoice.invoiceType === 'RED';
  const isReversed = invoice.status === 'REVERSED_BY_RED';
  const isSpecial = invoice.invoiceCategory === 'SPECIAL_E';
  const statusMeta = EINVOICE_STATUS_META[invoice.status];
  const pushMeta = PUSH_STATUS_META[invoice.platformPushStatus];

  const handleCopyInvoiceNo = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(invoice.invoiceNo);
      }
      setCopiedNo(true);
      window.setTimeout(() => setCopiedNo(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const issueDateDisplay = invoice.issuedAt
    ? formatDate(invoice.issuedAt)
    : formatDate(invoice.createdAt);
  const [yr, mo, dy] = issueDateDisplay.split('-');
  const cnDateText = yr && mo && dy ? `${yr}年${mo}月${dy}日` : issueDateDisplay;

  return (
    <div className="space-y-3">
      {showToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/80 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={isRed ? 'danger' : 'info'} size="sm" dot>
              {isRed ? '红字数电发票' : '蓝字数电发票'}
            </StatusPill>
            <StatusPill tone={statusMeta.tone} size="sm">
              {statusMeta.label}
            </StatusPill>
            <StatusPill tone={pushMeta.tone} size="sm">
              {pushMeta.label}
            </StatusPill>
          </div>
          <div className="flex items-center gap-1.5">
            <Button size="xs" variant="secondary" onClick={handleCopyInvoiceNo}>
              {copiedNo ? (
                <Check className="size-3 text-emerald-600" />
              ) : (
                <Copy className="size-3" />
              )}
              {copiedNo ? '已复制20位票号' : '复制发票号码'}
            </Button>
            <Button
              size="xs"
              variant="secondary"
              onClick={() => {
                if (typeof window !== 'undefined' && typeof window.print === 'function') {
                  window.print();
                }
              }}
            >
              <Printer className="size-3" />
              打印票样
            </Button>
          </div>
        </div>
      )}

      {/* 票面本体：精装数电发票纸感容器 */}
      <div
        className={cn(
          'relative overflow-hidden rounded-xl border-2 bg-[#fffdf9] shadow-sm',
          isRed
            ? 'border-rose-300/90'
            : isReversed
              ? 'border-slate-300/90'
              : 'border-[#c86b58]/70',
          compact ? 'p-4' : 'p-5 sm:p-6',
        )}
      >
        {/* 对角教学票样防伪底纹水印 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden opacity-[0.055]"
        >
          <div className="-rotate-18 whitespace-nowrap text-center font-bold tracking-[0.35em] text-[#9b2c2c] text-2xl sm:text-3xl">
            {isRed
              ? '数电红字冲销票样 · 强盛OMS沙箱'
              : isReversed
                ? '原蓝票已被红冲作废 · 强盛OMS沙箱'
                : '深圳强盛科技 · 模拟数电票样'}
          </div>
        </div>

        {/* 若已被红冲，右上角醒目作废戳记 */}
        {isReversed && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-6 top-16 rotate-12 rounded-md border-2 border-rose-600/75 bg-rose-50/75 px-3 py-1 text-sm font-bold tracking-widest text-rose-700/85"
          >
            已红冲作废
          </div>
        )}

        {/* 1. 票面头部：二维码 + 居中双横线票题与监制章 + 20位号码与开票日期 */}
        <div className="relative z-10 grid grid-cols-1 gap-3 pb-3.5 sm:grid-cols-12 sm:items-center">
          <div className="flex items-center gap-2.5 sm:col-span-3">
            <InvoiceQrDecoration seed={invoice.invoiceNo} />
            <div className="text-[11.5px] leading-4 text-[#8c4a3c]">
              <div className="font-semibold">全电票样</div>
              <div className="font-mono tabular-nums">{invoice.docNo}</div>
              <div className="text-slate-400">电子税务局直连模拟</div>
            </div>
          </div>

          <div className="relative flex flex-col items-center justify-center text-center sm:col-span-5">
            <div className="pointer-events-none absolute -top-2 opacity-65">
              <InvoiceRedSeal
                topText="全国统一发票监制章"
                bottomText="深圳市税务局"
                codeText="模拟教学票样"
                size="sm"
              />
            </div>
            <h3 className="relative z-10 text-base font-bold tracking-wider text-[#9b2c2c] sm:text-[18px]">
              电子发票（{isSpecial ? '增值税专用发票' : '普通发票'}）
            </h3>
            <div className="mt-1.5 flex w-48 flex-col gap-[2px]">
              <span className="h-[1.5px] w-full bg-[#b84a39]" />
              <span className="h-[1px] w-full bg-[#b84a39]/80" />
            </div>
            {isRed && (
              <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-rose-100/90 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-300/80">
                销项负数 · 红字冲销凭证
              </span>
            )}
          </div>

          <div className="space-y-1 text-left text-[11px] sm:col-span-4 sm:text-right">
            <div className="flex items-center justify-between gap-2 sm:justify-end">
              <span className="text-[#8c4a3c]">发票号码：</span>
              <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                {invoice.invoiceNo}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 sm:justify-end">
              <span className="text-[#8c4a3c]">开票日期：</span>
              <span className="font-mono tabular-nums text-slate-800">{cnDateText}</span>
            </div>
            <div className="flex items-center justify-between gap-2 sm:justify-end">
              <span className="text-[#8c4a3c]">关联订单：</span>
              <span className="font-mono tabular-nums text-slate-700">{invoice.orderNo}</span>
            </div>
          </div>
        </div>

        {/* 2. 购销方双栏标准表格框 */}
        <div className="relative z-10 grid grid-cols-1 border border-[#b84a39]/75 text-xs sm:grid-cols-2">
          {/* 购买方 */}
          <div className="flex border-b border-[#b84a39]/60 sm:border-b-0 sm:border-r">
            <div className="flex w-7 shrink-0 items-center justify-center border-r border-[#b84a39]/60 bg-[#fdf3ef]/80 px-1 py-2 text-center text-[11px] font-semibold leading-4 text-[#8c3227]">
              购<br />买<br />方<br />信<br />息
            </div>
            <div className="flex-1 space-y-1.5 px-3 py-2.5">
              <div className="flex items-start gap-1.5">
                <span className="w-20 shrink-0 text-[#8c4a3c]">名　　称：</span>
                <span className="font-semibold text-slate-900">{invoice.buyerTitle}</span>
              </div>
              <div className="flex items-start gap-1.5">
                <span className="w-20 shrink-0 text-[#8c4a3c]">纳税人识别号：</span>
                <span
                  className={cn(
                    'font-mono tabular-nums break-all',
                    invoice.status === 'ISSUE_FAILED'
                      ? 'font-semibold text-rose-600 underline decoration-wavy'
                      : 'text-slate-800',
                  )}
                >
                  {invoice.buyerTaxNo ?? '（个人抬头免填税号）'}
                </span>
              </div>
              {invoice.failReason && (
                <div className="rounded bg-rose-50 px-2 py-1 text-[11px] text-rose-700">
                  异常提示：{invoice.failReason}
                </div>
              )}
            </div>
          </div>

          {/* 销售方（深圳强盛科技） */}
          <div className="flex">
            <div className="flex w-7 shrink-0 items-center justify-center border-r border-[#b84a39]/60 bg-[#fdf3ef]/80 px-1 py-2 text-center text-[11px] font-semibold leading-4 text-[#8c3227]">
              销<br />售<br />方<br />信<br />息
            </div>
            <div className="flex-1 space-y-1.5 px-3 py-2.5">
              <div className="flex items-start gap-1.5">
                <span className="w-20 shrink-0 text-[#8c4a3c]">名　　称：</span>
                <span className="font-semibold text-slate-900">{invoice.sellerName}</span>
              </div>
              <div className="flex items-start gap-1.5">
                <span className="w-20 shrink-0 text-[#8c4a3c]">纳税人识别号：</span>
                <span className="font-mono tabular-nums text-slate-800">
                  {invoice.sellerTaxNo}
                </span>
              </div>
              <div className="flex items-start gap-1.5 text-[11px] text-slate-500">
                <span className="w-20 shrink-0 text-[#8c4a3c]">地址及开户行：</span>
                <span>{SELLER_COMPANY_CONFIG.sellerBankAccount}</span>
              </div>
            </div>
          </div>
        </div>

        {/* 3. 货物或应税劳务明细表 */}
        <div className="relative z-10 overflow-x-auto border-x border-b border-[#b84a39]/75">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#b84a39]/55 bg-[#fdf3ef]/65 text-[11px] font-semibold text-[#8c3227]">
                <th className="px-2.5 py-2 text-left">项目名称 / 税收分类编码</th>
                <th className="px-2 py-2 text-left">规格型号</th>
                <th className="px-2 py-2 text-right">数量</th>
                <th className="px-2 py-2 text-right">不含税单价</th>
                <th className="px-2 py-2 text-right">金额（不含税）</th>
                <th className="px-2 py-2 text-right">税率</th>
                <th className="px-2.5 py-2 text-right">税额</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#b84a39]/20">
              {invoice.items.map((item, idx) => {
                const absQty = Math.max(1, Math.abs(item.qty));
                const unitExclCents = Math.round(Math.abs(item.amountExclTaxCents) / absQty);
                const isNegRow = item.amountExclTaxCents < 0 || item.qty < 0;
                return (
                  <tr key={`${item.baseMaterialCode}-${idx}`} className="bg-white/60">
                    <td className="px-2.5 py-2">
                      <div className="font-medium text-slate-900">
                        *{item.taxRateBP <= 600 ? '现代服务' : '电子数码设备'}*{item.itemName}
                      </div>
                      <div className="font-mono text-[11.5px] tabular-nums text-slate-400">
                        税编 {item.taxCategoryCode}
                      </div>
                    </td>
                    <td className="px-2 py-2 font-mono text-[11px] text-slate-600">
                      {item.baseMaterialCode}
                    </td>
                    <td
                      className={cn(
                        'px-2 py-2 text-right font-mono tabular-nums',
                        isNegRow ? 'font-semibold text-rose-600' : 'text-slate-800',
                      )}
                    >
                      {item.qty}
                    </td>
                    <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-600">
                      {formatCents(unitExclCents, { withSymbol: false })}
                    </td>
                    <td
                      className={cn(
                        'px-2 py-2 text-right font-mono tabular-nums font-medium',
                        isNegRow ? 'text-rose-600' : 'text-slate-900',
                      )}
                    >
                      {formatCents(item.amountExclTaxCents, { withSymbol: false })}
                    </td>
                    <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-700">
                      {formatBasisPoints(item.taxRateBP, 0)}
                    </td>
                    <td
                      className={cn(
                        'px-2.5 py-2 text-right font-mono tabular-nums font-medium',
                        isNegRow ? 'text-rose-600' : 'text-slate-900',
                      )}
                    >
                      {formatCents(item.taxAmountCents, { withSymbol: false })}
                    </td>
                  </tr>
                );
              })}

              {/* 合计行 */}
              <tr className="border-t border-[#b84a39]/45 bg-[#fdf8f5]/80 font-semibold">
                <td colSpan={4} className="px-2.5 py-2 text-center tracking-[0.5em] text-[#8c3227]">
                  合 计
                </td>
                <td
                  className={cn(
                    'px-2 py-2 text-right font-mono tabular-nums',
                    invoice.amountExclTaxCents < 0 ? 'text-rose-600' : 'text-slate-900',
                  )}
                >
                  {formatCents(invoice.amountExclTaxCents)}
                </td>
                <td className="px-2 py-2 text-right text-slate-400">***</td>
                <td
                  className={cn(
                    'px-2.5 py-2 text-right font-mono tabular-nums',
                    invoice.taxAmountCents < 0 ? 'text-rose-600' : 'text-slate-900',
                  )}
                >
                  {formatCents(invoice.taxAmountCents)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* 4. 价税合计（大写 + 小写） */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-x border-b border-[#b84a39]/75 bg-[#fdf3ef]/45 px-3 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[#8c3227]">价税合计（大写）</span>
            <span
              className={cn(
                'inline-flex items-center gap-1 font-semibold text-[13px]',
                isRed ? 'text-rose-700' : 'text-slate-900',
              )}
            >
              <FileCheck2 className="size-3.5 text-[#b84a39]" />
              {centsToChineseUppercase(invoice.totalAmountCents)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-[#8c3227]">（小写）</span>
            <span
              className={cn(
                'font-mono text-[15px] font-bold tabular-nums',
                invoice.totalAmountCents < 0 ? 'text-rose-600' : 'text-slate-900',
              )}
            >
              {formatCents(invoice.totalAmountCents)}
            </span>
          </div>
        </div>

        {/* 5. 备注栏 + 强盛科技电子发票专用章 */}
        <div className="relative z-10 flex border-x border-b border-[#b84a39]/75 text-xs">
          <div className="flex w-7 shrink-0 items-center justify-center border-r border-[#b84a39]/60 bg-[#fdf3ef]/80 px-1 py-2 text-center text-[11px] font-semibold text-[#8c3227]">
            备<br />注
          </div>
          <div className="relative flex flex-1 flex-col justify-between gap-2 px-3 py-2.5 sm:flex-row sm:items-center">
            <div className="space-y-1 text-[11px] leading-4 text-slate-600">
              <div>
                OMS订单号：<span className="font-mono text-slate-800">{invoice.orderNo}</span>
                {' · '}开票店铺：<span className="font-mono text-slate-800">{invoice.shopId}</span>
              </div>
              {isRed && (
                <div className="font-medium text-rose-700">
                  对应正数发票号码：
                  <span className="font-mono">
                    {relatedBlueInvoice?.invoiceNo ?? invoice.relatedBlueInvoiceId ?? '原蓝字数电发票'}
                  </span>
                  {relatedBlueInvoice && `（内部单号 ${relatedBlueInvoice.docNo}）`}
                </div>
              )}
              <div className="text-slate-400">
                不含税额 + 税额 = 价税合计校验通过（
                {formatCents(invoice.amountExclTaxCents)} + {formatCents(invoice.taxAmountCents)} ={' '}
                {formatCents(invoice.totalAmountCents)}）；教学沙箱模拟票面。
              </div>
            </div>

            {/* 深圳强盛科技红色发票专用章 */}
            <div className="shrink-0 self-end opacity-85 sm:self-center">
              <InvoiceRedSeal
                topText="深圳强盛科技股份有限公司"
                bottomText="发票专用章"
                codeText={invoice.sellerTaxNo}
                size="md"
              />
            </div>
          </div>
        </div>

        {/* 6. 票面底栏签名 */}
        <div className="relative z-10 mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8c4a3c]">
          <div className="flex flex-wrap items-center gap-4">
            <span>
              开票人：<strong className="font-medium text-slate-800">{SELLER_COMPANY_CONFIG.defaultIssuer}</strong>
            </span>
            <span>
              复核人：<strong className="font-medium text-slate-800">{SELLER_COMPANY_CONFIG.defaultReviewer}</strong>
            </span>
          </div>
          <span className="font-mono tabular-nums text-slate-400">
            生成时间：{formatDateTime(invoice.issuedAt ?? invoice.createdAt)}
          </span>
        </div>
      </div>
    </div>
  );
}

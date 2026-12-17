/**
 * 强盛科技全渠道OMS中台 - 数值、金额（整数分）、万分比基点、日期时间与脱敏格式化工具
 */

/** 合规固定免责声明文案（供欢迎弹窗、顶栏入口与页脚常驻条统一引用） */
export const SANDBOX_DISCLAIMER =
  '本系统为全渠道OMS产品设计教学演示沙箱，所有业务数据均为模拟数据，仅供学习交流，不对应任何特定商业软件。';

const integerFormatter = new Intl.NumberFormat('zh-CN');
const currencyNumberFormatter = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * 整数分（cents）转人民币展示，例如 49900 -> '¥499.00'，-1250 -> '-¥12.50'
 */
export function formatCents(
  cents: number | null | undefined,
  options?: { withSymbol?: boolean; showPlus?: boolean },
): string {
  const { withSymbol = true, showPlus = false } = options ?? {};
  const safe = typeof cents === 'number' && Number.isFinite(cents) ? cents : 0;
  const isNegative = safe < 0;
  const absYuan = Math.abs(safe) / 100;
  const formatted = currencyNumberFormatter.format(absYuan);
  const symbol = withSymbol ? '¥' : '';
  if (isNegative) return `-${symbol}${formatted}`;
  if (showPlus && safe > 0) return `+${symbol}${formatted}`;
  return `${symbol}${formatted}`;
}

export interface SafeYuanParseResult {
  ok: boolean;
  empty: boolean;
  cents: number;
  error?: string;
}

/** 业务金额上限：单笔最大 10 亿元（100,000,000,000 分），远在 JS 安全整数范围内 */
const MAX_SAFE_BUSINESS_CENTS = 100_000_000_000;

/**
 * 严格的元转整数分解析器：
 * - 明确区分空输入、非法输入与合法 0 值
 * - 防御 1e307 等极大值乘 100 后溢出为 Infinity 或超出安全整数边界
 */
export function parseSafeYuanToCents(
  raw: string | number | null | undefined,
  options?: { allowNegative?: boolean; maxAbsCents?: number },
): SafeYuanParseResult {
  const allowNegative = options?.allowNegative ?? false;
  const maxAbsCents = options?.maxAbsCents ?? MAX_SAFE_BUSINESS_CENTS;
  const text = raw === null || raw === undefined ? '' : String(raw).trim();
  if (!text) {
    return { ok: false, empty: true, cents: 0, error: '金额不能为空' };
  }
  const num = Number(text);
  if (!Number.isFinite(num)) {
    return { ok: false, empty: false, cents: 0, error: '请输入合法数字金额' };
  }
  if (!allowNegative && num < 0) {
    return { ok: false, empty: false, cents: 0, error: '金额不能为负数' };
  }
  const cents = Math.round(num * 100);
  if (!Number.isSafeInteger(cents) || Math.abs(cents) > maxAbsCents) {
    return { ok: false, empty: false, cents: 0, error: '金额超出系统允许的安全数值上限' };
  }
  return { ok: true, empty: false, cents };
}

/**
 * 紧凑金额展示（驾驶舱大额 GMV 场景），例如 128560000 -> '¥128.56万'
 */
export function formatCentsCompact(cents: number): string {
  const yuan = cents / 100;
  const abs = Math.abs(yuan);
  const sign = yuan < 0 ? '-' : '';
  if (abs >= 100_000_000) {
    return `${sign}¥${(abs / 100_000_000).toFixed(2)}亿`;
  }
  if (abs >= 10_000) {
    return `${sign}¥${(abs / 10_000).toFixed(2)}万`;
  }
  return formatCents(cents);
}

/**
 * 万分比基点（basisPoints，10000 = 100.00%）转百分比字符串
 */
export function formatBasisPoints(bp: number, decimals = 2): string {
  const safe = Number.isFinite(bp) ? bp : 0;
  return `${(safe / 100).toFixed(decimals)}%`;
}

/**
 * 小数比例（0~1）转百分比字符串，例如 0.856 -> '85.6%'
 */
export function formatRatioPercent(ratio: number, decimals = 1): string {
  const safe = Number.isFinite(ratio) ? ratio : 0;
  return `${(safe * 100).toFixed(decimals)}%`;
}

/**
 * 千分位整数格式化
 */
export function formatNumber(value: number | null | undefined): string {
  const safe = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return integerFormatter.format(safe);
}

/**
 * 重量（克）转千克字符串，例如 1250 -> '1.25 kg'
 */
export function formatWeightGrams(grams: number): string {
  if (!Number.isFinite(grams)) return '0.00 kg';
  return `${(grams / 1000).toFixed(2)} kg`;
}

/**
 * 格式化日期时间（ISO字符串 -> 'YYYY-MM-DD HH:mm' 或 'YYYY-MM-DD HH:mm:ss'）
 */
export function formatDateTime(
  isoString: string | null | undefined,
  includeSeconds = false,
): string {
  if (!isoString) return '-';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  const pad = (n: number) => String(n).padStart(2, '0');
  const datePart = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const timePart = `${pad(d.getHours())}:${pad(d.getMinutes())}${
    includeSeconds ? `:${pad(d.getSeconds())}` : ''
  }`;
  return `${datePart} ${timePart}`;
}

/**
 * 仅格式化日期（'YYYY-MM-DD'）
 */
export function formatDate(isoString: string | null | undefined): string {
  if (!isoString) return '-';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString.slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * 格式化简短时间（'MM-DD HH:mm'）
 */
export function formatShortDateTime(isoString: string | null | undefined): string {
  if (!isoString) return '-';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * 手机号脱敏：13812348821 -> 138****8821
 */
export function maskPhone(phone: string | null | undefined, masked = true): string {
  if (!phone) return '-';
  if (!masked) return phone;
  if (phone.includes('****')) return phone;
  const digits = phone.replace(/\s+/g, '');
  if (digits.length < 7) return digits;
  return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
}

/**
 * 姓名脱敏：张明远 -> 张*远，李雷 -> 李*；若带括号备注如「何建国（门店自提）」则仅脱敏姓名主体为「何*国（门店自提）」
 */
export function maskName(name: string | null | undefined, masked = true): string {
  if (!name) return '-';
  if (!masked) return name;
  if (name.includes('*')) return name;
  const trimmed = name.trim();
  const suffixMatch = trimmed.match(/^(.+?)(\s*[（(][^）)]*[）)])$/);
  const baseName = (suffixMatch ? suffixMatch[1] : trimmed).trim();
  const suffix = suffixMatch ? suffixMatch[2] : '';
  if (baseName.length <= 1) return `${baseName}${suffix}`;
  if (baseName.length === 2) return `${baseName[0]}*${suffix}`;
  return `${baseName[0]}${'*'.repeat(baseName.length - 2)}${baseName[baseName.length - 1]}${suffix}`;
}

/**
 * 地址脱敏：保留省市区与前4字，其余隐藏
 */
export function maskAddress(address: string | null | undefined, masked = true): string {
  if (!address) return '-';
  if (!masked) return address;
  const trimmed = address.trim();
  if (trimmed.length <= 8) return `${trimmed.slice(0, 4)}****`;
  return `${trimmed.slice(0, 8)}****${trimmed.slice(-2)}`;
}

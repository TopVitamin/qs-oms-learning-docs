/**
 * 纯前端 UTF-8 BOM CSV 导出工具（防 Excel 打开中文乱码）
 */

export interface CsvColumn<T> {
  header: string;
  accessor: (row: T, index: number) => string | number | boolean | null | undefined;
}

function escapeCsvCell(raw: string | number | boolean | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  let str = String(raw);
  // 防止 Excel/电子表格 CSV 公式注入（仅对字符串单元格拦截前导公式控制符）
  if (typeof raw === 'string' && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * 构建带 UTF-8 BOM 的 CSV 文本（纯函数，便于单测验证）
 */
export function buildCsvContent<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(',');
  const dataLines = rows.map((row, idx) =>
    columns.map((c) => escapeCsvCell(c.accessor(row, idx))).join(','),
  );
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

/**
 * 触发浏览器下载 UTF-8 BOM CSV 文件
 */
export function exportToCsv<T>(
  fileName: string,
  rows: T[],
  columns: CsvColumn<T>[],
): void {
  const csv = buildCsvContent(rows, columns);
  const safeName = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

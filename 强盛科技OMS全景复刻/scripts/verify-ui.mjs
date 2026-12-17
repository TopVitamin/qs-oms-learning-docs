#!/usr/bin/env node
/**
 * 强盛科技全渠道OMS中台 - UI 治理与设计规范自动化门禁
 * 依据根目录 UI_GOVERNANCE.md 校验全仓违规并按业务中心聚合输出：
 *   1. LEGACY_BRAND_COLOR       遗留非体系品牌色（indigo-* / purple-* / violet-*）
 *   2. TABLE_RAINBOW_TEXT       表格单元格内非错误场景彩虹文字（emerald/amber/cyan/teal/sky/green/orange 等）
 *   3. TINY_FONT                过小字号（< 11px，如 text-[10px] / text-[9px] / text-[10.5px]）
 *   4. CONTROL_HEIGHT_OVERRIDE  对 Input / SelectTrigger / Button 私写越界高度覆盖
 *   5. ACTIONS_RIGHT_ALIGN      操作列表头或操作容器右/居中对齐
 *   6. AD_HOC_VIEW_SWITCHER     未复用 SegmentedControl / TabsList 的散装视图切换器
 *   7. SOLID_ACTION_BUTTON      表格操作列内使用厚重实心/框线大按钮（应使用 TableActions 轻量文本链接）
 *   8. REDUNDANT_KPI_STATUS_TABS 页面同时存在 >=3 张 KpiCard 与 statusTabs（双计数反模式）
 *   9. VERBOSE_PAGE_SUBTITLE    列表页 PageHeader 保留冗长静态说明性副标题
 *  10. REDUNDANT_ALL_SELECT     SelectItem 选项内写「全部XXX」而非统一「全部」
 *
 * 用法：
 *   node scripts/verify-ui.mjs           # 校验并在存在违规时退出码 1
 *   node scripts/verify-ui.mjs --report  # 仅输出按业务中心汇总的基线报告（退出码 0）
 *   node scripts/verify-ui.mjs --json    # 输出 JSON 格式结构化报告
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');

const args = new Set(process.argv.slice(2));
const reportOnly = args.has('--report');
const jsonOutput = args.has('--json');

const LEGACY_COLOR_RE =
  /(?<![\w-])(?:text|bg|border|ring|from|to|via|divide|fill|stroke|outline|decoration|accent|shadow)-(?:indigo|purple|violet)-\d+(?:\/\d+)?/g;

const TABLE_RAINBOW_RE =
  /(?<![\w-])(?:text-(?:emerald|amber|cyan|teal|sky|green|orange)-\d+(?:\/\d+)?|text-\[#(?:00B42A|009A29|D25F00|FF7D00|10B981|F59E0B)\])/gi;

const TINY_FONT_RE = /\btext-\[(?:[1-9]|10)(?:\.\d+)?px\]/g;

const HEIGHT_OVERRIDE_RE =
  /\bh-(?:7|9|10|11|12|\[(?:2[0-9]|30|31|3[5-9]|[4-9]\d)px\])\b/;

const SELECT_ALL_RE = /<SelectItem\b[^>]*>\s*全部[\u4e00-\u9fa5]{2,}\s*<\/SelectItem>/g;

function collectSourceFiles(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(fullPath, acc);
    } else if (entry.isFile() && /\.(ts|tsx|css)$/.test(entry.name)) {
      acc.push(fullPath);
    }
  }
  return acc;
}

function getCenterKey(relPath) {
  const normalized = relPath.split(path.sep).join('/');
  if (normalized.startsWith('src/pages/orders/')) return 'orders';
  const pageMatch = normalized.match(/^src\/pages\/([^/]+)\//);
  if (pageMatch) return pageMatch[1];
  if (normalized.startsWith('src/components/')) return 'components';
  return 'app-core';
}

function lineNumberAt(content, index) {
  return content.slice(0, index).split(/\r?\n/).length;
}

function findOpeningTagEnd(content, startIdx) {
  let braceDepth = 0;
  let quote = null;
  for (let i = startIdx; i < content.length; i++) {
    const ch = content[i];
    const prev = i > 0 ? content[i - 1] : '';
    if (quote) {
      if (ch === quote && prev !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      continue;
    }
    if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      continue;
    }
    if (ch === '>' && braceDepth === 0) {
      return i;
    }
  }
  return Math.min(content.length - 1, startIdx + 300);
}

function findBlockEndByBrace(content, startIdx) {
  let depth = 0;
  let started = false;
  let quote = null;
  for (let i = startIdx; i < content.length; i++) {
    const ch = content[i];
    const prev = i > 0 ? content[i - 1] : '';
    if (quote) {
      if (ch === quote && prev !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      depth++;
      started = true;
    } else if (ch === '}') {
      depth--;
      if (started && depth <= 0) return i;
    }
  }
  return Math.min(content.length - 1, startIdx + 2000);
}

function scanFile(filePath) {
  const relPath = path.relative(ROOT_DIR, filePath).split(path.sep).join('/');
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  const center = getCenterKey(relPath);
  const violations = [];

  const add = (rule, line, message) => {
    violations.push({ file: relPath, center, rule, line, message });
  };

  // 1. 遗留非体系品牌色（跳过 tokens.css 中的兼容性变量定义）
  if (relPath !== 'src/styles/tokens.css') {
    lines.forEach((lineText, idx) => {
      LEGACY_COLOR_RE.lastIndex = 0;
      const hits = lineText.match(LEGACY_COLOR_RE);
      if (hits) {
        add('LEGACY_BRAND_COLOR', idx + 1, `遗留非体系品牌色: ${hits.join(', ')}`);
      }
    });
  }

  // 2. 过小字号 (< 11px)
  lines.forEach((lineText, idx) => {
    TINY_FONT_RE.lastIndex = 0;
    const hits = lineText.match(TINY_FONT_RE);
    if (hits) {
      add('TINY_FONT', idx + 1, `过小字号 (${hits.join(', ')})，请升级至 >= 11px（表格内仅 12.5px / 11.5px）`);
    }
  });

  if (!relPath.endsWith('.tsx') && !relPath.endsWith('.ts')) {
    return violations;
  }

  // 3. 控件高度越界覆盖（Input / SelectTrigger / Button）
  const tagRe = /<(Input|SelectTrigger|Button)\b/g;
  let tagMatch;
  while ((tagMatch = tagRe.exec(content)) !== null) {
    const tagEnd = findOpeningTagEnd(content, tagMatch.index);
    const openTag = content.slice(tagMatch.index, tagEnd + 1);
    const lineNo = lineNumberAt(content, tagMatch.index);
    if (
      relPath === 'src/components/oms/ProTable/ProTable.tsx' &&
      tagMatch[1] === 'SelectTrigger' &&
      openTag.includes('w-[94px]')
    ) {
      continue; // 分页器页数选择白名单
    }
    const classMatch = openTag.match(/\bclassName\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([\s\S]*?)\})/);
    if (classMatch) {
      const classBody = classMatch[1] ?? classMatch[2] ?? classMatch[3] ?? '';
      const hHit = classBody.match(HEIGHT_OVERRIDE_RE);
      if (hHit) {
        add(
          'CONTROL_HEIGHT_OVERRIDE',
          lineNo,
          `<${tagMatch[1]}> 私自覆盖高度 ${hHit[0]}（应使用标准 size="sm" 32px / size="md" 34px）`,
        );
      }
    }
  }

  // 4. 散装手写视图切换器
  if (
    relPath !== 'src/components/ui/SegmentedControl.tsx' &&
    relPath !== 'src/components/ui/Tabs.tsx' &&
    relPath !== 'src/components/oms/ProTable/StatusTabs.tsx'
  ) {
    lines.forEach((lineText, idx) => {
      if (/\brole=["']tablist["']/.test(lineText)) {
        add('AD_HOC_VIEW_SWITCHER', idx + 1, '散装手写 role="tablist"，请统一复用 SegmentedControl 或 TabsList');
      }
    });
  }

  // 5. 表格上下文分析（ProTable 列定义 + 手工 <table> <tbody>）
  // 5a. ProTable columns / cell blocks & actions blocks
  const actionBlockStarts = [];
  const actionsIdRe = /id:\s*['"](?:__)?actions['"]/g;
  let actMatch;
  while ((actMatch = actionsIdRe.exec(content)) !== null) {
    // 向前平衡大括号定位当前列对象的起始 `{`
    let openBrace = actMatch.index;
    let backDepth = 0;
    while (openBrace > 0) {
      const ch = content[openBrace];
      if (ch === '}') backDepth++;
      else if (ch === '{') {
        if (backDepth === 0) break;
        backDepth--;
      }
      openBrace--;
    }
    const endIdx = findBlockEndByBrace(content, openBrace);
    actionBlockStarts.push({ start: openBrace, end: endIdx });
  }

  for (const blk of actionBlockStarts) {
    const snippet = content.slice(blk.start, blk.end + 1);
    const startLine = lineNumberAt(content, blk.start);
    if (/align\s*:\s*['"](?:right|center)['"]/.test(snippet) || /\bjustify-end\b/.test(snippet)) {
      add('ACTIONS_RIGHT_ALIGN', startLine, 'actions 列禁止右对齐或居中对齐，必须 align: "left" + justify-start');
    }
    // 检查操作列内部是否堆叠了厚重实心/框线 <Button>
    const btnRe = /<Button\b/g;
    let bMatch;
    while ((bMatch = btnRe.exec(snippet)) !== null) {
      const bEnd = findOpeningTagEnd(snippet, bMatch.index);
      const bTag = snippet.slice(bMatch.index, bEnd + 1);
      if (
        !/size\s*=\s*["']icon(?:-sm)?["']/.test(bTag) &&
        !/variant\s*=\s*["'](?:ghost|link)["']/.test(bTag)
      ) {
        const bLine = startLine + snippet.slice(0, bMatch.index).split(/\r?\n/).length - 1;
        add(
          'SOLID_ACTION_BUTTON',
          bLine,
          '表格操作列内禁止使用厚重实体/框线 <Button>，请改用 <TableActions /> 轻量文本链接组',
        );
      }
    }
  }

  // 5b. 手工 <th>操作</th> 右/居中对齐 & 操作 <td> 右对齐
  lines.forEach((lineText, idx) => {
    if (/>操作<\/th>/.test(lineText) && /\b(?:text-right|text-center)\b/.test(lineText)) {
      add('ACTIONS_RIGHT_ALIGN', idx + 1, '手工表格 <th>操作</th> 禁止 text-right / text-center，必须左对齐');
    }
  });

  // 检查手工 <tbody> 内含有 <Button variant="primary"> 等实心操作按钮的 <td>
  const manualTableBodyRe = /<tbody\b/g;
  let mtMatch;
  while ((mtMatch = manualTableBodyRe.exec(content)) !== null) {
    const closeIdx = content.indexOf('</tbody>', mtMatch.index);
    if (closeIdx === -1) continue;
    const prefix = content.slice(Math.max(0, mtMatch.index - 400), mtMatch.index);
    if (prefix.includes('renderHighlightedLine') || prefix.includes('bg-slate-950')) continue;
    const tbodySlice = content.slice(mtMatch.index, closeIdx);
    const tbBtnRe = /<Button\b/g;
    let tbBtn;
    while ((tbBtn = tbBtnRe.exec(tbodySlice)) !== null) {
      const bEnd = findOpeningTagEnd(tbodySlice, tbBtn.index);
      const bTag = tbodySlice.slice(tbBtn.index, bEnd + 1);
      if (
        !/size\s*=\s*["']icon(?:-sm)?["']/.test(bTag) &&
        !/variant\s*=\s*["'](?:ghost|link)["']/.test(bTag)
      ) {
        const absLine = lineNumberAt(content, mtMatch.index + tbBtn.index);
        add(
          'SOLID_ACTION_BUTTON',
          absLine,
          '手工表格行内禁止使用厚重实体/框线 <Button>，请改用 <TableActions /> 轻量文本链接组',
        );
      }
    }
  }

  // 5c. 表格彩虹文字检测（ProTable ColumnDef cell 与手工 <tbody> 内部）
  // 判定区间：1) useMemo<ColumnDef...> 到对应闭合；2) <tbody> 到 </tbody>（跳过 JsonHighlightBlock）
  const tableRanges = [];
  const colDefRe = /ColumnDef<[^>]+>\[\]\s*>\s*\(/g;
  let colMatch;
  while ((colMatch = colDefRe.exec(content)) !== null) {
    const arrStart = content.indexOf('[', colMatch.index + colMatch[0].length);
    if (arrStart !== -1) {
      // Find matching bracket roughly via brace/bracket balance
      let bDepth = 0;
      let end = arrStart;
      let q = null;
      for (let i = arrStart; i < content.length; i++) {
        const ch = content[i];
        const prev = i > 0 ? content[i - 1] : '';
        if (q) {
          if (ch === q && prev !== '\\') q = null;
          continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') {
          q = ch;
          continue;
        }
        if (ch === '[') bDepth++;
        else if (ch === ']') {
          bDepth--;
          if (bDepth === 0) {
            end = i;
            break;
          }
        }
      }
      tableRanges.push([arrStart, end]);
    }
  }

  const tbodyRe = /<tbody\b/g;
  let tbMatch;
  while ((tbMatch = tbodyRe.exec(content)) !== null) {
    const closeIdx = content.indexOf('</tbody>', tbMatch.index);
    if (closeIdx !== -1) {
      // 跳过 JSON 暗黑语法高亮块
      const prefix = content.slice(Math.max(0, tbMatch.index - 400), tbMatch.index);
      if (prefix.includes('renderHighlightedLine') || prefix.includes('bg-slate-950')) {
        continue;
      }
      tableRanges.push([tbMatch.index, closeIdx]);
    }
  }

  const reportedRainbowLines = new Set();
  for (const [rStart, rEnd] of tableRanges) {
    const slice = content.slice(rStart, rEnd + 1);
    const sliceLines = slice.split(/\r?\n/);
    const baseLine = lineNumberAt(content, rStart);
    sliceLines.forEach((lText, offset) => {
      const actualLine = baseLine + offset;
      if (reportedRainbowLines.has(actualLine)) return;
      TABLE_RAINBOW_RE.lastIndex = 0;
      const hits = lText.match(TABLE_RAINBOW_RE);
      if (hits) {
        reportedRainbowLines.add(actualLine);
        add(
          'TABLE_RAINBOW_TEXT',
          actualLine,
          `表格单元格内禁止彩虹文字 (${hits.join(', ')})，请收口至 3 色体系 (#1D2129 / #86909C / #1664FF，仅异常态 #CB2634)`,
        );
      }
    });
  }

  // 6. 页面级信息减法门禁（仅 src/pages/）
  if (relPath.startsWith('src/pages/')) {
    const kpiMatches = content.match(/<KpiCard\b/g) ?? [];
    const hasStatusTabs = /\bstatusTabs\b/.test(content) || /<StatusTabs\b/.test(content);
    if (kpiMatches.length >= 3 && hasStatusTabs) {
      const firstKpiIdx = content.indexOf('<KpiCard');
      add(
        'REDUNDANT_KPI_STATUS_TABS',
        lineNumberAt(content, firstKpiIdx),
        `页面同时存在 ${kpiMatches.length} 张 KpiCard 与 statusTabs，属重复报数反模式，请清理冗余 KPI 卡片`,
      );
    }

    // PageHeader 冗长静态副标题
    const phRe = /<PageHeader\b[\s\S]*?\/>/g;
    let phMatch;
    while ((phMatch = phRe.exec(content)) !== null) {
      const subMatch = phMatch[0].match(/\bsubtitle\s*=\s*"([^"]{15,})"/);
      if (subMatch) {
        add(
          'VERBOSE_PAGE_SUBTITLE',
          lineNumberAt(content, phMatch.index),
          `PageHeader 存在冗长副标题（${subMatch[1].length} 字），列表/工作台页请移除以释放首屏空间`,
        );
      }
    }

    // SelectItem 全部XXX
    let selMatch;
    SELECT_ALL_RE.lastIndex = 0;
    while ((selMatch = SELECT_ALL_RE.exec(content)) !== null) {
      add(
        'REDUNDANT_ALL_SELECT',
        lineNumberAt(content, selMatch.index),
        `下拉选项 ${selMatch[0].trim()} 含冗余前缀，左侧已有字段标签时请统一写「全部」`,
      );
    }
  }

  return violations;
}

function main() {
  const files = collectSourceFiles(SRC_DIR);
  const allViolations = [];
  for (const file of files) {
    allViolations.push(...scanFile(file));
  }

  const byCenter = {};
  const byRule = {};
  const byFile = {};

  for (const v of allViolations) {
    byCenter[v.center] = byCenter[v.center] ?? { total: 0, rules: {} };
    byCenter[v.center].total += 1;
    byCenter[v.center].rules[v.rule] = (byCenter[v.center].rules[v.rule] ?? 0) + 1;

    byRule[v.rule] = (byRule[v.rule] ?? 0) + 1;
    byFile[v.file] = (byFile[v.file] ?? 0) + 1;
  }

  if (jsonOutput) {
    console.log(
      JSON.stringify(
        {
          scannedFiles: files.length,
          totalViolations: allViolations.length,
          byRule,
          byCenter,
          violations: allViolations,
        },
        null,
        2,
      ),
    );
    process.exitCode = !reportOnly && allViolations.length > 0 ? 1 : 0;
    return;
  }

  console.log(`[verify:ui] 已扫描源文件: ${files.length}`);
  console.log(`[verify:ui] 违规总数: ${allViolations.length}`);

  if (allViolations.length === 0) {
    console.log('[verify:ui] 全仓零违规 · PASSED');
    return;
  }

  console.log('\n[verify:ui] 按规则分布:');
  for (const [rule, count] of Object.entries(byRule).sort((a, b) => b[1] - a[1])) {
    console.log(`  - ${rule.padEnd(26)} ${count}`);
  }

  console.log('\n[verify:ui] 按业务中心分布:');
  for (const [center, info] of Object.entries(byCenter).sort((a, b) => b[1].total - a[1].total)) {
    const ruleSummary = Object.entries(info.rules)
      .map(([r, c]) => `${r}:${c}`)
      .join(', ');
    console.log(`  - ${center.padEnd(14)} ${String(info.total).padStart(3)} 项  (${ruleSummary})`);
  }

  console.log('\n[verify:ui] 违规明细 (前 120 条):');
  for (const v of allViolations.slice(0, 120)) {
    console.log(`  - ${v.file}:${v.line} [${v.rule}] ${v.message}`);
  }
  if (allViolations.length > 120) {
    console.log(`  ... 其余 ${allViolations.length - 120} 条请使用 --json 查看`);
  }

  if (!reportOnly) {
    process.exitCode = 1;
  }
}

main();

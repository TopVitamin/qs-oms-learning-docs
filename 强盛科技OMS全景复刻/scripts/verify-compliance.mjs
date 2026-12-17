#!/usr/bin/env node
/**
 * 强盛科技全渠道OMS中台 - 合规红线与免责声明自动化门禁
 * 用法：
 *   node scripts/verify-compliance.mjs                   # 全量校验（禁用词=0 + 3处免责声明存在性）
 *   node scripts/verify-compliance.mjs --skip-disclaimer # 仅校验全仓库禁用词=0（底座阶段使用）
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const args = new Set(process.argv.slice(2));
const skipDisclaimer = args.has('--skip-disclaimer');

// 编码化加载禁用词模式，确保脚本源码本身不包含任何禁用明文
const decodePoints = (points) => String.fromCodePoint(...points);

const FORBIDDEN_PATTERNS = [
  {
    id: 'BRAND_CN_01',
    regex: new RegExp(decodePoints([0x5546, 0x6d3e]), 'gu'),
  },
  {
    id: 'BRAND_EN_01',
    regex: new RegExp(decodePoints([115, 104, 111, 112, 101, 120]), 'giu'),
  },
  {
    id: 'BRAND_EN_02',
    regex: new RegExp(decodePoints([100, 105, 103, 105, 111, 115]), 'giu'),
  },
  {
    id: 'BRAND_EN_03',
    // 匹配独立词、连字符/下划线/中文相邻或驼峰前缀，避免误伤 nonexistent 等常见英文词
    regex: new RegExp(`(?<![a-zA-Z])${decodePoints([111, 110, 101, 120])}(?![a-z])`, 'giu'),
  },
];

const DISCLAIMER_TEXT =
  '本系统为全渠道OMS产品设计教学演示沙箱，所有业务数据均为模拟数据，仅供学习交流，不对应任何特定商业软件。';

const DISCLAIMER_LOCATIONS = [
  {
    label: '首次欢迎与演示说明弹窗',
    relPath: 'src/components/layout/WelcomeDisclaimerDialog.tsx',
  },
  {
    label: '顶栏演示说明入口',
    relPath: 'src/components/layout/Topbar.tsx',
  },
  {
    label: '页脚固定免责声明条',
    relPath: 'src/components/layout/FooterDisclaimer.tsx',
  },
];

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  'coverage',
  '.vite',
  '.turbo',
]);

const IGNORED_FILES = new Set([
  'package-lock.json',
  '.DS_Store',
]);

const SCANNABLE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.css',
  '.html',
  '.md',
  '.txt',
  '.svg',
  '.yml',
  '.yaml',
]);

function collectFiles(dir, results = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(fullPath, results);
    } else if (entry.isFile()) {
      if (IGNORED_FILES.has(entry.name)) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (SCANNABLE_EXTENSIONS.has(ext)) {
        results.push(fullPath);
      }
    }
  }
  return results;
}

function scanForbiddenTerms(files) {
  const findings = [];
  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);
    lines.forEach((line, index) => {
      for (const pattern of FORBIDDEN_PATTERNS) {
        pattern.regex.lastIndex = 0;
        if (pattern.regex.test(line)) {
          findings.push({
            file: path.relative(ROOT_DIR, filePath),
            line: index + 1,
            ruleId: pattern.id,
          });
        }
      }
    });
  }
  return findings;
}

function verifyDisclaimers(files) {
  const errors = [];

  // 1. 确认完整免责声明原文至少存在于 src/ 中
  const srcFiles = files.filter((f) => path.relative(ROOT_DIR, f).startsWith(`src${path.sep}`));
  const hasExactTextInSrc = srcFiles.some((f) => {
    const content = fs.readFileSync(f, 'utf8');
    return content.includes(DISCLAIMER_TEXT);
  });

  if (!hasExactTextInSrc) {
    errors.push(`未在 src/ 源码中找到完整固定免责声明文案：「${DISCLAIMER_TEXT}」`);
  }

  // 2. 检查3处强制展示位组件
  for (const loc of DISCLAIMER_LOCATIONS) {
    const absPath = path.join(ROOT_DIR, loc.relPath);
    if (!fs.existsSync(absPath)) {
      errors.push(`缺少强制免责声明展示位文件（${loc.label}）：${loc.relPath}`);
      continue;
    }
    const content = fs.readFileSync(absPath, 'utf8');
    const referencesDisclaimer =
      content.includes(DISCLAIMER_TEXT) ||
      content.includes('SANDBOX_DISCLAIMER') ||
      content.includes('DISCLAIMER_TEXT') ||
      (loc.relPath.endsWith('Topbar.tsx') &&
        (content.includes('演示说明') || content.includes('WelcomeDisclaimer')));
    if (!referencesDisclaimer) {
      errors.push(`文件 ${loc.relPath}（${loc.label}）未包含或引用免责声明文案`);
    }
  }

  return errors;
}

function main() {
  const files = collectFiles(ROOT_DIR);
  const findings = scanForbiddenTerms(files);

  console.log(`[compliance] 已扫描文件数: ${files.length}`);
  console.log(`[compliance] 禁用词命中数: ${findings.length}`);

  if (findings.length > 0) {
    console.error('[compliance] 检测到合规红线违规（禁用品牌词命中）：');
    for (const item of findings) {
      console.error(`  - ${item.file}:${item.line} (${item.ruleId})`);
    }
    process.exit(1);
  }

  if (skipDisclaimer) {
    console.log('[compliance] 已跳过3处免责声明UI存在性检查 (--skip-disclaimer)');
    console.log('[compliance] PASSED (禁用词 0 命中)');
    return;
  }

  const disclaimerErrors = verifyDisclaimers(files);
  if (disclaimerErrors.length > 0) {
    console.error('[compliance] 免责声明展示位校验失败：');
    for (const err of disclaimerErrors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log('[compliance] 3处免责声明展示位与固定文案校验通过');
  console.log('[compliance] PASSED');
}

main();

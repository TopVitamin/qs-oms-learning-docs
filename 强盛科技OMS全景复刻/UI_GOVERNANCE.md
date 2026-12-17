# 强盛科技全渠道 OMS 中台 · 前端 UI 治理与设计规范契约

> 定位：以现代中国一线企业中台质感（参考 Arco Design / Ant Design 5 / TDesign 高阶 B 端秩序）治理全仓 79 个路由页面，做到**信息克制、高度统一、对齐精准、色彩收敛、零视觉噪音**。

## 一、不可破坏的工程与合规硬约束

1. **业务引擎与数据契约完整**：保留现有 Zustand Store、`src/engine/*` 全部状态机逻辑、全部 79 条路由（`NAV_ITEMS` 与 `ALL_CENTER_ROUTES` 严格 1:1），以及 10 个未搭建路由提示「功能尚未搭建，请查看其他模块」。
2. **合规红线**：任何源码、注释、文档、样式中严禁出现外部商业软件品牌禁用词，3 处教学沙箱免责声明必须完整保留；交付前 `npm run verify:compliance` 必须 `PASSED`。
3. **四重工程门禁**：改动交付前必须全部退出码 0：
   - `npm run typecheck`
   - `npm run verify:compliance`
   - `npm test`（当前基线 120/120，包含 79 路由防崩冒烟）
   - `npm run build`
4. **真机浏览器验收**：必须使用本地 `ego-browser` 技能（严禁使用内置无头浏览器或 `browser_subagent`）逐批真实截图并人工审图，结束后关闭任务空间与本地 Vite 服务。

---

## 二、已建立的基线（无需推翻重做）

- **左侧双栏导航**（`src/components/layout/Sidebar.tsx`）：已废除三级悬浮菜单，并移除全部红点与数字徽标，保持纯净蓝白结构。
- **全站 32px 控件高度基准**（`Input` / `Select` / `Button` / `SegmentedControl` / `Tabs[pills]`）：`size="sm"` 严格 `h-8 (32px)`，`size="md"` 严格 `h-[34px]`。
- **标准等宽筛选栏**（`src/components/oms/ProTable/FilterBar.tsx`）：1920px 严格 4 列 / 1440px 严格 3 列，右侧竖线固定动作区，下拉未选态统一展示浅灰「全部」。
- **统一视图切换器**（`src/components/ui/SegmentedControl.tsx`）：柔灰底槽 `#F2F3F5` + 纯白微投影滑块，已替换 5 处散装手写切换器。
- **操作列左对齐与去重计数条**：`ProTable` 已移除工具栏重复的 `共 X 条记录`、空工具栏合并入 `StatusTabs` 同行右侧；全仓 51 个页面 `actions` 列及 13 处手工表操作列已左对齐。

---

## 三、待本次专项治理彻底解决的 4 大硬规则

### 规则 1：表格排版「3 色 2 字号」铁律
- **色彩严控**：表格正文仅允许 3 种中性/品牌色：
  - 主信息：`#1D2129`（常规字重，仅单号或核心主金额用 `font-medium`）
  - 辅助说明/次级行：`#86909C`（或次要数值 `#4E5969`）
  - 可点击单号/链接：`#1664FF`
  - **例外**：仅真正阻断/报错/破价/失败态允许使用语义红 `#CB2634`；正常毛利率、限价、公式、库存数、折扣额**禁止**使用亮绿（`emerald`）、亮橙（`amber`）、紫色（`indigo`/`purple`/`violet`）、青色（`cyan`/`teal`）。
- **字号严控**：表格内仅允许 2 档字号：主行 `text-[12.5px]`（或 `text-xs`），辅助次行 `text-[11.5px]`；严禁 `text-[10px]` 或在单行内混用 3 种以上字号与字重。
- **操作列规范**：`操作`列表头与按钮容器永远左对齐（`align: 'left'` + `justify-start`），优先采用轻量文本链接操作（`详情` / `审核` / `编辑`），避免每行堆叠多个实心彩色大按钮。

### 规则 2：页面「信息减法」铁律（杜绝重复数据与啰嗦表达）
- **禁止 KPI 卡与 StatusTabs 重复报数**：若下方 `ProTable` 的 `StatusTabs` 已经展示 `全部 / 待审 / 失败` 计数，页面顶部不再重复堆砌同口径的 4 张 KPI 卡片（参考已重构的 `PricingPage.tsx`）。
- **禁止双层冗余计数 Tab**：主列表页优先单一清晰视角，不要把同一组数字在 KPI 卡、一级 Tab、二级 StatusTabs、表格顶部、分页栏重复写 3~4 遍。
- **精简 `PageHeader` 副标题**：列表页标题本身已自明时，删除冗长的 40~60 字说明性副标题，释放首屏高度给核心业务表。
- **消除单元格重复文案**：如已展示店铺全称（`天猫强盛官方旗舰店`），禁止上方再重复一行简称（`天猫旗舰店`）；下拉框左侧已有字段名（`所属品牌`），框内未选态统一写「全部」而非「全部所属品牌」。

### 规则 3：抽离统一表格内容原语组件
在 `src/components/oms/ProTable/` 下建立轻量标准原语并推广至高频核心页面，替代各页手写杂乱 JSX：
- `TableTextCell`（主文本 + 可选次行辅助文案，锁死 `12.5px #1D2129` + `11.5px #86909C`）
- `TableMoneyCell`（右对齐等宽金额 + 可选次行灰字注释，仅违例态标红）
- `TableActions`（左对齐统一间距的轻量文本操作组，支持主/次/危险态与最多 2 项直出 + 更多收口）

### 规则 4：建立自动化 UI 静态巡检门禁 `npm run verify:ui`
新增 `scripts/verify-ui.mjs` 并在 `package.json` 注册 `verify:ui` 脚本，全仓扫描并拦截以下违规（目标：**0 违规**）：
1. 遗留非体系品牌色（`indigo-*`、`purple-*`、`violet-*`）
2. 表格单元格内非错误场景的彩虹文字（`text-emerald-*`、`text-amber-*`、`text-cyan-*`、`text-teal-*` 等）
3. 过小字号（`text-[10px]`、`text-[9px]`）
4. 控件高度越界覆盖（对 `Input`/`SelectTrigger`/`Button` 私写 `h-7`/`h-9`/`h-[28px]`/`h-[30px]` 等，分页栏等白名单除外）
5. `actions` 列右对齐（`align: 'right'` / `justify-end` / `<th ... text-right>操作</th>`）
6. 散装手写视图切换器（未复用 `<SegmentedControl />` 或 `<TabsList variant="pills">`）
7. 明显的重复文案/冗余双计数反模式提醒（如页面同时存在 ≥3 张 `KpiCard` 且包含 `statusTabs` 的待审查清单）

---

## 四、建议执行阶段

1. **阶段 1（立门禁 + 建原语）**：落地 `scripts/verify-ui.mjs`（先跑基线摸清全仓存量违规分布）+ 新增 `TableTextCell` / `TableMoneyCell` / `TableActions` 原语组件。
2. **阶段 2（核心业务域信息减法与表格收口）**：按业务中心逐批治理高频核心页面（优先：商品中心、订单中心、履约中心、库存中心、策略中心、财务中心、调拨中心、采购与促销、接口监控），将 `verify:ui` 存量违规清零，并同步剔除冗余 KPI 卡、长副标题、重复文案与臃肿行内实心按钮。
3. **阶段 3（全仓回归 + 真机分批视觉验收）**：跑通 `typecheck` + `verify:compliance` + `verify:ui` + `npm test` + `npm run build` 五重门禁，再用 `ego-browser` 按中心分批全屏截图（1440px 与 1600px）逐张目视审查，确保最终效果清爽、高级、无死角。

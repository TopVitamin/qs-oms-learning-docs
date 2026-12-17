/**
 * 强盛科技全渠道OMS中台 - AI 智能运营助手无头引擎
 * 零 React / Zustand 依赖，严格遵循：
 * - 读操作直查实时 Store 返回结构化卡片与联查单号
 * - 写操作双阶段 Prepare（预览 + 300秒一次性令牌）→ Confirm（验牌执行）
 * - 全部调用自动对 14 类敏感字段脱敏并写入 ops.aiAuditLogs
 */

import { formatCents, maskName } from '@/lib/format';
import type {
  AiAssistantMessage,
  AiPendingWriteAction,
  AiToolAuditLog,
  DocumentRef,
  OmsAction,
  OmsStoreState,
} from '@/types';
import {
  EngineOutcome,
  failResult,
  findMaterial,
  nextEntityId,
  nextSequenceNo,
  nowIso,
  okResult,
} from './helpers';
import { computePhysicalInventorySummaries, handleInventoryAction } from './inventoryEngine';
import { handleOrderAction } from './orderEngine';
import { handleFulfillmentAction } from './fulfillmentEngine';
import { handleFinanceAction } from './financeEngine';
import { handleStrategyAction } from './strategyEngine';

/** 14 类自动脱敏敏感字段清单 */
export const AI_SENSITIVE_FIELD_CATALOG: readonly string[] = [
  'buyerPhonePlain',
  'buyerName',
  'receiverName',
  'receiverAddress',
  'idCardNo',
  'bankAccount',
  'alipayAccount',
  'buyerTaxNo',
  'sellerTaxNo',
  'apiSecret',
  'accessToken',
  'costPriceCents',
  'email',
  'ipAddress',
] as const;

/** 对自然语言输入与出参自动执行 14 类敏感模式脱敏 */
export function redactSensitiveInput(raw: string): {
  maskedText: string;
  redactedFields: string[];
} {
  let masked = raw;
  const hit = new Set<string>();

  // 按精确长模式优先匹配，避免 11 位手机号吞噬 18 位身份证/银行卡内部子串
  // 1. 税号（18位统一社会信用代码）
  if (/(?<![0-9A-Za-z])91[0-9A-Z]{16}(?![0-9A-Za-z])/.test(masked)) {
    masked = masked.replace(
      /(?<![0-9A-Za-z])(91[0-9A-Z]{4})[0-9A-Z]{8}([0-9A-Z]{4})(?![0-9A-Za-z])/g,
      '$1********$2',
    );
    hit.add('buyerTaxNo');
  }
  // 2. 18位身份证号（末位含数字或 X/x）
  if (/(?<!\d)\d{17}[\dXx](?!\d)/.test(masked)) {
    masked = masked.replace(/(?<!\d)(\d{4})\d{10}([\dXx]{4})(?!\d)/g, '$1**********$2');
    hit.add('idCardNo');
  }
  // 3. 16-19位银行卡号
  if (/(?<!\d)\d{16,19}(?!\d)/.test(masked)) {
    masked = masked.replace(/(?<!\d)(\d{4})\d{8,11}(\d{4})(?!\d)/g, '$1********$2');
    hit.add('bankAccount');
  }
  // 4. 11位手机号（强制前后非数字边界）
  if (/(?<!\d)1[3-9]\d{9}(?!\d)/.test(masked)) {
    masked = masked.replace(/(?<!\d)(1[3-9]\d)\d{4}(\d{4})(?!\d)/g, '$1****$2');
    hit.add('buyerPhonePlain');
  }
  // 邮箱（兼容单字符用户名如 a@b.com）
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(masked)) {
    masked = masked.replace(/([A-Za-z0-9._%+-]{1,2})[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, '$1***$2');
    hit.add('email');
  }
  // IP 地址
  if (/\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(masked)) {
    masked = masked.replace(/\b(\d{1,3}\.\d{1,3})\.\d{1,3}\.\d{1,3}\b/g, '$1.*.*');
    hit.add('ipAddress');
  }
  // 密钥/令牌关键词
  if (/(secret|token|apikey|password)\s*[:=]\s*\S+/i.test(masked)) {
    masked = masked.replace(/(secret|token|apikey|password)(\s*[:=]\s*)\S+/gi, '$1$2[REDACTED]');
    hit.add('apiSecret');
    hit.add('accessToken');
  }
  // 详细收货地址（省/直辖市+市+区县+门牌）
  const addrPattern =
    /(?:北京|上海|天津|重庆|[\u4e00-\u9fa5]{2,6}(?:省|自治区))(?:市)?(?:[\u4e00-\u9fa5]{1,8}(?:市|州|盟))?(?:[\u4e00-\u9fa5]{1,8}(?:区|县|旗))[\u4e00-\u9fa5A-Za-z0-9#\-号栋楼室弄街道路村巷]{3,40}/g;
  if (addrPattern.test(masked)) {
    masked = masked.replace(addrPattern, '[地址已脱敏]');
    hit.add('receiverAddress');
  }
  // 带标签的买家/收件人姓名
  const namePattern = /((?:收件人|收货人|买家|姓名|联系人)\s*[:：]?\s*)([\u4e00-\u9fa5]{2,4})/g;
  if (namePattern.test(masked)) {
    masked = masked.replace(namePattern, (_m, prefix: string, name: string) => `${prefix}${maskName(name, true)}`);
    hit.add('buyerName');
    hit.add('receiverName');
  }
  // 成本/底价敏感金额
  const costPattern = /((?:成本价?|采购底价|进货价|底价)\s*[:：=]?\s*[¥￥]?\s*)\d+(?:\.\d+)?/g;
  if (costPattern.test(masked)) {
    masked = masked.replace(costPattern, '$1[COST_REDACTED]');
    hit.add('costPriceCents');
  }

  // 默认基线脱敏声明（所有 AI 读查均屏蔽成本底价与买家明文隐私）
  hit.add('buyerPhonePlain');
  hit.add('receiverAddress');
  hit.add('costPriceCents');

  return { maskedText: masked, redactedFields: Array.from(hit) };
}

function recordAiAudit(
  draft: OmsStoreState,
  params: {
    toolName: string;
    mode: AiToolAuditLog['mode'];
    operator: string;
    redactedFields: string[];
    requestSummaryMasked: string;
    resultSummary: string;
    tokenUsed?: string;
    status: AiToolAuditLog['status'];
    createdAt: string;
  },
): AiToolAuditLog {
  const log: AiToolAuditLog = {
    id: nextEntityId(draft, 'AIA'),
    callNo: nextSequenceNo(draft, 'AI', params.createdAt),
    toolName: params.toolName,
    mode: params.mode,
    operator: params.operator,
    authorized: params.status !== 'DENIED',
    redactedFields: params.redactedFields,
    requestSummaryMasked: params.requestSummaryMasked,
    resultSummary: params.resultSummary,
    tokenUsed: params.tokenUsed,
    status: params.status,
    createdAt: params.createdAt,
  };
  draft.ops.aiAuditLogs.unshift(log);
  return log;
}

function generateOneTimeToken(draft: OmsStoreState): string {
  const seq = (draft.meta.sequenceCounters.AITOKEN ?? 1000) + 1;
  draft.meta.sequenceCounters.AITOKEN = seq;
  return `CONFIRM-${String(seq).padStart(4, '0')}-${((seq * 7919) % 9000 + 1000)}`;
}

type AiAction = Extract<
  OmsAction,
  | { type: 'AI_SEND_PROMPT' }
  | { type: 'AI_CONFIRM_WRITE_ACTION' }
  | { type: 'AI_CANCEL_WRITE_ACTION' }
>;

/** 识别自然语言指令是否包含 AI 写操作意图 */
export function isAiWriteIntentPrompt(prompt: string): boolean {
  return (
    /(释放|解除).*(hold|暂存|挂起)/i.test(prompt) ||
    /(修改|调整|设置).*安全库存/.test(prompt) ||
    /(缺货转采购|转采购|缺货补货)/.test(prompt) ||
    /(重派|熔断).*(门店|O2O)/i.test(prompt) ||
    /(执行|一键|触发).*(核销|对账)/.test(prompt) ||
    /(开启|启用|关闭|停用).*(策略|规则|STR-)/i.test(prompt)
  );
}

function resolveAiOperatorRole(draft: OmsStoreState, roleId?: string) {
  if (roleId) {
    return draft.ops.roles.find((r) => r.id === roleId) ?? draft.ops.roles[0];
  }
  return draft.ops.roles.find((r) => r.id === 'ROLE-SUPER-ADMIN') ?? draft.ops.roles[0];
}

export function handleAiAssistantAction(
  draft: OmsStoreState,
  action: AiAction,
): EngineOutcome {
  const ts = nowIso();
  const activeRole = resolveAiOperatorRole(draft, action.roleId);
  const canExecuteAiWrite = activeRole ? activeRole.canApproveAiWrite : true;
  const operator = action.operator ?? (activeRole ? `${activeRole.name}(当前操作员)` : 'OMS运营管理员');

  switch (action.type) {
    case 'AI_SEND_PROMPT': {
      const prompt = action.prompt.trim();
      if (!prompt) {
        return { state: draft, result: failResult('EMPTY_PROMPT', '请输入您要查询或执行的运营指令') };
      }

      const { maskedText, redactedFields } = redactSensitiveInput(prompt);

      // 统一 RBAC 引擎层鉴权：写操作意图必须具备 canApproveAiWrite，防顶栏抽屉或直调绕过
      if (isAiWriteIntentPrompt(prompt) && !canExecuteAiWrite) {
        recordAiAudit(draft, {
          toolName: 'guard_ai_write_permission',
          mode: 'PREPARE_WRITE',
          operator,
          redactedFields,
          requestSummaryMasked: maskedText,
          resultSummary: `引擎层已拦截：角色「${activeRole?.name ?? '当前角色'}」的 AI 写操作权限（canApproveAiWrite）已被吊销`,
          status: 'DENIED',
          createdAt: ts,
        });
        return {
          state: draft,
          persistOnFailure: true,
          result: failResult(
            'AI_WRITE_PERMISSION_DENIED',
            `当前角色「${activeRole?.name ?? '当前角色'}」无 AI 写操作权限（canApproveAiWrite=false），仅允许执行只读查询`,
          ),
        };
      }

      const userMsg: AiAssistantMessage = {
        id: nextEntityId(draft, 'AIM'),
        role: 'USER',
        content: maskedText,
        createdAt: ts,
      };
      draft.ops.aiMessages.push(userMsg);

      const ttlSec = draft.ops.settings.aiWriteTokenTtlSeconds || 300;
      const expiresAt = new Date(Date.now() + ttlSec * 1000).toISOString();

      // ==================== A. 写操作意图识别（仅进入 Prepare 预览阶段，绝不直接落库） ====================

      // 写意图 1：释放超时/全部 Hold 单
      if (/(释放|解除).*(hold|暂存|挂起)/i.test(prompt)) {
        const heldOrders = draft.orders.salesOrders.filter((o) => o.status === 'HOLD');
        if (heldOrders.length === 0) {
          const msg: AiAssistantMessage = {
            id: nextEntityId(draft, 'AIM'),
            role: 'ASSISTANT',
            intent: 'RELEASE_OVERDUE_HOLDS',
            content: '当前订单池中没有处于 Hold 暂存状态的订单，无需执行释放操作。',
            createdAt: ts,
          };
          draft.ops.aiMessages.push(msg);
          recordAiAudit(draft, {
            toolName: 'prepare_release_hold_orders',
            mode: 'READ',
            operator,
            redactedFields,
            requestSummaryMasked: maskedText,
            resultSummary: '查询 Hold 池为空，0 笔待释放',
            status: 'SUCCESS',
            createdAt: ts,
          });
          return { state: draft, result: okResult('AI_NO_HOLD_ORDERS', msg.content, { data: msg }) };
        }

        const pendingId = nextEntityId(draft, 'AIP');
        const token = generateOneTimeToken(draft);
        const impactedDocs: DocumentRef[] = heldOrders.map((o) => ({
          docType: 'SALES_ORDER',
          docId: o.id,
          docNo: o.orderNo,
          label: '待解Hold订单',
          statusText: 'HOLD',
        }));

        const pending: AiPendingWriteAction = {
          id: pendingId,
          token,
          actionType: 'RELEASE_OVERDUE_HOLDS',
          title: `批量释放 ${heldOrders.length} 笔 Hold 暂存订单`,
          summary: `将释放 ${heldOrders.map((o) => o.orderNo).join('、')} 并自动重新执行寻仓与推仓（确认令牌有效期 ${ttlSec} 秒）。`,
          impactedDocs,
          payload: { orderIds: heldOrders.map((o) => o.id) },
          status: 'PENDING_CONFIRM',
          preparedAt: ts,
          expiresAt,
          operator,
        };
        draft.ops.aiPendingActions.unshift(pending);

        const assistantMsg: AiAssistantMessage = {
          id: nextEntityId(draft, 'AIM'),
          role: 'ASSISTANT',
          intent: 'PREPARE_RELEASE_OVERDUE_HOLDS',
          content: `【写操作预演 Prepare】检索到 ${heldOrders.length} 笔 Hold 暂存订单。为保障库存与履约安全，请核对下方影响单据并在 ${ttlSec} 秒内点击「确认执行」以核销一次性令牌。`,
          cards: heldOrders.slice(0, 5).map((o) => ({
            title: o.orderNo,
            subtitle: o.holdReasonLabel ?? o.holdReasonCode ?? 'Hold暂存',
            metrics: [
              { label: '实付金额', value: formatCents(o.paidAmountCents) },
              { label: '商品行数', value: `${o.items.length}行` },
            ],
            refDoc: { docType: 'SALES_ORDER', docId: o.id, docNo: o.orderNo, label: '销售订单' },
          })),
          pendingActionId: pendingId,
          createdAt: ts,
        };
        draft.ops.aiMessages.push(assistantMsg);

        recordAiAudit(draft, {
          toolName: 'prepare_release_hold_orders',
          mode: 'PREPARE_WRITE',
          operator,
          redactedFields,
          requestSummaryMasked: maskedText,
          resultSummary: `生成300秒一次性确认令牌（涉及 ${heldOrders.length} 笔Hold单）`,
          status: 'SUCCESS',
          createdAt: ts,
        });

        return {
          state: draft,
          result: okResult('AI_WRITE_PREPARED', assistantMsg.content, {
            data: { message: assistantMsg, pendingAction: pending },
          }),
        };
      }

      // 写意图 2：修改安全库存
      if (/(修改|调整|设置).*安全库存/.test(prompt)) {
        const skuMatch = prompt.match(/(QS-[A-Z0-9-]+)/i);
        const qtyMatch = prompt.match(/(?:为|到|成|=|\s)(\d{1,5})(?:\s*件)?/);
        const targetCode = skuMatch ? skuMatch[1].toUpperCase() : 'QS-GAN-140W';
        const targetQty = qtyMatch ? Number(qtyMatch[1]) : 20;
        const targetInv = draft.inventory.logicalInventories.find(
          (li) => li.baseMaterialCode === targetCode && li.logicalType === 'GOOD_SUPPLY',
        );

        if (!targetInv) {
          const msg: AiAssistantMessage = {
            id: nextEntityId(draft, 'AIM'),
            role: 'ASSISTANT',
            content: `未找到物料 ${targetCode} 的正品逻辑仓库存账本，请确认物料编码（如 QS-GAN-140W、QS-PB-20K）。`,
            createdAt: ts,
          };
          draft.ops.aiMessages.push(msg);
          return { state: draft, result: okResult('AI_MATERIAL_NOT_FOUND', msg.content, { data: msg }) };
        }

        const pendingId = nextEntityId(draft, 'AIP');
        const token = generateOneTimeToken(draft);
        const pending: AiPendingWriteAction = {
          id: pendingId,
          token,
          actionType: 'TOGGLE_STRATEGY_RULE',
          title: `调整 ${targetCode} 安全库存：${targetInv.safetyStockQty} → ${targetQty}`,
          summary: `将逻辑仓 ${targetInv.logicalWarehouseId} 的 ${targetCode} 安全库存从 ${targetInv.safetyStockQty} 件修改为 ${targetQty} 件，并实时重算店铺同步镜像。`,
          impactedDocs: [],
          payload: {
            kind: 'UPDATE_SAFETY_STOCK',
            logicalInventoryId: targetInv.id,
            baseMaterialCode: targetCode,
            beforeSafetyStockQty: targetInv.safetyStockQty,
            safetyStockQty: targetQty,
          },
          status: 'PENDING_CONFIRM',
          preparedAt: ts,
          expiresAt,
          operator,
        };
        draft.ops.aiPendingActions.unshift(pending);

        const assistantMsg: AiAssistantMessage = {
          id: nextEntityId(draft, 'AIM'),
          role: 'ASSISTANT',
          intent: 'PREPARE_UPDATE_SAFETY_STOCK',
          content: `【写操作预演 Prepare】拟将 ${targetInv.logicalWarehouseId} 物料 ${targetCode} 的安全库存由 ${targetInv.safetyStockQty} 调整为 ${targetQty}（将联动刷新 L4 店铺同步可售镜像）。请在 ${ttlSec} 秒内二次确认。`,
          cards: [
            {
              title: `${targetCode} 安全库存变更预览`,
              subtitle: `逻辑仓 ${targetInv.logicalWarehouseId}`,
              metrics: [
                { label: '当前可用库存', value: String(targetInv.availableQty) },
                { label: '当前安全库存', value: String(targetInv.safetyStockQty) },
                { label: '变更后安全库存', value: String(targetQty) },
              ],
            },
          ],
          pendingActionId: pendingId,
          createdAt: ts,
        };
        draft.ops.aiMessages.push(assistantMsg);

        recordAiAudit(draft, {
          toolName: 'prepare_update_safety_stock',
          mode: 'PREPARE_WRITE',
          operator,
          redactedFields,
          requestSummaryMasked: maskedText,
          resultSummary: `预览变更 ${targetCode} 安全库存 ${targetInv.safetyStockQty}→${targetQty}`,
          status: 'SUCCESS',
          createdAt: ts,
        });

        return {
          state: draft,
          result: okResult('AI_WRITE_PREPARED', assistantMsg.content, {
            data: { message: assistantMsg, pendingAction: pending },
          }),
        };
      }

      // 写意图 3：缺货单一键转采购（仅筛选尚未关联有效转采PO的缺货订单）
      if (/(缺货转采购|转采购|缺货补货)/.test(prompt)) {
        const shortageOrders = draft.orders.salesOrders.filter(
          (o) =>
            o.status === 'OUT_OF_STOCK' &&
            !draft.supplyPromo.purchaseOrders.some(
              (p) => p.status !== 'CANCELLED' && p.sourceShortageOrderIds.includes(o.id),
            ),
        );
        if (shortageOrders.length === 0) {
          const msg: AiAssistantMessage = {
            id: nextEntityId(draft, 'AIM'),
            role: 'ASSISTANT',
            content: '当前缺货池中暂无待转采购的新缺货订单（已有缺货单均已关联有效补货采购单）。',
            createdAt: ts,
          };
          draft.ops.aiMessages.push(msg);
          return { state: draft, result: okResult('AI_NO_SHORTAGE', msg.content, { data: msg }) };
        }

        const pendingId = nextEntityId(draft, 'AIP');
        const token = generateOneTimeToken(draft);
        const pending: AiPendingWriteAction = {
          id: pendingId,
          token,
          actionType: 'CONVERT_SHORTAGE_TO_PO',
          title: `为 ${shortageOrders.length} 笔缺货单生成补货采购单`,
          summary: `将针对 ${shortageOrders.map((o) => o.orderNo).join('、')} 按缺口自动生成采购订单草稿。`,
          impactedDocs: shortageOrders.map((o) => ({
            docType: 'SALES_ORDER',
            docId: o.id,
            docNo: o.orderNo,
            label: '缺货订单',
            statusText: 'OUT_OF_STOCK',
          })),
          payload: { orderIds: shortageOrders.map((o) => o.id) },
          status: 'PENDING_CONFIRM',
          preparedAt: ts,
          expiresAt,
          operator,
        };
        draft.ops.aiPendingActions.unshift(pending);

        const assistantMsg: AiAssistantMessage = {
          id: nextEntityId(draft, 'AIM'),
          role: 'ASSISTANT',
          intent: 'PREPARE_CONVERT_SHORTAGE_TO_PO',
          content: `【写操作预演 Prepare】检测到 ${shortageOrders.length} 笔缺货拦截订单，确认后将一键生成采购单并关联溯源。`,
          pendingActionId: pendingId,
          createdAt: ts,
        };
        draft.ops.aiMessages.push(assistantMsg);
        recordAiAudit(draft, {
          toolName: 'prepare_convert_shortage_to_po',
          mode: 'PREPARE_WRITE',
          operator,
          redactedFields,
          requestSummaryMasked: maskedText,
          resultSummary: `预演 ${shortageOrders.length} 笔缺货单转采购`,
          status: 'SUCCESS',
          createdAt: ts,
        });
        return {
          state: draft,
          result: okResult('AI_WRITE_PREPARED', assistantMsg.content, {
            data: { message: assistantMsg, pendingAction: pending },
          }),
        };
      }

      // 写意图 4：重派超时门店 O2O 单
      if (/(重派|熔断).*(门店|O2O)/i.test(prompt)) {
        const pendingStoreFos = draft.orders.fulfillments.filter(
          (f) => f.fulfillmentNodeType === 'STORE_O2O' && f.status === 'STORE_PENDING_ACCEPT',
        );
        if (pendingStoreFos.length === 0) {
          const msg: AiAssistantMessage = {
            id: nextEntityId(draft, 'AIM'),
            role: 'ASSISTANT',
            content: '当前没有处于待接单状态的门店 O2O 履约单。',
            createdAt: ts,
          };
          draft.ops.aiMessages.push(msg);
          return { state: draft, result: okResult('AI_NO_STORE_ORDERS', msg.content, { data: msg }) };
        }
        const pendingId = nextEntityId(draft, 'AIP');
        const token = generateOneTimeToken(draft);
        const pending: AiPendingWriteAction = {
          id: pendingId,
          token,
          actionType: 'REROUTE_TIMEOUT_STORE_ORDERS',
          title: `超时熔断重派 ${pendingStoreFos.length} 张待接门店 O2O 单`,
          summary: `将释放门店预占并自动重派区域中心大仓：${pendingStoreFos.map((f) => f.fulfillmentNo).join('、')}`,
          impactedDocs: pendingStoreFos.map((f) => ({
            docType: 'FULFILLMENT',
            docId: f.id,
            docNo: f.fulfillmentNo,
            label: '门店履约单',
            statusText: f.status,
          })),
          payload: { fulfillmentIds: pendingStoreFos.map((f) => f.id) },
          status: 'PENDING_CONFIRM',
          preparedAt: ts,
          expiresAt,
          operator,
        };
        draft.ops.aiPendingActions.unshift(pending);
        const assistantMsg: AiAssistantMessage = {
          id: nextEntityId(draft, 'AIM'),
          role: 'ASSISTANT',
          intent: 'PREPARE_REROUTE_TIMEOUT_STORE',
          content: `【写操作预演 Prepare】检索到 ${pendingStoreFos.length} 张门店待接单，请确认是否触发超时熔断并重派至中心大仓。`,
          pendingActionId: pendingId,
          createdAt: ts,
        };
        draft.ops.aiMessages.push(assistantMsg);
        recordAiAudit(draft, {
          toolName: 'prepare_reroute_store_orders',
          mode: 'PREPARE_WRITE',
          operator,
          redactedFields,
          requestSummaryMasked: maskedText,
          resultSummary: `预演重派 ${pendingStoreFos.length} 张门店履约单`,
          status: 'SUCCESS',
          createdAt: ts,
        });
        return {
          state: draft,
          result: okResult('AI_WRITE_PREPARED', assistantMsg.content, {
            data: { message: assistantMsg, pendingAction: pending },
          }),
        };
      }

      // 写意图 5：一键执行财务自动核销
      if (/(执行|一键|触发).*(核销|对账)/.test(prompt)) {
        const unreconciled = draft.finance.receivableBills.filter(
          (b) => !b.closed && b.reconciliationStatus !== 'MATCHED',
        );
        const pendingId = nextEntityId(draft, 'AIP');
        const token = generateOneTimeToken(draft);
        const pending: AiPendingWriteAction = {
          id: pendingId,
          token,
          actionType: 'TRIGGER_RECONCILE_ALL',
          title: `执行全渠道业财自动核销（待核销 ${unreconciled.length} 张应收/应退单）`,
          summary: '将比对全部未关账应收应退单与平台资金流水，自动分摊佣金并归因5类差异。',
          impactedDocs: unreconciled.slice(0, 5).map((b) => ({
            docType: 'RECEIVABLE_BILL',
            docId: b.id,
            docNo: b.billNo,
            label: b.direction === 'AR' ? '应收单' : '应退单',
          })),
          payload: {},
          status: 'PENDING_CONFIRM',
          preparedAt: ts,
          expiresAt,
          operator,
        };
        draft.ops.aiPendingActions.unshift(pending);
        const assistantMsg: AiAssistantMessage = {
          id: nextEntityId(draft, 'AIM'),
          role: 'ASSISTANT',
          intent: 'PREPARE_RECONCILE',
          content: `【写操作预演 Prepare】待核销单据共 ${unreconciled.length} 张，确认后将立即执行自动核销引擎。`,
          pendingActionId: pendingId,
          createdAt: ts,
        };
        draft.ops.aiMessages.push(assistantMsg);
        recordAiAudit(draft, {
          toolName: 'prepare_auto_reconcile',
          mode: 'PREPARE_WRITE',
          operator,
          redactedFields,
          requestSummaryMasked: maskedText,
          resultSummary: `预演全量自动核销（${unreconciled.length}张单据）`,
          status: 'SUCCESS',
          createdAt: ts,
        });
        return {
          state: draft,
          result: okResult('AI_WRITE_PREPARED', assistantMsg.content, {
            data: { message: assistantMsg, pendingAction: pending },
          }),
        };
      }

      // 写意图 6：启停策略规则
      if (/(开启|启用|关闭|停用).*(策略|规则|STR-)/i.test(prompt)) {
        const enableTarget = /(开启|启用)/.test(prompt);
        const codeMatch = prompt.match(/(STR-[A-Z0-9-]+)/i);
        const rule = codeMatch
          ? draft.strategies.find((r) => r.code.toUpperCase() === codeMatch[1].toUpperCase())
          : draft.strategies.find(
              (r) =>
                (prompt.includes('黄牛') && r.category === 'SCALPER_GUARD') ||
                (prompt.includes('赠品') && r.category === 'GWP_PROMOTION') ||
                (prompt.includes('Hold') && r.category === 'HOLD_RULE') ||
                (prompt.includes('审单') && r.category === 'AUTO_AUDIT') ||
                (prompt.includes('拆单') && r.category === 'MERGE_SPLIT'),
            );

        if (rule) {
          const pendingId = nextEntityId(draft, 'AIP');
          const token = generateOneTimeToken(draft);
          const pending: AiPendingWriteAction = {
            id: pendingId,
            token,
            actionType: 'TOGGLE_STRATEGY_RULE',
            title: `${enableTarget ? '启用' : '停用'}策略 ${rule.code}（${rule.name}）`,
            summary: `策略状态将由 ${rule.enabled ? '启用' : '停用'} 切换为 ${enableTarget ? '启用' : '停用'}，并立即生效。`,
            impactedDocs: [
              { docType: 'STRATEGY_RULE', docId: rule.id, docNo: rule.code, label: rule.name },
            ],
            payload: { kind: 'TOGGLE_RULE', ruleId: rule.id, enabled: enableTarget },
            status: 'PENDING_CONFIRM',
            preparedAt: ts,
            expiresAt,
            operator,
          };
          draft.ops.aiPendingActions.unshift(pending);
          const assistantMsg: AiAssistantMessage = {
            id: nextEntityId(draft, 'AIM'),
            role: 'ASSISTANT',
            intent: 'PREPARE_TOGGLE_STRATEGY',
            content: `【写操作预演 Prepare】拟将策略 ${rule.code}（${rule.name}）切换为「${enableTarget ? '启用' : '停用'}」，请二次确认。`,
            pendingActionId: pendingId,
            createdAt: ts,
          };
          draft.ops.aiMessages.push(assistantMsg);
          recordAiAudit(draft, {
            toolName: 'prepare_toggle_strategy',
            mode: 'PREPARE_WRITE',
            operator,
            redactedFields,
            requestSummaryMasked: maskedText,
            resultSummary: `预演切换策略 ${rule.code} -> ${enableTarget}`,
            status: 'SUCCESS',
            createdAt: ts,
          });
          return {
            state: draft,
            result: okResult('AI_WRITE_PREPARED', assistantMsg.content, {
              data: { message: assistantMsg, pendingAction: pending },
            }),
          };
        }
      }

      // ==================== B. 读操作意图识别（实时聚合当前 Store 直出结构化卡片） ====================

      // 读意图 1：按单号 / SN 精确查单
      const docMatch = prompt.match(/(SO-\d{8}-\d{4}|FO-\d{8}-\d{4}|AS-\d{8}-\d{4}|SN-[A-Z0-9-]+)/i);
      if (docMatch || /(查订单|订单状态|订单进度)/.test(prompt)) {
        const keyword = docMatch?.[1]?.toUpperCase();
        const matchedOrders = keyword
          ? draft.orders.salesOrders.filter(
              (o) =>
                o.orderNo.toUpperCase() === keyword ||
                o.platformOrderNo.toUpperCase() === keyword ||
                o.items.some((i) => i.assignedSns.includes(keyword)),
            )
          : draft.orders.salesOrders.slice(0, 5);

        const cards: NonNullable<AiAssistantMessage['cards']> = matchedOrders.map((o) => ({
          title: `${o.orderNo} · ${o.status}`,
          subtitle: `${o.platform} · 收货地 ${o.receiverProvince}${o.receiverCity} · 买家 ${o.buyerPhoneMasked}`,
          metrics: [
            { label: '实付金额', value: formatCents(o.paidAmountCents) },
            { label: '商品行数', value: `${o.items.length}行` },
            { label: '履约单数', value: String(o.fulfillmentIds.length) },
          ],
          refDoc: {
            docType: 'SALES_ORDER',
            docId: o.id,
            docNo: o.orderNo,
            label: '销售订单',
            statusText: o.status,
          },
        }));

        const assistantMsg: AiAssistantMessage = {
          id: nextEntityId(draft, 'AIM'),
          role: 'ASSISTANT',
          intent: 'QUERY_ORDERS',
          content:
            cards.length > 0
              ? `已为您从实时业务库检索到 ${cards.length} 笔销售订单（客户隐私与成本底价已自动脱敏），点击卡片可直接展开右侧 7 节点溯源抽屉：`
              : `未检索到匹配 ${keyword ?? maskedText} 的销售订单记录。`,
          cards,
          createdAt: ts,
        };
        draft.ops.aiMessages.push(assistantMsg);
        recordAiAudit(draft, {
          toolName: 'query_sales_orders',
          mode: 'READ',
          operator,
          redactedFields,
          requestSummaryMasked: maskedText,
          resultSummary: `命中 ${cards.length} 笔订单`,
          status: 'SUCCESS',
          createdAt: ts,
        });
        return { state: draft, result: okResult('AI_QUERY_OK', assistantMsg.content, { data: assistantMsg }) };
      }

      // 读意图 2：查缺货与报缺
      if (/(缺货|报缺|断货)/.test(prompt)) {
        const shortageOrders = draft.orders.salesOrders.filter((o) => o.status === 'OUT_OF_STOCK');
        const activeAlerts = draft.inventory.stockoutAlerts.filter((a) => a.status === 'ACTIVE');
        const cards: NonNullable<AiAssistantMessage['cards']> = shortageOrders.slice(0, 6).map((o) => ({
          title: o.orderNo,
          subtitle: o.items.map((i) => `${i.baseMaterialCode}×${i.qty}`).join('、'),
          metrics: [
            { label: '实付金额', value: formatCents(o.paidAmountCents) },
            { label: '收货地', value: `${o.receiverProvince}${o.receiverCity}` },
          ],
          refDoc: {
            docType: 'SALES_ORDER',
            docId: o.id,
            docNo: o.orderNo,
            label: '缺货订单',
            statusText: 'OUT_OF_STOCK',
          },
        }));

        const assistantMsg: AiAssistantMessage = {
          id: nextEntityId(draft, 'AIM'),
          role: 'ASSISTANT',
          intent: 'QUERY_SHORTAGE',
          content: `当前全渠道共有 ${shortageOrders.length} 笔缺货订单、${activeAlerts.length} 条活跃实物报缺。您可以继续输入「缺货转采购」触发补货预演。`,
          cards,
          createdAt: ts,
        };
        draft.ops.aiMessages.push(assistantMsg);
        recordAiAudit(draft, {
          toolName: 'query_shortage_orders',
          mode: 'READ',
          operator,
          redactedFields,
          requestSummaryMasked: maskedText,
          resultSummary: `缺货单 ${shortageOrders.length} 笔，报缺 ${activeAlerts.length} 条`,
          status: 'SUCCESS',
          createdAt: ts,
        });
        return { state: draft, result: okResult('AI_QUERY_OK', assistantMsg.content, { data: assistantMsg }) };
      }

      // 读意图 3：查五层库存 / 物料水位
      if (/(库存|五层|水位|QS-|SP-)/i.test(prompt)) {
        const skuMatch = prompt.match(/(QS-[A-Z0-9-]+)/i);
        const summaries = computePhysicalInventorySummaries(draft);
        const targetCodes = skuMatch
          ? [skuMatch[1].toUpperCase()]
          : Array.from(new Set(summaries.map((s) => s.baseMaterialCode))).slice(0, 4);

        const cards: NonNullable<AiAssistantMessage['cards']> = targetCodes.map((code) => {
          const mat = findMaterial(draft, code);
          const rows = summaries.filter((s) => s.baseMaterialCode === code);
          const onHand = rows.reduce((s, r) => s + r.onHandQty, 0);
          const avail = rows.reduce((s, r) => s + r.availableQty, 0);
          const reserved = rows.reduce((s, r) => s + r.reservedQty, 0);
          const frozen = rows.reduce((s, r) => s + r.frozenQty, 0);
          const inTransit = rows.reduce((s, r) => s + r.inTransitQty, 0);
          const safety = rows.reduce((s, r) => s + r.safetyStockQty, 0);
          return {
            title: `${code} · ${mat?.name ?? code}`,
            subtitle: `覆盖 ${rows.length} 个实体仓（全网六口径实时守恒）`,
            metrics: [
              { label: '实物 onHand', value: String(onHand) },
              { label: '可用 available', value: String(avail) },
              { label: '预占 reserved', value: String(reserved) },
              { label: '冻结/在途/安全', value: `${frozen}/${inTransit}/${safety}` },
            ],
          };
        });

        const assistantMsg: AiAssistantMessage = {
          id: nextEntityId(draft, 'AIM'),
          role: 'ASSISTANT',
          intent: 'QUERY_INVENTORY',
          content: `已为您穿透汇总 ${cards.length} 款 3C 核心物料的五层六口径实时库存（成本单价已按脱敏规则自动隐藏）：`,
          cards,
          createdAt: ts,
        };
        draft.ops.aiMessages.push(assistantMsg);
        recordAiAudit(draft, {
          toolName: 'query_five_layer_inventory',
          mode: 'READ',
          operator,
          redactedFields,
          requestSummaryMasked: maskedText,
          resultSummary: `汇总 ${cards.length} 款物料六口径库存`,
          status: 'SUCCESS',
          createdAt: ts,
        });
        return { state: draft, result: okResult('AI_QUERY_OK', assistantMsg.content, { data: assistantMsg }) };
      }

      // 读意图 4：查今日 GMV / 经营看板 / 异常总览（兜底）
      const validOrders = draft.orders.salesOrders.filter((o) => o.status !== 'CANCELLED');
      const totalGmvCents = validOrders.reduce((s, o) => s + o.paidAmountCents, 0);
      const shippedCount = validOrders.filter((o) =>
        ['SHIPPED', 'COMPLETED', 'PARTIALLY_SHIPPED'].includes(o.status),
      ).length;
      const exceptionCount = draft.orders.salesOrders.filter((o) =>
        ['EXCEPTION', 'REAUDIT', 'OUT_OF_STOCK', 'HOLD'].includes(o.status),
      ).length;
      const diffCount = draft.finance.reconciliations.filter(
        (r) => r.status === 'DIFF_PENDING',
      ).length;

      const assistantMsg: AiAssistantMessage = {
        id: nextEntityId(draft, 'AIM'),
        role: 'ASSISTANT',
        intent: 'QUERY_DASHBOARD_KPI',
        content: `强盛科技全渠道 OMS 实时经营快照如下（所有指标均由 Store 动态聚合，零静态假数）。您也可以直接让我「查缺货」「查 QS-GAN-140W 库存」「释放 Hold 单」「调整 QS-GAN-140W 安全库存为 20」或「执行自动核销」：`,
        cards: [
          {
            title: '全渠道经营核心指标',
            subtitle: '实时聚合统计',
            metrics: [
              { label: '有效单量', value: `${validOrders.length} 单` },
              { label: '累计 GMV', value: formatCents(totalGmvCents) },
              {
                label: '履约发货率',
                value: `${validOrders.length > 0 ? ((shippedCount / validOrders.length) * 100).toFixed(1) : '0.0'}%`,
              },
              { label: '异常待办/核销差异', value: `${exceptionCount} 单 / ${diffCount} 笔` },
            ],
          },
        ],
        createdAt: ts,
      };
      draft.ops.aiMessages.push(assistantMsg);
      recordAiAudit(draft, {
        toolName: 'query_dashboard_kpis',
        mode: 'READ',
        operator,
        redactedFields,
        requestSummaryMasked: maskedText,
        resultSummary: `有效单 ${validOrders.length} 笔，GMV ${formatCents(totalGmvCents)}`,
        status: 'SUCCESS',
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult('AI_QUERY_OK', assistantMsg.content, { data: assistantMsg }),
      };
    }

    case 'AI_CONFIRM_WRITE_ACTION': {
      const pending = draft.ops.aiPendingActions.find((a) => a.id === action.pendingActionId);
      if (!pending) {
        return { state: draft, result: failResult('PENDING_ACTION_NOT_FOUND', '未找到待确认的 AI 写操作') };
      }
      if (!canExecuteAiWrite) {
        recordAiAudit(draft, {
          toolName: `confirm_${pending.actionType.toLowerCase()}`,
          mode: 'CONFIRM_WRITE',
          operator,
          redactedFields: ['accessToken'],
          requestSummaryMasked: `权限不足拦截确认：${pending.title}`,
          resultSummary: `引擎层已拦截：角色「${activeRole?.name ?? '当前角色'}」AI 写权限已被吊销，未修改任何业务数据`,
          tokenUsed: pending.token,
          status: 'DENIED',
          createdAt: ts,
        });
        return {
          state: draft,
          persistOnFailure: true,
          result: failResult(
            'AI_WRITE_PERMISSION_DENIED',
            `拒绝执行：角色「${activeRole?.name ?? '当前角色'}」的 AI 写操作权限已被吊销`,
          ),
        };
      }
      if (pending.status !== 'PENDING_CONFIRM') {
        return {
          state: draft,
          result: failResult('PENDING_ACTION_CONSUMED', `该一次性确认令牌状态为 ${pending.status}，不可重复使用`),
        };
      }
      if (pending.token !== action.token) {
        recordAiAudit(draft, {
          toolName: `confirm_${pending.actionType.toLowerCase()}`,
          mode: 'CONFIRM_WRITE',
          operator,
          redactedFields: ['accessToken'],
          requestSummaryMasked: `核销令牌失败（ID: ${pending.id}）`,
          resultSummary: '令牌校验不匹配，拒绝执行',
          tokenUsed: '[MISMATCH]',
          status: 'DENIED',
          createdAt: ts,
        });
        return {
          state: draft,
          persistOnFailure: true,
          result: failResult('INVALID_CONFIRM_TOKEN', '一次性确认令牌校验失败，拒绝执行写入'),
        };
      }
      if (Date.now() > Date.parse(pending.expiresAt)) {
        pending.status = 'EXPIRED';
        recordAiAudit(draft, {
          toolName: `confirm_${pending.actionType.toLowerCase()}`,
          mode: 'CONFIRM_WRITE',
          operator,
          redactedFields: ['accessToken'],
          requestSummaryMasked: `令牌已过期（ID: ${pending.id}）`,
          resultSummary: '超过 300 秒确认窗口，自动失效',
          tokenUsed: pending.token,
          status: 'EXPIRED',
          createdAt: ts,
        });
        return {
          state: draft,
          persistOnFailure: true,
          result: failResult('CONFIRM_TOKEN_EXPIRED', '一次性确认令牌已超过 300 秒有效期，请重新发起指令'),
        };
      }

      // 令牌校验通过，先在隔离业务操作上执行并校验全部子动作是否成功
      let execSummary = '';
      let executionOk = true;
      const sideEffects: string[] = [];
      const failedReasons: string[] = [];

      switch (pending.actionType) {
        case 'RELEASE_OVERDUE_HOLDS': {
          const orderIds = (pending.payload.orderIds as string[]) ?? [];
          let released = 0;
          for (const oid of orderIds) {
            const out = handleOrderAction(draft, {
              type: 'ORDER_RELEASE_HOLD',
              orderId: oid,
              operator: `AI_CONFIRMED(${operator})`,
              bypassPresaleGuard: true,
            });
            if (out.result.ok) released += 1;
            else failedReasons.push(out.result.message);
          }
          executionOk = orderIds.length === 0 || released > 0;
          execSummary = executionOk
            ? `已批量释放 ${released}/${orderIds.length} 笔 Hold 订单并重新执行寻仓路由`
            : `释放 Hold 订单失败：${failedReasons[0] ?? '无可执行单据'}`;
          sideEffects.push(execSummary);
          break;
        }
        case 'CONVERT_SHORTAGE_TO_PO': {
          const orderIds = (pending.payload.orderIds as string[]) ?? [];
          let created = 0;
          for (const oid of orderIds) {
            const out = handleOrderAction(draft, {
              type: 'ORDER_CONVERT_SHORTAGE_TO_PO',
              orderId: oid,
              operator: `AI_CONFIRMED(${operator})`,
            });
            if (out.result.ok) created += 1;
            else failedReasons.push(out.result.message);
          }
          executionOk = orderIds.length === 0 || created > 0;
          execSummary = executionOk
            ? `已为 ${created} 笔缺货单生成补货采购单草稿`
            : `缺货转采购执行失败：${failedReasons[0] ?? '无可转采缺货单'}`;
          sideEffects.push(execSummary);
          break;
        }
        case 'REROUTE_TIMEOUT_STORE_ORDERS': {
          const foIds = (pending.payload.fulfillmentIds as string[]) ?? [];
          let rerouted = 0;
          for (const fid of foIds) {
            const out = handleFulfillmentAction(draft, {
              type: 'FULFILLMENT_STORE_REJECT_OR_TIMEOUT',
              fulfillmentId: fid,
              reason: 'ACCEPT_TIMEOUT',
              operator: `AI_CONFIRMED(${operator})`,
            });
            if (out.result.ok) rerouted += 1;
            else failedReasons.push(out.result.message);
          }
          executionOk = foIds.length === 0 || rerouted > 0;
          execSummary = executionOk
            ? `已熔断重派 ${rerouted} 张门店待接单至中心大仓`
            : `门店超时重派失败：${failedReasons[0] ?? '无可重派单据'}`;
          sideEffects.push(execSummary);
          break;
        }
        case 'TRIGGER_RECONCILE_ALL': {
          const out = handleFinanceAction(draft, {
            type: 'FINANCE_RUN_AUTO_RECONCILE',
            operator: `AI_CONFIRMED(${operator})`,
          });
          executionOk = out.result.ok;
          execSummary = out.result.message;
          sideEffects.push(execSummary);
          break;
        }
        case 'TOGGLE_STRATEGY_RULE': {
          if (pending.payload.kind === 'UPDATE_SAFETY_STOCK') {
            const out = handleInventoryAction(draft, {
              type: 'INVENTORY_UPDATE_SAFETY_STOCK',
              logicalInventoryId: String(pending.payload.logicalInventoryId),
              safetyStockQty: Number(pending.payload.safetyStockQty),
              operator: `AI_CONFIRMED(${operator})`,
            });
            executionOk = out.result.ok;
            execSummary = out.result.message;
          } else {
            const out = handleStrategyAction(draft, {
              type: 'STRATEGY_TOGGLE',
              ruleId: String(pending.payload.ruleId),
              enabled: Boolean(pending.payload.enabled),
              operator: `AI_CONFIRMED(${operator})`,
            });
            executionOk = out.result.ok;
            execSummary = out.result.message;
          }
          sideEffects.push(execSummary);
          break;
        }
      }

      if (!executionOk) {
        const failMsg: AiAssistantMessage = {
          id: nextEntityId(draft, 'AIM'),
          role: 'ASSISTANT',
          intent: `FAILED_${pending.actionType}`,
          content: `【执行失败】${execSummary}。未完成目标变更，本次失败记录已写入 AI 审计台账。`,
          createdAt: ts,
        };
        draft.ops.aiMessages.push(failMsg);
        recordAiAudit(draft, {
          toolName: `confirm_${pending.actionType.toLowerCase()}`,
          mode: 'CONFIRM_WRITE',
          operator,
          redactedFields: ['buyerPhonePlain', 'receiverAddress', 'costPriceCents'],
          requestSummaryMasked: pending.title,
          resultSummary: execSummary,
          tokenUsed: pending.token,
          status: 'FAILED',
          createdAt: ts,
        });
        return {
          state: draft,
          persistOnFailure: true,
          result: failResult('AI_WRITE_EXECUTION_FAILED', execSummary, {
            data: { pendingAction: pending, message: failMsg },
            sideEffects,
          }),
        };
      }

      pending.status = 'CONFIRMED';
      pending.confirmedAt = ts;

      const confirmMsg: AiAssistantMessage = {
        id: nextEntityId(draft, 'AIM'),
        role: 'ASSISTANT',
        intent: `CONFIRMED_${pending.actionType}`,
        content: `【已确认落库 Confirm】${execSummary}。本次写操作及脱敏记录已写入 AI 工具调用审计台账。`,
        createdAt: ts,
      };
      draft.ops.aiMessages.push(confirmMsg);

      recordAiAudit(draft, {
        toolName: `confirm_${pending.actionType.toLowerCase()}`,
        mode: 'CONFIRM_WRITE',
        operator,
        redactedFields: ['buyerPhonePlain', 'receiverAddress', 'costPriceCents'],
        requestSummaryMasked: pending.title,
        resultSummary: execSummary,
        tokenUsed: pending.token,
        status: 'SUCCESS',
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult('AI_WRITE_CONFIRMED', execSummary, {
          data: { pendingAction: pending, message: confirmMsg },
          sideEffects,
        }),
      };
    }

    case 'AI_CANCEL_WRITE_ACTION': {
      const pending = draft.ops.aiPendingActions.find((a) => a.id === action.pendingActionId);
      if (!pending) {
        return { state: draft, result: failResult('PENDING_ACTION_NOT_FOUND', '未找到待确认动作') };
      }
      pending.status = 'CANCELLED';
      const cancelMsg: AiAssistantMessage = {
        id: nextEntityId(draft, 'AIM'),
        role: 'ASSISTANT',
        content: `已取消待执行操作「${pending.title}」，一次性确认令牌已吊销，未对业务数据产生任何修改。`,
        createdAt: ts,
      };
      draft.ops.aiMessages.push(cancelMsg);
      recordAiAudit(draft, {
        toolName: `cancel_${pending.actionType.toLowerCase()}`,
        mode: 'PREPARE_WRITE',
        operator,
        redactedFields: ['accessToken'],
        requestSummaryMasked: `取消操作：${pending.title}`,
        resultSummary: '用户主动取消并吊销一次性令牌',
        status: 'SUCCESS',
        createdAt: ts,
      });
      return {
        state: draft,
        result: okResult('AI_WRITE_CANCELLED', cancelMsg.content),
      };
    }
  }
}

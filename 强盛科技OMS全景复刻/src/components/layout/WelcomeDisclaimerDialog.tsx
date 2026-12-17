import { useEffect, useState } from 'react';
import {
  ArrowRight,
  GitBranch,
  Layers,
  PlayCircle,
  ShieldAlert,
} from 'lucide-react';
import { SANDBOX_DISCLAIMER } from '@/lib/format';
import { useUiStore } from '@/store/useUiStore';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  StatusPill,
} from '@/components/ui';
import { QiangshengLogoMark } from './Sidebar';

export interface WelcomeDisclaimerDialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onStartExperience?: () => void;
}

const EXPERIENCE_STEPS = [
  {
    step: '01',
    icon: PlayCircle,
    title: '模拟全渠道下单与策略命中',
    desc: '点击顶栏「业务演练模拟器」，一键生成正常单、礼盒拆解分摊单、前M赠品单或疑似黄牛单，在 7 节点 OrderJourney 中溯源全链路。',
  },
  {
    step: '02',
    icon: Layers,
    title: '编辑策略规则与五层库存穿透',
    desc: '在「策略中心」调整审单/寻仓/赠品规则并试跑沙箱，改动即刻生效；前往「库存中心」直观体验五层穿透与六口径数学守恒。',
  },
  {
    step: '03',
    icon: GitBranch,
    title: '闭环演练O2O熔断、拦截与核销',
    desc: '演练门店15分钟拒单熔断重派大仓、已推仓仅退款拦截与追回、智能调拨排车三方校验，以及自动核销差异排查与数电红冲。',
  },
] as const;

export function WelcomeDisclaimerDialog({
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  onStartExperience,
}: WelcomeDisclaimerDialogProps) {
  const storeOpen = useUiStore((s) => s.welcomeDialogOpen);
  const welcomeDismissed = useUiStore((s) => s.welcomeDismissed);
  const setWelcomeDialogOpen = useUiStore((s) => s.setWelcomeDialogOpen);
  const dismissWelcome = useUiStore((s) => s.dismissWelcome);

  const open = controlledOpen ?? storeOpen;
  const [dontShowAgain, setDontShowAgain] = useState(welcomeDismissed);

  useEffect(() => {
    if (open) {
      setDontShowAgain(welcomeDismissed);
    }
  }, [open, welcomeDismissed]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (controlledOnOpenChange) {
      controlledOnOpenChange(nextOpen);
      return;
    }
    if (!nextOpen) {
      dismissWelcome(dontShowAgain);
    } else {
      setWelcomeDialogOpen(true);
    }
  };

  const handleConfirmStart = () => {
    dismissWelcome(dontShowAgain);
    controlledOnOpenChange?.(false);
    onStartExperience?.();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent size="lg" className="p-0 overflow-hidden">
        {/* 顶部品牌介绍区 */}
        <div className="border-b border-[#F0F2F6] bg-gradient-to-br from-[#F2F7FF] via-white to-white px-6 py-5 pr-12">
          <div className="flex items-start gap-3.5">
            <QiangshengLogoMark className="size-10 mt-0.5 shadow-[0_4px_12px_-2px_rgb(22_100_255/0.35)]" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle className="text-[17px] leading-6 font-semibold tracking-[-0.015em] text-[#1D2129]">
                  欢迎进入强盛科技全渠道 OMS 中台
                </DialogTitle>
                <StatusPill tone="special" size="sm">
                  3C数码全渠道教学沙箱
                </StatusPill>
              </div>
              <DialogDescription className="mt-1.5 text-[13px] leading-5 text-[#4E5969]">
                基于「深圳强盛科技股份有限公司」业务底座构建的纯前端真状态机演练系统，覆盖 8 大销售触点、6 实体仓 / 15 逻辑仓、11 类热生效策略与 79 个全景运营页面。
              </DialogDescription>
            </div>
          </div>
        </div>

        {/* 中部内容区：3步推荐体验路线 + 合规免责声明（矮屏自动可滚动不裁切底部主按钮） */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#1D2129]">
                推荐 3 步沉浸式演练路线
              </span>
              <span className="text-[11px] text-[#86909C]">
                全程支持 Cmd/Ctrl + K 快捷检索与多级单据联查
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {EXPERIENCE_STEPS.map((item) => {
                const StepIcon = item.icon;
                return (
                  <div
                    key={item.step}
                    className="rounded-lg bg-[#F7F9FC] p-4 transition-colors hover:bg-[#F0F5FF]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex size-8 items-center justify-center rounded-lg bg-[#EEF4FF] text-[#1664FF]">
                        <StepIcon className="size-4" />
                      </span>
                      <span className="text-[11px] font-semibold tabular-nums text-[#A9AEB8]">
                        STEP {item.step}
                      </span>
                    </div>
                    <h4 className="mt-3 text-[13px] font-semibold text-[#1D2129]">
                      {item.title}
                    </h4>
                    <p className="mt-1.5 text-xs leading-5 text-[#4E5969]">
                      {item.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 强制免责声明展示位①：欢迎弹窗醒目提示框 */}
          <div className="flex items-start gap-2.5 rounded-lg bg-[#FFF7E8] px-4 py-3">
            <ShieldAlert
              className="mt-0.5 size-4 shrink-0 text-[#FF7D00]"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#9A4700]">
                教学演示与数据免责声明
              </div>
              <p className="mt-0.5 text-xs leading-5 text-[#B85400]">
                {SANDBOX_DISCLAIMER}
              </p>
            </div>
          </div>
        </div>

        {/* 底部持久化勾选与主按钮 */}
        <DialogFooter className="justify-between px-6 py-3.5">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#4E5969] select-none">
            <Checkbox
              checked={dontShowAgain}
              onCheckedChange={(checked) => setDontShowAgain(checked === true)}
            />
            <span>不再自动弹出（可随时在顶栏「演示说明」重开）</span>
          </label>
          <Button variant="primary" size="md" onClick={handleConfirmStart}>
            <span>开始体验沙箱</span>
            <ArrowRight className="size-4" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { Copy, FileText, Plane, ShieldAlert, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ImmigrationCardData } from "@/lib/immigration-card";

interface ImmigrationCardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: ImmigrationCardData;
}

function CopyableFieldRow({
  label,
  value,
  emptyText = "尚未於行程或票證庫設定",
  testId,
}: {
  label: string;
  value: string | null;
  emptyText?: string;
  testId: string;
}) {
  async function handleCopy() {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`已複製${label}`);
    } catch {
      toast.error("無法存取剪貼簿，請手動選取複製");
    }
  }

  return (
    <div className="flex items-center justify-between gap-2 rounded-sm border border-[#e2ddd3] bg-[#ffffff] px-3 py-2">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="font-mono text-[10px] font-semibold tracking-wider text-[#55514a] uppercase">
          {label}
        </p>
        {value ? (
          <p
            data-testid={`${testId}-value`}
            className="break-words font-mono text-sm font-bold text-[#111111] tabular-nums"
          >
            {value}
          </p>
        ) : (
          <p className="text-xs text-[#6b665e]">{emptyText}</p>
        )}
      </div>

      {value ? (
        <Button
          type="button"
          variant="outline"
          size="icon"
          data-testid={`${testId}-copy`}
          aria-label={`複製${label}`}
          onClick={handleCopy}
          className="h-11 w-11 shrink-0 border-[#181715]/30 bg-[#fcfbf8] text-[#111111] hover:bg-[#efece4]"
        >
          <Copy className="h-4 w-4" aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}

export function ImmigrationCardDialog({
  open,
  onOpenChange,
  data,
}: ImmigrationCardDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="immigration-card-dialog"
        className="scanner-safe max-h-[92vh] w-[calc(100vw-1rem)] max-w-lg overflow-y-auto border-2 border-[#111111] bg-[#ffffff] p-5 text-[#111111]"
      >
        <DialogHeader className="space-y-1 pr-8">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#111111]" aria-hidden="true" />
            <span className="font-mono text-[11px] font-bold tracking-widest text-[#111111] uppercase">
              IMMIGRATION ARRIVAL CARD · 入境申報速查
            </span>
          </div>
          <DialogTitle className="text-lg font-bold text-[#111111]">
            {data.destination} · {data.tripDates}
          </DialogTitle>
          <DialogDescription className="text-xs text-[#55514a]">
            強制高對比白底防呆顯示（離線亦可使用），方便過關填寫入境卡或出示查驗。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 pt-1">
          <p className="font-mono text-[11px] font-bold tracking-wider text-[#111111] uppercase">
            首晚住宿資料（FIRST NIGHT STAY）
          </p>
          <CopyableFieldRow
            label="住宿名稱"
            value={data.hotelName}
            testId="imm-hotel-name"
          />
          <CopyableFieldRow
            label="住宿地址"
            value={data.hotelAddress}
            testId="imm-hotel-address"
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <CopyableFieldRow
              label="郵遞區號"
              value={data.postalCode}
              emptyText="地址未含郵遞區號"
              testId="imm-postal-code"
            />
            <CopyableFieldRow
              label="住宿電話"
              value={data.hotelPhone}
              emptyText="未設定電話"
              testId="imm-hotel-phone"
            />
          </div>

          <div className="border-t border-dashed border-[#d4cfc5] pt-2">
            <p className="mb-2 flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-wider text-[#111111] uppercase">
              <Plane className="h-3.5 w-3.5" aria-hidden="true" />
              <span>入出境班機（FLIGHTS）</span>
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <CopyableFieldRow
                label="入境／去程班機"
                value={
                  data.inboundFlight
                    ? data.inboundFlight.flightNumber ||
                      data.inboundFlight.title
                    : null
                }
                emptyText="尚無去程航班"
                testId="imm-inbound-flight"
              />
              <CopyableFieldRow
                label="離境／回程班機"
                value={
                  data.outboundFlight
                    ? data.outboundFlight.flightNumber ||
                      data.outboundFlight.title
                    : null
                }
                emptyText="尚無回程航班"
                testId="imm-outbound-flight"
              />
            </div>
          </div>

          {(data.emergencyPolicyNumber || data.emergencyHotline) ? (
            <div className="border-t border-dashed border-[#d4cfc5] pt-2">
              <p className="mb-2 flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-wider text-[#111111] uppercase">
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                <span>旅遊保險摘要（INSURANCE）</span>
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <CopyableFieldRow
                  label="保單號碼"
                  value={data.emergencyPolicyNumber}
                  testId="imm-policy"
                />
                <CopyableFieldRow
                  label="24H 救援熱線"
                  value={data.emergencyHotline}
                  testId="imm-hotline"
                />
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex justify-end pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="min-h-[44px] border-[#111111] bg-[#ffffff] text-[#111111] hover:bg-[#efece4]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>關閉入境卡</span>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

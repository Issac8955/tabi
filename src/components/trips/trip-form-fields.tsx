"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { COMMON_CURRENCIES, COMMON_TIMEZONES } from "@/lib/constants";
import { calculateTripDayCount, isValidIsoDate } from "@/lib/date";

export interface TripFormValues {
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  timezone: string;
  baseCurrency: string;
}

interface TripFormFieldsProps {
  idPrefix: string;
  values: TripFormValues;
  disabled?: boolean;
  onChange: (next: TripFormValues) => void;
}

export function getComputedDayCount(
  startDate: string,
  endDate: string,
): number | null {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    return null;
  }
  return calculateTripDayCount(startDate, endDate);
}

export function TripFormFields({
  idPrefix,
  values,
  disabled = false,
  onChange,
}: TripFormFieldsProps) {
  const dayCount = getComputedDayCount(values.startDate, values.endDate);
  const isInvalidRange = dayCount !== null && dayCount < 1;

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-title`}>旅程名稱</Label>
        <Input
          id={`${idPrefix}-title`}
          type="text"
          placeholder="例如：東京五日賞櫻"
          maxLength={100}
          required
          disabled={disabled}
          value={values.title}
          onChange={(e) => onChange({ ...values, title: e.target.value })}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-destination`}>目的地</Label>
        <Input
          id={`${idPrefix}-destination`}
          type="text"
          placeholder="例如：東京・日本"
          maxLength={100}
          required
          disabled={disabled}
          value={values.destination}
          onChange={(e) =>
            onChange({ ...values, destination: e.target.value })
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-start-date`}>出發日期</Label>
          <Input
            id={`${idPrefix}-start-date`}
            type="date"
            required
            disabled={disabled}
            className="font-mono tabular-nums"
            value={values.startDate}
            onChange={(e) =>
              onChange({ ...values, startDate: e.target.value })
            }
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={`${idPrefix}-end-date`}>回程日期</Label>
            {dayCount !== null && dayCount >= 1 ? (
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                共 {dayCount} 天
              </span>
            ) : null}
          </div>
          <Input
            id={`${idPrefix}-end-date`}
            type="date"
            required
            disabled={disabled}
            min={values.startDate || undefined}
            className="font-mono tabular-nums"
            value={values.endDate}
            onChange={(e) => onChange({ ...values, endDate: e.target.value })}
          />
        </div>
      </div>

      {isInvalidRange ? (
        <p role="alert" className="text-xs text-destructive">
          回程日期不可早於出發日期。
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-timezone`}>目的地時區</Label>
          <Select
            disabled={disabled}
            value={values.timezone}
            onValueChange={(timezone) => onChange({ ...values, timezone })}
          >
            <SelectTrigger id={`${idPrefix}-timezone`}>
              <SelectValue placeholder="選擇時區" />
            </SelectTrigger>
            <SelectContent>
              {COMMON_TIMEZONES.map((tz) => (
                <SelectItem key={tz.value} value={tz.value}>
                  {tz.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-currency`}>基準貨幣</Label>
          <Select
            disabled={disabled}
            value={values.baseCurrency}
            onValueChange={(baseCurrency) =>
              onChange({ ...values, baseCurrency })
            }
          >
            <SelectTrigger id={`${idPrefix}-currency`}>
              <SelectValue placeholder="選擇貨幣" />
            </SelectTrigger>
            <SelectContent>
              {COMMON_CURRENCIES.map((currency) => (
                <SelectItem key={currency.value} value={currency.value}>
                  {currency.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  );
}

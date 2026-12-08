"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { createTripAction } from "@/actions/trips";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DEFAULT_BASE_CURRENCY } from "@/lib/constants";
import { addDaysToIsoDate } from "@/lib/date";
import {
  buildTripCenterPayload,
  TripFormFields,
  type TripFormValues,
} from "@/components/trips/trip-form-fields";

function getInitialValues(): TripFormValues {
  const today = new Date().toISOString().slice(0, 10);
  return {
    title: "",
    destination: "",
    startDate: today,
    endDate: addDaysToIsoDate(today, 4),
    timezone: "Asia/Tokyo",
    baseCurrency: DEFAULT_BASE_CURRENCY,
    centerLat: "",
    centerLng: "",
  };
}

export function CreateTripDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [values, setValues] = useState<TripFormValues>(() =>
    getInitialValues(),
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const centerCheck = buildTripCenterPayload(values);
    if (!centerCheck.ok) {
      setErrorMessage(centerCheck.message);
      toast.error(centerCheck.message);
      return;
    }

    setIsSubmitting(true);

    try {
      const result = await createTripAction({
        title: values.title,
        destination: values.destination,
        startDate: values.startDate,
        endDate: values.endDate,
        timezone: values.timezone,
        baseCurrency: values.baseCurrency,
        centerLat: centerCheck.centerLat,
        centerLng: centerCheck.centerLng,
      });
      if (!result.ok) {
        setErrorMessage(result.message);
        toast.error(result.message);
        return;
      }

      toast.success(`已建立旅程「${result.data.trip.title}」`);
      setOpen(false);
      setValues(getInitialValues());
      router.push(`/trips/${result.data.trip.id}`);
      router.refresh();
    } catch {
      const message = "建立旅程時發生異常，請稍後再試。";
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          setErrorMessage(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" size="sm">
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>建立新旅程</span>
        </Button>
      </DialogTrigger>

      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>建立新旅程</DialogTitle>
          <DialogDescription>
            設定目的地、日期與時區後，系統將自動產生對應天數的行程本。
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMessage ? (
            <div
              role="alert"
              className="rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              {errorMessage}
            </div>
          ) : null}

          <TripFormFields
            idPrefix="create-trip"
            values={values}
            disabled={isSubmitting}
            onChange={setValues}
          />

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => setOpen(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              <span>建立旅程</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

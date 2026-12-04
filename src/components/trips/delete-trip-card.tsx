"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteTripAction } from "@/actions/trips";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface DeleteTripCardProps {
  tripId: string;
  tripTitle: string;
}

export function DeleteTripCard({ tripId, tripTitle }: DeleteTripCardProps) {
  const router = useRouter();
  const [confirmTitle, setConfirmTitle] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isMatched = confirmTitle.trim() === tripTitle;

  async function handleDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isMatched) {
      return;
    }

    setErrorMessage(null);
    setIsDeleting(true);

    try {
      const result = await deleteTripAction(tripId, confirmTitle);
      if (!result.ok) {
        setErrorMessage(result.message);
        toast.error(result.message);
        setIsDeleting(false);
        return;
      }

      toast.success(`已永久刪除旅程「${tripTitle}」`);
      router.push("/trips");
      router.refresh();
    } catch {
      const message = "刪除旅程時發生異常，請稍後再試。";
      setErrorMessage(message);
      toast.error(message);
      setIsDeleting(false);
    }
  }

  return (
    <form onSubmit={handleDelete} className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-destructive">
          刪除整份旅程（不可復原）
        </h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          此操作將永久刪除整份旅程、所有天數（trip_days）、成員關聯與行程項目。請輸入旅程名稱{" "}
          <span className="rounded-sm border border-border bg-secondary px-1.5 py-0.5 font-mono text-foreground">
            {tripTitle}
          </span>{" "}
          以確認刪除。
        </p>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
        >
          {errorMessage}
        </div>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="delete-trip-confirm">確認旅程名稱</Label>
        <Input
          id="delete-trip-confirm"
          type="text"
          placeholder={`輸入「${tripTitle}」以確認`}
          disabled={isDeleting}
          value={confirmTitle}
          onChange={(e) => setConfirmTitle(e.target.value)}
        />
      </div>

      <div className="flex justify-end">
        <Button
          type="submit"
          variant="destructive"
          disabled={!isMatched || isDeleting}
        >
          {isDeleting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          )}
          <span>永久刪除旅程</span>
        </Button>
      </div>
    </form>
  );
}

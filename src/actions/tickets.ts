"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getServerSession } from "@/lib/auth-session";
import {
  createTicketSchema,
  updateTicketSchema,
  type CreateTicketInput,
  type UpdateTicketInput,
} from "@/lib/validations/ticket";
import { AppError } from "@/services/errors";
import {
  createTicket,
  deleteTicket,
  updateTicket,
  type TicketDetail,
} from "@/services/tickets";

function toActionError<T>(error: unknown): ActionResult<T> {
  if (error instanceof AppError) {
    return {
      ok: false,
      code: error.code,
      message: error.message,
    };
  }

  if (error instanceof ZodError) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: error.issues[0]?.message ?? "輸入資料格式驗證失敗",
    };
  }

  return {
    ok: false,
    code: "INTERNAL_ERROR",
    message: "操作未能完成，請稍後再試",
  };
}

function revalidateTicketRoutes(tripId: string) {
  revalidatePath("/trips");
  revalidatePath(`/trips/${tripId}`);
  revalidatePath(`/trips/${tripId}/tickets`);
}

export async function createTicketAction(
  tripId: string,
  rawInput: CreateTicketInput,
): Promise<ActionResult<{ ticket: TicketDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再新增票證",
      };
    }

    const input = createTicketSchema.parse(rawInput);
    const ticket = await createTicket(session.user.id, tripId, input);
    revalidateTicketRoutes(tripId);
    return { ok: true, data: { ticket } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateTicketAction(
  tripId: string,
  ticketId: string,
  rawInput: UpdateTicketInput,
): Promise<ActionResult<{ ticket: TicketDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再修改票證",
      };
    }

    const input = updateTicketSchema.parse(rawInput);
    const ticket = await updateTicket(session.user.id, tripId, ticketId, input);
    revalidateTicketRoutes(tripId);
    return { ok: true, data: { ticket } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteTicketAction(
  tripId: string,
  ticketId: string,
): Promise<ActionResult<{ deletedId: string }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再刪除票證",
      };
    }

    const result = await deleteTicket(session.user.id, tripId, ticketId);
    revalidateTicketRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

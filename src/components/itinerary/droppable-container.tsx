"use client";

import type { ReactNode } from "react";
import { useDroppable } from "@dnd-kit/core";
import { cn } from "@/lib/utils";

interface DroppableContainerProps {
  containerId: string;
  children: ReactNode;
  className?: string;
}

export function DroppableContainer({
  containerId,
  children,
  className,
}: DroppableContainerProps) {
  const { setNodeRef, isOver } = useDroppable({ id: containerId });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "rounded-md transition-colors",
        isOver && "bg-secondary/40 ring-1 ring-foreground/40",
        className,
      )}
    >
      {children}
    </div>
  );
}

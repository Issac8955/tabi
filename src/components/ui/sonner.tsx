"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";
import { useTheme } from "@/components/theme/theme-provider";

export function Toaster(props: ToasterProps) {
  const { resolvedTheme } = useTheme();

  return (
    <Sonner
      theme={resolvedTheme}
      position="bottom-center"
      toastOptions={{
        classNames: {
          toast:
            "border border-border bg-popover text-foreground rounded-md font-sans text-sm shadow-none",
          description: "text-muted-foreground",
        },
      }}
      {...props}
    />
  );
}

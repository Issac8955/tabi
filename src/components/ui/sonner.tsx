"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";

export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="light"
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

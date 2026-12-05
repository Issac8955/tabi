"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PrintToolbarButton() {
  return (
    <Button type="button" size="sm" onClick={() => window.print()}>
      <Printer className="h-3.5 w-3.5" aria-hidden="true" />
      <span>列印／另存 PDF</span>
    </Button>
  );
}

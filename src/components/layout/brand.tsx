import { Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";

export function Brand({
  collapsed = false,
  className,
}: {
  collapsed?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2 font-semibold", className)}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <Sparkles className="size-4" />
      </span>
      {!collapsed && <span className="truncate">GG Engine</span>}
    </div>
  );
}

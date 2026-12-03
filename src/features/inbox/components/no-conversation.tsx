import { MessageCircle } from "lucide-react";

export function NoConversationSelected({ missing }: { missing: boolean }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-8 text-center text-muted-foreground">
      <div className="flex size-12 items-center justify-center rounded-full bg-muted">
        <MessageCircle className="size-6" />
      </div>
      <p className="max-w-xs text-sm">
        {missing
          ? "No encontramos esa conversación o no tienes acceso a ella."
          : "Elige una conversación para ver el chat y la ficha del lead."}
      </p>
    </div>
  );
}

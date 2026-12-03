"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { getSupabaseBrowserClient } from "@/lib/supabase/client";

/**
 * Suscripción Realtime (postgres_changes) a conversaciones de la organización y
 * a los mensajes de la conversación abierta. Supabase aplica las políticas RLS del
 * usuario, así que solo llegan eventos de lo que puede ver. Cada evento refresca
 * los Server Components (con debounce para agrupar ráfagas).
 */
export function InboxRealtime({
  orgId,
  conversationId,
}: {
  orgId: string;
  conversationId: string | null;
}) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    const refresh = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => router.refresh(), 250);
    };

    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    (async () => {
      await supabase.realtime.setAuth();
      if (cancelled) return;
      channel = supabase.channel(`inbox:${orgId}:${conversationId ?? "list"}`).on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "conversations",
          filter: `organization_id=eq.${orgId}`,
        },
        refresh,
      );
      if (conversationId) {
        channel = channel.on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "messages",
            filter: `conversation_id=eq.${conversationId}`,
          },
          refresh,
        );
      }
      channel.subscribe((status: string) => {
        document.documentElement.dataset.realtime = status;
      });
    })();

    // Si la pestaña estuvo oculta, al volver refrescamos por si se perdió algo.
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      if (timer.current) clearTimeout(timer.current);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [orgId, conversationId, router]);

  return null;
}

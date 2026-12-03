"use client";

import { Loader2, Mail } from "lucide-react";
import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendMagicLink, signInWithPassword, type AuthFormState } from "@/features/auth/actions";

export function LoginForm({ next, initialError }: { next: string; initialError?: string }) {
  const [mode, setMode] = useState<"password" | "magic">("password");
  const [pwState, pwAction, pwPending] = useActionState<AuthFormState, FormData>(
    signInWithPassword,
    initialError ? { error: initialError } : undefined,
  );
  const [mlState, mlAction, mlPending] = useActionState<AuthFormState, FormData>(
    sendMagicLink,
    undefined,
  );
  const state = mode === "password" ? pwState : mlState;
  const pending = pwPending || mlPending;

  return (
    <form action={mode === "password" ? pwAction : mlAction} className="grid gap-4">
      <input type="hidden" name="next" value={next} />
      <div className="grid gap-2">
        <Label htmlFor="email">Correo</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="tu@empresa.com"
          required
        />
      </div>
      {mode === "password" && (
        <div className="grid gap-2">
          <Label htmlFor="password">Contraseña</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </div>
      )}

      {state?.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state?.message && (
        <p role="status" className="text-sm text-muted-foreground">
          {state.message}
        </p>
      )}

      <Button type="submit" disabled={pending} data-testid="login-submit">
        {pending && <Loader2 className="animate-spin" />}
        {mode === "password" ? "Entrar" : "Enviarme un enlace"}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setMode(mode === "password" ? "magic" : "password")}
      >
        {mode === "password" ? (
          <>
            <Mail /> Entrar con enlace mágico
          </>
        ) : (
          "Entrar con contraseña"
        )}
      </Button>
    </form>
  );
}

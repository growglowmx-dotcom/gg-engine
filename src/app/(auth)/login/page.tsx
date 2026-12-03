import type { Metadata } from "next";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Iniciar sesión" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : "/";
  const error = typeof params.error === "string" ? params.error : undefined;

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl">Inicia sesión</h1>
        </CardTitle>
        <CardDescription>Entra con tu correo de trabajo para ver tus leads.</CardDescription>
      </CardHeader>
      <CardContent>
        <LoginForm
          next={next}
          initialError={error ? "El enlace expiró o no es válido." : undefined}
        />
      </CardContent>
    </Card>
  );
}

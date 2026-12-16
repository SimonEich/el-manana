import { Suspense } from "react";
import LoginForm from "./LoginForm";

export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 px-4 py-12">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">El Mañana</h1>
        <p className="mt-1 text-neutral-500">Drei Aufgaben pro Tag. Nicht mehr.</p>
      </div>
      <Suspense fallback={<div className="h-48" />}>
        <LoginForm />
      </Suspense>
    </main>
  );
}

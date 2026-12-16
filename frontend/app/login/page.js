import { Suspense } from "react";
import AuthShell from "@/components/auth/AuthShell";
import LoginForm from "./login-form";

export default function LoginPage() {
  return (
    <Suspense fallback={<AuthShell />}>
      <LoginForm />
    </Suspense>
  );
}

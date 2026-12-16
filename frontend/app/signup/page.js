import { Suspense } from "react";
import AuthShell from "@/components/auth/AuthShell";
import SignupForm from "./signup-form";

export default function SignupPage() {
  return (
    <Suspense fallback={<AuthShell />}>
      <SignupForm />
    </Suspense>
  );
}

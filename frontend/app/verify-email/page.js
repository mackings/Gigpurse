import { Suspense } from "react";
import AuthShell from "@/components/auth/AuthShell";
import VerifyEmailForm from "./verify-email-form";

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<AuthShell />}>
      <VerifyEmailForm />
    </Suspense>
  );
}

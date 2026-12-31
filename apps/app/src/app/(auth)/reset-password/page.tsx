import { Suspense } from "react";
import { ResetPasswordForm } from "@/components/password-forms";

// The address carries the reset token: keep it out of the Referer header.
export const metadata = { title: "Choose a new password", referrer: "no-referrer" as const };

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPasswordForm />
    </Suspense>
  );
}

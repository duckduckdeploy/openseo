"use client";

import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { changePassword, requestPasswordReset, resetPassword, useAuthOptions } from "@/lib/auth";
import { Button, Card, CardHeader, ErrorNote, Field, Input } from "./ui";

const box = "space-y-4 rounded-lg border border-line bg-surface p-5";
const link = "font-medium text-ink underline underline-offset-2";

/** Asks for a reset link by email. The answer is the same whether or not the account exists. */
export function ForgotPasswordForm() {
  const options = useAuthOptions();
  const [email, setEmail] = useState("");
  const request = useMutation({ mutationFn: () => requestPasswordReset(email.trim()) });
  if (options.data?.passwordReset === false) {
    return (
      <div className={box}>
        <h1 className="font-display text-lg font-semibold">Reset your password</h1>
        <p className="text-sm text-muted">This install does not send email. Ask the person who runs it for a new password.</p>
        <Link href="/sign-in" className={`text-[13px] ${link}`}>
          Back to sign in
        </Link>
      </div>
    );
  }
  return (
    <form
      className={box}
      onSubmit={(event) => {
        event.preventDefault();
        request.mutate();
      }}
    >
      <h1 className="font-display text-lg font-semibold">Reset your password</h1>
      {request.isSuccess ? (
        <p role="status" className="text-sm text-muted">
          If an account uses {email.trim()}, a link to choose a new password is on its way. It works for one hour.
        </p>
      ) : (
        <>
          <Field label="Email">
            <Input value={email} onChange={(event) => setEmail(event.target.value)} type="email" autoComplete="email" required />
          </Field>
          <ErrorNote error={request.error} />
          <Button type="submit" variant="primary" loading={request.isPending} className="w-full">
            Email me a link
          </Button>
        </>
      )}
      <p className="text-center text-[13px] text-muted">
        <Link href="/sign-in" className={link}>
          Back to sign in
        </Link>
      </p>
    </form>
  );
}

/** The page the emailed link opens: ?token=. */
export function ResetPasswordForm() {
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const reset = useMutation({ mutationFn: () => resetPassword(token, password) });
  return (
    <form
      className={box}
      onSubmit={(event) => {
        event.preventDefault();
        reset.mutate();
      }}
    >
      <h1 className="font-display text-lg font-semibold">Choose a new password</h1>
      {reset.isSuccess ? (
        <p role="status" className="text-sm text-muted">
          Your password is changed. You are signed out everywhere, and your API keys and connected apps no longer work.{" "}
          <Link href="/sign-in" className={link}>
            Sign in
          </Link>
        </p>
      ) : (
        <>
          <Field label="New password" hint="At least 8 characters.">
            <Input value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete="new-password" required minLength={8} maxLength={128} />
          </Field>
          <ErrorNote error={reset.error} />
          <Button type="submit" variant="primary" loading={reset.isPending} disabled={!token} className="w-full">
            Change password
          </Button>
          <p className="text-center text-[13px] text-muted">
            {token ? "Link expired? " : "This link is incomplete. "}
            <Link href="/forgot-password" className={link}>
              Get a new one
            </Link>
          </p>
        </>
      )}
    </form>
  );
}

/** Settings: a new password for the signed-in account. Other browsers are signed out. */
export function PasswordCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const change = useMutation({
    mutationFn: () => changePassword(current, next),
    onSuccess: () => {
      setCurrent("");
      setNext("");
    },
  });
  return (
    <Card>
      <CardHeader title="Password" description="Changing it signs you out in every other browser. API keys and connected apps keep working." />
      <form
        className="flex flex-wrap items-end gap-2 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          change.mutate();
        }}
      >
        <div className="w-full sm:w-56">
          <Field label="Current password">
            <Input value={current} onChange={(event) => setCurrent(event.target.value)} type="password" autoComplete="current-password" required />
          </Field>
        </div>
        <div className="w-full sm:w-56">
          <Field label="New password (8 or more characters)">
            <Input value={next} onChange={(event) => setNext(event.target.value)} type="password" autoComplete="new-password" required minLength={8} maxLength={128} />
          </Field>
        </div>
        <Button type="submit" loading={change.isPending}>
          Change password
        </Button>
        <span role="status" className="pb-2 text-[13px] text-pos">
          {change.isSuccess && "Changed"}
        </span>
        <div className="w-full">
          <ErrorNote error={change.error} />
        </div>
      </form>
    </Card>
  );
}

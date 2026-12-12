"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { signIn } from "@/lib/auth-client";
import { FadeIn } from "@/components/motion";
import { usePageLoading } from "@/lib/page-loading";

export function LoginForm({ next }: { next: string }) {
  const t = useTranslations("auth");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Efter lyckad inloggning väntar vi på nästa sida; huset står kvar tills den har
  // tagit över (komponenten försvinner då, och laddningen med den).
  const [navigating, setNavigating] = useState(false);
  usePageLoading(loading || navigating, t("login.submitting"));

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const form = new FormData(e.currentTarget);
    const { error } = await signIn.email({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    setLoading(false);
    if (error) {
      setError(error.status === 403 && error.code === "BANNED_USER" ? t("login.errorBanned") : t("login.errorInvalid"));
      return;
    }
    setNavigating(true);
    router.push(next);
    router.refresh();
  }

  return (
    <FadeIn>
      <h1 className="text-2xl font-bold tracking-tight">{t("login.title")}</h1>
      <p className="mt-1 text-sm text-muted">{t("login.lead")}</p>
      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        <div>
          <label className="label" htmlFor="email">{t("fields.email")}</label>
          <input id="email" name="email" type="email" autoComplete="email" required className="input" />
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <label className="label" htmlFor="password">{t("fields.password")}</label>
            <Link href="/glomt-losenord" className="mb-1.5 text-xs font-medium text-accent hover:underline">
              {t("forgot.link")}
            </Link>
          </div>
          <input id="password" name="password" type="password" autoComplete="current-password" required className="input" />
        </div>
        {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <button type="submit" disabled={loading} className="btn-primary w-full">
          {loading ? t("login.submitting") : t("login.submit")}
        </button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        {t("login.noAccount")}{" "}
        <Link href="/register" className="font-semibold text-accent hover:underline">
          {t("login.createHere")}
        </Link>
      </p>
    </FadeIn>
  );
}

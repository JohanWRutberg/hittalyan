"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, KeyRound } from "lucide-react";
import { authClient } from "@/lib/auth-client";

/** Samma gräns som `minPasswordLength` i auth.ts. */
const MIN_LENGTH = 8;

/**
 * Byte av lösenord för inloggade. Kräver det nuvarande lösenordet, så att den som
 * kommer åt en olåst dator inte kan låsa ute kontots ägare.
 *
 * "Logga ut på andra enheter" är förvalt: den som byter lösenord gör det ofta för
 * att någon annan kan ha kommit åt kontot, och då ska de sessionerna dö med det
 * gamla lösenordet. Den här enheten förblir inloggad.
 *
 * Glömt lösenord finns inte som länk här: /glomt-losenord skickar inloggade vidare
 * till listan (proxy.ts), och den som är inloggad kan använda det här formuläret.
 */
export function PasswordChangeForm({ email }: { email: string }) {
  const t = useTranslations("account.password");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const currentPassword = String(form.get("currentPassword"));
    const newPassword = String(form.get("newPassword"));
    setError(null);
    setDone(false);
    if (newPassword.length < MIN_LENGTH) {
      setError(t("errorShort", { min: MIN_LENGTH }));
      return;
    }
    if (newPassword === currentPassword) {
      setError(t("errorSame"));
      return;
    }
    setBusy(true);
    const { error } = await authClient.changePassword({
      currentPassword,
      newPassword,
      revokeOtherSessions: form.get("revokeOtherSessions") === "on",
    });
    setBusy(false);
    if (error) {
      setError(
        error.code === "INVALID_PASSWORD"
          ? t("errorCurrent")
          : error.code === "PASSWORD_TOO_SHORT"
            ? t("errorShort", { min: MIN_LENGTH })
            : t("errorGeneric"),
      );
      return;
    }
    formEl.reset();
    setDone(true);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      {/* Lösenordshanterare behöver veta vilket konto lösenordet hör till. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <div className="flex flex-wrap gap-3">
        <div className="min-w-56 flex-1">
          <label className="label" htmlFor="currentPassword">{t("current")}</label>
          <input
            id="currentPassword"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            required
            className="input"
          />
        </div>
        <div className="min-w-56 flex-1">
          <label className="label" htmlFor="newPassword">{t("new", { min: MIN_LENGTH })}</label>
          <input
            id="newPassword"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            minLength={MIN_LENGTH}
            required
            className="input"
          />
        </div>
      </div>
      <label className="inline-flex items-center gap-2 text-sm text-muted">
        <input type="checkbox" name="revokeOtherSessions" defaultChecked className="size-4 accent-brand-600" />
        {t("revokeOthers")}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className="btn-secondary">
          <KeyRound className="size-4" /> {busy ? t("saving") : t("submit")}
        </button>
        {done && (
          <span className="inline-flex items-center gap-1.5 text-sm text-accent">
            <CheckCircle2 className="size-4" /> {t("changed")}
          </span>
        )}
      </div>
      {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
    </form>
  );
}

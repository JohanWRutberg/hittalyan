"use client";

import { useActionState, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { RefreshCw, ShieldOff, ShieldCheck, Trash2, UserCog } from "lucide-react";
import { adminBan, adminDeleteUser, adminProposeInstagram, adminRunPoll, adminSetPlan, adminSetRole, adminUnban } from "@/app/(app)/actions";
import { Crown, Plus } from "lucide-react";
import { usePageLoading } from "@/lib/page-loading";
import { ConfirmDialog } from "@/components/confirm-dialog";

export function RunPollButton() {
  const t = useTranslations("admin");
  const [state, action, pending] = useActionState(adminRunPoll, undefined);
  // En hel körning tar 20–25 sekunder.
  usePageLoading(pending, t("running"));
  return (
    <form action={action} className="flex items-center gap-3">
      <button type="submit" disabled={pending} className="btn-primary">
        <RefreshCw className={`size-4 ${pending ? "animate-spin" : ""}`} /> {pending ? t("running") : t("runPoll")}
      </button>
      {state?.summary && <span className="text-sm text-accent">{state.summary}</span>}
      {state?.error && <span className="text-sm text-danger">{state.error}</span>}
    </form>
  );
}

/**
 * Tar fram ett Instagramförslag utöver dagens och skickar vidare till
 * granskningssidan. Med `regions` en knapp per region (adminportalen), med
 * `listingId` en knapp för just den annonsen (annonssidan).
 */
export function InstagramPropose({ regions, listingId }: { regions?: { value: string; label: string }[]; listingId?: string }) {
  const t = useTranslations("admin.instagram");
  const [state, action, pending] = useActionState(adminProposeInstagram, undefined);
  usePageLoading(pending, t("proposing"));
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      {listingId ? (
        <>
          <input type="hidden" name="listingId" value={listingId} />
          <button type="submit" disabled={pending} className="btn-ghost px-3 py-1.5 text-sm">
            <Plus className="size-4" /> {t("proposeListing")}
          </button>
        </>
      ) : (
        <>
          <span className="text-sm text-muted">{t("propose")}</span>
          {regions?.map((r) => (
            <button key={r.value} type="submit" name="region" value={r.value} disabled={pending} className="btn-ghost px-3 py-1.5 text-sm">
              <Plus className="size-4" /> {r.label}
            </button>
          ))}
        </>
      )}
      {state?.error && <span className="text-sm text-danger">{state.error}</span>}
    </form>
  );
}

export function UserActions({ user, isSelf }: { user: { id: string; name: string; role: string | null; banned: boolean | null; plan: string }; isSelf: boolean }) {
  const t = useTranslations("admin.actions");
  const tu = useTranslations("admin.users");
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState<"removePro" | "delete" | null>(null);
  if (isSelf) return <span className="text-xs text-muted">{tu("you")}</span>;
  const admin = user.role === "admin";
  return (
    <div className={`flex items-center justify-end gap-1 ${pending ? "opacity-50" : ""}`}>
      <button
        type="button"
        className="btn-ghost px-2 py-1.5"
        title={user.plan === "pro" ? t("removePro") : t("givePro")}
        onClick={() => {
          if (user.plan === "pro") {
            setConfirming("removePro");
          } else {
            const m = prompt(t("promptMonths", { name: user.name }), "3");
            if (m !== null) start(() => adminSetPlan(user.id, "pro", m.trim() ? Number(m) : null));
          }
        }}
      >
        <Crown className={`size-4 ${user.plan === "pro" ? "text-amber-500" : ""}`} />
      </button>
      <button type="button" className="btn-ghost px-2 py-1.5" title={admin ? t("makeUser") : t("makeAdmin")} onClick={() => start(() => adminSetRole(user.id, admin ? "user" : "admin"))}>
        <UserCog className={`size-4 ${admin ? "text-accent" : ""}`} />
      </button>
      {user.banned ? (
        <button type="button" className="btn-ghost px-2 py-1.5" title={t("unban")} onClick={() => start(() => adminUnban(user.id))}>
          <ShieldCheck className="size-4 text-accent" />
        </button>
      ) : (
        <button
          type="button"
          className="btn-ghost px-2 py-1.5"
          title={t("ban")}
          onClick={() => {
            const reason = prompt(t("banPrompt", { name: user.name }), t("banDefault"));
            if (reason !== null) start(() => adminBan(user.id, reason));
          }}
        >
          <ShieldOff className="size-4" />
        </button>
      )}
      <button
        type="button"
        className="btn-ghost px-2 py-1.5 hover:text-danger"
        title={t("delete")}
        onClick={() => setConfirming("delete")}
      >
        <Trash2 className="size-4" />
      </button>
      <ConfirmDialog
        open={confirming !== null}
        title={confirming === "delete" ? t("confirmDelete", { name: user.name }) : t("confirmRemovePro", { name: user.name })}
        confirmLabel={confirming === "delete" ? t("delete") : t("removePro")}
        onConfirm={() =>
          start(() => (confirming === "delete" ? adminDeleteUser(user.id) : adminSetPlan(user.id, "free", null)))
        }
        onClose={() => setConfirming(null)}
      />
    </div>
  );
}

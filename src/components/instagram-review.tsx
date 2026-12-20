"use client";

import { useActionState, useTransition } from "react";
import { Ban, Check, ExternalLink, Save, Send, Shuffle } from "lucide-react";
import { usePageLoading } from "@/lib/page-loading";
import { chooseAction, publishAction, rerollAction, skipAction } from "@/app/(app)/instagram/[id]/actions";

function postForm(id: string, token: string, extra: Record<string, string> = {}) {
  const form = new FormData();
  form.set("id", id);
  form.set("t", token);
  for (const [k, v] of Object.entries(extra)) form.set(k, v);
  return form;
}

/**
 * Texten går att ändra innan den publiceras. "Spara texten" behåller ändringen
 * till den automatiska publiceringen; "Publicera nu" går ut direkt och tar
 * 10–30 sekunder.
 */
export function PublishForm({ id, token, caption }: { id: string; token: string; caption: string }) {
  const [state, action, pending] = useActionState(publishAction, undefined);
  usePageLoading(pending, "Publicerar på Instagram");
  if (state?.permalink !== undefined && !state.error) {
    return (
      <p className="rounded-xl border border-line bg-subtle p-4 text-sm">
        Publicerat.{" "}
        {state.permalink && (
          <a href={state.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-accent">
            Öppna inlägget <ExternalLink className="size-3.5" />
          </a>
        )}
      </p>
    );
  }
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="t" value={token} />
      <textarea
        name="caption"
        defaultValue={caption}
        rows={14}
        className="w-full rounded-xl border border-line bg-surface p-3 text-sm leading-relaxed"
      />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" name="intent" value="publish" disabled={pending} className="btn-primary">
          <Send className="size-4" /> {pending ? "Publicerar …" : "Publicera nu"}
        </button>
        <button type="submit" name="intent" value="save" disabled={pending} className="btn-ghost">
          <Save className="size-4" /> Spara texten
        </button>
        <SkipButton id={id} token={token} />
      </div>
      {state?.saved && <p className="text-sm text-accent">Texten är sparad.</p>}
      {state?.error && <p className="text-sm text-danger">{state.error}</p>}
    </form>
  );
}

/** Stoppar inlägget utan att ta fram ett nytt. */
function SkipButton({ id, token }: { id: string; token: string }) {
  const [pending, start] = useTransition();
  usePageLoading(pending, "Stoppar inlägget");
  return (
    <button
      type="button"
      disabled={pending}
      className="btn-ghost text-muted"
      onClick={() => {
        if (!confirm("Stoppa inlägget? Inget publiceras på den här tiden.")) return;
        start(() => skipAction(postForm(id, token)));
      }}
    >
      <Ban className="size-4" /> Publicera inte
    </button>
  );
}

/** Gör ett av alternativen till det som publiceras. */
export function ChooseButton({ id, token, listingId }: { id: string; token: string; listingId: string }) {
  const [pending, start] = useTransition();
  usePageLoading(pending, "Byter lägenhet");
  return (
    <button
      type="button"
      disabled={pending}
      className="btn-ghost shrink-0 px-3 py-1.5 text-sm"
      onClick={() => start(() => chooseAction(postForm(id, token, { listingId })))}
    >
      <Check className="size-4" /> Välj<span className="hidden sm:inline"> den här</span>
    </button>
  );
}

/** Fem nya alternativ i stället för de nuvarande. */
export function RerollButton({ id, token }: { id: string; token: string }) {
  const [pending, start] = useTransition();
  usePageLoading(pending, "Tar fram nya förslag");
  return (
    <button type="button" disabled={pending} className="btn-ghost" onClick={() => start(() => rerollAction(postForm(id, token)))}>
      <Shuffle className="size-4" /> Föreslå nya
    </button>
  );
}

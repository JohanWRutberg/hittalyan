"use client";

import { useActionState, useTransition } from "react";
import { Ban, ExternalLink, Send, Shuffle } from "lucide-react";
import { usePageLoading } from "@/lib/page-loading";
import { publishAction, skipAction, swapAction } from "@/app/(app)/instagram/[id]/actions";

/** Texten går att ändra innan den publiceras. Publiceringen tar 10–30 sekunder. */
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
        <button type="submit" disabled={pending} className="btn-primary">
          <Send className="size-4" /> {pending ? "Publicerar …" : "Publicera på Instagram"}
        </button>
        <SwapButton id={id} token={token} label="Föreslå en annan" />
        <SkipButton id={id} token={token} />
      </div>
      {state?.error && <p className="text-sm text-danger">{state.error}</p>}
    </form>
  );
}

/** Stoppar förslaget utan att ta fram ett nytt. */
function SkipButton({ id, token }: { id: string; token: string }) {
  const [pending, start] = useTransition();
  usePageLoading(pending, "Stoppar inlägget");
  return (
    <button
      type="button"
      disabled={pending}
      className="btn-ghost text-muted"
      onClick={() => {
        if (!confirm("Stoppa dagens inlägg? Lägenheten föreslås inte igen.")) return;
        const form = new FormData();
        form.set("id", id);
        form.set("t", token);
        start(() => skipAction(form));
      }}
    >
      <Ban className="size-4" /> Publicera inte i dag
    </button>
  );
}

/** Byter förslaget mot en vald annons, eller nästa i turordningen utan `listingId`. */
export function SwapButton({ id, token, listingId, label }: { id: string; token: string; listingId?: string; label: string }) {
  const [pending, start] = useTransition();
  usePageLoading(pending, "Byter lägenhet");
  return (
    <button
      type="button"
      disabled={pending}
      className="btn-ghost"
      onClick={() => {
        const form = new FormData();
        form.set("id", id);
        form.set("t", token);
        if (listingId) form.set("listingId", listingId);
        start(() => swapAction(form));
      }}
    >
      <Shuffle className="size-4" /> {label}
    </button>
  );
}

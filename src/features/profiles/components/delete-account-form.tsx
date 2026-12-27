"use client";

import { useActionState } from "react";

import { cancelAccountDeletion, requestAccountDeletion } from "@/features/profiles/actions";
import type { ProfileActionState } from "@/features/profiles/types";
import { CONNECTION_LOST_MESSAGE, withConnectionFallback } from "@/lib/forms";

import { INITIAL_PROFILE_ACTION_STATE, ProfileFeedback } from "./profile-feedback";

const connectionLost = (): ProfileActionState => ({ status: "error", message: CONNECTION_LOST_MESSAGE });
const requestAction = withConnectionFallback(requestAccountDeletion, connectionLost);
const cancelAction = withConnectionFallback(cancelAccountDeletion, connectionLost);

export function DeleteAccountForm({ requestedOn }: { requestedOn: string | null }) {
  const [requestState, request, requesting] = useActionState(requestAction, INITIAL_PROFILE_ACTION_STATE);
  const [cancelState, cancel, cancelling] = useActionState(cancelAction, INITIAL_PROFILE_ACTION_STATE);

  if (requestedOn) {
    return (
      <form action={cancel} className="space-y-4">
        <p role="status" className="rounded-lg bg-amber-50 p-4 font-semibold">You asked us to delete this account on {requestedOn}.</p>
        <ProfileFeedback state={cancelState} />
        <button type="submit" disabled={cancelling} className="min-h-12 w-full rounded-md border-2 border-[#0038a8] bg-white px-5 py-2 font-semibold text-[#0038a8] hover:bg-[#e6eeff] disabled:cursor-wait disabled:opacity-60">
          {cancelling ? "Cancelling..." : "Keep my account"}
        </button>
      </form>
    );
  }

  return (
    <form action={request} className="space-y-4">
      {cancelState.status === "success" && <ProfileFeedback state={cancelState} />}
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" name="confirmDeletion" required disabled={requesting} className="mt-1 size-4 shrink-0 accent-[#0038a8]" />
        <span>I want UC Marketplace to delete my account and I understand that it cannot be restored.</span>
      </label>
      <ProfileFeedback state={requestState.status === "error" ? requestState : INITIAL_PROFILE_ACTION_STATE} />
      <button type="submit" disabled={requesting} className="min-h-12 w-full rounded-md bg-[#ba1a1a] px-5 py-2 font-semibold text-white hover:bg-[#93000a] disabled:cursor-wait disabled:opacity-60">
        {requesting ? "Sending request..." : "Delete my account"}
      </button>
    </form>
  );
}

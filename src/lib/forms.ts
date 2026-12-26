import { startTransition, type FormEvent } from "react";
import { unstable_rethrow } from "next/navigation";

export const CONNECTION_LOST_MESSAGE =
  "We couldn't reach UC Marketplace. Check your connection and try again. If this keeps happening, refresh the page.";

/**
 * React empties a form once its `action` finishes, even when the action was
 * refused. Selects, checkboxes and files then no longer match what the page
 * shows. Submitting the form ourselves keeps everything the student entered.
 */
export function keepFormValues(dispatch: (formData: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    // The security check cancels a submission that has no token yet.
    if (event.defaultPrevented) return;
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => dispatch(formData));
  };
}

/**
 * A Server Action rejects when its request never gets an answer, which would
 * replace the whole page with an error screen. Return a state instead, so the
 * form stays open. Next.js redirects are also rejections and must continue.
 */
export function withConnectionFallback<State>(
  action: (previousState: State, formData: FormData) => Promise<State>,
  getFallback: (previousState: State) => State,
) {
  return async (previousState: State, formData: FormData): Promise<State> => {
    try {
      return await action(previousState, formData);
    } catch (error) {
      unstable_rethrow(error);
      return getFallback(previousState);
    }
  };
}

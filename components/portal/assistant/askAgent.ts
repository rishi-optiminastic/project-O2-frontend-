export const ASSISTANT_PAGE = "/portal/assistant";
/** The query parameter that carries a question into the Ask O2 composer. */
export const ASK_PARAM = "ask";
const MAX_ASK = 300;

/** A link that opens Ask O2 in a new chat with `question` typed in, ready to send or edit. */
export function askAgentHref(question: string): string {
  return `${ASSISTANT_PAGE}?${new URLSearchParams({ [ASK_PARAM]: question.slice(0, MAX_ASK) })}`;
}

/** The question for a dialog the user got stuck in. */
export function stuckQuestion(dialogTitle: string): string {
  return `I need help with "${dialogTitle}". `;
}

/** Reads the question from the address bar once, then removes it so a reload does not repeat it. */
export function takeAskedQuestion(): string | null {
  const params = new URLSearchParams(window.location.search);
  // The trailing space is kept so the cursor lands ready to type more.
  const question = params.get(ASK_PARAM)?.slice(0, MAX_ASK).trimStart();
  if (params.has(ASK_PARAM)) window.history.replaceState(null, "", window.location.pathname);
  return question?.trim() ? question : null;
}

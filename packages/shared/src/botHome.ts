/**
 * The id of a bot's home thread, its main conversation. Counting `generation` up from a derived id
 * finds the current one without storing it.
 */
export const botHomeThreadId = (projectId: string, generation: number) =>
  `bot-home-${projectId}-${generation}`;

export const isBotHomeThread = (thread: { readonly id: string; readonly projectId: string }) =>
  thread.id.startsWith(`bot-home-${thread.projectId}-`);

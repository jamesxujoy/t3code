/**
 * The id of a bot's home thread, its main conversation. Counting `generation` up from a derived id
 * finds the current one without storing it.
 */
export const botHomeThreadId = (projectId: string, generation: number) =>
  `bot-home-${projectId}-${generation}`;

/** The id of a space's main chat, counted up the same way. */
export const spaceHomeThreadId = (projectId: string, generation: number) =>
  `space-home-${projectId}-${generation}`;

export const isBotHomeThread = (thread: { readonly id: string; readonly projectId: string }) =>
  thread.id.startsWith(`bot-home-${thread.projectId}-`);

/** The main chat of a bot or a space. */
export const isMainChatThread = (thread: { readonly id: string; readonly projectId: string }) =>
  isBotHomeThread(thread) || thread.id.startsWith(`space-home-${thread.projectId}-`);

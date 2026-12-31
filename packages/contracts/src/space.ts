import * as Schema from "effect/Schema";

import { ProjectId, ThreadId, TrimmedNonEmptyString, TrimmedString } from "./baseSchemas.ts";

const SpaceGoal = TrimmedString.check(Schema.isMaxLength(8_000));
const SpaceProjectIds = Schema.Array(ProjectId).check(Schema.isMaxLength(50));

/**
 * One long-running effort: a main chat that hands work to threads in code projects. Its name,
 * model and permissions are those of `projectId`, the project whose folder holds the main chat.
 */
export const Space = Schema.Struct({
  projectId: ProjectId,
  goal: Schema.String,
  /** The code projects its threads usually work in. */
  projectIds: Schema.Array(ProjectId),
  /** Every thread started from the main chat, or by one of those threads, oldest first. */
  threadIds: Schema.Array(ThreadId),
});
export type Space = typeof Space.Type;

export const SpaceList = Schema.Struct({ spaces: Schema.Array(Space) });
export type SpaceList = typeof SpaceList.Type;

export const SpaceCreateInput = Schema.Struct({
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(80)),
  goal: SpaceGoal,
  projectIds: SpaceProjectIds,
});
export type SpaceCreateInput = typeof SpaceCreateInput.Type;

export const SpaceCreateResult = Schema.Struct({ projectId: ProjectId });
export type SpaceCreateResult = typeof SpaceCreateResult.Type;

export const SpaceUpdateInput = Schema.Struct({
  projectId: ProjectId,
  goal: SpaceGoal,
  projectIds: SpaceProjectIds,
});
export type SpaceUpdateInput = typeof SpaceUpdateInput.Type;

export const SpaceOpenHomeInput = Schema.Struct({ projectId: ProjectId });
export const SpaceOpenHomeResult = Schema.Struct({ threadId: ThreadId });
export type SpaceOpenHomeResult = typeof SpaceOpenHomeResult.Type;

import * as Schema from "effect/Schema";
import { EnvironmentId } from "../baseSchemas.ts";

export const DirectoryMachine = Schema.Struct({
  environmentId: EnvironmentId,
  label: Schema.String,
  addresses: Schema.Array(Schema.String),
});
export type DirectoryMachine = typeof DirectoryMachine.Type;

export const DirectoryCommand = Schema.Union([
  Schema.Literals(["signIn", "signOut", "refresh"]),
  Schema.Struct({ publish: DirectoryMachine, email: Schema.NonEmptyString }),
  Schema.Struct({ remove: EnvironmentId, email: Schema.NonEmptyString }),
]);
export type DirectoryCommand = typeof DirectoryCommand.Type;
export const DirectoryResult = Schema.Struct({
  email: Schema.NullOr(Schema.String),
  machines: Schema.Array(DirectoryMachine),
  error: Schema.NullOr(Schema.Literals(["auth", "sync", "expired"])),
});
export type DirectoryResult = typeof DirectoryResult.Type;

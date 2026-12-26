import {
  type MessageSenderNoteOptions,
  type OrchestrationV2TurnItem,
  withMessageSenderNote,
} from "@t3tools/contracts/orchestrationV2";
import { historicalMessage } from "@t3tools/provider-core/server/handoffBudget";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as ServerSettings from "../../serverSettings.ts";

function messageFormatters(options: MessageSenderNoteOptions | undefined) {
  return {
    withMessageSenderNote: (message: Parameters<typeof withMessageSenderNote>[0], text: string) =>
      withMessageSenderNote(message, text, options),
    historicalMessage: (item: OrchestrationV2TurnItem) => historicalMessage(item, options),
  };
}

export function readMessageFormatters(service: ServerSettings.ServerSettingsService["Service"]) {
  return service.getSettings.pipe(
    Effect.map((settings) => settings.agentMessageSenderNote),
    Effect.orElseSucceed(() => undefined),
    Effect.map(messageFormatters),
  );
}

// Capture the optional service at layer construction, then read the preference once per operation.
export const makeMessageFormatterReader = Effect.serviceOption(
  ServerSettings.ServerSettingsService,
).pipe(
  Effect.map(
    Option.match({
      onNone: () => Effect.succeed(messageFormatters(undefined)),
      onSome: readMessageFormatters,
    }),
  ),
);

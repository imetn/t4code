import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import type { T4BotAskResult, T4BotConsultResult } from "@t3tools/contracts/t4/bot";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import {
  botActivityResult,
  botActivityState,
  botActivityTarget,
} from "@t3tools/client-runtime/t4/proactive-bots";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { useThreadShell } from "../../../state/entities";
import { useThreadBot } from "../../../state/proactiveBots";
import { useTurnItemDetail } from "../../../state/queries";
import { useAtomCommand } from "../../../state/use-atom-command";
import { threadEnvironment } from "../../../state/threads";
import { useEnvironmentScope } from "../../../state/session";
import { View, Pressable } from "react-native";
import { MobileBotAvatar } from "../../bots/MobileBotAvatar";
import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { useOpenLinkedThread } from "../useOpenLinkedThread";
export function BotActivityCard(props: {
  readonly row: OrchestrationV2ProjectedTurnItem;
  readonly environmentId: EnvironmentId;
}) {
  const { row, environmentId } = props;
  const fetches = row.item.type === "dynamic_tool" && row.item.outputOmitted === true;
  const detail = useTurnItemDetail(fetches ? { environmentId, row } : null);
  const item = detail.data?.item ?? row.item;
  const result = item.type === "dynamic_tool" ? botActivityResult(item) : null;
  return result ? <ActivityContent result={result} /> : null;
}

function ActivityContent({ result }: { readonly result: T4BotAskResult | T4BotConsultResult }) {
  const m = useMessages();
  const gt = useGT();
  const target = botActivityTarget(result);
  const bot = useThreadBot(result.environmentId, result.botThreadId);
  const shell = useThreadShell(target);
  const canStop = useEnvironmentScope(result.environmentId, AuthOrchestrationOperateScope);
  const interrupt = useAtomCommand(threadEnvironment.interruptTurn);
  const [busy, setBusy] = useState(false);
  const { title, label, detail, stop } = botActivityState(result, shell, m);
  const stopTask = async () => {
    if (!canStop || !stop || busy) return;
    setBusy(true);
    await interrupt({ environmentId: result.environmentId, input: stop });
    setBusy(false);
  };
  const open = useOpenLinkedThread();
  return (
    <View className="my-2 flex-row items-center gap-2 rounded-2xl border border-border-subtle bg-card px-3 py-2.5">
      <Pressable
        accessibilityRole="link"
        className="min-w-0 flex-1 flex-row items-center gap-2 active:opacity-60"
        onPress={() => open(target)}
      >
        <MobileBotAvatar
          name={result.botName}
          seed={result.botThreadId}
          avatar={bot?.avatar}
          avatarText={bot?.avatarText}
          avatarColor={bot?.avatarColor}
          size="sm"
        />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text numberOfLines={1} className="font-t3-semibold text-sm text-foreground">
            {result.botName} / {title}
          </Text>
          <Text numberOfLines={1} className="text-xs text-foreground-muted">
            {result.environmentLabel} / {label}
          </Text>
          {detail ? (
            <Text numberOfLines={3} className="text-sm text-foreground">
              {detail}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {canStop && stop ? (
        <Button
          tone="secondary"
          size="compact"
          label={gt`Stop task`}
          disabled={busy}
          onPress={() => void stopTask()}
        />
      ) : null}
    </View>
  );
}

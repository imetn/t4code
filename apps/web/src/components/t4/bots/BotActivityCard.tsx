import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import type { T4BotAskResult, T4BotConsultResult } from "@t3tools/contracts/t4/bot";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import {
  botActivityResult,
  botActivityState,
  botActivityTarget,
} from "@t3tools/client-runtime/t4/proactive-bots";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";
import { useThreadShell } from "~/state/entities";
import { useThreadBot } from "~/state/proactiveBots";
import { useTurnItemDetail } from "~/state/queries";
import { useAtomCommand } from "~/state/use-atom-command";
import { threadEnvironment } from "~/state/threads";
import { useEnvironmentScope } from "~/state/session";
import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import { useNavigate } from "@tanstack/react-router";
import { ArrowUpRightIcon } from "lucide-react";
import { Button } from "~/components/ui/button";
import { buildThreadRouteParams } from "~/threadRoutes";
import { BotAvatarBadge } from "./BotAvatarBadge";
import type { TurnItemSource } from "../../chat/timelineRowContext";
export function BotActivityCard(props: {
  readonly row: OrchestrationV2ProjectedTurnItem;
  readonly environmentId: EnvironmentId;
  readonly source: TurnItemSource | undefined;
}) {
  const { row, environmentId } = props;
  const fetches = row.item.type === "dynamic_tool" && row.item.outputOmitted === true;
  const detail = useTurnItemDetail(
    fetches
      ? {
          environmentId,
          threadId: row.sourceThreadId,
          itemId: row.sourceItemId,
          revision: turnItemDetailRevision(row.item),
        }
      : null,
    props.source?.detail,
  );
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
  const navigate = useNavigate();
  return (
    <div className="messages-timeline-row-frame">
      <div className="chat-content-lane py-1.5">
        <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-card px-3 py-2">
          <button
            type="button"
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left hover:text-primary"
            onClick={() =>
              void navigate({
                to: "/$environmentId/$threadId",
                params: buildThreadRouteParams(target),
              })
            }
          >
            <BotAvatarBadge
              name={result.botName}
              avatar={bot?.avatar}
              avatarText={bot?.avatarText}
              avatarColor={bot?.avatarColor}
              seed={result.botThreadId}
              size="md"
            />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                <span className="truncate text-sm font-medium text-foreground">
                  {result.botName}
                </span>
                <span>{title}</span>
                <span className="truncate">{result.environmentLabel}</span>
                <span className="ml-auto">{label}</span>
                <ArrowUpRightIcon className="size-3.5" />
              </span>
              {detail ? <span className="line-clamp-3 text-sm wrap-anywhere">{detail}</span> : null}
            </span>
          </button>
          {canStop && stop ? (
            <Button
              variant="outline"
              size="xs"
              disabled={busy}
              onClick={() => void stopTask()}
            >{gt`Stop task`}</Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

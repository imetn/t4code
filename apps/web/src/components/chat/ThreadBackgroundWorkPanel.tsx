import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type NodeId,
  type OrchestrationV2PendingBackgroundTask,
  type ThreadId,
} from "@t3tools/contracts";
import {
  BACKGROUND_WORK_STOP_RETRY_AFTER_MS,
  isBackgroundWorkStopPending,
  presentPendingBackgroundWork,
  type BackgroundWorkStopRequest,
} from "@t3tools/client-runtime/state/thread-execution";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import * as DateTime from "effect/DateTime";
import { T, msg, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, CircleDashedIcon, SquareIcon, TerminalIcon } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";

import { m } from "~/i18n/messages";
import { useDeadlinePassed } from "../../hooks/useDeadline";
import { cn } from "../../lib/utils";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useQuietThreadProjection } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { tickTextContent } from "../../lib/tickTextContent";
import { deriveThreadPendingBackgroundTasks } from "../ChatView.logic";
import { CommandOutputPanel, useCommandOutputStreaming } from "./CommandOutputPanel";
import { ShellCommandBlock } from "./ShellCommandBlock";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import { THREAD_DETAILS_PANEL_ICON_CLASS } from "./threadDetailsPanelStyles";
import { Spinner } from "../ui/spinner";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

// A live run's own Stop belongs to the composer; this one reaches what runs after a run.
const LIVE_RUN_STATUSES = new Set(["queued", "preparing", "starting", "running"]);

interface ThreadBackgroundWorkPanelProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}

/** Background subagents and commands the thread still runs, each with its own Stop. */
export function ThreadBackgroundWorkPanel(props: ThreadBackgroundWorkPanelProps) {
  const gt = useGT();
  const messages = useMessages();
  const stopLabel = messages(msg("Stop background work"));
  const navigate = useNavigate();
  const ref = { environmentId: props.environmentId, threadId: props.threadId };
  const projection = useQuietThreadProjection(ref)?.projection ?? null;
  const tasks = deriveThreadPendingBackgroundTasks(projection);
  const turnItems = projection?.turnItems ?? [];
  const presentation = presentPendingBackgroundWork(tasks, messages);
  const streamsOutput = useCommandOutputStreaming(props.environmentId);
  const canStop = useEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope);
  const interruptTurn = useOrchestrationCommand(threadEnvironment.interruptTurn, {
    reportFailure: false,
  });
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [stopRequest, setStopRequest] = useState<BackgroundWorkStopRequest | null>(null);
  const threadKey = `${props.environmentId}:${props.threadId}`;
  const stopDeadlinePassed = useDeadlinePassed(stopRequest?.retryAt ?? null);
  const stoppingTaskIds = new Set(
    stopRequest !== null &&
      isBackgroundWorkStopPending(stopRequest, threadKey, tasks, stopDeadlinePassed)
      ? stopRequest.taskIds
      : [],
  );
  const runIsLive = projection?.runs.some((run) => LIVE_RUN_STATUSES.has(run.status)) === true;

  if (tasks.length === 0 || presentation === null) return null;

  const stopTask = async (
    task: OrchestrationV2PendingBackgroundTask,
    subagentId: NodeId | undefined,
  ) => {
    if (!canStop || stoppingTaskIds.has(task.taskId)) return;
    const liveRunId =
      task.runId !== undefined &&
      projection?.runs.some((run) => run.id === task.runId && LIVE_RUN_STATUSES.has(run.status)) ===
        true
        ? task.runId
        : undefined;
    // Only a subagent can be stopped alone; anything else falls back to the thread's work.
    const precise = subagentId !== undefined || liveRunId !== undefined;
    const request: BackgroundWorkStopRequest = {
      threadKey,
      taskIds: precise ? [task.taskId] : tasks.map((candidate) => candidate.taskId),
      retryAt: null,
    };
    setStopRequest(request);
    const result = await interruptTurn({
      environmentId: props.environmentId,
      input:
        subagentId !== undefined
          ? { threadId: props.threadId, subagentId }
          : liveRunId !== undefined
            ? { threadId: props.threadId, runId: liveRunId }
            : { threadId: props.threadId },
    });
    setStopRequest((current) =>
      current !== request
        ? current
        : result._tag === "Failure"
          ? null
          : { ...request, retryAt: Date.now() + BACKGROUND_WORK_STOP_RETRY_AFTER_MS },
    );
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Failed to stop background work.")),
          ...(error instanceof Error ? { description: error.message } : {}),
        }),
      );
    }
  };

  const openSubagent = (childThreadId: ThreadId) => {
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams({
        environmentId: props.environmentId,
        threadId: childThreadId,
      }),
    });
  };

  return (
    <ThreadDetailsSection
      headingId="thread-details-background-work-heading"
      title={messages(msg("Background work"))}
    >
      <ul className="m-0 list-none p-0">
        {presentation.items.map((entry) => {
          const task = tasks.find((candidate) => candidate.taskId === entry.taskId);
          if (task === undefined) return null;
          const item = turnItems.findLast((candidate) =>
            task.itemId === undefined
              ? (candidate.nativeItemRef?.nativeId || candidate.id) === task.taskId
              : candidate.id === task.itemId,
          );
          const command =
            task.command ?? (item?.type === "command_execution" ? item.input : undefined);
          const itemId = task.itemId ?? (item?.type === "command_execution" ? item.id : undefined);
          const childThreadId = entry.childThreadId;
          const subagentId = item?.type === "subagent" ? item.subagentId : undefined;
          const waiting = backgroundWorkHoldsCompletion([task]);
          const startedAtMs = item?.startedAt ? DateTime.toEpochMillis(item.startedAt) : null;
          const expanded = expandedTaskId === entry.taskId;
          const stopping = stoppingTaskIds.has(entry.taskId);
          // A subagent stops alone; the fallback thread Stop waits for a live run's own Stop.
          const stopDisabled = !canStop || stopping || (subagentId === undefined && runIsLive);
          const Icon = entry.kind === "command" ? TerminalIcon : CircleDashedIcon;
          return (
            <li key={entry.taskId} className="rounded-lg">
              <div className="flex items-center">
                <ThreadDetailsControl
                  size="sm"
                  variant="ghost"
                  part="row"
                  multiline
                  className="min-w-0 flex-1"
                  aria-expanded={expanded}
                  onClick={() => setExpandedTaskId(expanded ? null : entry.taskId)}
                >
                  <Icon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-sm font-medium leading-4 text-foreground/85">
                      {entry.label}
                    </span>
                    <span className="truncate text-2xs font-normal leading-4 text-muted-foreground">
                      {waiting
                        ? gt({ context: "status of background work" })`Waiting`
                        : gt({ context: "status of background work" })`Running`}
                      {startedAtMs === null ? null : (
                        <>
                          {" · "}
                          <span
                            ref={tickTextContent(
                              (nowMs) =>
                                formatDuration(Math.max(1_000, nowMs - startedAtMs), messages),
                              !waiting,
                            )}
                            className="tabular-nums"
                          />
                        </>
                      )}
                    </span>
                  </span>
                  <ChevronDownIcon
                    aria-hidden
                    className={cn(
                      "size-4 shrink-0 text-muted-foreground transition-transform",
                      expanded && "rotate-180",
                    )}
                  />
                </ThreadDetailsControl>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <ThreadDetailsControl
                        size="icon-xs"
                        variant="ghost"
                        part="icon"
                        tone="destructive"
                        className="me-1"
                        aria-label={stopLabel}
                        disabled={stopDisabled}
                        onClick={() => void stopTask(task, subagentId)}
                      />
                    }
                  >
                    {stopping ? (
                      <Spinner aria-hidden size="xs" />
                    ) : (
                      <SquareIcon aria-hidden className="size-3 fill-current" />
                    )}
                  </TooltipTrigger>
                  <TooltipPopup side="left">{stopLabel}</TooltipPopup>
                </Tooltip>
              </div>
              {expanded ? (
                <div className="w-full space-y-2 px-2.5 pb-2 pt-1 text-xs">
                  {command ? (
                    <div className="rounded-md border border-border bg-muted/20 p-2 font-mono text-xs whitespace-pre-wrap break-words">
                      <ShellCommandBlock command={command} />
                    </div>
                  ) : null}
                  {itemId && streamsOutput && item?.status === "running" ? (
                    <div className="font-mono text-xs whitespace-pre-wrap break-words">
                      <CommandOutputPanel
                        environmentId={props.environmentId}
                        threadId={task.sourceThreadId ?? item?.threadId ?? props.threadId}
                        itemId={itemId}
                      />
                    </div>
                  ) : null}
                  {childThreadId ? (
                    <ThreadDetailsControl
                      part="meta"
                      tone="primary"
                      className="self-start"
                      onClick={() => openSubagent(childThreadId)}
                    >
                      <T>Open subagent</T>
                    </ThreadDetailsControl>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </ThreadDetailsSection>
  );
}

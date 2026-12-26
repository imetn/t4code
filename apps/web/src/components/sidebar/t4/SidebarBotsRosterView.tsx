import {
  botDailyStats,
  botWorkSummary,
  botStatusLabel,
} from "@t3tools/client-runtime/t4/proactive-bots";
import { useState } from "react";
import { ChartNoAxesColumnIcon } from "lucide-react";
import { BotAvatarBadge } from "~/components/t4/bots/BotAvatarBadge";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Button } from "~/components/ui/button";
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import {
  botDutyStatus,
  compareBotDuty,
  formatBotScopeSummary,
  matchesBotSearch,
} from "@t3tools/client-runtime/t4/proactive-bots";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT, useMessages } from "gt-react";
import { ChevronRightIcon, PlusIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { useBotSheetStore } from "~/components/t4/bots/botSheetStore";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import {
  proactiveBotsEnvironment,
  useEnvironmentSupportsProactiveBots,
  useThreadBotDispatchedTasks,
  type ScopedBotRecord,
} from "~/state/proactiveBots";
import { SidebarBotRow } from "./SidebarBotRow";

function HireButton({
  environmentId,
  compact,
}: {
  readonly environmentId: EnvironmentId;
  readonly compact: boolean;
}) {
  const gt = useGT();
  const open = useBotSheetStore((s) => s.openHireDialog);
  const supported = useEnvironmentSupportsProactiveBots(environmentId);
  const allowed = useAtomValue(proactiveBotsEnvironment.upsert.permissionAtom(environmentId));
  if (!supported || !allowed) return null;
  if (compact)
    return (
      <button
        type="button"
        onClick={() => open(environmentId)}
        className="flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
      >
        <PlusIcon className="size-3.5" />
        {gt`New Bot`}
      </button>
    );
  return (
    <SharedTooltipTrigger
      label={gt`New Bot`}
      render={
        <button
          type="button"
          aria-label={gt`New Bot`}
          className="mt-1.5 flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-dashed border-sidebar-border text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
          onClick={() => open(environmentId)}
        />
      }
    >
      <PlusIcon className="size-4" />
    </SharedTooltipTrigger>
  );
}

export function useSidebarBotItems(props: {
  readonly allBots: ReadonlyArray<ScopedBotRecord>;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly scopedEnvironmentIds: ReadonlySet<EnvironmentId> | null;
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  readonly excludedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly searchQuery: string;
  readonly resolveProjectTitle: (
    environmentId: EnvironmentId,
    projectId: ProjectId,
  ) => string | null | undefined;
  readonly resolveCanonicalKey: (key: string) => string | null | undefined;
}) {
  const m = useMessages();
  const { scopedEnvironmentIds, scopedProjectKeys } = props;
  const projects = scopedProjectKeys
    ? [...scopedProjectKeys].map((key) => props.resolveCanonicalKey(key))
    : [];
  const working = new Set<string>();
  if (props.allBots.length)
    for (const thread of props.threads) {
      if (isThreadWorking(thread))
        working.add(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)));
    }
  return props.allBots
    .filter((record) => {
      if (props.excludedEnvironmentIds.has(record.environmentId)) return false;
      if (
        scopedEnvironmentIds &&
        !record.reachableEnvironmentIds.some((id) => scopedEnvironmentIds.has(id))
      )
        return false;
      if (
        scopedProjectKeys?.size &&
        record.bot.assignedProjectIds.length &&
        !record.bot.assignedProjectIds.some((id) =>
          scopedProjectKeys.has(`${record.environmentId}:${id}`),
        ) &&
        !projects.some((canonical) => canonical && record.repoCanonicalKeys.has(canonical))
      )
        return false;
      return matchesBotSearch(record, props.searchQuery, props.resolveProjectTitle);
    })
    .map((record) => ({
      record,
      scope: formatBotScopeSummary(
        record.bot,
        (id) => props.resolveProjectTitle(record.environmentId, id),
        m,
      ),
      status: botDutyStatus(record.bot, record.urgentInbox.length, working.has(record.threadKey)),
    }))
    .sort((a, b) => compareBotDuty(a.status, b.status));
}

export function SidebarBotsRosterView(props: {
  readonly retryingHosts?: readonly string[];
  readonly items: ReturnType<typeof useSidebarBotItems>;
  readonly routeRowThreadKey: string | null;
  readonly defaultHireEnvironmentId: EnvironmentId | null;
  readonly searching: boolean;
  readonly onActivate: (ref: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const [reportOpen, setReportOpen] = useState(false);
  const [day, setDay] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const { items, routeRowThreadKey, defaultHireEnvironmentId } = props;
  const activeIndex = items.findIndex((item) => item.record.threadKey === routeRowThreadKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep the selected specialist visible on external navigation or reordering.
  useEffect(() => {
    const row = strip.current;
    const active = row?.children.item(activeIndex);
    if (!row || !active) return;
    const bounds = row.getBoundingClientRect();
    const rect = active.getBoundingClientRect();
    if (rect.left < bounds.left) row.scrollLeft += rect.left - bounds.left;
    else if (rect.right > bounds.right) row.scrollLeft += rect.right - bounds.right;
  }, [activeIndex, strip]);
  const first = items[0]?.record;
  const count = items.reduce((total, item) => total + item.record.urgentInbox.length, 0);
  const decision = first?.urgentInbox[0];
  if (!first && props.searching && !props.retryingHosts?.length) return null;
  return (
    <div data-bot-dock="" className="px-1">
      <div className="flex min-w-0 gap-1">
        {first ? (
          <div
            ref={strip}
            className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto overscroll-x-contain py-1 [scrollbar-width:none]"
            onWheel={(event) => {
              const row = event.currentTarget;
              if (!event.deltaX && row.scrollWidth > row.clientWidth)
                row.scrollLeft += event.deltaY;
            }}
          >
            {items.map(({ record, status, scope }) => (
              <SidebarBotRow
                key={record.threadKey}
                record={record}
                status={status}
                scope={scope}
                active={routeRowThreadKey === record.threadKey}
                onActivate={props.onActivate}
              />
            ))}
          </div>
        ) : null}
        {first ? (
          <SharedTooltipTrigger
            label={gt`Daily report`}
            render={
              <button
                type="button"
                aria-label={gt`Daily report`}
                onClick={() => {
                  setDay(0);
                  setReportOpen(true);
                }}
                className="mt-1.5 flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
              />
            }
          >
            <ChartNoAxesColumnIcon className="size-4" />
          </SharedTooltipTrigger>
        ) : null}
        {defaultHireEnvironmentId ? (
          <HireButton environmentId={defaultHireEnvironmentId} compact={!first} />
        ) : null}
      </div>
      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        <DialogPopup className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{gt`Daily report`}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <div className="mb-3 flex items-center gap-1">
              {[gt`Today`, gt`Yesterday`].map((title, i) => (
                <Button
                  key={title}
                  type="button"
                  aria-pressed={day === i}
                  variant={day === i ? "secondary" : "ghost"}
                  size="sm"
                  onClick={() => setDay(i)}
                >
                  {title}
                </Button>
              ))}
            </div>
            <div className="divide-y divide-border/60">
              {reportOpen
                ? items.map((item) => (
                    <BotReportRow
                      key={item.record.threadKey}
                      item={item}
                      day={day}
                      onOpen={(target) => {
                        setReportOpen(false);
                        props.onActivate(target);
                      }}
                    />
                  ))
                : null}
            </div>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
      {props.retryingHosts?.length ? (
        <p role="status" className="px-2 py-1 text-xs text-warning">
          {gt`Retrying Bot sync`} / {props.retryingHosts.join(", ")}
        </p>
      ) : null}
      {first && decision ? (
        <button
          type="button"
          className="mb-1 flex h-7 w-full cursor-pointer items-center gap-2 rounded-md bg-warning/10 px-2 text-xs text-sidebar-foreground hover:bg-warning/20"
          onClick={() =>
            props.onActivate(
              scopeThreadRef(first.environmentId, decision.resumeThreadId ?? decision.botThreadId),
            )
          }
        >
          <span className="size-1.5 shrink-0 rounded-full bg-warning" />
          <span className="shrink-0 font-medium">{gt`${{ count }} pending`}</span>
          <span className="min-w-0 flex-1 truncate text-left">{decision.title}</span>
          <ChevronRightIcon className="size-3.5 shrink-0" />
        </button>
      ) : null}
    </div>
  );
}

function BotReportRow({
  item: { record, status },
  day,
  onOpen,
}: {
  item: ReturnType<typeof useSidebarBotItems>[number];
  day: number;
  onOpen: (target: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { bot, environmentId } = record;
  const activity = botDailyStats(bot, day, m);
  const tasks = useThreadBotDispatchedTasks(environmentId, bot.threadId);
  const summary = botWorkSummary(record, tasks, m);
  return (
    <button
      type="button"
      className="flex w-full min-w-0 cursor-pointer flex-col gap-2 rounded-lg px-2.5 py-3 text-left hover:bg-muted/60"
      onClick={() => onOpen(scopeThreadRef(environmentId, bot.threadId))}
    >
      <span className="flex w-full min-w-0 items-center gap-2">
        <BotAvatarBadge {...bot} seed={bot.threadId} size="md" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{bot.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {record.environmentLabel} / {activity?.day ?? gt`Update required`}
          </span>
        </span>
        {day === 0 ? (
          <span className="flex max-w-[48%] flex-col items-end text-xs text-muted-foreground">
            <span className={summary.alert ? "text-warning" : undefined}>
              {status === "working" ? botStatusLabel(status, m) : summary.state}
            </span>
            <span className="max-w-full truncate tabular-nums">{summary.budget}</span>
          </span>
        ) : null}
        <ChevronRightIcon className="size-4 text-muted-foreground" />
      </span>
      {activity ? (
        <span className="grid w-full grid-cols-5 rounded-lg bg-muted/50 py-2">
          {activity.cells.map(([label, value]) => (
            <span key={label} className="flex min-w-0 flex-col items-center gap-0.5 px-1">
              <span className="text-sm font-medium tabular-nums">{value}</span>
              <span
                className="max-w-full truncate text-2xs text-muted-foreground"
                aria-label={label}
              >
                {label}
              </span>
            </span>
          ))}
        </span>
      ) : null}
      {day === 0 && summary.workload ? (
        <span className="max-w-full truncate text-xs text-muted-foreground">
          {summary.workload}
        </span>
      ) : null}
      {day === 0 && summary.alert ? (
        <span className="max-w-full truncate text-xs text-warning">{summary.alert}</span>
      ) : null}
      {activity?.highlight && (day !== 0 || activity.highlight !== summary.alert) ? (
        <span className="line-clamp-2 text-xs text-muted-foreground">{activity.highlight}</span>
      ) : null}
    </button>
  );
}

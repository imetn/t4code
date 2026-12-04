import { EnvironmentId, NodeId, ThreadId, TurnItemId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  tasks: [] as unknown[],
  turnItems: [] as unknown[],
  interrupt: vi.fn(async () => ({ _tag: "Success" as const })),
}));

vi.mock(import("../../state/entities"), async (importOriginal) => ({
  ...(await importOriginal()),
  useQuietThreadProjection: (() => ({
    projection: { runs: [], turnItems: state.turnItems },
  })) as never,
}));
vi.mock(import("../../state/session"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentScope: () => true,
}));
vi.mock(import("../../state/use-orchestration-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useOrchestrationCommand: (() => state.interrupt) as never,
}));
vi.mock(import("@tanstack/react-router"), async (importOriginal) => ({
  ...(await importOriginal()),
  useNavigate: (() => () => {}) as never,
}));
vi.mock(import("../ChatView.logic"), async (importOriginal) => ({
  ...(await importOriginal()),
  deriveThreadPendingBackgroundTasks: (() => state.tasks) as never,
}));
vi.mock(import("./CommandOutputPanel"), () => ({
  useCommandOutputStreaming: () => false,
  CommandOutputPanel: () => null,
}));

import { render } from "../../../test/render";
import { ThreadBackgroundWorkPanel } from "./ThreadBackgroundWorkPanel";

function task(overrides: Record<string, unknown>) {
  return {
    kind: "command",
    taskId: "task-1",
    description: "npm run dev",
    command: "npm run dev",
    ...overrides,
  };
}

function panel() {
  return (
    <ThreadBackgroundWorkPanel
      environmentId={EnvironmentId.make("environment")}
      threadId={ThreadId.make("thread")}
    />
  );
}

it("lists background work and stops a row through the thread interrupt", async () => {
  state.tasks = [task({}), task({ taskId: "sub-1", kind: "subagent", description: "Reviewer" })];
  state.turnItems = [];
  state.interrupt.mockClear();
  await using _screen = await render(panel());

  await expect.element(page.getByText("npm run dev")).toBeVisible();
  await expect.element(page.getByText("Reviewer")).toBeVisible();

  const commandRow = page.getByRole("listitem").filter({ hasText: "npm run dev" });
  await commandRow.getByRole("button", { name: "Stop background work" }).click();

  expect(state.interrupt).toHaveBeenCalledWith({
    environmentId: "environment",
    input: { threadId: "thread" },
  });
});

it("stops a subagent on its own row", async () => {
  state.tasks = [task({ taskId: "sub-1", kind: "subagent", description: "Reviewer" })];
  state.turnItems = [
    {
      id: TurnItemId.make("item-sub"),
      type: "subagent",
      status: "running",
      subagentId: NodeId.make("node-sub"),
      nativeItemRef: { nativeId: "sub-1" },
      startedAt: null,
    },
  ];
  state.interrupt.mockClear();
  await using _screen = await render(panel());

  const subagentRow = page.getByRole("listitem").filter({ hasText: "Reviewer" });
  await subagentRow.getByRole("button", { name: "Stop background work" }).click();

  expect(state.interrupt).toHaveBeenCalledWith({
    environmentId: "environment",
    input: { threadId: "thread", subagentId: "node-sub" },
  });
});

it("expands a command row and offers Open subagent for a subagent row", async () => {
  state.tasks = [
    task({}),
    task({
      taskId: "sub-1",
      kind: "subagent",
      description: "Reviewer",
      command: undefined,
      childThreadId: ThreadId.make("child"),
    }),
  ];
  state.turnItems = [];
  await using _screen = await render(panel());

  const commandRow = page.getByRole("button", { name: /npm run dev/ });
  await commandRow.click();
  await expect.element(commandRow).toHaveAttribute("aria-expanded", "true");

  await page.getByRole("button", { name: /Reviewer/ }).click();
  await expect.element(page.getByRole("button", { name: "Open subagent" })).toBeVisible();
});

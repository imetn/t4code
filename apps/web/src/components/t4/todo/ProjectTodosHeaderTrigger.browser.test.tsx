import "~/index.css";

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../../test/render";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { ProjectTodosHeaderTrigger } from "./ProjectTodosSheet";

const ENV_ID = EnvironmentId.make("env-local");
const THREAD_ID = ThreadId.make("thread-1");
const THREAD_REF = scopeThreadRef(ENV_ID, THREAD_ID);

vi.mock("~/state/entities", () => ({
  useProjects: () => [],
  useServerConfigs: () => new Map(),
}));

vi.mock("~/state/session", () => ({
  useEnvironmentScope: () => true,
}));

vi.mock("~/state/projectTodos", () => ({
  useEnvironmentSupportsProjectTodos: () => true,
}));

describe("ProjectTodosHeaderTrigger", () => {
  it("opens project todos as a right-panel tab, not a sheet", async () => {
    useRightPanelStore.setState({
      byThreadKey: {},
      threadPanelVisibilityByThreadKey: {},
      userActionRevisionByThreadKey: {},
      closeRevisionByThreadKey: {},
    });

    await using _screen = await render(
      <ProjectTodosHeaderTrigger environmentId={ENV_ID} threadId={THREAD_ID} />,
    );

    await page.getByRole("button", { name: "Project todos & memory" }).click();

    const panel = selectThreadRightPanelState(
      useRightPanelStore.getState().byThreadKey,
      THREAD_REF,
    );
    expect(panel.isOpen).toBe(true);
    expect(panel.activeSurfaceId).toBe("project-todos");
    expect(panel.surfaces).toEqual([{ id: "project-todos", kind: "project-todos" }]);
    expect(document.querySelector('[data-slot="sheet-popup"]')).toBeNull();
  });
});

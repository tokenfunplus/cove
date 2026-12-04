// @vitest-environment jsdom
import { chooseOption, setupControlTests } from "@/test/control-helpers";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import type { MiniAppInstance, MiniAppPackage } from "@cove/api-contract";
import { miniApps } from "@/api/mini-apps";
import { PackagePreview } from "./AppInstallPreview";

setupControlTests();

const pkg: MiniAppPackage = {
  publisher: "studio",
  app: "book",
  name: "Reading book",
  version: "1.1.0",
  format: 1,
  schema_version: 1,
  capabilities: ["records.query", "ai.generate"],
  actions: {},
  pages: [],
  collections: {},
};
const first: MiniAppInstance = {
  id: "first",
  name: "First book",
  release_id: "old",
  revision: 3,
  enabled: true,
  grants: ["records.query"],
};
const second: MiniAppInstance = {
  ...first,
  id: "second",
  name: "Second book",
  grants: ["ai.generate"],
};

function show(previous: MiniAppInstance[], targetInstance?: MiniAppInstance) {
  const cache = new QueryClient();
  const content = (copies: MiniAppInstance[], target?: MiniAppInstance) => (
    <QueryClientProvider client={cache}>
      <PackagePreview
        pkg={pkg}
        previous={copies}
        targetInstance={target}
        versions={{ old: "1.0.0" }}
        capabilitiesByRelease={{ old: pkg.capabilities }}
        source={{
          kind: "local",
          raw: "fixture",
          origin: "local",
          release_id: "fixture-preview",
          digest: "fixture",
        }}
        close={vi.fn()}
        open={vi.fn()}
      />
    </QueryClientProvider>
  );
  const view = render(content(previous, targetInstance));
  return (copies: MiniAppInstance[], target?: MiniAppInstance) =>
    view.rerender(content(copies, target));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("a file import defaults to the existing instance and preserves its grant choices", async () => {
  const install = vi.spyOn(miniApps, "localPackage").mockResolvedValue({
    id: "new",
    digest: "fixture",
    origin: "local",
    package: pkg,
  });
  const update = vi
    .spyOn(miniApps, "upgrade")
    .mockResolvedValue({ ...first, release_id: "new" });
  const create = vi.spyOn(miniApps, "create");
  show([first]);
  await userEvent.setup().click(screen.getByText("More access"));
  const select = screen.getByRole("combobox");
  expect(select.textContent).toContain(
    "First book · 1.0.0 → 1.1.0",
  );
  expect(
    (screen.getByRole("checkbox", { name: "Use AI tools" })).getAttribute("aria-checked"),
  ).toBe("false");
  expect(install).not.toHaveBeenCalled();
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Update to 1.1.0" }));
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith(first, "new", ["records.query"], false),
  );
  expect(install).toHaveBeenCalledWith("fixture", "install", {
    id: "fixture-preview",
    digest: "fixture",
  });
  expect(create).not.toHaveBeenCalled();
});

test("multiple copies require a choice and changing target resets permission selection", async () => {
  show([first, second]);
  const user = userEvent.setup();
  await user.click(screen.getByText("More access"));
  const select = screen.getByRole("combobox");
  const model = screen.getByRole("checkbox", {
    name: "Use AI tools",
  }) as HTMLInputElement;
  expect(select.textContent).toContain("Choose a copy");
  await chooseOption(user, select, "Second book · 1.0.0 → 1.1.0");
  expect(model.getAttribute("aria-checked")).toBe("true");
  await chooseOption(user, select, "First book · 1.0.0 → 1.1.0");
  expect(model.getAttribute("aria-checked")).toBe("false");
  await chooseOption(user, select, "Create a separate copy");
  expect(screen.getByRole("textbox", { name: "App name" })).toBeTruthy();
  expect(
    screen
      .getAllByRole("checkbox")
      .every((box) => box.getAttribute("aria-checked") === "true"),
  ).toBe(true);
});

test("new installs preselect declared and optional access and honor deselection", async () => {
  vi.spyOn(miniApps, "localPackage").mockResolvedValue({
    id: "new",
    digest: "fixture",
    origin: "local",
    package: pkg,
  });
  const create = vi
    .spyOn(miniApps, "create")
    .mockResolvedValue({ ...first, release_id: "new" });
  show([]);
  const user = userEvent.setup();
  expect(screen.getByRole("textbox", { name: "App name" })).toBeTruthy();
  expect(
    (
      screen.getByRole("checkbox", {
        name: "Read saved items",
      })
    ).getAttribute("aria-checked"),
  ).toBe("true");
  expect(screen.queryByRole("checkbox", { name: "Use AI tools" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Install package only" })).toBeNull();
  await user.click(screen.getByText("More access"));
  expect(
    (screen.getByRole("checkbox", { name: "Use AI tools" })).getAttribute("aria-checked"),
  ).toBe("true");
  const cloud = screen.getByRole("checkbox", {
    name: "Allow cloud models",
  }) as HTMLInputElement;
  expect(cloud.getAttribute("aria-checked")).toBe("true");
  await user.click(screen.getByRole("checkbox", { name: "Use AI tools" }));
  expect(cloud.getAttribute("aria-checked")).toBe("true");
  await user.click(cloud);
  await user.click(screen.getByRole("button", { name: "Install app" }));
  await waitFor(() =>
    expect(create).toHaveBeenCalledWith(
      "new",
      pkg.name,
      ["records.query"],
      false,
    ),
  );
});

test("switching from an updated copy to a new copy resets cloud permission", async () => {
  show([{ ...first, cloud_enabled: false }]);
  const user = userEvent.setup();
  await user.click(screen.getByText("More access"));
  const cloud = screen.getByRole("checkbox", {
    name: "Allow cloud models",
  }) as HTMLInputElement;
  expect(cloud.getAttribute("aria-checked")).toBe("false");
  await chooseOption(user, screen.getByRole("combobox"), "Create a separate copy");
  expect(cloud.getAttribute("aria-checked")).toBe("true");
  expect(
    (
      screen.getByRole("checkbox", {
        name: "Read saved items",
      })
    ).getAttribute("aria-checked"),
  ).toBe("true");
});

test.each(["directory", "settings"])(
  "%s updates require a new review after permissions change",
  async (surface) => {
    const allowed = {
      ...first,
      grants: [...pkg.capabilities],
      cloud_enabled: true,
    };
    const revoked = {
      ...allowed,
      revision: allowed.revision + 1,
      grants: [],
      cloud_enabled: false,
    };
    const install = vi.spyOn(miniApps, "localPackage").mockResolvedValue({
      id: "new",
      digest: "fixture",
      origin: "local",
      package: pkg,
    });
    const update = vi.spyOn(miniApps, "upgrade").mockResolvedValue(revoked);
    const refresh = surface === "settings" ? show([], allowed) : show([allowed]);
    const user = userEvent.setup();
    await user.click(screen.getByText("More access"));
    const model = screen.getByRole("checkbox", {
      name: "Use AI tools",
    }) as HTMLInputElement;
    const cloud = screen.getByRole("checkbox", {
      name: "Allow cloud models",
    }) as HTMLInputElement;
    expect(model.getAttribute("aria-checked")).toBe("true");
    expect(cloud.getAttribute("aria-checked")).toBe("true");

    if (surface === "settings") refresh([], revoked);
    else refresh([revoked]);
    const apply = screen.getByRole("button", { name: "Update to 1.1.0" });
    expect(apply.matches(":disabled")).toBe(true);
    await user.click(apply);
    expect(install).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole("button", { name: "Review current copy" }),
    );
    expect(model.getAttribute("aria-checked")).toBe("false");
    expect(cloud.getAttribute("aria-checked")).toBe("false");
    expect(apply.matches(":disabled")).toBe(false);
    await user.click(apply);
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(revoked, "new", [], false),
    );
  },
);

test("removing the reviewed target blocks an update and a separate copy resets access", async () => {
  const install = vi.spyOn(miniApps, "localPackage").mockResolvedValue({
    id: "new",
    digest: "fixture",
    origin: "local",
    package: pkg,
  });
  const update = vi.spyOn(miniApps, "upgrade");
  const create = vi.spyOn(miniApps, "create").mockResolvedValue(first);
  const refresh = show([{ ...first, cloud_enabled: true }]);
  const user = userEvent.setup();
  refresh([]);
  const apply = screen.getByRole("button", { name: "Update to 1.1.0" });
  expect(apply.matches(":disabled")).toBe(true);
  await user.click(apply);
  expect(install).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Review current copy" })).toBeNull();
  await chooseOption(user, screen.getByRole("combobox"), "Create a separate copy");
  await user.click(screen.getByRole("button", { name: "Install app" }));
  await waitFor(() =>
    expect(create).toHaveBeenCalledWith("new", pkg.name, pkg.capabilities, true),
  );
  expect(update).not.toHaveBeenCalled();
});

test("a manual target switch reviews the latest copy instead of reusing previous choices", async () => {
  const latest = { ...second, revision: 9, grants: [], cloud_enabled: false };
  vi.spyOn(miniApps, "localPackage").mockResolvedValue({
    id: "new",
    digest: "fixture",
    origin: "local",
    package: pkg,
  });
  const update = vi.spyOn(miniApps, "upgrade").mockResolvedValue(latest);
  const refresh = show([first, { ...second, cloud_enabled: true }]);
  const user = userEvent.setup();
  await chooseOption(user, screen.getByRole("combobox"), "Second book · 1.0.0 → 1.1.0");
  refresh([first, latest]);
  expect(
    screen.getByRole("button", { name: "Update to 1.1.0" }).matches(":disabled"),
  ).toBe(true);
  await chooseOption(user, screen.getByRole("combobox"), "First book · 1.0.0 → 1.1.0");
  await chooseOption(user, screen.getByRole("combobox"), "Second book · 1.0.0 → 1.1.0");
  await user.click(screen.getByRole("button", { name: "Update to 1.1.0" }));
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith(latest, "new", [], false),
  );
});

test("an in-flight package install keeps the approved revision and access together", async () => {
  let finishInstall!: (
    value: Awaited<ReturnType<typeof miniApps.localPackage>>,
  ) => void;
  vi.spyOn(miniApps, "localPackage").mockImplementation(
    () =>
      new Promise((resolve) => {
        finishInstall = resolve;
      }),
  );
  const update = vi
    .spyOn(miniApps, "upgrade")
    .mockRejectedValue(
      new Error("The reviewed copy changed. Review the installation again."),
    );
  const allowed = { ...first, cloud_enabled: true };
  const refresh = show([allowed]);
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Update to 1.1.0" }));
  await waitFor(() => expect(finishInstall).toBeDefined());
  refresh([{ ...first, revision: 4, grants: [], cloud_enabled: false }]);
  await act(async () =>
    finishInstall({
      id: "new",
      digest: "fixture",
      origin: "local",
      package: pkg,
    }),
  );
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith(allowed, "new", ["records.query"], true),
  );
  await screen.findByText(
    "The reviewed copy changed. Review the installation again.",
  );
});

test("an installation dialog locks all close controls until settlement, then restores close and focus", async () => {
  let rejectInstall!: (error: Error) => void;
  vi.spyOn(miniApps, "localPackage").mockImplementation(
    () =>
      new Promise((_, reject) => {
        rejectInstall = reject;
      }),
  );
  const create = vi.spyOn(miniApps, "create");
  const closed = vi.fn();
  function Preview() {
    const [visible, setVisible] = useState(false);
    return (
      <>
        <button onClick={() => setVisible(true)}>Review app</button>
        {visible && (
          <PackagePreview
            dialog
            pkg={pkg}
            previous={[]}
            source={{
              kind: "local",
              raw: "fixture",
              origin: "local",
              release_id: "fixture-preview",
              digest: "fixture",
            }}
            close={() => {
              closed();
              setVisible(false);
            }}
            open={vi.fn()}
          />
        )}
      </>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Preview />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "Review app" });
  await user.click(trigger);
  await screen.findByRole("dialog", { name: "Review installation" });
  await user.click(screen.getByRole("button", { name: "Install app" }));
  const close = screen.getByRole("button", {
    name: "Close dialog",
  }) as HTMLButtonElement;
  const cancel = screen.getByRole("button", { name: "Cancel" });
  expect(close.disabled).toBe(true);
  expect(cancel.matches(":disabled")).toBe(true);
  await user.click(close);
  await user.click(cancel);
  await user.keyboard("{Escape}");
  expect(screen.getByRole("dialog")).toBeTruthy();
  expect(closed).not.toHaveBeenCalled();
  await act(async () =>
    rejectInstall(new Error("Package storage unavailable")),
  );
  await screen.findByText("Package storage unavailable");
  expect(close.disabled).toBe(false);
  expect(cancel.matches(":disabled")).toBe(false);
  expect(create).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  expect(closed).toHaveBeenCalledOnce();
  await user.click(trigger);
  await screen.findByRole("dialog");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});

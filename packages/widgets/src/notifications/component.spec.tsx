// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { MantineProvider } from "@mantine/core";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { WidgetComponentProps } from "../definition";
import NotificationsWidget from "./component";

const mocks = vi.hoisted(() => ({
  queryState: {
    data: [] as unknown[],
    isPending: false,
    isFetching: false,
  },
  deleteNotification: vi.fn(),
  invalidateNotifications: vi.fn(),
  showErrorNotification: vi.fn(),
}));

vi.mock("@homarr/api/client", () => ({
  clientApi: {
    widget: {
      notifications: {
        getNotifications: { useQuery: () => mocks.queryState },
        deleteNotification: { useMutation: () => ({ isPending: false, mutate: vi.fn() }) },
      },
    },
    useUtils: () => ({
      client: {
        widget: {
          notifications: {
            deleteNotification: { mutate: mocks.deleteNotification },
          },
        },
      },
      widget: {
        notifications: {
          getNotifications: { invalidate: mocks.invalidateNotifications },
        },
      },
    }),
  },
}));

vi.mock("@homarr/auth/client", () => ({
  useIntegrationsWithInteractAccess: () => [{ id: "gotify" }, { id: "home-assistant" }],
}));

vi.mock("@homarr/notifications", () => ({
  showErrorNotification: mocks.showErrorNotification,
}));

vi.mock("@homarr/boards/context", () => ({
  useOptionalBoard: () => undefined,
}));

vi.mock("@homarr/common", () => ({
  useTimeAgo: () => "now",
}));

vi.mock("@homarr/translation/client", () => ({
  useI18n: () => (key: string, values?: Record<string, string>) => {
    if (key === "deleteAllConfirmationMessage" && values) {
      return `Click again to delete ${values.count} notifications across ${values.integrations}`;
    }
    const translations: Record<string, string> = {
      deleteAllNotifications: "Delete all notifications",
      deleteAllButton: "Delete all",
      deleteAllConfirmationPrompt: "Click again",
      deleteAllFailed: "Could not delete notifications",
      deleteAllFailedMessage: "Some notifications could not be deleted. Please try again.",
      deleteNotification: "Delete notification",
      dismissNotification: "Dismiss notification",
      "common.action.loading": "Loading",
      "common.error": "Error",
    };
    return translations[key] ?? key;
  },
}));

vi.mock("@homarr/ui", () => ({
  iconSizes: { xs: {}, md: {} },
}));

vi.mock("../common/application-url", () => ({
  getSafeApplicationUrl: () => null,
  SAFE_NEW_TAB_REL: "noopener noreferrer",
}));

vi.mock("../common/query-state", () => ({
  getUsableWidgetQueryData: (query: { data: unknown }) => query.data,
}));

vi.mock("./notification-body", () => ({
  NotificationBody: ({ body }: { body: string }) => body,
}));

vi.mock("./display", () => ({
  getNotificationDisplay: () => ({ showLogos: false, showSource: false, bodyLineClamp: 2 }),
}));

const widgetProps: WidgetComponentProps<"notifications"> = {
  options: { hideLogos: false, messageFormat: "auto" },
  integrationIds: ["gotify", "home-assistant"],
  itemId: undefined,
  boardId: undefined,
  isEditMode: false,
  setOptions: () => undefined,
  width: 240,
  height: 180,
  displayMode: "compact",
};

describe("NotificationsWidget bulk deletion", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.queryState.data = [
      {
        integration: { id: "gotify", name: "Gotify", kind: "gotify" },
        data: [{ id: "gotify-message", title: "First", body: "First", time: new Date(), href: null }],
      },
      {
        integration: { id: "home-assistant", name: "Home Assistant", kind: "homeAssistant" },
        data: [{ id: "ha-message", title: "Second", body: "Second", time: new Date(), href: null }],
      },
    ];
    mocks.queryState.isPending = false;
    mocks.queryState.isFetching = false;
    mocks.invalidateNotifications.mockResolvedValue(undefined);

    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      media: "",
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }));

    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  test("requires two clicks and invalidates once after deletions settle", async () => {
    let resolvePendingDelete!: () => void;
    const pendingDelete = new Promise<void>((resolve) => {
      resolvePendingDelete = resolve;
    });
    mocks.deleteNotification.mockImplementation(({ notificationId }: { notificationId: string }) =>
      notificationId === "ha-message" ? Promise.reject(new Error("failed")) : pendingDelete,
    );

    await act(() =>
      root.render(
        <MantineProvider env="test">
          <NotificationsWidget {...widgetProps} />
        </MantineProvider>,
      ),
    );

    const bulkButton = host.querySelector('button[aria-label="Delete all notifications"]');
    expect(bulkButton?.textContent).toBe("Delete all");

    await act(() => bulkButton?.click());
    expect(mocks.deleteNotification).not.toHaveBeenCalled();

    const confirmButton = host.querySelector('button[aria-label*="Click again"]');
    expect(confirmButton?.textContent).toBe("Click again");

    await act(async () => {
      confirmButton?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(mocks.deleteNotification).toHaveBeenCalledTimes(2);
    expect(mocks.invalidateNotifications).not.toHaveBeenCalled();
    expect(mocks.showErrorNotification).toHaveBeenCalledWith({
      title: "Could not delete notifications",
      message: "Some notifications could not be deleted. Please try again.",
    });

    await act(async () => {
      resolvePendingDelete();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(mocks.invalidateNotifications).toHaveBeenCalledOnce();
  });
});

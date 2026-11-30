import * as React from "react";
import userEvent from "@testing-library/user-event";

import { render, renderHook, screen } from "@app/test-config/test-utils";

import {
  MembershipHolder,
  MembershipMultiSelect,
  ReverseMembershipConfig,
  useReverseMembershipField,
} from "./membership-field";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

interface Holder extends MembershipHolder {
  members: string[];
  managed?: boolean;
}

const holders: Holder[] = [
  { id: "1", name: "Security", members: ["s"] },
  { id: "2", name: "Platform", members: ["s"], managed: true },
  { id: "3", name: "Java", members: ["s", "t"] },
  { id: "4", name: "Unrelated", members: ["t"] },
];

type Lock = "managed";
type Config = ReverseMembershipConfig<Holder, Lock>;

const config = (overrides: Partial<Config> = {}): Config => ({
  holders,
  isLoading: false,
  isFetching: false,
  error: null,
  holds: (holder) => holder.members.includes("s"),
  canManage: true,
  lockOf: (holder) => (holder.managed ? "managed" : undefined),
  locks: [
    {
      id: "managed",
      description: "Managed by Konveyor",
      helper: (names) => `${names.join(" and ")} cannot be removed here.`,
    },
  ],
  onKnown: jest.fn(),
  ...overrides,
});

const renderField = (initial: Config) =>
  renderHook((props: Config) => useReverseMembershipField(props), {
    initialProps: initial,
  });

describe("useReverseMembershipField", () => {
  it("starts from the holders of the first fresh read, once", () => {
    const onKnown = jest.fn();
    // Cached holders while the query refetches: not a fresh read yet.
    const { result, rerender } = renderField(
      config({ isFetching: true, onKnown })
    );
    expect(result.current.initial).toBeUndefined();
    expect(result.current.isDisabled).toBe(true);
    expect(result.current.isChanged(["1"])).toBe(false);
    expect(onKnown).not.toHaveBeenCalled();

    rerender(config({ onKnown }));
    expect(result.current.initial).toEqual(["1", "2", "3"]);
    expect(result.current.isDisabled).toBe(false);
    expect(onKnown).toHaveBeenCalledTimes(1);
    expect(onKnown).toHaveBeenCalledWith(["1", "2", "3"]);

    // A later refetch that changes the holders keeps the starting set.
    rerender(config({ isFetching: true, onKnown }));
    rerender(
      config({
        holders: holders.map((holder) => ({ ...holder, members: ["s"] })),
        onKnown,
      })
    );
    expect(result.current.initial).toEqual(["1", "2", "3"]);
    expect(onKnown).toHaveBeenCalledTimes(1);
  });

  it("starts once when sync renders come before its own state update", () => {
    // In the skill form, `onKnown` resets a form field, and the renders that
    // follow can be sync ones that run before the hook's state update. A
    // store read through useSyncExternalStore stands in for them: each change
    // renders the component at sync priority.
    const store = (() => {
      let version = 0;
      const listeners = new Set<() => void>();
      return {
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
        read: () => version,
        change: () => {
          version += 1;
          listeners.forEach((listener) => listener());
        },
      };
    })();
    const calls: string[][] = [];
    const Field = () => {
      React.useSyncExternalStore(store.subscribe, store.read);
      const membership = useReverseMembershipField(
        config({
          // A new function on every render, as in the forms.
          onKnown: (held) => {
            calls.push(held);
            // A few at most, so a hook that keeps starting ends the test.
            if (calls.length < 5) store.change();
          },
        })
      );
      return <span>{membership.initial?.join(",") ?? "loading"}</span>;
    };

    render(<Field />);

    expect(screen.getByText("1,2,3")).toBeInTheDocument();
    expect(calls).toEqual([["1", "2", "3"]]);
  });

  it("stays disabled and unchanged after a failed first read", () => {
    const onKnown = jest.fn();
    const { result } = renderField(
      config({ holders: [], error: new Error("500"), onKnown })
    );
    expect(result.current.isUnavailable).toBe(true);
    expect(result.current.isDisabled).toBe(true);
    expect(result.current.isChanged(["1"])).toBe(false);
    expect(onKnown).not.toHaveBeenCalled();
  });

  it("sends nothing without write access to the holders", () => {
    const { result } = renderField(config({ canManage: false }));
    expect(result.current.initial).toEqual(["1", "2", "3"]);
    expect(result.current.isDisabled).toBe(true);
    expect(result.current.isChanged(["4"])).toBe(false);
  });

  it("is changed only for another set, not another order", () => {
    const { result } = renderField(config());
    expect(result.current.isChanged(["3", "2", "1"])).toBe(false);
    expect(result.current.isChanged(["1", "2"])).toBe(true);
    expect(result.current.isChanged(["1", "2", "3", "4"])).toBe(true);
  });

  it("sorts the options by name and locks the starting holders a lock keeps", () => {
    const { result } = renderField(config());
    expect(result.current.options.map((option) => option.label)).toEqual([
      "Java",
      "Platform",
      "Security",
      "Unrelated",
    ]);
    expect(
      result.current.options.find((option) => option.value === "2")?.optionProps
    ).toEqual({ isAriaDisabled: true, description: "Managed by Konveyor" });
    expect(result.current.lockedValues).toEqual(["2"]);
    expect(result.current.lockedHelpers).toEqual([
      "Platform cannot be removed here.",
    ]);
  });

  it("names no lock for a locked holder that does not hold the entity", () => {
    const { result } = renderField(
      config({ holds: (holder) => holder.id === "1" })
    );
    expect(result.current.lockedValues).toEqual([]);
    expect(result.current.lockedHelpers).toEqual([]);
    // Still not addable: the option stays aria-disabled.
    expect(
      result.current.options.find((option) => option.value === "2")?.optionProps
        ?.isAriaDisabled
    ).toBe(true);
  });
});

describe("MembershipMultiSelect", () => {
  const helperText = {
    loading: "Loading collections.",
    unavailable: "Collections could not be loaded.",
    editable: "Pick collections.",
    readOnly: "You cannot change collections.",
  };

  const Field: React.FC<{ fieldConfig: Config }> = ({ fieldConfig }) => {
    const [value, setValue] = React.useState<string[]>([]);
    const membership = useReverseMembershipField({
      ...fieldConfig,
      onKnown: setValue,
    });
    return (
      <>
        <MembershipMultiSelect
          membership={membership}
          toggleId="test-collections"
          label="Skill collections"
          placeholder="Select skill collections"
          value={value}
          onChange={setValue}
          helperText={helperText}
        />
        <output data-testid="value">{value.join(",")}</output>
      </>
    );
  };

  it("says the field is loading until the first fresh read", () => {
    render(<Field fieldConfig={config({ isLoading: true, holders: [] })} />);
    expect(screen.getByText(helperText.loading)).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Skill collections" })
    ).toBeDisabled();
  });

  it("warns when the first read fails", () => {
    render(
      <Field fieldConfig={config({ holders: [], error: new Error("500") })} />
    );
    expect(screen.getByText(helperText.unavailable)).toBeInTheDocument();
    expect(screen.queryByText(helperText.loading)).toBeNull();
  });

  it("names the locked holders and keeps them on clear", async () => {
    const user = userEvent.setup();
    render(<Field fieldConfig={config()} />);
    expect(screen.getByText(helperText.editable)).toBeInTheDocument();
    expect(
      screen.getByText("Platform cannot be removed here.")
    ).toBeInTheDocument();
    expect(screen.getByTestId("value")).toHaveTextContent("1,2,3");
    // A locked chip has no remove button.
    expect(
      screen.queryByRole("button", { name: "Remove Platform" })
    ).toBeNull();
    await user.click(screen.getByRole("button", { name: "Remove Security" }));
    expect(screen.getByTestId("value")).toHaveTextContent("2,3");
    await user.click(screen.getByRole("button", { name: "Clear input value" }));
    expect(screen.getByTestId("value")).toHaveTextContent(/^2$/);
  });

  it("says why it is read-only, without the lock lines", () => {
    render(<Field fieldConfig={config({ canManage: false })} />);
    expect(screen.getByText(helperText.readOnly)).toBeInTheDocument();
    expect(screen.queryByText("Platform cannot be removed here.")).toBeNull();
  });
});

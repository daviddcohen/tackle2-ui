import {
  type ComponentPropsWithoutRef,
  type ElementType,
  type FocusEvent,
  type MouseEvent,
  type Ref,
  forwardRef,
  useCallback,
  useId,
  useRef,
  useState,
} from "react";
import { Tooltip, type TooltipProps } from "@patternfly/react-core";

export interface DisabledMenuItemButtonOptions {
  reason: string;
  position?: TooltipProps["position"];
}

type ButtonProps = ComponentPropsWithoutRef<"button">;

const setRef = <T,>(ref: Ref<T> | undefined, value: T | null) => {
  if (typeof ref === "function") ref(value);
  else if (ref != null) (ref as { current: T | null }).current = value;
};

const createButton = ({ reason, position }: DisabledMenuItemButtonOptions) =>
  forwardRef<HTMLButtonElement, ButtonProps>(function DisabledMenuItemButton(
    { onFocus, onBlur, onMouseEnter, onMouseLeave, ...props },
    forwardedRef
  ) {
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const [isFocused, setIsFocused] = useState(false);
    const [isHovered, setIsHovered] = useState(false);
    const fallbackId = useId();
    const reasonId = `${props.id ?? fallbackId}-reason`;
    const ref = useCallback(
      (node: HTMLButtonElement | null) => {
        buttonRef.current = node;
        setRef(forwardedRef, node);
      },
      [forwardedRef]
    );
    return (
      <>
        {/* The menu's arrow keys focus the first child of the list item, so
            the button has to come first. */}
        <button
          type="button"
          {...props}
          // PatternFly sets this only on its own button.
          aria-disabled
          ref={ref}
          aria-describedby={reasonId}
          onFocus={(event: FocusEvent<HTMLButtonElement>) => {
            onFocus?.(event);
            setIsFocused(true);
          }}
          onBlur={(event: FocusEvent<HTMLButtonElement>) => {
            onBlur?.(event);
            setIsFocused(false);
          }}
          onMouseEnter={(event: MouseEvent<HTMLButtonElement>) => {
            onMouseEnter?.(event);
            setIsHovered(true);
          }}
          onMouseLeave={(event: MouseEvent<HTMLButtonElement>) => {
            onMouseLeave?.(event);
            setIsHovered(false);
          }}
        />
        <span id={reasonId} hidden>
          {reason}
        </span>
        {/* Screen readers get the reason from the description, so the tooltip
            must not announce it again. */}
        <Tooltip
          content={reason}
          position={position}
          // On a phone there is no room to the left of the menu.
          flipBehavior={
            position === "left" ? ["left", "top-end", "bottom-end"] : undefined
          }
          triggerRef={buttonRef}
          trigger="manual"
          isVisible={isFocused || isHovered}
          aria="none"
          aria-live="off"
        />
      </>
    );
  });

const buttons = new Map<string, ElementType>();

/**
 * The button of a disabled item in an `ActionsColumn`. PatternFly puts the
 * item's own tooltip around the list item, which never takes focus, so keyboard
 * and screen reader users would not learn why the item is disabled. There is
 * one component for each reason, so an open menu does not mount its items
 * again.
 */
export const disabledMenuItemButton = (
  options: DisabledMenuItemButtonOptions
): ElementType => {
  const key = JSON.stringify([options.reason, options.position ?? null]);
  const existing = buttons.get(key);
  if (existing != null) return existing;
  const button = createButton(options);
  buttons.set(key, button);
  return button;
};

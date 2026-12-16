import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IdleTimeout } from "@/components/shell/idle-timeout";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("idle timeout", () => {
  it("warns before signing out, with a countdown", () => {
    const onTimeout = vi.fn();
    render(<IdleTimeout onTimeout={onTimeout} limitMs={10_000} warningMs={4_000} />);
    advance(5_000);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    advance(2_000);
    expect(screen.getByRole("dialog", { name: "Are you still there?" })).toHaveTextContent("0:03");
    advance(3_000);
    expect(onTimeout).toHaveBeenCalled();
  });

  it("'Stay signed in' starts the clock again", () => {
    const onTimeout = vi.fn();
    render(<IdleTimeout onTimeout={onTimeout} limitMs={10_000} warningMs={4_000} />);
    advance(7_000);
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    advance(5_000);
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it("activity keeps the session open, but not while the warning is showing", () => {
    const onTimeout = vi.fn();
    render(<IdleTimeout onTimeout={onTimeout} limitMs={10_000} warningMs={4_000} />);
    advance(5_000);
    fireEvent.keyDown(window, { key: "a" });
    advance(5_000);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    advance(2_000);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.pointerDown(window);
    advance(4_000);
    expect(onTimeout).toHaveBeenCalled();
  });

  it("'Sign out now' signs out at once", () => {
    const onTimeout = vi.fn();
    render(<IdleTimeout onTimeout={onTimeout} limitMs={10_000} warningMs={4_000} />);
    advance(7_000);
    fireEvent.click(screen.getByRole("button", { name: "Sign out now" }));
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });
});

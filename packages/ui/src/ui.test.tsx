import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button, Dialog, Field, Input, Logo, Slider, Tabs, ToastProvider, useToast } from "./index";

describe("Slider", () => {
  function Harness({ onCommit }: { onCommit?: (v: number) => void }) {
    const [v, setV] = useState(0);
    return <Slider label="Exposure" value={v} min={-100} max={100} onChange={setV} onCommit={onCommit} />;
  }
  it("exposes ARIA slider semantics and responds to the keyboard", async () => {
    const commit = vi.fn();
    render(<Harness onCommit={commit} />);
    const s = screen.getByRole("slider", { name: "Exposure" });
    expect(s).toHaveAttribute("aria-valuenow", "0");
    s.focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    expect(s).toHaveAttribute("aria-valuenow", "2");
    await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
    expect(s).toHaveAttribute("aria-valuenow", "12");
    expect(commit).toHaveBeenCalled();
    await userEvent.keyboard("{End}");
    expect(s).toHaveAttribute("aria-valuenow", "100");
    expect(s).toHaveAttribute("aria-valuetext", "+100");
  });
  it("resets to the default on double-click", async () => {
    render(<Harness />);
    const s = screen.getByRole("slider");
    s.focus();
    await userEvent.keyboard("{ArrowLeft}");
    fireEvent.doubleClick(screen.getByText("Exposure"));
    expect(s).toHaveAttribute("aria-valuenow", "0");
  });
});

describe("Dialog", () => {
  it("traps focus, closes on Escape and restores focus", async () => {
    function H() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <Button onClick={() => setOpen(true)}>Open</Button>
          <Dialog open={open} onClose={() => setOpen(false)} title="Rename project" footer={<><Button>Cancel</Button><Button variant="primary">Save</Button></>}>
            <Input aria-label="Name" />
          </Dialog>
        </>
      );
    }
    render(<H />);
    const opener = screen.getByRole("button", { name: "Open" });
    await userEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Rename project" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByLabelText("Name")).toHaveFocus();
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab(); // wraps back to the first control
    expect(screen.getByLabelText("Name")).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
  });
});

describe("Field", () => {
  it("wires label, description and invalid state", () => {
    render(<Field label="Email" error="Enter a valid email">{(p) => <Input {...p} />}</Field>);
    const input = screen.getByLabelText("Email");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Enter a valid email");
  });
});

describe("Tabs", () => {
  it("moves selection with arrow keys", async () => {
    function H() {
      const [v, setV] = useState<"a" | "b">("a");
      return <Tabs label="Panels" items={[{ id: "a", label: "Layers" }, { id: "b", label: "Adjust" }]} value={v} onChange={setV} />;
    }
    render(<H />);
    screen.getByRole("tab", { name: "Layers" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Adjust" })).toHaveAttribute("aria-selected", "true");
  });
});

describe("Toasts and branding", () => {
  it("announces toasts politely and auto-dismisses", () => {
    vi.useFakeTimers();
    function H() {
      const toast = useToast();
      return <Button onClick={() => toast({ title: "Saved", tone: "success", durationMs: 1000 })}>Go</Button>;
    }
    render(<ToastProvider><H /></ToastProvider>);
    fireEvent.click(screen.getByText("Go"));
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
    act(() => vi.advanceTimersByTime(1100));
    expect(screen.queryByText("Saved")).toBeNull();
    vi.useRealTimers();
  });
  it("renders the logo with an accessible name", () => {
    render(<Logo />);
    expect(screen.getByLabelText("FORMA Professional Creative Studio")).toBeInTheDocument();
  });
});

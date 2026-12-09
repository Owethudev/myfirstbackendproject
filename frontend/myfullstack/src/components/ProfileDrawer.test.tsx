import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProfileDrawer } from "./ProfileDrawer";

const createProps = (role: "user" | "admin") => ({
  user: {
    id: `${role}-1`,
    username: role,
    email: `${role}@example.test`,
    role,
  },
  isOpen: true,
  activeFeed: "projects" as const,
  postForm: { name: "", description: "", portfolio: "" },
  eventForm: { name: "", location: "", theme: "", time: "" },
  message: "",
  onClose: vi.fn(),
  onPostFormChange: vi.fn(),
  onEventFormChange: vi.fn(),
  onPostSubmit: vi.fn(),
  onEventSubmit: vi.fn(),
  onLogout: vi.fn(),
  onLogoutEverywhere: vi.fn(),
});

describe("ProfileDrawer account deletion access", () => {
  it("does not offer admin-only deletion to an ordinary user", () => {
    render(<ProfileDrawer {...createProps("user")} />);

    expect(screen.queryByRole("button", { name: "Delete profile" })).toBeNull();
  });

  it("does not offer self-deletion to an admin", () => {
    render(<ProfileDrawer {...createProps("admin")} />);

    expect(screen.queryByRole("button", { name: "Delete profile" })).toBeNull();
  });
});

describe("ProfileDrawer content", () => {
  it("shows an accessible project composer in the app's dark profile drawer", () => {
    render(<ProfileDrawer {...createProps("user")} />);

    expect(screen.getByRole("dialog", { name: "user" })).toHaveClass(
      "profile-drawer",
    );
    expect(
      screen.getByRole("heading", { name: "Share your project" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Project title")).toBeInTheDocument();
    expect(screen.getByLabelText("Description")).toBeInTheDocument();
    expect(screen.getByLabelText("Portfolio link")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /publish project/i }),
    ).toBeInTheDocument();
  });

  it("shows the event composer when the events feed is active", () => {
    render(<ProfileDrawer {...createProps("user")} activeFeed="events" />);

    expect(
      screen.getByRole("heading", { name: "Create an event" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Event name")).toBeInTheDocument();
    expect(screen.getByLabelText("Location")).toBeInTheDocument();
    expect(screen.getByLabelText("Theme")).toBeInTheDocument();
    expect(screen.getByLabelText("Event time")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Share your project" }),
    ).toBeNull();
  });

  it("hides and disables the drawer when it is closed", () => {
    render(<ProfileDrawer {...createProps("user")} isOpen={false} />);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Close profile drawer" }),
    ).toBeNull();
  });
});

function setupEventComposer(time = "", isOpen = true) {
  const props = createProps("user");
  const onSubmit = vi.fn();
  function Composer({ open }: { open: boolean }) {
    const [eventForm, setEventForm] = useState({ name: "Demo", location: "Online", theme: "React", time });
    return <ProfileDrawer {...props} activeFeed="events" isOpen={open} eventForm={eventForm}
      onEventFormChange={setEventForm} onEventSubmit={(event) => {
        event.preventDefault();
        onSubmit(eventForm);
      }} />;
  }
  return { onSubmit, Composer, ...render(<Composer open={isOpen} />) };
}

describe("Event date selection", () => {
  it("opens on the selected date, moves by keyboard and applies the date while preserving time", () => {
    const { onSubmit, container } = setupEventComposer("2026-12-31T13:45");
    const trigger = screen.getByRole("button", { name: /change event date/i });
    fireEvent.click(trigger);
    const calendar = screen.getByRole("group", { name: "Event calendar" });
    const selected = within(calendar).getByRole("button", { pressed: true });
    expect(selected).toHaveTextContent("31");
    expect(selected).toHaveFocus();

    fireEvent.keyDown(selected, { key: "ArrowRight" });
    const focused = document.activeElement as HTMLButtonElement;
    expect(focused).toHaveTextContent("1");
    expect(focused).toHaveAccessibleName(/2027/);
    fireEvent.click(focused);
    expect(calendar).toBeVisible();
    expect(within(calendar).getByRole("button", { pressed: true })).toHaveFocus();
    expect(trigger).toHaveAccessibleName(/2027/);
    expect(screen.getByLabelText("Event time")).toHaveValue("13:45");
    expect(container.querySelector(".event-date-picked-day")).toHaveTextContent("1");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(calendar).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Publish event" }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ time: "2027-01-01T13:45" }));
  });

  it("browses a different year and month and closes with Escape without changing the draft", () => {
    setupEventComposer("2026-11-06T08:15");
    const trigger = screen.getByRole("button", { name: /change event date/i });
    const originalName = trigger.getAttribute("aria-label");
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: /choose month/i }));
    fireEvent.click(screen.getByRole("button", { name: "Next year" }));
    fireEvent.click(screen.getByRole("button", { name: "May 2027" }));
    const calendar = screen.getByRole("group", { name: "Event calendar" });
    expect(within(calendar).getByRole("group", { name: "May 2027" })).toBeVisible();
    expect(calendar.querySelector(".event-date-grid > span")).toHaveAttribute("title", "Monday");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(calendar).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAccessibleName(originalName!);
  });

  it("shows miniature months and dismisses on an outside click without changing the date", () => {
    setupEventComposer("2026-11-06T08:15");
    const trigger = screen.getByRole("button", { name: /change event date/i });
    fireEvent.click(trigger);
    const calendar = screen.getByRole("group", { name: "Event calendar" });
    fireEvent.click(within(calendar).getByRole("button", { name: /choose month/i }));
    const year = within(calendar).getByRole("group", { name: "2026" });
    expect(within(year).getAllByRole("button")).toHaveLength(12);
    expect(year.querySelectorAll(".event-date-month-preview")).toHaveLength(12);
    expect(calendar.querySelector(".event-date-drops")).toHaveAttribute("aria-hidden", "true");
    fireEvent.click(screen.getByLabelText("Event time"));
    expect(calendar).not.toBeInTheDocument();
    expect(trigger).toHaveAccessibleName(/2026/);
  });

  it("requires both date and time and accepts a manually entered date without setting a time", () => {
    const { onSubmit } = setupEventComposer();
    const time = screen.getByLabelText("Event time");
    const publish = screen.getByRole("button", { name: "Publish event" });
    fireEvent.change(time, { target: { value: "09:30" } });
    fireEvent.click(publish);
    expect(screen.getByRole("alert")).toHaveTextContent("Choose an event date");
    expect(screen.getByRole("button", { name: "Pick a date" })).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(time, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Enter date manually" }));
    const manual = screen.getByLabelText("Enter event date");
    expect(manual).toHaveFocus();
    fireEvent.change(manual, { target: { value: "2028-02-29" } });
    expect(time).toHaveValue("");
    fireEvent.click(publish);
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.change(time, { target: { value: "16:20" } });
    fireEvent.click(publish);
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ time: "2028-02-29T16:20" }));
  });

  it("closes the calendar with the drawer while preserving the selected date", () => {
    const { Composer, rerender } = setupEventComposer("2026-12-31T13:45");
    fireEvent.click(screen.getByRole("button", { name: /change event date/i }));
    expect(screen.getByRole("group", { name: "Event calendar" })).toBeVisible();
    rerender(<Composer open={false} />);
    rerender(<Composer open />);
    expect(screen.queryByRole("group", { name: "Event calendar" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /change event date/i })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByLabelText("Event time")).toHaveValue("13:45");
  });
});

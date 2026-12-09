import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { dateKey, parseEventDate } from "./eventDate.ts";
import "./EventDatePicker.css";

const shortDate = new Intl.DateTimeFormat(undefined, {
  weekday: "short", day: "numeric", month: "short", timeZone: "UTC",
});
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeZone: "UTC" });
const monthLabel = new Intl.DateTimeFormat(undefined, {
  month: "long", year: "numeric", timeZone: "UTC",
});
const monthShort = new Intl.DateTimeFormat(undefined, { month: "short", timeZone: "UTC" });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: "narrow", timeZone: "UTC" });
const weekdayFull = new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: "UTC" });

function calendarDate(year: number, month: number, day: number) {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

function today() {
  const date = new Date();
  return calendarDate(date.getFullYear(), date.getMonth(), date.getDate());
}

const weekdayIndex = (date: Date) => (date.getUTCDay() + 6) % 7;
const week = Array.from({ length: 7 }, (_, index) => calendarDate(2026, 0, 5 + index));
const drops = [
  [50, 12, 0], [30, 26, 25], [72, 24, 35], [16, 44, 45],
  [48, 46, 55], [84, 47, 65], [28, 62, 55], [61, 66, 70],
  [75, 81, 80], [15, 88, 85], [44, 90, 95],
];

function MonthPreview({ year, month }: { year: number; month: number }) {
  const offset = weekdayIndex(calendarDate(year, month, 1));
  const days = calendarDate(year, month + 1, 0).getUTCDate();
  const dots = Array.from({ length: days }, (_, day) => {
    const slot = offset + day;
    return `M${2 + (slot % 7) * 4} ${2 + Math.floor(slot / 7) * 4}h.04`;
  }).join("");
  return <svg className="event-date-month-preview" viewBox="0 0 28 24" aria-hidden="true">
    <path d={dots} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>;
}

function CalendarDrops({ closing = false }: { closing?: boolean }) {
  return <span className={`event-date-drops${closing ? " event-date-drops--close" : ""}`} aria-hidden="true">
    {drops.map(([x, y, delay]) => <i key={delay + x} style={{
      "--drop-x": `${x}%`, "--drop-y": `${y}%`, "--drop-delay": `${delay}ms`,
      "--drop-drift": `${(50 - x) * 2}px`,
    } as CSSProperties} />)}
  </span>;
}

type Props = {
  value: string;
  onChange: (date: string) => void;
  error: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
};

export function EventDatePicker({ value, onChange, error, triggerRef }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState(false);
  const [view, setView] = useState<"days" | "months">("days");
  const [slide, setSlide] = useState<"back" | "forward">();
  const [cursor, setCursor] = useState(() => parseEventDate(value) ?? today());
  const [pulse, setPulse] = useState(0);
  const [closingHeight, setClosingHeight] = useState(0);
  const wrapper = useRef<HTMLDivElement>(null);
  const calendar = useRef<HTMLDivElement>(null);
  const activeDay = useRef<HTMLButtonElement>(null);
  const activeMonth = useRef<HTMLButtonElement>(null);
  const manualInput = useRef<HTMLInputElement>(null);
  const focusCalendar = useRef(false);
  const selected = parseEventDate(value);
  const year = cursor.getUTCFullYear();
  const month = cursor.getUTCMonth();
  const first = calendarDate(year, month, 1);
  const dayCount = calendarDate(year, month + 1, 0).getUTCDate();
  const current = dateKey(today());
  const atStart = year === 1 && (view === "months" || month === 0);
  const atEnd = year === 9999 && (view === "months" || month === 11);

  useLayoutEffect(() => {
    if (!open || !focusCalendar.current) return;
    (view === "days" ? activeDay.current : activeMonth.current)?.focus();
    focusCalendar.current = false;
  }, [cursor, open, view]);

  useLayoutEffect(() => {
    if (manual) manualInput.current?.focus();
  }, [manual]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (event: MouseEvent) => {
      if (!wrapper.current || event.composedPath().includes(wrapper.current)) return;
      setClosingHeight(calendar.current?.offsetHeight ?? 0);
      setOpen(false);
    };
    document.addEventListener("click", onOutside);
    return () => document.removeEventListener("click", onOutside);
  }, [open]);

  const close = () => {
    setClosingHeight(calendar.current?.offsetHeight ?? 0);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const moveTo = (date: Date, focus = false) => {
    if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return;
    if (date.getUTCMonth() !== month || date.getUTCFullYear() !== year) {
      setSlide(date < cursor ? "back" : "forward");
    }
    focusCalendar.current = focus;
    setCursor(date);
  };

  const moveMonth = (delta: number, focus = false) => {
    const target = calendarDate(year, month + delta, 1);
    const last = calendarDate(year, month + delta + 1, 0).getUTCDate();
    moveTo(calendarDate(target.getUTCFullYear(), target.getUTCMonth(), Math.min(cursor.getUTCDate(), last)), focus);
  };

  const choose = (date: Date) => {
    onChange(dateKey(date));
    setPulse((count) => count + 1);
    moveTo(date, true);
  };

  const onDayKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
      Home: -weekdayIndex(cursor), End: 6 - weekdayIndex(cursor) }[event.key];
    if (delta !== undefined) {
      event.preventDefault();
      moveTo(calendarDate(year, month, cursor.getUTCDate() + delta), true);
    } else if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      moveMonth((event.key === "PageUp" ? -1 : 1) * (event.shiftKey ? 12 : 1), true);
    }
  };

  const onMonthKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 }[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    moveTo(calendarDate(year, month + delta, 1), true);
  };

  const header = view === "days" ? monthLabel.format(cursor) : String(year);
  const panelId = `${id}-calendar`;

  return (
    <div ref={wrapper} className="event-date-picker" onKeyDown={(event) => {
      if (event.key === "Escape" && (open || manual)) {
        event.preventDefault();
        event.stopPropagation();
        setManual(false);
        close();
      }
    }}>
      <span className="profile-form-field">Event date</span>
      <div className="event-date-actions">
        <div className="event-date-pill">
          <button ref={triggerRef} type="button" className="event-date-trigger"
            data-closing={!open && closingHeight > 0 ? "" : undefined}
            aria-expanded={open} aria-controls={open ? panelId : undefined}
            aria-invalid={error || undefined} aria-describedby={error ? `${id}-error` : undefined}
            aria-label={selected ? `Change event date, ${fullDate.format(selected)}` : "Pick a date"}
            onClick={() => {
              if (open) { close(); return; }
              setManual(false);
              setClosingHeight(0);
              setView("days");
              setSlide(undefined);
              focusCalendar.current = true;
              setCursor(selected ?? today());
              setOpen(true);
            }}>
            <CalendarDays size={15} aria-hidden="true" />
            <span key={pulse} className={pulse > 0 && selected ? "event-date-label--picked" : undefined}>
              {selected ? shortDate.format(selected) : "Pick a date"}
            </span>
          </button>
        </div>
        <button type="button" className="event-date-manual" aria-expanded={manual}
          aria-controls={manual ? `${id}-manual` : undefined}
          onClick={() => { setClosingHeight(0); setOpen(false); setManual((visible) => !visible); }}>
          {manual ? "Hide manual date" : "Enter date manually"}
        </button>
      </div>
      {error ? <p className="event-date-error" role="alert" id={`${id}-error`}>Choose an event date.</p> : null}
      {manual ? (
        <label className="profile-form-field" id={`${id}-manual`}>
          Enter event date
          <input ref={manualInput} type="date" min="0001-01-01" max="9999-12-31" value={value}
            onChange={(event) => onChange(event.currentTarget.value)} />
        </label>
      ) : null}
      {!open && closingHeight > 0 ? (
        <div className="event-date-exit" aria-hidden="true"
          style={{ "--calendar-height": `${closingHeight}px` } as CSSProperties}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) setClosingHeight(0);
          }}>
          <CalendarDrops closing />
        </div>
      ) : null}
      {open ? (
        <div ref={calendar} className="event-date-calendar" id={panelId} role="group" aria-label="Event calendar">
          <CalendarDrops />
          <div className="event-date-calendar-header">
            <button type="button" aria-label={`Previous ${view === "days" ? "month" : "year"}`}
              disabled={atStart} onClick={() => {
                if (view === "days") moveMonth(-1);
                else moveTo(calendarDate(year - 1, month, 1));
              }}><ChevronLeft size={16} aria-hidden="true" /></button>
            <button type="button" aria-label={view === "days" ? `Choose month, ${header}` : `Back to days, ${header}`}
              onClick={() => {
                setSlide(undefined);
                setView((currentView) => currentView === "days" ? "months" : "days");
              }}>
              {header}
            </button>
            <button type="button" aria-label={`Next ${view === "days" ? "month" : "year"}`}
              disabled={atEnd} onClick={() => {
                if (view === "days") moveMonth(1);
                else moveTo(calendarDate(year + 1, month, 1));
              }}><ChevronRight size={16} aria-hidden="true" /></button>
            <span className="sr-only" aria-live="polite">{header}</span>
          </div>
          {view === "days" ? (
            <div className="event-date-grid" data-slide={slide} key={`${year}-${month}`} role="group" aria-label={header}>
              {week.map((day) => <span key={dateKey(day)} title={weekdayFull.format(day)} aria-hidden="true">{weekday.format(day)}</span>)}
              {Array.from({ length: weekdayIndex(first) }, (_, index) => <span key={`blank-${index}`} aria-hidden="true" />)}
              {Array.from({ length: dayCount }, (_, index) => {
                const day = index + 1;
                const date = calendarDate(year, month, day);
                const key = dateKey(date);
                const active = day === cursor.getUTCDate();
                return <button type="button" key={key} ref={active ? activeDay : undefined}
                  tabIndex={active ? 0 : -1} aria-pressed={key === value}
                  aria-current={key === current ? "date" : undefined} aria-label={fullDate.format(date)}
                  style={{ "--day-delay": `${Math.floor((index + weekdayIndex(first)) / 7) * 13 + (index % 7) * 3}ms` } as CSSProperties}
                  onKeyDown={onDayKey} onClick={() => choose(date)}>
                  <span key={key === value ? pulse : 0} className={key === value && pulse > 0 ? "event-date-picked-day" : undefined}>{day}</span>
                </button>;
              })}
            </div>
          ) : (
            <div className="event-date-grid event-date-grid--months" key={year} role="group" aria-label={header}>
              {Array.from({ length: 12 }, (_, index) => {
                const date = calendarDate(year, index, 1);
                const active = index === month;
                return <button type="button" key={index} ref={active ? activeMonth : undefined}
                  tabIndex={active ? 0 : -1} aria-pressed={active} aria-label={monthLabel.format(date)}
                  onKeyDown={onMonthKey} onClick={() => {
                    focusCalendar.current = true;
                    setCursor(date);
                    setSlide(undefined);
                    setView("days");
                  }}><span>{monthShort.format(date)}</span><MonthPreview year={year} month={index} /></button>;
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, Check, ChevronDown, Copy, LoaderCircle, Moon, Plus, Star, Sun, X } from "lucide-react";
import { money, type DishMatch, type OrderView, type ToolTrace } from "@/lib/types";
import { readableTool, shortDate } from "@/lib/client-api";

export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <rect width="32" height="32" rx="9" className="fill-rose" />
      <path d="M16 26V13" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M15.6 20.5C9.6 20.5 6.6 17 6.6 11.4c6 0 9 3.5 9 9.1Z" fill="#cfe8ab" />
      <path d="M16.4 14.6c0-5.6 3-9.1 9-9.1 0 5.6-3 9.1-9 9.1Z" fill="#fff" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      <span className="text-[1.375rem] leading-none font-extrabold tracking-tight [font-stretch:115%]">twiggy</span>
    </span>
  );
}

export function ThemeToggle() {
  function toggle() {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("twiggy-theme", next);
    } catch {
      /* Private browsing: the theme still changes for this visit. */
    }
  }
  return (
    <button type="button" className="icon-btn" onClick={toggle} aria-label="Switch between light and dark mode" title="Light or dark mode">
      <Moon size={20} className="theme-moon" />
      <Sun size={20} className="theme-sun" />
    </button>
  );
}

export function VegMark({ type = "veg", size = 16 }: { type?: string; size?: number }) {
  const label = type === "veg" ? "Vegetarian" : type === "egg" ? "Contains egg" : "Non-vegetarian";
  const color = type === "veg" ? "#1c7c34" : type === "egg" ? "#b87400" : "#94391a";
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" role="img" aria-label={label} className="shrink-0">
      <title>{label}</title>
      <rect x="0.9" y="0.9" width="14.2" height="14.2" rx="2" fill="#fff" stroke={color} strokeWidth="1.6" />
      {type === "nonveg" ? <path d="M8 4.2 12 11.4H4Z" fill={color} /> : <circle cx="8" cy="8" r="3.4" fill={color} />}
    </svg>
  );
}

export function Modal({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const focusable = () => Array.from(ref.current?.querySelectorAll<HTMLElement>("button:not([disabled]),input:not([disabled]),select,textarea,a[href],summary") ?? []);
    (ref.current?.querySelector<HTMLElement>("input,select,textarea") ?? focusable().at(-1))?.focus();
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", handler);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handler);
      document.body.style.overflow = "";
      previous?.focus();
    };
  }, []);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-scrim p-4" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`rise w-full rounded-2xl border border-line bg-surface p-6 shadow-lift sm:p-8 ${wide ? "max-w-2xl" : "max-w-lg"}`}>
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2 className="pt-1 text-2xl sm:text-[1.65rem]">{title}</h2>
          <button type="button" className="icon-btn -mt-1 -mr-2" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const spiceLabel = (level: number) => (level >= 4 ? "Very spicy" : level >= 3 ? "Spicy" : level <= 1 ? "Mild" : null);

export function FoodCard({ dish, onAdd, onSelect, added = false, disabled = false }: { dish: DishMatch; onAdd: (dish: DishMatch) => void; onSelect?: (dish: DishMatch) => void; added?: boolean; disabled?: boolean }) {
  const spice = spiceLabel(dish.spiceLevel);
  return (
    <article className="food-card group min-w-0">
      <div className="relative">
        <button type="button" onClick={() => onSelect?.(dish)} disabled={disabled} aria-label={`Ask Genie about ${dish.name}`} className="block w-full overflow-hidden rounded-xl bg-sunken">
          <img src={dish.image} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        </button>
        <button
          type="button"
          onClick={() => onAdd(dish)}
          disabled={disabled || added}
          aria-label={added ? `${dish.name} is in your cart` : `Add ${dish.name} to cart`}
          className={`absolute right-2.5 bottom-2.5 inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3.5 font-bold shadow-lift transition-colors ${added ? "border-transparent bg-pista-soft text-pista" : "border-line bg-surface text-rose-text hover:bg-rose-soft"}`}
        >
          {added ? <Check size={17} strokeWidth={2.6} /> : <Plus size={17} strokeWidth={2.6} />}
          {added ? "In cart" : "Add"}
        </button>
      </div>
      <div className="mt-2.5 flex items-start gap-2">
        <span className="mt-1">
          <VegMark type={dish.vegType} />
        </span>
        <h3 className="min-w-0 flex-1 text-[1.0625rem] leading-snug font-semibold [font-stretch:100%]">{dish.name}</h3>
        <span className="figures text-[1.0625rem] leading-snug font-bold">{money(dish.price)}</span>
      </div>
      <p className="mt-0.5 truncate text-[0.9375rem] text-soft">{dish.restaurantName}</p>
      <p className="figures mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[0.9375rem] text-soft">
        <span className="inline-flex items-center gap-1 font-semibold text-kesar">
          <Star size={14} fill="currentColor" strokeWidth={0} />
          {dish.rating.toFixed(1)}
        </span>
        <span>{dish.etaMinutes} min</span>
        {spice && <span>{spice}</span>}
      </p>
    </article>
  );
}

export function FoodCardSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="skeleton aspect-[4/3]" />
      <div className="skeleton mt-3 h-4 w-3/4" />
      <div className="skeleton mt-2 h-3.5 w-1/2" />
    </div>
  );
}

export function ToolTraceList({ trace, live = false }: { trace: ToolTrace[]; live?: boolean }) {
  if (!trace.length) return null;
  const running = trace.filter(step => step.status === "running").at(-1);
  const failed = trace.some(step => step.status === "error");
  return (
    <details className="tool-trace group/trace mt-3 text-[0.9375rem]">
      <summary className="-ml-2 inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-soft hover:bg-sunken">
        {live && running ? <LoaderCircle size={16} className="animate-spin text-rose-text" /> : failed ? <AlertCircle size={16} className="text-kesar" /> : <Check size={16} className="text-pista" strokeWidth={2.6} />}
        {live && running ? `${readableTool(running.name)}…` : `${trace.length} step${trace.length === 1 ? "" : "s"} taken`}
        <ChevronDown size={15} className="transition-transform group-open/trace:rotate-180" />
      </summary>
      <ol className="trace-list mt-2 space-y-1 border-l-2 border-line pl-4">
        {trace.map(step => (
          <li key={step.id}>
            <details className="group/step">
              <summary className="flex min-h-8 cursor-pointer items-center gap-2 text-soft hover:text-ink">
                {step.status === "running" ? <LoaderCircle size={14} className="animate-spin" /> : step.status === "error" ? <AlertCircle size={14} className="text-danger" /> : <Check size={14} className="text-pista" />}
                <span>{readableTool(step.name)}</span>
                {step.durationMs !== undefined && <span className="figures text-faint">{step.durationMs} ms</span>}
                <ChevronDown size={13} className="text-faint transition-transform group-open/step:rotate-180" />
              </summary>
              <pre className="thin-bar my-1.5 max-h-56 overflow-auto rounded-lg bg-sunken p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{JSON.stringify({ input: step.input, result: step.output }, null, 2)}</pre>
            </details>
          </li>
        ))}
      </ol>
    </details>
  );
}

const stages = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
const stageLabels = { PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Preparing", OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered" } as const;
const headlines: Record<OrderView["status"], string> = {
  PLACED: "Order placed",
  ACCEPTED: "The kitchen has your order",
  PREPARING: "Your food is being made",
  OUT_FOR_DELIVERY: "Your food is on the way",
  DELIVERED: "Delivered",
  CANCELLED: "Order cancelled",
};
const istTime = (value: string) => new Date(value).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function OrderStepper({ status, events }: { status: OrderView["status"]; events: OrderView["events"] }) {
  const current = stages.indexOf(status as (typeof stages)[number]);
  return (
    <ol className="order-stepper mt-4 grid grid-cols-5 gap-1.5" aria-label="Order progress">
      {stages.map((stage, index) => {
        const at = events.find(event => event.status === stage)?.at;
        const done = index <= current;
        return (
          <li key={stage} aria-current={index === current ? "step" : undefined}>
            <span className={`block h-1.5 rounded-full ${done ? "bg-pista" : "bg-line-strong"} ${index === current && stage !== "DELIVERED" ? "animate-pulse" : ""}`} />
            <span className={`mt-2 block text-[0.8125rem] leading-tight sm:text-sm ${index === current ? "font-bold" : done ? "text-ink" : "text-faint"}`}>{stageLabels[stage]}</span>
            {at && <span className="figures hidden text-[0.8125rem] text-faint sm:block">{istTime(at)}</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function OrderCard({ order, onCancel, detailed = false }: { order: OrderView; onCancel?: (order: OrderView) => void; detailed?: boolean }) {
  const cancelled = order.status === "CANCELLED", finished = cancelled || order.status === "DELIVERED";
  return (
    <article className="order-card rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-xl">{headlines[order.status]}</h3>
        {!finished && <span className="figures font-semibold text-pista">About {order.etaMinutes} min</span>}
        {finished && <span className="text-soft">{shortDate(order.createdAt)}</span>}
      </div>
      {!cancelled && <OrderStepper status={order.status} events={order.events} />}
      <div className="bill-rule mt-4 pt-4">
        <p className="font-semibold">{order.restaurantName}</p>
        <ul className="mt-1.5 space-y-1">
          {order.items.map(item => (
            <li key={item.id} className="figures flex justify-between gap-4 text-soft">
              <span>
                {item.quantity} × {item.name}
              </span>
              <span>{money(item.price * item.quantity)}</span>
            </li>
          ))}
        </ul>
        <p className="figures mt-2 flex justify-between font-bold">
          <span>Total with fees</span>
          <span>{money(order.total)}</span>
        </p>
      </div>
      {detailed && (
        <p className="mt-3 text-[0.9375rem] text-soft">
          To {order.deliveryAddress}. Order {order.id.slice(0, 8).toUpperCase()}, placed {shortDate(order.createdAt)}.
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[0.9375rem] text-faint">Demo delivery. No payment was taken.</p>
        {order.cancellable && onCancel && (
          <button type="button" className="min-h-10 rounded-lg px-2 font-semibold text-danger underline-offset-4 hover:underline" onClick={() => onCancel(order)}>
            Cancel order
          </button>
        )}
      </div>
    </article>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }
  return (
    <button type="button" onClick={copy} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 font-semibold text-rose-text hover:bg-rose-soft">
      {copied ? <Check size={15} /> : <Copy size={15} />}
      {copied ? "Copied" : label}
    </button>
  );
}

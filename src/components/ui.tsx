"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { AlertCircle, ArrowRight, Check, CheckCircle2, ChevronDown, Clock3, Leaf, LoaderCircle, Plus, Star, X } from "lucide-react";
import { money, type DishMatch, type OrderView, type ToolTrace } from "@/lib/types";
import { readableTool, shortDate } from "@/lib/client-api";

export function GenieMark({ size = 32, className = "" }: { size?: number; className?: string }) {
  return <svg width={size} height={size} viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true"><path d="M20 2.5c1.9 10.1 6.1 14.1 17.5 17.5C26.1 23.4 21.9 27.4 20 37.5 17.9 27.4 13.7 23.4 2.5 20 13.7 16.6 17.9 12.6 20 2.5Z" fill="currentColor"/><circle cx="15.2" cy="18.3" r="1.4" fill="white"/><circle cx="24.8" cy="18.3" r="1.4" fill="white"/><path d="M16.6 23c1.8 2.2 5 2.2 6.8 0" stroke="white" strokeWidth="1.8" strokeLinecap="round"/></svg>;
}
export function GenieMascot() {
  return <div className="genie-mascot"><span className="mascot-orbit orbit-one"/><span className="mascot-orbit orbit-two"/><GenieMark size={57}/><span className="mascot-spark spark-one">✦</span><span className="mascot-spark spark-two">✧</span></div>;
}
export function EmptyBag() {
  return <svg className="empty-bag" width="110" height="110" viewBox="0 0 120 120" fill="none" aria-hidden="true"><circle cx="60" cy="60" r="49" fill="#F3EEFC"/><path d="M37 46h46l5 43H32l5-43Z" fill="white" stroke="#A58BDE" strokeWidth="2.4" strokeLinejoin="round"/><path d="M48 49V37c0-8 5-13 12-13s12 5 12 13v12" stroke="#7955D6" strokeWidth="2.8" strokeLinecap="round"/><path d="M60 67c-2-7-8-7-8-2 0 4 8 9 8 9s8-5 8-9c0-5-6-5-8 2Z" fill="#BBA5E8"/><path d="m23 25 2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6Z" fill="#A98CE1"/><path d="m97 61 1.5 4.5L103 67l-4.5 1.5L97 73l-1.5-4.5L91 67l4.5-1.5L97 61Z" fill="#C3ADEB"/></svg>;
}
export function VegMark({ type = "veg" }: { type?: string }) { return <span className={`veg-mark ${type !== "veg" ? "nonveg" : ""}`} title={type === "veg" ? "Vegetarian" : type === "egg" ? "Contains egg" : "Non-vegetarian"}><span/></span>; }
export function Modal({ title, children, onClose, className = "" }: { title: string; children: ReactNode; onClose: () => void; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("input,button,select,textarea"); first?.focus();
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab") { const focusable = ref.current?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select,textarea,a[href]'); if (!focusable?.length) return; const first = focusable[0], last = focusable[focusable.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } }
    };
    document.addEventListener("keydown", handler); document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", handler); document.body.style.overflow = ""; previous?.focus(); };
  }, [onClose]);
  return <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><div className={`modal ${className}`} ref={ref} role="dialog" aria-modal="true" aria-label={title}><div className="modal-heading"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={20}/></button></div>{children}</div></div>;
}
export function FoodCard({ dish, onAdd, onSelect, compact = false, added = false, disabled = false }: { dish: DishMatch; onAdd: (dish: DishMatch) => void; onSelect?: (dish: DishMatch) => void; compact?: boolean; added?: boolean; disabled?: boolean }) {
  return <article className={`food-card ${compact ? "compact" : ""}`}><button className="food-photo" onClick={() => onSelect?.(dish)} disabled={disabled} aria-label={`Ask Genie about ${dish.name}`}><img src={dish.image} alt={dish.name} loading="lazy"/><span className="food-veg-label"><VegMark type={dish.vegType}/>{dish.vegType === "veg" ? "VEG" : dish.vegType === "egg" ? "EGG" : "NON-VEG"}</span><span className="food-rating"><Star size={10} fill="currentColor"/>{dish.rating.toFixed(1)}</span></button><div className="food-card-content"><button className="food-name" onClick={() => onSelect?.(dish)} disabled={disabled}>{dish.name}</button><p className="food-restaurant">{dish.restaurantName}</p><div className="food-bottom"><strong>{money(dish.price)}</strong><span className="food-eta"><Clock3 size={11}/>{dish.etaMinutes} min</span><button className={`food-add ${added ? "added" : ""}`} onClick={() => onAdd(dish)} disabled={disabled || added} aria-label={added ? `${dish.name} is in your cart` : `Add ${dish.name} to cart`}>{added ? <Check size={16}/> : <Plus size={17}/>}</button></div></div></article>;
}
export function ToolTraceList({ trace, live = false }: { trace: ToolTrace[]; live?: boolean }) {
  if (!trace.length) return null;
  const completed = trace.filter(t => t.status !== "running").length;
  return <details className={`tool-trace ${live ? "live-trace" : ""}`}><summary><span className="trace-check">{live && completed < trace.length ? <LoaderCircle size={13} className="spin"/> : <CheckCircle2 size={13}/>}</span>{live ? trace.filter(t => t.status === "running").at(-1) ? readableTool(trace.filter(t => t.status === "running").at(-1)!.name) + "…" : "Checking your preferences…" : `${new Set(trace.map(t => t.name)).size} tools used`}<span className="trace-safe">{live ? "Working securely" : "Preferences checked"}</span><ChevronDown size={13}/></summary><div className="trace-list">{trace.map(t => <div className="trace-row" key={t.id}><span className={`trace-status ${t.status}`}>{t.status === "running" ? <LoaderCircle size={13} className="spin"/> : t.status === "error" ? <AlertCircle size={13}/> : <Check size={13}/>}</span><div><div className="trace-name">{readableTool(t.name)}<span>{t.durationMs !== undefined ? `${t.durationMs} ms` : ""}</span></div><details className="trace-arguments"><summary>View details</summary><pre>{JSON.stringify({ input: t.input, result: t.output }, null, 2)}</pre></details></div></div>)}</div></details>;
}
export const statusLabels: Record<string, string> = { PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Preparing", OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered", CANCELLED: "Cancelled" };
export function OrderStepper({ status, events }: { status: OrderView["status"]; events?: OrderView["events"] }) {
  const stages = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
  const current = stages.indexOf(status as typeof stages[number]);
  if (status === "CANCELLED") return <div className="order-cancelled"><AlertCircle size={15}/>This order was cancelled. No payment was collected.</div>;
  return <div className="order-stepper">{stages.map((stage, i) => <div key={stage} className={`order-step ${i < current ? "complete" : i === current ? "current" : ""}`}><div className="step-node">{i < current ? <Check size={11}/> : i === current ? <span/> : null}</div><span>{statusLabels[stage]}</span>{i < stages.length - 1 && <div className="step-line"/>}{events && <small>{events.find(e => e.status === stage) ? new Date(events.find(e => e.status === stage)!.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—"}</small>}</div>)}</div>;
}
export function OrderCard({ order, onCancel, detailed = false }: { order: OrderView; onCancel?: (order: OrderView) => void; detailed?: boolean }) {
  return <div className={`order-card ${detailed ? "detailed-order" : ""}`}><div className="order-card-heading"><span className="order-confirmed"><CheckCircle2 size={15}/>{order.status === "CANCELLED" ? "Order cancelled" : order.status === "DELIVERED" ? "Enjoy your meal!" : "Your order is confirmed"}</span><span className={`tracking-badge ${order.status === "DELIVERED" || order.status === "CANCELLED" ? "finished" : ""}`}><i/>{order.status === "DELIVERED" ? "Completed" : order.status === "CANCELLED" ? "Cancelled" : "Live tracking"}</span></div><h4>{order.restaurantName}</h4><p className="order-meta">{order.items.map(i => `${i.quantity} × ${i.name}`).join(" · ")}</p><OrderStepper status={order.status} events={detailed ? order.events : undefined}/><div className="order-card-footer"><span><Clock3 size={13}/>{order.status === "DELIVERED" ? "Delivered" : order.status === "CANCELLED" ? "Cancelled" : `About ${order.etaMinutes} min`}</span><strong>{money(order.total)}</strong></div>{detailed && <div className="order-address"><span>Delivering to</span><p>{order.deliveryAddress}</p><small>Placed {shortDate(order.createdAt)} · Order #{order.id.slice(0, 8).toUpperCase()}</small></div>}{order.cancellable && onCancel && <button className="cancel-order-link" onClick={() => onCancel(order)}>Cancel order</button>}{!detailed && <div className="simulation-note">Simulated delivery · No payment collected</div>}</div>;
}
export function TextLink({ children, onClick, className = "" }: { children: ReactNode; onClick: () => void; className?: string }) { return <button className={`text-link ${className}`} onClick={onClick}>{children}<ArrowRight size={13}/></button>;}
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) { return <button className="copy-button" onClick={async () => { await navigator.clipboard.writeText(text); const button = document.activeElement; if (button instanceof HTMLElement) { button.dataset.copied = "true"; setTimeout(() => delete button.dataset.copied, 1500); } }}><span>{label}</span><Check size={13}/></button>; }
export function LeafLabel({ children }: { children: ReactNode }) { return <span className="leaf-label"><Leaf size={12}/>{children}</span>; }

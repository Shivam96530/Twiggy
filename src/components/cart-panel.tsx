"use client";
import { useEffect, useState } from "react";
import { ArrowRight, LoaderCircle, Minus, Plus, Trash2, X } from "lucide-react";
import { VegMark } from "@/components/ui";
import { money, type CartItemView, type CartView, type ConfirmationPreview, type UserView } from "@/lib/types";

export interface CartPanelProps {
  cart: CartView;
  preview: ConfirmationPreview | null;
  user: UserView;
  busy: boolean;
  onQuantity: (item: CartItemView, quantity: number) => void;
  onClear: () => void;
  onConfirm: () => void;
  onPreferences: () => void;
  onBrowse: () => void;
  onClose?: () => void;
}

function useSecondsLeft(expiresAt: string | undefined): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!expiresAt) return;
    const update = () => setSeconds(Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  return expiresAt ? seconds : 0;
}

export function CartPanel({ cart, preview, user, busy, onQuantity, onClear, onConfirm, onPreferences, onBrowse, onClose }: CartPanelProps) {
  const seconds = useSecondsLeft(preview?.expiresAt);
  const empty = cart.items.length === 0;
  return (
    <section className="cart-card flex h-full min-h-0 flex-col" aria-label="Your order">
      <div className="flex min-h-18 items-center justify-between px-5 pt-4 pb-3">
        <h2 className="text-xl">Your order</h2>
        <div className="flex">
          {!empty && (
            <button type="button" className="icon-btn" onClick={onClear} disabled={busy} aria-label="Clear your cart" title="Clear cart">
              <Trash2 size={19} />
            </button>
          )}
          {onClose && (
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close your order">
              <X size={20} />
            </button>
          )}
        </div>
      </div>

      {empty ? (
        <div className="px-5 pb-6">
          <div className="rounded-2xl border border-dashed border-line-strong p-6">
            <p className="text-lg font-semibold">Nothing here yet</p>
            <p className="mt-1 text-soft">Ask Genie for something, or pick a dish yourself. Your bill builds up here as you go.</p>
            <button type="button" className="btn btn-quiet mt-4" onClick={onBrowse}>
              Browse dishes
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="thin-bar min-h-0 flex-1 overflow-y-auto px-5 pb-5">
            {cart.starterCart && <p className="mb-3 rounded-xl bg-kesar-soft px-3.5 py-2.5 text-[0.9375rem] text-kesar">This is an example to get you started. Change it or clear it.</p>}
            <div className="bill-shadow">
              <div className="bill px-4 pt-4">
                <p className="text-lg leading-snug font-bold">{cart.restaurantName}</p>
                {cart.etaMinutes && <p className="figures text-soft">Arrives in about {cart.etaMinutes} min</p>}

                <ul className="mt-3">
                  {cart.items.map(item => (
                    <li key={item.id} className="cart-item flex gap-3 border-t border-line py-3.5">
                      <img src={item.image} alt="" className="size-14 shrink-0 rounded-lg object-cover" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start gap-1.5">
                          <span className="mt-[0.3rem]">
                            <VegMark type={item.vegType} size={14} />
                          </span>
                          <p className="flex-1 leading-snug font-semibold">{item.name}</p>
                          <span className="figures leading-snug font-semibold">{money(item.price * item.quantity)}</span>
                        </div>
                        {item.allergens.length > 0 && <p className="mt-0.5 text-sm text-soft">Contains {item.allergens.map(allergen => allergen.replace(/_/g, " ")).join(", ")}</p>}
                        <div className="mt-2 inline-flex items-center rounded-lg border border-line-strong">
                          <button type="button" className="grid size-9 place-items-center rounded-l-lg text-rose-text hover:bg-rose-soft" onClick={() => onQuantity(item, item.quantity - 1)} disabled={busy} aria-label={item.quantity === 1 ? `Remove ${item.name}` : `One fewer ${item.name}`}>
                            <Minus size={16} strokeWidth={2.6} />
                          </button>
                          <span className="figures min-w-7 text-center font-bold" aria-label={`Quantity ${item.quantity}`}>
                            {item.quantity}
                          </span>
                          <button type="button" className="grid size-9 place-items-center rounded-r-lg text-rose-text hover:bg-rose-soft" onClick={() => onQuantity(item, item.quantity + 1)} disabled={busy || item.quantity >= 50} aria-label={`One more ${item.name}`}>
                            <Plus size={16} strokeWidth={2.6} />
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>

                <dl className="figures bill-rule space-y-1 pt-3 text-[0.9375rem] text-soft">
                  {[
                    ["Food", cart.subtotal],
                    ["Delivery", cart.deliveryFee],
                    ["Platform fee", cart.platformFee],
                    ["Taxes", cart.taxes],
                  ].map(([label, value]) => (
                    <div key={label} className="flex justify-between">
                      <dt>{label}</dt>
                      <dd>{money(Number(value))}</dd>
                    </div>
                  ))}
                </dl>
                <p className="figures bill-rule mt-3 flex items-baseline justify-between pt-3 pb-1.5 font-bold">
                  <span className="text-lg">To pay</span>
                  <span className="text-2xl [font-stretch:108%]">{money(cart.total)}</span>
                </p>
              </div>
            </div>

            <p className="mt-4 text-[0.9375rem] text-soft">
              Delivering to {user.profile.address}.{" "}
              <button type="button" className="font-semibold text-rose-text underline-offset-4 hover:underline" onClick={onPreferences}>
                Change
              </button>
            </p>
            <p className="mt-2 text-[0.9375rem] text-soft">Allergens are as declared by the restaurant. If yours is severe, call them before ordering.</p>
          </div>

          <div className="border-t border-line bg-surface px-5 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {cart.blocked && <p className="mb-3 rounded-xl bg-danger-soft px-3.5 py-2.5 text-[0.9375rem] text-danger">{cart.warnings[0] ?? "Something in this cart no longer fits your food rules."}</p>}
            {preview && !cart.blocked && (
              <p className="confirmation-box figures mb-2.5 text-[0.9375rem] text-soft">
                {seconds <= 0 ? (
                  "This bill has expired. Refresh it to continue."
                ) : (
                  <>
                    {preview.requiresSecondConfirmation && <span className="font-semibold text-kesar">Above ₹2,000, so Genie asks twice. </span>}
                    Bill checked. Valid for {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}.
                  </>
                )}
              </p>
            )}
            <button type="button" className="btn btn-primary min-h-13 w-full text-lg" onClick={onConfirm} disabled={busy}>
              {busy ? (
                <LoaderCircle size={19} className="animate-spin" aria-label="Working" />
              ) : cart.blocked ? (
                "Check your food rules"
              ) : preview && seconds > 0 ? (
                <span className="figures">Confirm order, {money(cart.total)}</span>
              ) : (
                <>
                  {preview ? "Refresh bill" : "Review order"}
                  <ArrowRight size={19} />
                </>
              )}
            </button>
            <p className="mt-2 text-center text-[0.9375rem] text-faint">{preview ? "Demo order. No payment is taken." : "Nothing is ordered until you confirm."}</p>
          </div>
        </>
      )}
    </section>
  );
}

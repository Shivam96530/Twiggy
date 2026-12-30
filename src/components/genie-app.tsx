"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Check, ChevronDown, CircleUserRound, MapPin, MessageCircle, Plug, ReceiptText, Search, ShoppingBag, SlidersHorizontal, X } from "lucide-react";
import { api, ApiError } from "@/lib/client-api";
import { CITY_DEFAULTS } from "@/lib/cities";
import { cities, money, type CartItemView, type CartView, type ChatMessage, type ConfirmationPreview, type DishMatch, type OrderView, type ToolTrace, type UserView, type Workspace } from "@/lib/types";
import type { AgentStreamEvent } from "@/lib/agent/protocol";
import { CartPanel } from "@/components/cart-panel";
import { ChatPanel } from "@/components/chat-panel";
import { AuthModal, ConnectPanel, DiscoverPanel, OrdersPanel, PreferencesPanel } from "@/components/panels";
import { Logo, Modal, ThemeToggle } from "@/components/ui";

type View = "genie" | "discover" | "orders" | "preferences";
const tabs = [
  { id: "genie", label: "Ask Genie", short: "Ask", icon: MessageCircle },
  { id: "discover", label: "Browse", short: "Browse", icon: Search },
  { id: "orders", label: "Orders", short: "Orders", icon: ReceiptText },
] as const;
const isLive = (order: OrderView) => !["DELIVERED", "CANCELLED"].includes(order.status);

export default function GenieApp({ initialWorkspace }: { initialWorkspace: Workspace }) {
  const [workspace, setWorkspace] = useState(initialWorkspace), [view, setView] = useState<View>("genie"), [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false), [input, setInput] = useState(""), [streaming, setStreaming] = useState(""), [liveTrace, setLiveTrace] = useState<ToolTrace[]>([]), [agentStatus, setAgentStatus] = useState("");
  const [preview, setPreview] = useState<ConfirmationPreview | null>(null), [showAuth, setShowAuth] = useState(initialWorkspace.user.id === "preview"), [showConnect, setShowConnect] = useState(false);
  const [menuOpen, setMenuOpen] = useState<"location" | "account" | null>(null), [cartOpen, setCartOpen] = useState(false), [clearOpen, setClearOpen] = useState(false), [replaceDish, setReplaceDish] = useState<DishMatch | null>(null), [cancelTarget, setCancelTarget] = useState<OrderView | null>(null);
  const [toast, setToast] = useState<{ message: string; error: boolean } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null), initialized = useRef(false), busyRef = useRef(false), toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null), headerRef = useRef<HTMLElement>(null);
  const user = workspace.user, cart = workspace.cart;
  const activeOrder = workspace.orders.find(isLive);

  const notify = useCallback((message: string, error = false) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ message, error });
    toastTimer.current = setTimeout(() => setToast(null), error ? 5500 : 3500);
  }, []);
  const updateMessages = (update: (messages: ChatMessage[]) => ChatMessage[]) => setWorkspace(prev => ({ ...prev, messages: update(prev.messages) }));
  const applyOrder = (order: OrderView) => setWorkspace(prev => ({ ...prev, orders: [order, ...prev.orders.filter(o => o.id !== order.id)], messages: prev.messages.map(m => (m.order?.id === order.id ? { ...m, order } : m)) }));

  const loadWorkspace = useCallback(async (createGuest = false) => {
    let result: Workspace;
    try {
      if (createGuest && initialWorkspace.user.id === "preview") await api("auth/guest", { method: "POST", body: "{}" });
      result = await api<Workspace>("workspace");
    } catch (e) {
      if (!createGuest || !(e instanceof ApiError) || !["AUTH_REQUIRED", "INVALID_TOKEN", "USER_NOT_FOUND"].includes(e.code)) throw e;
      await api("auth/guest", { method: "POST", body: "{}" });
      result = await api<Workspace>("workspace");
    }
    setWorkspace(result);
    setPreview(result.pendingPreview ?? null);
    setReady(true);
    return result;
  }, [initialWorkspace.user.id]);

  useEffect(() => {
    window.history.replaceState({ view: "genie" }, "");
    const onPopState = (event: PopStateEvent) => {
      const next = event.state?.view;
      if (next === "genie" || next === "discover" || next === "orders" || next === "preferences") {
        setView(next);
        setMenuOpen(null);
        setCartOpen(false);
      } else {
        setView("genie");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    loadWorkspace(true)
      .then(res => {
        if (res.user.isGuest && !sessionStorage.getItem("genie_guest_dismissed")) setShowAuth(true);
      })
      .catch(e => notify(e instanceof Error ? e.message : "Couldn’t connect. Refresh to try again.", true));
  }, [loadWorkspace, notify]);
  useEffect(() => {
    if (!ready || busy) return;
    const timer = setInterval(async () => {
      try {
        const next = await api<Workspace>("workspace");
        setWorkspace(prev => ({ ...prev, cart: next.cart, orders: next.orders }));
        setPreview(next.pendingPreview ?? null);
      } catch {
        /* The next poll retries. */
      }
    }, 12000);
    return () => clearInterval(timer);
  }, [ready, busy]);
  const activeOrderId = activeOrder?.id;
  useEffect(() => {
    if (!ready || !activeOrderId) return;
    const source = new EventSource(`/api/orders/${activeOrderId}/events`);
    source.onmessage = event => {
      try {
        const order = JSON.parse(event.data) as OrderView;
        if (order.id && order.status) applyOrder(order);
      } catch {
        /* Ignore a partial event. */
      }
    };
    return () => source.close();
  }, [ready, activeOrderId]);
  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    const outside = (event: PointerEvent) => {
      if (!headerRef.current?.contains(event.target as Node)) setMenuOpen(null);
    };
    const escape = (event: KeyboardEvent) => event.key === "Escape" && setMenuOpen(null);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [menuOpen]);

  async function sendMessage(text: string, options: { confirm?: boolean; action?: "confirm" | "edit" } = {}) {
    if (!text.trim() || !ready || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setView("genie");
    setCartOpen(false);
    setInput("");
    setStreaming("");
    setLiveTrace([]);
    setAgentStatus("Thinking…");
    const now = new Date().toISOString(), temporaryId = `pending-${Date.now()}`;
    const userMessage: ChatMessage = { id: `user-${Date.now()}`, role: "user", content: text.trim(), createdAt: now };
    const assistantMessage: ChatMessage = { id: temporaryId, role: "assistant", content: "", createdAt: now };
    updateMessages(messages => [...messages, userMessage, assistantMessage]);
    try {
      const response = await fetch("/api/chat", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: text.trim(), conversationId: workspace.conversationId, confirm: options.confirm, action: options.action }) });
      if (!response.ok) {
        const error = await response.json();
        throw new ApiError(error.message, error.code, error.suggestion);
      }
      if (!response.body) throw new Error("The reply stream was not available.");
      const reader = response.body.getReader(), decoder = new TextDecoder();
      let buffer = "", receivedResult = false;
      const handleEvent = (event: AgentStreamEvent) => {
        if (event.type === "status") setAgentStatus(event.label);
        else if (event.type === "tool") setLiveTrace(previous => (previous.some(t => t.id === event.trace.id) ? previous.map(t => (t.id === event.trace.id ? event.trace : t)) : [...previous, event.trace]));
        else if (event.type === "cart") setWorkspace(prev => ({ ...prev, cart: event.cart }));
        else if (event.type === "preview") setPreview(event.preview);
        else if (event.type === "order") applyOrder(event.order);
        else if (event.type === "delta") setStreaming(previous => previous + event.text);
        else if (event.type === "result") {
          receivedResult = true;
          updateMessages(messages => messages.map(m => (m.id === temporaryId ? event.message : m)));
          setStreaming("");
          setLiveTrace([]);
        }
      };
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            handleEvent(JSON.parse(line.slice(6)) as AgentStreamEvent);
          } catch {
            /* Skip a malformed event and keep reading. */
          }
        }
      }
      if (!receivedResult) throw new Error("The connection dropped before Genie finished. Nothing was ordered.");
      const fresh = await api<Workspace>("workspace");
      setWorkspace(fresh);
      setPreview(fresh.pendingPreview ?? null);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Genie couldn’t finish that. Nothing was ordered. Try again.";
      updateMessages(messages => messages.map(m => (m.id === temporaryId ? { ...m, content: message } : m)));
      setStreaming("");
      setLiveTrace([]);
      notify(message, true);
    } finally {
      busyRef.current = false;
      setBusy(false);
      setAgentStatus("");
      if (window.matchMedia("(pointer: fine)").matches) textareaRef.current?.focus();
    }
  }

  async function withCart(action: () => Promise<void>, fallback: string, onError?: (error: unknown) => boolean) {
    if (!ready || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await action();
    } catch (e) {
      if (!onError?.(e)) notify(e instanceof Error ? e.message : fallback, true);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  const putInCart = async (dishId: string, quantity: number) => {
    const next = await api<CartView>("cart/add", { method: "POST", body: JSON.stringify({ dish_id: dishId, quantity, exclude_allergens: [] }) });
    setWorkspace(prev => ({ ...prev, cart: next }));
    setPreview(null);
  };
  const addDish = (dish: DishMatch) =>
    withCart(
      async () => {
        await putInCart(dish.id, 1);
        notify(`${dish.name} added.`);
      },
      "Couldn’t add this dish.",
      e => {
        if (!(e instanceof ApiError) || e.code !== "ONE_RESTAURANT") return false;
        setReplaceDish(dish);
        return true;
      },
    );
  const changeQuantity = (item: CartItemView, quantity: number) => {
    if (quantity >= 0) void withCart(() => putInCart(item.dishId, quantity), "Couldn’t update your cart.");
  };
  const clearCart = () => {
    setClearOpen(false);
    void withCart(async () => {
      const next = await api<CartView>("cart", { method: "DELETE" });
      setWorkspace(prev => ({ ...prev, cart: next }));
      setPreview(null);
      notify("Cart cleared.");
    }, "Couldn’t clear the cart.");
  };
  const replaceCart = () => {
    if (!replaceDish) return;
    const dish = replaceDish;
    setReplaceDish(null);
    void withCart(async () => {
      await api("cart", { method: "DELETE" });
      await putInCart(dish.id, 1);
      notify(`New cart started with ${dish.name}.`);
    }, "Couldn’t replace your cart.");
  };
  function confirmOrder() {
    if (busy || !ready) return;
    if (cart.blocked) return openView("preferences");
    if (preview && new Date(preview.expiresAt).getTime() > Date.now()) void sendMessage("Yes, confirm this order.", { confirm: true, action: "confirm" });
    else {
      if (preview) setPreview(null);
      void sendMessage("Preview my order.", { action: "edit" });
    }
  }
  async function newChat() {
    if (busy) return;
    try {
      const next = await api<{ conversationId: string }>("conversations/new", { method: "POST", body: "{}" });
      setWorkspace(prev => ({ ...prev, conversationId: next.conversationId, messages: [] }));
      setPreview(null);
      setInput("");
      setView("genie");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Couldn’t start a new chat.", true);
    }
  }
  function openView(next: View) {
    if (next !== view) window.history.pushState({ view: next }, "");
    setView(next);
    setMenuOpen(null);
    setCartOpen(false);
  }
  function goBack() {
    if (window.history.state?.view && window.history.state.view !== "genie") window.history.back();
    else openView("genie");
  }
  async function updateCity(city: string) {
    setMenuOpen(null);
    if (city === user.profile.city) return;
    try {
      const next = await api<{ user: UserView }>("profile", { method: "PUT", body: JSON.stringify({ ...user.profile, city, ...CITY_DEFAULTS[city] }) });
      setWorkspace(prev => ({ ...prev, user: next.user }));
      await loadWorkspace(false);
      notify(`Delivering to ${city}.`);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Couldn’t change the city.", true);
    }
  }
  async function cancelOrder() {
    if (!cancelTarget) return;
    const target = cancelTarget;
    setCancelTarget(null);
    try {
      applyOrder(await api<OrderView>(`orders/${target.id}/cancel`, { method: "POST", body: "{}" }));
      notify("Order cancelled. No payment was taken.");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Couldn’t cancel this order.", true);
    }
  }
  async function signOut() {
    setMenuOpen(null);
    try {
      await api("auth/session", { method: "DELETE" });
      sessionStorage.removeItem("genie_guest_dismissed");
      await loadWorkspace(true);
      setView("genie");
      setPreview(null);
      setShowAuth(true);
      notify("Signed out. You’re browsing as a guest.");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Couldn’t sign out.", true);
    }
  }
  const askDish = (dish: DishMatch) => void sendMessage(`I'd like ${dish.name} from ${dish.restaurantName}.`);
  const cartDishIds = new Set(cart.items.map(item => item.dishId));
  const showCart = (view === "genie" || view === "discover") && cart.items.length > 0;
  const cartProps = { cart, preview, user, busy: busy || !ready, onQuantity: changeQuantity, onClear: () => setClearOpen(true), onConfirm: confirmOrder, onPreferences: () => openView("preferences"), onBrowse: () => openView("discover") };
  const menuItem = "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left font-medium hover:bg-sunken";

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header ref={headerRef} className="relative z-30 flex h-16 shrink-0 items-center gap-2 border-b border-line bg-surface px-4 sm:px-5">
        <button type="button" onClick={() => openView("genie")} aria-label="Twiggy, home" className="rounded-lg">
          <Logo />
        </button>
        <nav aria-label="Main" className="ml-6 hidden h-full items-stretch lg:flex">
          {tabs.map(tab => (
            <button key={tab.id} type="button" onClick={() => openView(tab.id)} aria-current={view === tab.id ? "page" : undefined} className={`relative inline-flex items-center gap-2 px-4 font-semibold transition-colors ${view === tab.id ? "text-ink after:absolute after:inset-x-4 after:bottom-0 after:h-[3px] after:rounded-t-full after:bg-rose" : "text-soft hover:text-ink"}`}>
              {tab.label}
              {tab.id === "orders" && activeOrder && <span className="size-2 rounded-full bg-pista" aria-hidden="true" />}
            </button>
          ))}
        </nav>

        <div className="ml-auto flex min-w-0 items-center gap-2">
          <div className="relative min-w-0">
            <button type="button" onClick={() => setMenuOpen(menuOpen === "location" ? null : "location")} aria-expanded={menuOpen === "location"} aria-label={`Delivering to ${user.profile.address}. Change city`} className="flex min-h-11 max-w-full items-center gap-1.5 rounded-xl px-2 font-semibold hover:bg-sunken sm:gap-2 sm:px-2.5">
              <MapPin size={19} className="shrink-0 text-rose-text" />
              <span className="hidden max-w-96 truncate xl:inline">{user.profile.address}</span>
              <span className="truncate xl:hidden">{user.profile.city}</span>
              <ChevronDown size={16} className="hidden shrink-0 text-faint sm:block" />
            </button>
            {menuOpen === "location" && (
              <div className="rise absolute top-full right-0 mt-2 w-60 rounded-2xl border border-line bg-surface p-2 shadow-lift">
                {cities.map(city => (
                  <button key={city} type="button" className={menuItem} onClick={() => updateCity(city)}>
                    <span className="flex-1">{city}</span>
                    {city === user.profile.city && <Check size={17} className="text-rose-text" strokeWidth={2.6} />}
                  </button>
                ))}
                <div className="my-1.5 border-t border-line" />
                <button type="button" className={menuItem} onClick={() => openView("preferences")}>
                  Edit full address
                </button>
              </div>
            )}
          </div>
          <ThemeToggle />
          <div className="relative">
            <button type="button" className="icon-btn" onClick={() => setMenuOpen(menuOpen === "account" ? null : "account")} aria-expanded={menuOpen === "account"} aria-label="Your account">
              <CircleUserRound size={22} />
            </button>
            {menuOpen === "account" && (
              <div className="rise absolute top-full right-0 mt-2 w-72 rounded-2xl border border-line bg-surface p-2 shadow-lift">
                <div className="px-3 pt-2 pb-3">
                  <p className="account-name truncate font-bold">{user.name}</p>
                  <p className="truncate text-[0.9375rem] text-soft">{user.isGuest ? "Guest. Sign in to keep your orders." : user.email}</p>
                </div>
                <div className="mb-1.5 border-t border-line" />
                <button type="button" className={menuItem} onClick={() => openView("preferences")}>
                  <SlidersHorizontal size={18} className="text-soft" />
                  Food rules
                </button>
                <button type="button" className={menuItem} onClick={() => { setMenuOpen(null); setShowConnect(true); }}>
                  <Plug size={18} className="text-soft" />
                  Order from another AI app
                </button>
                <div className="my-1.5 border-t border-line" />
                {user.isGuest ? (
                  <button type="button" className="btn btn-primary w-full" onClick={() => { setMenuOpen(null); setShowAuth(true); }}>
                    Sign in or create account
                  </button>
                ) : (
                  <button type="button" className={menuItem} onClick={signOut}>
                    Sign out
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1">
          {view === "genie" && <ChatPanel user={user} messages={workspace.messages} recommendations={workspace.recommendations} cartDishIds={cartDishIds} streaming={streaming} liveTrace={liveTrace} status={agentStatus} busy={busy} ready={ready} canFollowUp={!!preview && cart.items.length === 1} input={input} inputRef={textareaRef} onInput={setInput} onSend={text => void sendMessage(text)} onNewChat={newChat} onAdd={addDish} onAsk={askDish} onCancel={setCancelTarget} onPreferences={() => openView("preferences")} onBrowse={() => openView("discover")} />}
          {view === "discover" && <DiscoverPanel user={user} cartDishIds={cartDishIds} onAdd={addDish} onAsk={askDish} onAskFor={text => void sendMessage(text)} onBack={goBack} busy={busy || !ready} />}
          {view === "orders" && <OrdersPanel orders={workspace.orders} onAsk={() => openView("genie")} onBack={goBack} onCancel={setCancelTarget} />}
          {view === "preferences" && (
            <PreferencesPanel
              user={user}
              onBack={goBack}
              onSaved={async next => {
                setWorkspace(prev => ({ ...prev, user: next }));
                try {
                  await loadWorkspace(false);
                } catch (e) {
                  notify(e instanceof Error ? e.message : "Saved, but the page couldn’t refresh.", true);
                }
              }}
            />
          )}
        </main>
        {showCart && (
          <aside className="hidden w-[23.5rem] shrink-0 border-l border-line bg-ground lg:block xl:w-[25.5rem]">
            <CartPanel {...cartProps} />
          </aside>
        )}
      </div>

      <nav aria-label="Main" className="z-20 grid shrink-0 grid-cols-4 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {tabs.map(tab => (
          <button key={tab.id} type="button" onClick={() => openView(tab.id)} aria-current={view === tab.id ? "page" : undefined} className={`relative flex min-h-15 flex-col items-center justify-center gap-0.5 text-sm font-semibold ${view === tab.id ? "text-rose-text" : "text-soft"}`}>
            <tab.icon size={21} />
            {tab.short}
            {tab.id === "orders" && activeOrder && <span className="absolute top-2.5 left-1/2 ml-2.5 size-2 rounded-full bg-pista" aria-hidden="true" />}
          </button>
        ))}
        <button type="button" onClick={() => setCartOpen(true)} aria-label={cart.itemCount ? `Open your order, ${cart.itemCount} item${cart.itemCount === 1 ? "" : "s"}, ${money(cart.total)}` : "Open your order"} className={`flex min-h-15 flex-col items-center justify-center gap-0.5 text-sm font-semibold ${cart.itemCount ? "bg-rose text-white" : "text-soft"}`}>
          <ShoppingBag size={21} />
          <span className="figures">{cart.itemCount ? (preview ? `Confirm ${money(cart.total)}` : money(cart.total)) : "Order"}</span>
        </button>
      </nav>

      {cartOpen && (
        <div className="fixed inset-0 z-40 flex items-end bg-scrim lg:hidden" onMouseDown={event => event.target === event.currentTarget && setCartOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Your order" className="sheet-in flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-ground">
            <CartPanel {...cartProps} onClose={() => setCartOpen(false)} />
          </div>
        </div>
      )}

      {showAuth && (
        <AuthModal
          onClose={() => {
            sessionStorage.setItem("genie_guest_dismissed", "1");
            setShowAuth(false);
          }}
          onAuthenticated={() => {
            sessionStorage.removeItem("genie_guest_dismissed");
            void loadWorkspace(false)
              .then(result => notify(`Welcome, ${result.user.name.split(" ")[0]}.`))
              .catch(e => notify(e.message, true));
          }}
          onGuest={() => {
            sessionStorage.setItem("genie_guest_dismissed", "1");
            if (!user.isGuest) void loadWorkspace(true);
          }}
        />
      )}
      {showConnect && <ConnectPanel user={user} onClose={() => setShowConnect(false)} notify={notify} />}
      {clearOpen && (
        <Modal title="Clear your cart?" onClose={() => setClearOpen(false)}>
          <p className="text-soft">This removes everything in it. Nothing has been ordered.</p>
          <div className="mt-6 flex flex-wrap justify-end gap-2.5">
            <button type="button" className="btn btn-quiet" onClick={() => setClearOpen(false)}>
              Keep it
            </button>
            <button type="button" className="btn btn-primary" onClick={clearCart}>
              Clear cart
            </button>
          </div>
        </Modal>
      )}
      {replaceDish && (
        <Modal title="Start a new cart?" onClose={() => setReplaceDish(null)}>
          <p className="text-soft">
            One order comes from one restaurant. Adding {replaceDish.name} from {replaceDish.restaurantName} removes your items from {cart.restaurantName}.
          </p>
          <div className="mt-6 flex flex-wrap justify-end gap-2.5">
            <button type="button" className="btn btn-quiet" onClick={() => setReplaceDish(null)}>
              Keep my cart
            </button>
            <button type="button" className="btn btn-primary" onClick={replaceCart}>
              Start new cart
            </button>
          </div>
        </Modal>
      )}
      {cancelTarget && (
        <Modal title="Cancel this order?" onClose={() => setCancelTarget(null)}>
          <p className="text-soft">
            {cancelTarget.restaurantName}, {money(cancelTarget.total)}. You can cancel until the kitchen starts cooking.
          </p>
          <div className="mt-6 flex flex-wrap justify-end gap-2.5">
            <button type="button" className="btn btn-quiet" onClick={() => setCancelTarget(null)}>
              Keep order
            </button>
            <button type="button" className="btn btn-primary" onClick={cancelOrder}>
              Cancel order
            </button>
          </div>
        </Modal>
      )}
      {toast && (
        <div role={toast.error ? "alert" : "status"} className="rise fixed inset-x-4 bottom-20 z-60 mx-auto flex w-fit max-w-md items-center gap-2.5 rounded-xl bg-ink py-2 pr-1.5 pl-4 text-ground shadow-lift lg:bottom-6">
          {toast.error ? <AlertCircle size={19} className="shrink-0" /> : <Check size={19} className="shrink-0" strokeWidth={2.6} />}
          <span>{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss" className="grid size-9 shrink-0 place-items-center rounded-lg opacity-75 hover:opacity-100">
            <X size={17} />
          </button>
        </div>
      )}
    </div>
  );
}

"use client";
import { useEffect, useRef, type FormEvent, type RefObject } from "react";
import { ArrowUp, LoaderCircle, SquarePen } from "lucide-react";
import { FoodCard, FoodCardSkeleton, OrderCard, ToolTraceList, VegMark } from "@/components/ui";
import { DIET_LABELS } from "@/lib/cities";
import { money, type ChatMessage, type DishMatch, type OrderView, type ToolTrace, type UserView } from "@/lib/types";

const starters = ["Something spicy under ₹300 in 30 minutes", "Something healthy under ₹300", "Order my usual"];
const followUps = ["Make it two", "Something less spicy"];
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export interface ChatPanelProps {
  user: UserView;
  messages: ChatMessage[];
  recommendations: DishMatch[];
  cartDishIds: Set<string>;
  streaming: string;
  liveTrace: ToolTrace[];
  status: string;
  busy: boolean;
  ready: boolean;
  canFollowUp: boolean;
  input: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onInput: (value: string) => void;
  onSend: (text: string) => void;
  onNewChat: () => void;
  onAdd: (dish: DishMatch) => void;
  onAsk: (dish: DishMatch) => void;
  onCancel: (order: OrderView) => void;
  onPreferences: () => void;
  onBrowse: () => void;
}

function FoodRules({ user, onPreferences }: { user: UserView; onPreferences: () => void }) {
  const { diet, allergens, budget } = user.profile;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.9375rem] text-soft">
      <VegMark type={diet === "nonveg" ? "nonveg" : diet === "eggetarian" ? "egg" : "veg"} />
      <span>
        {DIET_LABELS[diet]}
        {allergens.length > 0 && `, no ${allergens.map(allergen => allergen.replace(/_/g, " ")).join(", no ")}`}, usually {money(budget)}
      </span>
      <button type="button" className="min-h-8 font-semibold text-rose-text underline-offset-4 hover:underline" onClick={onPreferences}>
        Change food rules
      </button>
    </p>
  );
}

function Composer({ value, inputRef, busy, ready, large = false, onChange, onSend }: { value: string; inputRef: RefObject<HTMLTextAreaElement | null>; busy: boolean; ready: boolean; large?: boolean; onChange: (value: string) => void; onSend: (text: string) => void }) {
  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 168)}px`;
  }, [value, inputRef]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSend(value);
  };
  return (
    <form onSubmit={submit} className={`composer flex items-end gap-2 ${large ? "p-2.5 pl-5 shadow-lift" : "p-1.5 pl-4"}`}>
      <textarea
        ref={inputRef}
        value={value}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onSend(value);
          }
        }}
        rows={1}
        aria-label="Message Genie"
        placeholder={large ? "Paneer biryani under ₹400" : "Ask for a change, or something else"}
        className={`max-h-42 flex-1 resize-none bg-transparent ${large ? "py-3 text-lg" : "py-2.5"}`}
      />
      <button type="submit" disabled={busy || !ready || !value.trim()} aria-label="Send message" className={`grid shrink-0 place-items-center rounded-xl bg-rose text-white transition-colors hover:bg-rose-hover disabled:bg-sunken disabled:text-faint ${large ? "size-13" : "size-11"}`}>
        {busy ? <LoaderCircle size={20} className="animate-spin" /> : <ArrowUp size={21} strokeWidth={2.4} />}
      </button>
    </form>
  );
}

export function ChatPanel(props: ChatPanelProps) {
  const { user, messages, recommendations, cartDishIds, streaming, liveTrace, status, busy, ready, canFollowUp, input, inputRef, onInput, onSend, onNewChat, onAdd, onAsk, onCancel, onPreferences, onBrowse } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  useEffect(() => {
    if (pinned.current) scroller.current?.scrollTo({ top: messages.length ? scroller.current.scrollHeight : 0 });
  }, [messages, streaming, liveTrace]);
  useEffect(() => {
    pinned.current = true;
  }, [messages.length]);
  const cardsDisabled = busy || !ready;

  if (messages.length === 0) {
    return (
      <section aria-label="Ask Genie" className="thin-bar h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-4xl px-4 pt-8 pb-12 sm:px-8 sm:pt-[max(3rem,9vh)]">
          <p className="mb-2 text-lg font-semibold text-rose-text">Hi {user.name.split(" ")[0] || "there"},</p>
          <h1 className="max-w-[16ch] text-[clamp(2.25rem,5.5vw,3.75rem)] leading-[1.02] font-bold tracking-[-0.025em] [font-stretch:114%]">What do you feel like eating?</h1>
          <p className="mt-4 max-w-[52ch] text-lg text-soft">Say it the way you’d tell a friend. Genie finds a dish that fits, builds the bill, and waits for your yes.</p>
          <div className="mt-7">
            <Composer large value={input} inputRef={inputRef} busy={busy} ready={ready} onChange={onInput} onSend={onSend} />
          </div>
          <div className="mt-3 px-1">
            <FoodRules user={user} onPreferences={onPreferences} />
          </div>
          <div className="no-bar -mx-4 mt-5 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
            {starters.map(text => (
              <button key={text} type="button" className="chip" onClick={() => onSend(text)} disabled={cardsDisabled}>
                {text}
              </button>
            ))}
          </div>

          <div className="mt-12 flex items-baseline justify-between gap-4">
            <h2 className="text-2xl">Good picks near you</h2>
            <button type="button" className="min-h-10 font-semibold text-rose-text underline-offset-4 hover:underline" onClick={onBrowse}>
              Browse all
            </button>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-7 md:grid-cols-3 md:gap-x-5">
            {recommendations.length ? recommendations.slice(0, 6).map(dish => <FoodCard key={dish.id} dish={dish} onAdd={onAdd} onSelect={onAsk} added={cartDishIds.has(dish.id)} disabled={cardsDisabled} />) : ready ? <p className="col-span-full text-soft">No kitchens near you are open right now. Most open at 10 in the morning.</p> : [0, 1, 2].map(key => <FoodCardSkeleton key={key} />)}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Conversation with Genie" className="flex h-full min-h-0 flex-col">
      <div
        ref={scroller}
        className="chat-scroll thin-bar min-h-0 flex-1 overflow-y-auto"
        onScroll={event => {
          const element = event.currentTarget;
          pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 100;
        }}
      >
        <div className="mx-auto w-full max-w-3xl space-y-7 px-4 pt-6 pb-8 sm:px-8" aria-live="polite">
          {messages.map((message, index) => {
            const latest = index === messages.length - 1;
            if (message.role === "user")
              return (
                <div key={message.id} className="flex justify-end">
                  <p className="max-w-[85%] rounded-2xl rounded-br-md bg-rose-soft px-4 py-2.5 whitespace-pre-wrap [overflow-wrap:anywhere]">{message.content}</p>
                </div>
              );
            const text = message.content || (latest ? streaming : "");
            return (
              <div key={message.id} className="assistant-message">
                {text ? <p className="max-w-[62ch] text-[1.0625rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{sentence(text)}</p> : latest && busy && !liveTrace.length ? <p className="animate-pulse text-soft">{status}</p> : null}
                {latest && busy && !message.content && <ToolTraceList trace={liveTrace} live />}
                {message.dishes && message.dishes.length > 0 && (
                  <div className="no-bar -mx-4 mt-5 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 sm:mx-0 sm:grid sm:grid-cols-3 sm:px-0">
                    {message.dishes.slice(0, 3).map(dish => (
                      <div key={dish.id} className="w-56 shrink-0 snap-start sm:w-auto">
                        <FoodCard dish={dish} onAdd={onAdd} onSelect={onAsk} added={cartDishIds.has(dish.id)} disabled={cardsDisabled} />
                      </div>
                    ))}
                  </div>
                )}
                {message.order && (
                  <div className="mt-4 max-w-xl">
                    <OrderCard order={message.order} onCancel={onCancel} />
                  </div>
                )}
                {message.trace && <ToolTraceList trace={message.trace} />}
              </div>
            );
          })}
        </div>
      </div>
      <div className="border-t border-line bg-ground">
        <div className="mx-auto w-full max-w-3xl px-4 pt-3 pb-3 sm:px-8 sm:pb-4">
          <div className="no-bar mb-2.5 flex gap-2 overflow-x-auto">
            {canFollowUp &&
              followUps.map(text => (
                <button key={text} type="button" className="chip" onClick={() => onSend(text)} disabled={cardsDisabled}>
                  {text}
                </button>
              ))}
            <button type="button" className="chip" onClick={onNewChat} disabled={busy}>
              <SquarePen size={16} />
              New chat
            </button>
          </div>
          <Composer value={input} inputRef={inputRef} busy={busy} ready={ready} onChange={onInput} onSend={onSend} />
          <div className="mt-1.5 hidden px-1 sm:block">
            <FoodRules user={user} onPreferences={onPreferences} />
          </div>
        </div>
      </div>
    </section>
  );
}

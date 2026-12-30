"use client";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, Check, Eye, EyeOff, LoaderCircle, Plus, Search, Star, X } from "lucide-react";
import { api } from "@/lib/client-api";
import { ALLERGENS, CITY_DEFAULTS, DIET_LABELS } from "@/lib/cities";
import { cities, diets, money, titleCase, type Diet, type DishMatch, type MenuResult, type OrderView, type Profile, type Restaurant, type UserView } from "@/lib/types";
import { CopyButton, FoodCard, FoodCardSkeleton, Modal, OrderCard, VegMark } from "@/components/ui";

const CUISINES = ["South Indian", "North Indian", "Chinese", "Biryani", "Street Food", "Healthy", "Seafood", "Desserts"];
const PAGE = 18;
interface Discovery {
  restaurants: Restaurant[];
  dishes: DishMatch[];
}

function cuisinePhoto(cuisine: string, meatFree: boolean): string {
  const map: Record<string, string> = {
    "South Indian": "/images/cuisines/dosa.jpg",
    "North Indian": meatFree ? "/images/cuisines/thali.jpg" : "/images/cuisines/paneer.jpg",
    Chinese: "/images/cuisines/chinese.jpg",
    Biryani: meatFree ? "/images/dishes/veg-dum-biryani.jpg" : "/images/cuisines/biryani.jpg",
    "Street Food": "/images/cuisines/chaat.jpg",
    Healthy: "/images/cuisines/bowl.jpg",
    Seafood: "/images/dishes/prawn-curry.jpg",
    Desserts: "/images/cuisines/dessert.jpg",
  };
  return map[cuisine] ?? "/images/cuisines/thali.jpg";
}

function BackButton({ onBack }: { onBack?: () => void }) {
  if (!onBack) return null;
  return (
    <button type="button" onClick={onBack} className="mb-4 inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 -ml-2 font-semibold text-soft transition-colors hover:bg-sunken hover:text-ink">
      <ArrowLeft size={17} />
      Back
    </button>
  );
}

/* Browse */

export function DiscoverPanel({ user, cartDishIds, onAdd, onAsk, onAskFor, onBack, busy }: { user: UserView; cartDishIds: Set<string>; onAdd: (dish: DishMatch) => void; onAsk: (dish: DishMatch) => void; onAskFor: (text: string) => void; onBack?: () => void; busy: boolean }) {
  const [query, setQuery] = useState(""), [cuisine, setCuisine] = useState("All"), [maxPrice, setMaxPrice] = useState("Any"), [topRated, setTopRated] = useState(false);
  const [tab, setTab] = useState<"dishes" | "restaurants">("dishes"), [shown, setShown] = useState(PAGE);
  const [loading, setLoading] = useState(true), [data, setData] = useState<Discovery>({ restaurants: [], dishes: [] });
  const [local, setLocal] = useState<string[]>(CUISINES);
  const [menu, setMenu] = useState<MenuResult | null>(null), [menuLoading, setMenuLoading] = useState<string | null>(null);
  const { city, diet } = user.profile;
  const meatFree = diet === "veg" || diet === "jain";

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (query) params.set("q", query);
        if (cuisine !== "All") params.set("cuisine", cuisine);
        if (maxPrice !== "Any") params.set("maxPrice", maxPrice);
        if (topRated) params.set("minRating", "4.5");
        const result = await api<Discovery>(`discovery?${params}`);
        if (!active) return;
        setData(result);
        setShown(PAGE);
        if (!query && cuisine === "All") setLocal(CUISINES.filter(name => result.restaurants.some(restaurant => restaurant.cuisine === name)));
      } catch {
        if (active) setData({ restaurants: [], dishes: [] });
      } finally {
        if (active) setLoading(false);
      }
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, cuisine, maxPrice, topRated, user.profile]);

  async function openRestaurant(restaurant: Restaurant) {
    setMenuLoading(restaurant.id);
    try {
      setMenu(await api<MenuResult>(`restaurants/${restaurant.id}`));
    } finally {
      setMenuLoading(null);
    }
  }
  function reset() {
    setQuery("");
    setCuisine("All");
    setMaxPrice("Any");
    setTopRated(false);
  }
  const results = tab === "dishes" ? data.dishes.length : data.restaurants.length;

  return (
    <section aria-label="Browse food" className="thin-bar h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-12 sm:px-8 sm:pt-9">
        <BackButton onBack={onBack} />
        <h1 className="text-3xl sm:text-4xl">Browse {city}</h1>
        <p className="mt-2 text-soft">Dishes that break your food rules are already left out.</p>

        <label className="relative mt-5 block">
          <span className="sr-only">Search dishes and restaurants</span>
          <Search size={20} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-faint" />
          <input className="field min-h-13 pr-12 pl-12 text-lg" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search a restaurant or cuisine" />
          {query && (
            <button type="button" className="icon-btn absolute top-1/2 right-1.5 size-10 -translate-y-1/2" onClick={() => setQuery("")} aria-label="Clear search">
              <X size={18} />
            </button>
          )}
        </label>

        <div className="no-bar -mx-4 mt-6 flex gap-3 overflow-x-auto px-4 pb-1 sm:-mx-8 sm:gap-4 sm:px-8 xl:mx-0 xl:px-0">
          {local.map(name => {
            const active = cuisine === name;
            return (
              <button key={name} type="button" aria-pressed={active} onClick={() => setCuisine(active ? "All" : name)} className="cuisine group w-24 shrink-0 text-center sm:w-28">
                <img src={cuisinePhoto(name, meatFree)} alt="" className={`aspect-square w-full rounded-full object-cover ring-offset-3 ring-offset-ground transition-shadow ${active ? "ring-3 ring-rose" : "group-hover:ring-2 group-hover:ring-line-strong"}`} />
                <span className={`mt-2.5 block leading-tight ${active ? "font-bold text-rose-text" : "font-medium"}`}>{name}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-2.5">
          <div className="flex rounded-xl bg-sunken p-1" role="group" aria-label="Show dishes or restaurants">
            {(["dishes", "restaurants"] as const).map(name => (
              <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)} className={`min-h-9 rounded-lg px-4 font-semibold capitalize transition-colors ${tab === name ? "bg-surface text-ink shadow-sm" : "text-soft hover:text-ink"}`}>
                {name}
              </button>
            ))}
          </div>
          <select value={maxPrice} onChange={event => setMaxPrice(event.target.value)} aria-label="Dish price" className="chip pr-8 font-medium">
            <option value="Any">Any price</option>
            <option value="200">Under ₹200</option>
            <option value="300">Under ₹300</option>
            <option value="500">Under ₹500</option>
          </select>
          <button type="button" className="chip" aria-pressed={topRated} onClick={() => setTopRated(value => !value)}>
            <Star size={15} fill="currentColor" strokeWidth={0} className={topRated ? "" : "text-kesar"} />
            4.5 and up
          </button>
        </div>

        {loading ? (
          <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-7 md:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map(key => (
              <FoodCardSkeleton key={key} />
            ))}
          </div>
        ) : results === 0 ? (
          <div className="mt-8 max-w-xl rounded-2xl border border-dashed border-line-strong p-6 sm:p-8">
            <h2 className="text-2xl">{query ? `No kitchen called “${query}”` : "Nothing fits these filters"}</h2>
            <p className="mt-2 text-soft">{query ? "This box looks up restaurants and cuisines. Genie can search every menu for the dish itself." : "Try another cuisine or a higher price. Your food rules stay on either way."}</p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              {query && (
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onAskFor(`I want ${query}`)}>
                  Ask Genie for {query}
                </button>
              )}
              <button type="button" className="btn btn-quiet" onClick={reset}>
                Clear filters
              </button>
            </div>
          </div>
        ) : tab === "dishes" ? (
          <>
            <div className="dish-discovery-grid dish-grid mt-7 grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 md:gap-x-5 2xl:grid-cols-4">
              {data.dishes.slice(0, shown).map(dish => (
                <FoodCard key={dish.id} dish={dish} onAdd={onAdd} onSelect={onAsk} added={cartDishIds.has(dish.id)} disabled={busy} />
              ))}
            </div>
            {data.dishes.length > shown && (
              <button type="button" className="btn btn-quiet mt-9" onClick={() => setShown(value => value + PAGE)}>
                Show more dishes
              </button>
            )}
            <p className="mt-9 text-[0.9375rem] text-faint">Photos show the type of dish. Yours may look different.</p>
          </>
        ) : (
          <ul className="mt-7 grid gap-3 md:grid-cols-2">
            {data.restaurants.map(restaurant => (
              <li key={restaurant.id}>
                <button type="button" onClick={() => openRestaurant(restaurant)} className="flex w-full items-center gap-4 rounded-2xl border border-line bg-surface p-3 text-left transition-colors hover:border-line-strong">
                  <img src={cuisinePhoto(restaurant.cuisine, meatFree)} alt="" loading="lazy" className={`size-20 shrink-0 rounded-xl object-cover ${restaurant.isOpen ? "" : "opacity-60 grayscale"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-lg font-bold">{restaurant.name}</span>
                    <span className="figures flex items-center gap-2 text-soft">
                      {restaurant.cuisine}
                      <span className="inline-flex items-center gap-1 font-semibold text-kesar">
                        <Star size={14} fill="currentColor" strokeWidth={0} />
                        {restaurant.rating.toFixed(1)}
                      </span>
                    </span>
                    <span className={restaurant.isOpen ? "text-pista" : "text-faint"}>{restaurant.isOpen ? "Open now" : `Closed. Hours ${restaurant.openHours.replace("-", " to ")}`}</span>
                  </span>
                  {menuLoading === restaurant.id && <LoaderCircle size={18} className="mr-2 animate-spin text-soft" />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {menu && (
        <Modal wide title={menu.restaurant.name} onClose={() => setMenu(null)}>
          <p className="-mt-2 text-soft">
            {menu.restaurant.cuisine}, open {menu.restaurant.openHours.replace("-", " to ")}.{menu.hiddenCount > 0 && ` ${menu.hiddenCount} dish${menu.hiddenCount === 1 ? "" : "es"} left out because of your food rules.`}
          </p>
          {!menu.restaurant.isOpen && <p className="mt-3 rounded-xl bg-kesar-soft px-3.5 py-2.5 text-kesar">Closed right now. You can read the menu but not order.</p>}
          <ul className="thin-bar mt-4 max-h-[60dvh] overflow-y-auto">
            {menu.dishes.map(dish => {
              const added = cartDishIds.has(dish.id);
              return (
                <li key={dish.id} className="flex items-center gap-3.5 border-t border-line py-3.5 pr-1">
                  <img src={dish.image} alt="" loading="lazy" className="size-16 shrink-0 rounded-lg object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-start gap-1.5 leading-snug font-semibold">
                      <span className="mt-0.5">
                        <VegMark type={dish.vegType} size={14} />
                      </span>
                      {dish.name}
                    </p>
                    <p className="figures text-[0.9375rem] text-soft">
                      <span className="font-bold text-ink">{money(dish.price)}</span>, {dish.etaMinutes} min
                    </p>
                    <p className="text-sm text-soft">{dish.allergens?.length ? `Contains ${dish.allergens.map(allergen => allergen.replace(/_/g, " ")).join(", ")}` : "No allergens declared"}</p>
                  </div>
                  <button type="button" className={`btn min-h-10 px-3.5 ${added ? "bg-pista-soft text-pista" : "btn-quiet text-rose-text"}`} disabled={!menu.restaurant.isOpen || busy || added} onClick={() => onAdd(dish)} aria-label={added ? `${dish.name} is in your cart` : `Add ${dish.name} to cart`}>
                    {added ? <Check size={16} /> : <Plus size={16} />}
                    {added ? "In cart" : "Add"}
                  </button>
                </li>
              );
            })}
          </ul>
        </Modal>
      )}
    </section>
  );
}

/* Orders */

export function OrdersPanel({ orders, onAsk, onBack, onCancel }: { orders: OrderView[]; onAsk: () => void; onBack?: () => void; onCancel: (order: OrderView) => void }) {
  const active = useMemo(() => orders.filter(order => !["DELIVERED", "CANCELLED"].includes(order.status)), [orders]);
  const past = useMemo(() => orders.filter(order => ["DELIVERED", "CANCELLED"].includes(order.status)), [orders]);
  return (
    <section aria-label="Your orders" className="thin-bar h-full overflow-y-auto">
      <div className="order-history mx-auto w-full max-w-3xl px-4 pt-6 pb-12 sm:px-8 sm:pt-9">
        <BackButton onBack={onBack} />
        <h1 className="text-3xl sm:text-4xl">Your orders</h1>
        {orders.length === 0 && (
          <div className="mt-6 rounded-2xl border border-dashed border-line-strong p-6 sm:p-8">
            <h2 className="text-2xl">No orders yet</h2>
            <p className="mt-2 text-soft">Once you confirm an order, you can follow it here from the kitchen to your door.</p>
            <button type="button" className="btn btn-primary mt-5" onClick={onAsk}>
              Ask Genie for something
            </button>
          </div>
        )}
        {active.length > 0 && (
          <div className="mt-6 space-y-4">
            {active.map(order => (
              <OrderCard key={order.id} order={order} detailed onCancel={onCancel} />
            ))}
          </div>
        )}
        {past.length > 0 && (
          <>
            <h2 className="mt-10 text-2xl">Past orders</h2>
            <div className="mt-4 space-y-4">
              {past.map(order => (
                <OrderCard key={order.id} order={order} detailed onCancel={onCancel} />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

/* Food rules */

const dietNotes: Record<Diet, string> = {
  veg: "No meat, fish or egg",
  jain: "Veg dishes marked Jain",
  eggetarian: "Vegetarian, plus egg",
  nonveg: "Everything",
};

function SettingRow({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-10 gap-y-4 border-t border-line py-7 md:grid-cols-[15rem_1fr]">
      <div>
        <h2 className="text-xl">{title}</h2>
        <p className="mt-1.5 text-[0.9375rem] text-soft">{note}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export function PreferencesPanel({ user, onSaved, onBack }: { user: UserView; onSaved: (user: UserView) => void; onBack?: () => void }) {
  const [draft, setDraft] = useState<Profile>(user.profile), [saving, setSaving] = useState(false), [error, setError] = useState(""), [saved, setSaved] = useState(false);
  const [prevUser, setPrevUser] = useState(user);
  if (prevUser !== user) {
    setPrevUser(user);
    setDraft(user.profile);
  }
  const toggleAllergen = (allergen: string) => setDraft(profile => ({ ...profile, allergens: profile.allergens.includes(allergen) ? profile.allergens.filter(value => value !== allergen) : [...profile.allergens, allergen] }));
  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const response = await api<{ user: UserView }>("profile", { method: "PUT", body: JSON.stringify(draft) });
      onSaved(response.user);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your food rules could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <section aria-label="Food rules" className="thin-bar h-full overflow-y-auto">
      <form onSubmit={save} className="mx-auto w-full max-w-4xl px-4 pt-6 sm:px-8 sm:pt-9">
        <BackButton onBack={onBack} />
        <h1 className="text-3xl sm:text-4xl">Your food rules</h1>
        <p className="mt-2 mb-7 max-w-[60ch] text-soft">Genie checks these on every search and again before every order. In chat you can make them stricter, never looser.</p>

        <SettingRow title="What you eat" note="Anything outside this is never shown.">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {diets.map(diet => {
              const active = draft.diet === diet;
              return (
                <button key={diet} type="button" aria-pressed={active} onClick={() => setDraft(profile => ({ ...profile, diet }))} className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-colors ${active ? "border-pista bg-pista-soft" : "border-line-strong bg-surface hover:bg-sunken"}`}>
                  <span className="mt-1">
                    <VegMark type={diet === "nonveg" ? "nonveg" : diet === "eggetarian" ? "egg" : "veg"} />
                  </span>
                  <span className="flex-1">
                    <span className="block font-bold">{DIET_LABELS[diet]}</span>
                    <span className="text-[0.9375rem] text-soft">{dietNotes[diet]}</span>
                  </span>
                  {active && <Check size={19} className="mt-0.5 text-pista" strokeWidth={2.6} />}
                </button>
              );
            })}
          </div>
        </SettingRow>

        <SettingRow title="Allergies" note="A hard block. Dishes with no allergen information are blocked too.">
          <div className="flex flex-wrap gap-2.5">
            {ALLERGENS.map(allergen => {
              const active = draft.allergens.includes(allergen);
              return (
                <button key={allergen} type="button" className="chip" aria-pressed={active} onClick={() => toggleAllergen(allergen)}>
                  {active && <X size={15} strokeWidth={2.8} />}
                  {active ? `No ${allergen.replace(/_/g, " ")}` : titleCase(allergen)}
                </button>
              );
            })}
          </div>
          <p className="mt-4 max-w-[60ch] text-[0.9375rem] text-soft">Restaurants declare their own allergens and kitchens can cross-contaminate. If your allergy is severe, call the restaurant.</p>
        </SettingRow>

        <SettingRow title="Usual budget" note="Genie warns you above this. A budget you type in chat is a firm limit, fees included.">
          <label htmlFor="profile-budget" className="mb-1.5 block font-semibold">
            Per order, in rupees
          </label>
          <input id="profile-budget" className="field figures max-w-48" type="number" min={0} max={100000} value={draft.budget} onChange={event => setDraft(profile => ({ ...profile, budget: Number(event.target.value) }))} required />
        </SettingRow>

        <SettingRow title="Delivery" note="Decides which kitchens you see and how long food takes.">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="profile-name" className="mb-1.5 block font-semibold">
                Name
              </label>
              <input id="profile-name" className="field" autoComplete="name" value={draft.name} onChange={event => setDraft(profile => ({ ...profile, name: event.target.value }))} required />
            </div>
            <div>
              <label htmlFor="profile-city" className="mb-1.5 block font-semibold">
                City
              </label>
              <select id="profile-city" className="field" value={draft.city} onChange={event => { const city = event.target.value; setDraft(profile => ({ ...profile, city, ...CITY_DEFAULTS[city] })); }}>
                {cities.map(city => (
                  <option key={city}>{city}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="profile-address" className="mb-1.5 block font-semibold">
                Address
              </label>
              <input id="profile-address" className="field" autoComplete="street-address" value={draft.address} onChange={event => setDraft(profile => ({ ...profile, address: event.target.value }))} minLength={5} required />
            </div>
          </div>
        </SettingRow>

        <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-4 border-t border-line bg-ground px-4 py-4 sm:-mx-8 sm:px-8">
          <button type="submit" className="btn btn-primary min-w-40" disabled={saving}>
            {saving ? <LoaderCircle size={18} className="animate-spin" /> : saved ? <Check size={18} /> : null}
            {saving ? "Saving" : saved ? "Saved" : "Save food rules"}
          </button>
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
        </div>
      </form>
    </section>
  );
}

/* Sign in */

export function AuthModal({ onClose, onAuthenticated, onGuest }: { onClose: () => void; onAuthenticated: () => void; onGuest?: () => void }) {
  const [mode, setMode] = useState<"login" | "signup">("signup"), [showPassword, setShowPassword] = useState(false), [loading, setLoading] = useState(false), [error, setError] = useState("");
  const [form, setForm] = useState({ name: "", email: "", password: "", city: "Bengaluru" });
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm(value => ({ ...value, [key]: event.target.value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      if (mode === "signup") await api("auth/signup", { method: "POST", body: JSON.stringify({ name: form.name, email: form.email, password: form.password, profile: { name: form.name, city: form.city, ...CITY_DEFAULTS[form.city], diet: "veg", allergens: [], budget: 500 } }) });
      else await api("auth/login", { method: "POST", body: JSON.stringify({ email: form.email, password: form.password }) });
      onAuthenticated();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn’t go through. Try again.");
    } finally {
      setLoading(false);
    }
  }
  const signup = mode === "signup";
  return (
    <Modal title={signup ? "Create your account" : "Sign in"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {signup && (
          <div>
            <label htmlFor="auth-name" className="mb-1.5 block font-semibold">
              Name
            </label>
            <input id="auth-name" className="field" autoComplete="name" required minLength={2} value={form.name} onChange={set("name")} />
          </div>
        )}
        <div>
          <label htmlFor="auth-email" className="mb-1.5 block font-semibold">
            Email
          </label>
          <input id="auth-email" className="field" type="email" autoComplete="email" required value={form.email} onChange={set("email")} />
        </div>
        <div>
          <label htmlFor="auth-password" className="mb-1.5 block font-semibold">
            Password
          </label>
          <div className="relative">
            <input id="auth-password" className="field pr-12" type={showPassword ? "text" : "password"} autoComplete={signup ? "new-password" : "current-password"} required minLength={signup ? 8 : 1} value={form.password} onChange={set("password")} aria-describedby={signup ? "auth-password-note" : undefined} />
            <button type="button" className="icon-btn absolute top-1/2 right-1 size-10 -translate-y-1/2" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? "Hide password" : "Show password"}>
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {signup && (
            <p id="auth-password-note" className="mt-1.5 text-[0.9375rem] text-soft">
              At least 8 characters.
            </p>
          )}
        </div>
        {signup && (
          <div>
            <label htmlFor="auth-city" className="mb-1.5 block font-semibold">
              City
            </label>
            <select id="auth-city" className="field" value={form.city} onChange={set("city")}>
              {cities.map(city => (
                <option key={city}>{city}</option>
              ))}
            </select>
          </div>
        )}
        {error && (
          <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-danger">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary min-h-13 w-full text-base" disabled={loading}>
          {loading && <LoaderCircle size={18} className="animate-spin" />}
          {signup ? "Create account" : "Sign in"}
        </button>
      </form>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-soft">
        <p>
          {signup ? "Already have an account? " : "New here? "}
          <button type="button" className="font-semibold text-rose-text underline-offset-4 hover:underline" onClick={() => { setMode(signup ? "login" : "signup"); setError(""); }}>
            {signup ? "Sign in instead" : "Create an account"}
          </button>
        </p>
        {onGuest && (
          <button type="button" className="font-semibold text-ink underline underline-offset-4 hover:text-rose-text" onClick={() => { onGuest(); onClose(); }}>
            Keep exploring as a guest
          </button>
        )}
      </div>
    </Modal>
  );
}

/* Connect another assistant over MCP */

export function ConnectPanel({ onClose, user, notify }: { onClose: () => void; user: UserView; notify: (message: string) => void }) {
  const [origin] = useState(() => (typeof window !== "undefined" ? window.location.origin : ""));
  const [token, setToken] = useState(""), [loading, setLoading] = useState(false), [error, setError] = useState("");
  const endpoint = `${origin}/mcp`;
  const config = JSON.stringify({ mcpServers: { "twiggy-genie": { url: endpoint, headers: { Authorization: `Bearer ${token || "YOUR_TOKEN"}` } } } }, null, 2);
  async function createToken() {
    setLoading(true);
    setError("");
    try {
      const response = await api<{ token: string }>("tokens", { method: "POST", body: "{}" });
      setToken(response.token);
      notify("Token created. Copy it now, it won’t be shown again.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The token could not be created. Try again.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <Modal wide title="Order from another AI app" onClose={onClose}>
      <p className="-mt-2 max-w-[60ch] text-soft">Claude, Cursor and other apps that support MCP can order for {user.name.split(" ")[0]} with the same food rules.</p>
      <ol className="mt-6 space-y-6">
        <li>
          <h3 className="text-lg">1. Create your token</h3>
          <p className="mt-1 text-[0.9375rem] text-soft">It gives access to your cart and orders, so keep it private.</p>
          {token ? (
            <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-pista-soft py-2 pr-2 pl-3.5">
              <code className="min-w-0 flex-1 font-mono text-sm [overflow-wrap:anywhere]">{token}</code>
              <CopyButton text={token} />
            </div>
          ) : (
            <button type="button" className="btn btn-primary mt-3" onClick={createToken} disabled={loading}>
              {loading && <LoaderCircle size={17} className="animate-spin" />}
              Create token
            </button>
          )}
          {error && (
            <p role="alert" className="mt-2.5 text-danger">
              {error}
            </p>
          )}
        </li>
        <li>
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg">2. Add this to your app’s MCP settings</h3>
            <CopyButton text={config} />
          </div>
          <pre className="thin-bar mt-2 overflow-x-auto rounded-xl bg-sunken p-4 font-mono text-[0.8125rem] leading-relaxed">{config}</pre>
        </li>
      </ol>
      <details className="group mt-6 border-t border-line pt-4">
        <summary className="min-h-9 cursor-pointer font-semibold text-rose-text">Test it with MCP Inspector</summary>
        <p className="mt-2 text-soft">
          Run <code className="rounded bg-sunken px-1.5 py-0.5 font-mono text-sm text-ink">npx @modelcontextprotocol/inspector</code>, choose Streamable HTTP, paste <code className="rounded bg-sunken px-1.5 py-0.5 font-mono text-sm text-ink [overflow-wrap:anywhere]">{endpoint}</code> and add your token as an Authorization header.
        </p>
      </details>
      <p className="mt-4 rounded-xl bg-kesar-soft px-3.5 py-2.5 text-[0.9375rem] text-kesar">Here, Genie waits for your yes. Other apps must ask you themselves, because Twiggy can only check that the order was previewed.</p>
    </Modal>
  );
}

import { PACK_NAME, giftText, withGift } from "../net/gift-apply";
export { giftText, withGift } from "../net/gift-apply";
import { AdminPlayerPicker, editionLabel, useAwardPool } from "../admin/AdminPlayerPicker";
import {
  BUILTIN_REWARDS,
  rewardPresets,
  saveRewardPreset,
  actionHistory,
  rememberAction,
} from "../admin/rewards";
import { myPubkey } from "../net/nostr";
import { shuffle, trueRand } from "../engine/rng";
import { AdminHome, PackStudio, ProgressEditor } from "../admin/AdminStudio";
import { snapshotPack } from "../admin/catalog";
// The admin panel (Settings, at the bottom): behind a password. Tools for this phone's game (coins,
// XP, boosters, Ultimate Team packs and limits, the day's Daily, missions and reward), and gifts of
// coins and packs for players: yourself, ones you pick from who's online, a few online at random, or
// everyone. Gifts go out over the relays signed with the admin's key, which comes from the password
// (src/net/gifts.ts): the page's code is public, so only the matching public key is kept in it.
import React, { useEffect, useState } from "react";
import { BOOSTER_NAMES, levelInfo } from "../engine/economy";
import { pickFor, SPORT, SPORT_NAME } from "../engine/sport";
import { BOOSTERS } from "../engine/types";
import { newId, type Profile } from "../lib/profile";
import { sfx } from "../lib/sound";
import {
  adminKey,
  contentOf,
  GIFT_PACKS,
  type GiftContent,
  type GiftPack,
  MAX_GIFT_COINS,
  MAX_GIFT_PACKS,
  prepareGift,
  giftEvent,
  giftOf,
} from "../net/gifts";
import { onRoster, type OnlinePlayer } from "../net/match";
import { NET_ON } from "../net/nostr";
import { packDefs } from "../ut/packs";
import { MATCH_PACKS, type MatchPack } from "../ut/match-packs";
import { PackArt } from "../ut/PackArt";
import { Sheet } from "./common";

/** the admin's key, kept for the rest of the visit */
const KEY = "ps-admin";
/** wrong tries in a row before a wait, and the wait */
const TRIES = 5;
const WAIT_MS = 30000;
const MAX_COINS = 99_999_999;

const hex = (b: Uint8Array) =>
  Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (h: string) =>
  new Uint8Array(h.match(/.{2}/g)!.map((x) => parseInt(x, 16)));

function savedKey(): Uint8Array | null {
  try {
    const h = sessionStorage.getItem(KEY);
    return h && /^[0-9a-f]{64}$/.test(h) ? unhex(h) : null;
  } catch {
    return null;
  }
}

function remember(sk: Uint8Array | null) {
  try {
    if (sk) sessionStorage.setItem(KEY, hex(sk));
    else sessionStorage.removeItem(KEY);
  } catch {
    // no storage: unlocked until the sheet closes
  }
}

let fails = 0;
let waitUntil = 0;

type To = "me" | "pick" | "random" | "all";
// Match the leaderboard's short tag for people with the same display name.
const playerTag = (o: OnlinePlayer) => o.name + " #" + o.pubkey.slice(0, 4);
const packWrapper: Partial<Record<GiftPack, string>> = { squad: "admin-squad", iconteam: "admin-icon-team" };
type Delivery = {
  draft: string;
  who: string;
  count: number;
  publish: ReturnType<typeof prepareGift>;
};

export function AdminSheet({
  profile,
  update,
  onToast,
  onClose,
}: {
  profile: Profile;
  update: (fn: (p: Profile) => Profile) => void;
  onToast: (t: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState("overview");
  const [shortcut, setShortcut] = useState<{ kind: MatchPack }>();
  const panel = React.useRef<HTMLDivElement>(null);
  const goTab = (next: string) => {
    setTab(next);
    panel.current?.closest(".sheet")?.scrollTo({ top: 0 });
  };
  const [sk, setSk] = useState(savedKey);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const [checking, setChecking] = useState(false);
  const [coins, setCoins] = useState("");
  const secure = typeof crypto !== "undefined" && !!crypto.subtle;

  const tryUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checking) return;
    if (Date.now() < waitUntil)
      return setMsg("Too many tries. Wait a few seconds.");
    setChecking(true);
    const key = await adminKey(pw).catch(() => null);
    setChecking(false);
    if (!key) {
      sfx.nope();
      setPw("");
      if (++fails >= TRIES) {
        fails = 0;
        waitUntil = Date.now() + WAIT_MS;
        return setMsg("Too many tries. Wait 30 seconds.");
      }
      return setMsg("Wrong password.");
    }
    fails = 0;
    sfx.select();
    remember(key);
    setSk(key);
    setMsg("");
  };

  /** Make a change and say what it did. */
  const act = (text: string, fn: (p: Profile) => Profile) => {
    sfx.coin();
    update(fn);
    onToast(text);
  };
  const amount = () => {
    const n = Math.floor(Number(coins));
    return coins.trim() !== "" && Number.isFinite(n)
      ? Math.max(0, Math.min(MAX_COINS, n))
      : null;
  };
  const addCoins = (n: number) =>
    act("+" + n.toLocaleString("en-US") + " coins", (p) => ({
      ...p,
      coins: Math.min(MAX_COINS, p.coins + n),
    }));
  const lv = levelInfo(profile.xp);
  // (a position pack is bought for a position: not one to hand out blind)
  const packs = Object.values(packDefs(SPORT)).filter(
    (d) => d.kind !== "position",
  );
  const pending = profile.ut.packs.length;

  return (
    <Sheet label="Admin" onClose={onClose}>
      {(close) =>
        !sk ? (
          <form className="admin" onSubmit={tryUnlock}>
            <h2 className="disp">Admin</h2>
            {secure ? (
              <>
                <label className="admin-pw">
                  <span className="eyebrow">Password</span>
                  <input
                    type="password"
                    value={pw}
                    onChange={(e) => (setPw(e.target.value), setMsg(""))}
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    autoFocus
                  />
                </label>
                {msg && <p className="admin-msg">{msg}</p>}
                <div className="btnrow">
                  <button type="button" className="btn" onClick={() => close()}>
                    CANCEL
                  </button>
                  <button
                    type="submit"
                    className="btn primary"
                    disabled={!pw || checking}
                  >
                    {checking ? "CHECKING…" : "UNLOCK"}
                  </button>
                </div>
              </>
            ) : (
              <p className="note">
                The admin panel needs the game’s secure (https) address.
              </p>
            )}
          </form>
        ) : (
          <div className="admin" ref={panel}>
            <div className="adm-chrome">
              <div className="adm-top">
                <h2 className="disp">CONTROL ROOM</h2>
                <span>{SPORT_NAME[SPORT]}</span>
              </div>
              <div
                className="admin-nav"
                role="group"
                aria-label="Admin sections"
              >
                {["overview", "players", "packs", "local"].map((t) => (
                  <button
                    key={t}
                    aria-pressed={tab === t}
                    onClick={() => goTab(t)}
                  >
                    {
                      (
                        {
                          overview: "HOME",
                          packs: "STORE PACKS",
                          players: "SEND GIFTS",
                          local: "MY ACCOUNT",
                        } as Record<string, string>
                      )[t]
                    }
                  </button>
                ))}
              </div>
            </div>
            {tab === "overview" && <AdminHome profile={profile} onGo={goTab} />}
            <div hidden={tab !== "packs"}>
              <PackStudio sk={sk} onToast={onToast} active={tab === "packs"}
                onGift={(kind) => {
                  setShortcut({ kind });
                  goTab("players");
                }}
              />
            </div>
            <div hidden={tab !== "local"} className="adm-account">
              <h3 className="disp adm-page-title">My account</h3>
              <p className="adm-note">
                Changes here apply to your account. Use Send Gifts for other
                players.
              </p>
              <details className="adm-details" open>
                <summary>
                  Coins, level & boosters <span>EDIT</span>
                </summary>
                <section className="admin-sec">
                  <span className="eyebrow">
                    Your coins · {profile.coins.toLocaleString("en-US")}
                  </span>
                  <div className="admin-row">
                    {[1000, 10000, 100000].map((n) => (
                      <button
                        key={n}
                        className="btn"
                        onClick={() => addCoins(n)}
                      >
                        +{n.toLocaleString("en-US")}
                      </button>
                    ))}
                  </div>
                  <form
                    className="admin-row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const n = amount();
                      if (n === null) return;
                      addCoins(n);
                      setCoins("");
                    }}
                  >
                    <input
                      className="admin-num"
                      inputMode="numeric"
                      placeholder="Any amount"
                      value={coins}
                      onChange={(e) =>
                        setCoins(
                          e.target.value.replace(/[^\d]/g, "").slice(0, 8),
                        )
                      }
                      aria-label="Coins"
                    />
                    <button type="submit" className="btn" disabled={!coins}>
                      ADD
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={!coins}
                      onClick={() => {
                        const n = amount();
                        if (n === null) return;
                        act(
                          "Coins set to " + n.toLocaleString("en-US"),
                          (p) => ({ ...p, coins: n }),
                        );
                        setCoins("");
                      }}
                    >
                      SET
                    </button>
                  </form>
                </section>
                <section className="admin-sec">
                  <span className="eyebrow">
                    Level {lv.level} · {profile.xp.toLocaleString("en-US")} XP
                  </span>
                  <div className="admin-row">
                    <button
                      className="btn"
                      onClick={() =>
                        act("Level " + (lv.level + 1), (p) => ({
                          ...p,
                          xp: p.xp + (lv.need - lv.into),
                        }))
                      }
                    >
                      +1 LEVEL
                    </button>
                    <button
                      className="btn"
                      onClick={() =>
                        act("+1,000 XP", (p) => ({ ...p, xp: p.xp + 1000 }))
                      }
                    >
                      +1,000 XP
                    </button>
                  </div>
                </section>
                <section className="admin-sec">
                  <span className="eyebrow">
                    Boosters ·{" "}
                    {BOOSTERS.map(
                      (b) => BOOSTER_NAMES[b] + " " + profile.inventory[b],
                    ).join(" · ")}
                  </span>
                  <div className="admin-row">
                    <button
                      className="btn"
                      onClick={() =>
                        act("+5 of every booster", (p) => ({
                          ...p,
                          inventory: Object.fromEntries(
                            BOOSTERS.map((b) => [b, (p.inventory[b] ?? 0) + 5]),
                          ) as Profile["inventory"],
                        }))
                      }
                    >
                      +5 OF EACH
                    </button>
                  </div>
                </section>
              </details>
              <details className="adm-details">
                <summary>
                  Card levels <span>EDIT</span>
                </summary>
                <ProgressEditor
                  profile={profile}
                  update={update}
                  onToast={onToast}
                />
              </details>
              <details className="adm-details">
                <summary>
                  Give myself packs <span>ADD</span>
                </summary>
                <section className="admin-sec">
                  <span className="eyebrow">
                    Your Ultimate Team ({SPORT_NAME[SPORT]}) · {pending}{" "}
                    {pending === 1 ? "pack" : "packs"} waiting in the Store
                  </span>
                  <div className="admin-row">
                    {packs.map((d) => (
                      <button
                        key={d.kind}
                        className="btn"
                        onClick={() =>
                          act(
                            "A " + d.name + " is waiting in the Store",
                            (p) => ({
                              ...p,
                              ut: {
                                ...p.ut,
                                packs: [
                                  ...p.ut.packs,
                                  {
                                    id: newId(),
                                    kind: snapshotPack(SPORT, d.kind),
                                    at: Date.now(),
                                  },
                                ],
                              },
                            }),
                          )
                        }
                      >
                        +{d.name.replace(/ Pack$/, "").toUpperCase()}
                      </button>
                    ))}
                  </div>
                  <div className="admin-row">
                    {(
                      [
                        "icon",
                        ...(SPORT !== "soccer" ? ["goat"] : []),
                      ] as GiftPack[]
                    ).map((kind) => (
                      <button
                        className="btn gold"
                        key={kind}
                        onClick={() => {
                          const g = giftOf(
                            giftEvent(
                              sk,
                              [myPubkey()],
                              { coins: 0, packs: { [kind]: 1 }, note: "" },
                              newId(),
                            ),
                          );
                          if (g)
                            act(PACK_NAME[kind] + " pack added", (p) =>
                              withGift(p, g, g.id),
                            );
                          else onToast("Unlock the owner account first.");
                        }}
                      >
                        +{PACK_NAME[kind].toUpperCase()} PACK
                      </button>
                    ))}
                  </div>
                </section>
              </details>
              <details className="adm-details">
                <summary>
                  Replay & reset tools <span>OPEN</span>
                </summary>
                <p className="adm-note">
                  Replay activities and refresh their limits.
                </p>
                <section className="admin-sec">
                  <div className="admin-row">
                    <button
                      className="btn"
                      onClick={() =>
                        act("Today’s paid games reset", (p) => ({
                          ...p,
                          ut: { ...p.ut, paid: { day: "", n: 0 } },
                        }))
                      }
                    >
                      RESET PAID GAMES
                    </button>
                    <button
                      className="btn"
                      onClick={() =>
                        act("Every challenge can be done again", (p) => ({
                          ...p,
                          ut: { ...p.ut, sbc: { done: {} } },
                        }))
                      }
                    >
                      REDO CHALLENGES
                    </button>
                  </div>
                  <div className="admin-row">
                    <button
                      className="btn"
                      onClick={() =>
                        act("Squad Battles back to rung 1", (p) => ({
                          ...p,
                          ut: {
                            ...p.ut,
                            battles: { ...p.ut.battles, cleared: 0, round: 0 },
                          },
                        }))
                      }
                    >
                      RESTART LADDER
                    </button>
                  </div>
                </section>
                <section className="admin-sec">
                  <span className="eyebrow">Today</span>
                  <div className="admin-row">
                    <button
                      className="btn"
                      onClick={() =>
                        act("The Daily can be played again", (p) => ({
                          ...p,
                          daily: null,
                        }))
                      }
                    >
                      REPLAY DAILY
                    </button>
                    <button
                      className="btn"
                      onClick={() =>
                        act("Missions reset", (p) => ({ ...p, missions: null }))
                      }
                    >
                      RESET MISSIONS
                    </button>
                  </div>
                  <div className="admin-row">
                    <button
                      className="btn"
                      onClick={() =>
                        act("The daily reward can be opened again", (p) => ({
                          ...p,
                          rewardDay: null,
                        }))
                      }
                    >
                      DAILY REWARD AGAIN
                    </button>
                  </div>
                </section>
              </details>
            </div>
            <div hidden={tab !== "players"}>
              <GiftComposer
                sk={sk}
                shortcut={shortcut}
                onSelf={(g) =>
                  act("Gift added: " + giftText(g), (p) => withGift(p, g))
                }
                onToast={onToast}
              />
            </div>
            <div className="btnrow">
              <button
                className="btn"
                onClick={() => {
                  remember(null);
                  setShortcut(undefined);
                  setSk(null);
                  setPw("");
                }}
              >
                LOCK
              </button>
              <button className="btn primary" onClick={() => close()}>
                CLOSE ADMIN
              </button>
            </div>
          </div>
        )
      }
    </Sheet>
  );
}

/** Coins and packs for yourself, players you pick, a few online at random, or everyone. */
function GiftComposer({
  sk,
  onSelf,
  onToast,
  shortcut,
}: {
  sk: Uint8Array;
  onSelf: (g: GiftContent) => void;
  shortcut?: { kind: MatchPack };
  onToast: (t: string) => void;
}) {
  const [flow, setFlow] = useState(0),
    [category, setCategory] = useState("packs"),
    [sent, setSent] = useState(false);
  const [delivery, setDelivery] = useState<Delivery>();
  const giftPanel = React.useRef<HTMLElement>(null);
  const changeFlow = (next: number) => {
    setFlow(next);
    if (next < 2) {
      if (sent) setDelivery(undefined);
      setSent(false);
    }
    giftPanel.current?.closest(".sheet")?.scrollTo({ top: 0 });
  };
  const [search, setSearch] = useState(""),
    [recipient, setRecipient] = useState("");
  const [coins, setCoins] = useState("");
  const [packs, setPacks] = useState<Record<GiftPack, number>>(
    () =>
      Object.fromEntries(GIFT_PACKS.map((k) => [k, 0])) as Record<
        GiftPack,
        number
      >,
  );
  const [xp, setXp] = useState(""),
    [cardXp, setCardXp] = useState(""),
    [boosterRewards, setBoosterRewards] = useState<
      Partial<Record<(typeof BOOSTERS)[number], number>>
    >({}),
    [player, setPlayer] = useState<GiftContent["player"]>(),
    [goatCardId, setGoatCardId] = useState<string>(),
    [presetName, setPresetName] = useState(""),
    [presets, setPresets] = useState(rewardPresets),
    [history, setHistory] = useState(actionHistory);
  // Resolve the same edition for review, including when a saved preset is loaded.
  const pool = useAwardPool(category === "cards" || !!player || !!goatCardId);
  const goat = goatCardId ? pool?.base.get(goatCardId) : undefined;
  const edition = player ? pool?.base.get(player.cardId) : undefined;
  const previousGoats = React.useRef(0);
  const clearGoat = () => {
    // Selecting a GOAT adds a pack automatically. Restore only packs the
    // owner had actually added before choosing this specific edition.
    if (goatCardId) {
      const restore = Math.min(previousGoats.current, packs.goat);
      setPacks(p => ({ ...p, goat: restore }));
    }
    setGoatCardId(undefined);
  };
  const [note, setNote] = useState("");
  const [to, setTo] = useState<To>("me");
  const [online, setOnline] = useState<OnlinePlayer[]>([]);
  // A roster heartbeat can disappear while composing. Explicit selections
  // are stable by key, even if the player goes to the background.
  const [picked, setPicked] = useState(new Map<string, OnlinePlayer>());
  const [howMany, setHowMany] = useState(3);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  useEffect(
    () =>
      NET_ON ? onRoster((r) => setOnline(r.filter((o) => !o.me))) : undefined,
    [],
  );

  // Game Changers are direct, standalone gifts. Keep an ordinary in-progress
  // reward basket intact, including its note and audience, until the owner returns.
  const [direct, setDirect] = useState<{ kind: MatchPack; count: number; note: string }>();
  const regular = React.useRef<{ to: To; picked: Map<string, OnlinePlayer>; recipient: string; search: string }>();
  function startDirect(kind: MatchPack) {
    regular.current ??= { to, picked, recipient, search };
    setDirect({ kind, count: 1, note: "" });
  }
  function returnToRegular(step: number) {
    const draft = regular.current;
    if (draft) {
      setTo(draft.to);
      setPicked(draft.picked);
      setRecipient(draft.recipient);
      setSearch(draft.search);
    }
    regular.current = undefined;
    setDirect(undefined);
    changeFlow(step);
  }
  React.useLayoutEffect(() => {
    if (!shortcut) return;
    if (busy) return onToast("Finish the current gift first.");
    startDirect(shortcut.kind);
    setTo("me");
    setPicked(new Map());
    setRecipient("");
    setSearch("");
    changeFlow(0);
  }, [shortcut]);
  const gift = contentOf(direct ? {
    coins: 0, packs: { [direct.kind]: direct.count }, note: direct.note,
  } : {
    coins: Number(coins) || 0,
    packs,
    note,
    xp: Number(xp),
    cardXp: Number(cardXp),
    boosters: boosterRewards,
    player,
    goatCardId,
  });
  const n = Math.min(howMany, online.length);
  const manual = /^[a-f0-9]{64}$/i.test(recipient.trim())
    ? recipient.trim().toLowerCase()
    : null;
  const matches = online.filter(o =>
    (o.name + " " + o.pubkey).toLowerCase().includes(search.toLowerCase().trim()),
  );
  const extra = manual && !picked.has(manual) ? manual : null;
  const chosen = Array.from(picked.values());
  const targets = [...picked.keys(), ...(extra ? [extra] : [])];
  const names = [...chosen.map(playerTag), ...(extra ? [extra.slice(0, 8) + "…"] : [])];
  const count = to === "pick" ? targets.length : to === "random" ? n : to === "me" ? 1 : 0;
  const validPick = to === "pick" && count > 0 && (!recipient.trim() || !!manual);
  const singleRecipient = to === "me" || (validPick && count === 1);
  const recipientReady = direct ? singleRecipient
    : to === "pick" ? validPick : to !== "random" || count > 0;
  // Do not include roster presence, the live random sample or current catalog
  // in the draft. An unchanged retry uses the original signed event verbatim.
  const draft = JSON.stringify([gift, to, to === "pick" ? targets.slice().sort() : to === "random" ? howMany : null]);
  const attempt = delivery?.draft === draft ? delivery : undefined;
  const retry = !!attempt && !sent;
  const unresolved = !!((gift?.goatCardId && !goat) || (gift?.player && !edition));
  const ready = !!gift && !busy && !sent && (retry || (recipientReady && !unresolved));
  const label = busy
    ? "SENDING…"
    : retry
      ? "RETRY SAME GIFT"
      : to === "me"
        ? "GIVE TO ME"
        : to === "all"
          ? "SEND TO EVERYONE"
          : "SEND TO " + count + (count === 1 ? " PLAYER" : " PLAYERS");

  const send = async () => {
    if (!gift || !ready) return;
    if (to === "me") {
      if (gift.packs.goat) {
        const signed = giftOf(giftEvent(sk, [myPubkey()], gift, newId()));
        if (!signed)
          return onToast("Unlock the owner account to issue a GOAT pack.");
        setHistory(rememberAction(giftText(gift), "Me"));
        setSent(true);
        return onSelf(signed);
      }
      setHistory(rememberAction(giftText(gift), "Me"));
      setSent(true);
      return onSelf(gift);
    }
    let pending = attempt;
    if (!pending) {
      const sample = to === "random" ? shuffle(online, trueRand()).slice(0, n) : [];
      const recipients = to === "all" ? "all"
        : to === "pick" ? targets : sample.map(o => o.pubkey);
      const who = to === "all" ? "Everyone"
        : (to === "pick" ? names : sample.map(playerTag)).join(", ");
      try {
        pending = { draft, who, count, publish: prepareGift(sk, recipients, gift) };
      } catch {
        return onToast("Couldn’t prepare this gift. Check the recipient and rewards.");
      }
      setDelivery(pending);
    }
    setBusy(true);
    let ok = 0;
    try { ok = await pending.publish(); } catch { /* no confirmation */ }
    setBusy(false);
    if (!ok) {
      sfx.nope();
      return;
    }
    sfx.coin();
    const { who, count: sentCount } = pending;
    onToast(
      "Gift sent to " +
        (to === "all"
          ? "everyone"
          : sentCount + (sentCount === 1 ? " player" : " players")),
    );
    setLog((l) => [giftText(gift) + " → " + who, ...l].slice(0, 6));
    setHistory(rememberAction(giftText(gift), who));
    setSent(true);
  };

  const step = (k: GiftPack, d: number) => {
    if (k === "goat" && d < 0 && packs.goat === 1) setGoatCardId(undefined);
    setPacks((p) => ({
      ...p,
      [k]: Math.max(0, Math.min(MAX_GIFT_PACKS, p[k] + d)),
    }));
  };
  const recipientLabel = to === "me" ? "Myself"
    : to === "all" ? "Everyone"
    : to === "random" ? count + (count === 1 ? " random online player" : " random online players")
    : names.join(", ") || "Choose players";
  const lines = gift
    ? [
        ...(gift.coins ? [gift.coins.toLocaleString() + " coins"] : []),
        ...GIFT_PACKS.filter((k) => gift.packs[k]).map(
          (k) => gift.packs[k] + " × " + PACK_NAME[k] + " pack" +
            (k === "goat" && goat ? " · " + editionLabel(goat) : ""),
        ),
        ...(gift.player ? [gift.player.count + " × " + (edition ? editionLabel(edition) : gift.player.name)] : []),
        ...(gift.xp ? [gift.xp.toLocaleString() + " account XP"] : []),
        ...(gift.cardXp ? [gift.cardXp + " XP per equipped card"] : []),
        ...BOOSTERS.filter((b) => gift.boosters?.[b]).map(
          (b) => gift.boosters![b] + " × " + BOOSTER_NAMES[b] + " booster",
        ),
      ]
    : [];
  return (
    <section className={"admin-sec admin-gift" + (direct ? " adm-direct-flow" : "")} ref={giftPanel}>
      {direct ? (
        <div className="adm-context adm-direct-heading">
          <h3 className="disp adm-page-title">Gift {PACK_NAME[direct.kind]}</h3>
          <button disabled={busy} onClick={() => returnToRegular(0)}>REGULAR GIFTS</button>
        </div>
      ) : <h3 className="disp adm-page-title">Send a gift</h3>}
      <nav className="adm-steps" aria-label="Gift steps">
        {["Recipients", "Rewards", "Review"].map((name, i) => (
          <button
            key={name}
            aria-current={flow === i ? "step" : undefined}
            disabled={busy || (i > 0 && !recipientReady && !retry) || (i === 2 && !gift)}
            onClick={() => changeFlow(i)}
          >
            <b>{i + 1}</b>
            {name}
          </button>
        ))}
      </nav>
      <div hidden={flow !== 0}>
        <h4 className="adm-step-title">Who is this for?</h4>
        <span className="seg admin-to" role="group" aria-label="Send to">
          {(NET_ON
            ? (direct ? ["me", "pick"] as To[] : ["me", "pick", "random", "all"] as To[])
            : (["me"] as To[])
          ).map((k) => (
            <button
              key={k}
              className={to === k ? "on" : ""}
              aria-pressed={to === k}
              onClick={() => setTo(k)}
            >
              {k === "me"
                ? "MYSELF"
                : k === "pick"
                  ? direct ? "ONE PLAYER" : "CHOOSE PLAYERS"
                  : k === "random"
                    ? "RANDOM ONLINE"
                    : "EVERYONE"}
            </button>
          ))}
        </span>
        {to === "pick" && (
          <div className="admin-studio">
            <label>
              Find online player
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name or public key"
              />
            </label>
            <details className="adm-details">
              <summary>
                Send to an offline player <span>ADD KEY</span>
              </summary>{" "}
              <label>
                Offline player public key
                <input
                  value={recipient}
                  onChange={(e) => {
                    setRecipient(e.target.value);
                    if (direct) setPicked(new Map());
                  }}
                  placeholder="64-character public key"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </label>
              {recipient.trim() && !manual && (
                <p>Enter the full 64-character hexadecimal public key.</p>
              )}
            </details>
          </div>
        )}
        {to === "pick" && online.length > 0 && !matches.length &&
          <p className="adm-note">No online matches. Try another name or public key.</p>}
        {to === "pick" &&
          (online.length ? (
            <div className="admin-online">
              {matches.map((o) => (
                  <button
                    key={o.pubkey}
                    className={
                      "admin-player" + (picked.has(o.pubkey) ? " on" : "")
                    }
                    aria-pressed={picked.has(o.pubkey)}
                    onClick={() => {
                      if (direct) {
                        setRecipient("");
                        setPicked(picked.has(o.pubkey) ? new Map() : new Map([[o.pubkey, o]]));
                        return;
                      }
                      setPicked((s) => {
                        const next = new Map(s);
                        if (next.has(o.pubkey)) next.delete(o.pubkey);
                        else next.set(o.pubkey, o);
                        return next;
                      });
                    }}
                  >
                    <b>{o.name} <span>#{o.pubkey.slice(0, 4)}</span></b>
                    <small>
                      {pickFor(o.sport, {
                        nba: "Basketball",
                        nfl: "Football",
                        soccer: "Soccer",
                      })}{" "}
                      ·{" "}
                      {o.st === "match"
                        ? "in a match"
                        : o.st === "queue"
                          ? "searching"
                          : "in the menus"}
                    </small>
                  </button>
                ))}
            </div>
          ) : !count ? (
            <p className="adm-note">Nobody else is online. You can enter a player’s public key above.</p>
          ) : null)}
        {to === "random" && (
          <div className="admin-row admin-random">
            <button
              className="chip"
              onClick={() => setHowMany((h) => Math.max(1, h - 1))}
              aria-label="Fewer"
            >
              −
            </button>
            <b className="num">{n}</b>
            <button
              className="chip"
              onClick={() =>
                setHowMany((h) => Math.min(Math.max(1, online.length), h + 1))
              }
              aria-label="More"
            >
              +
            </button>
            <span className="note">
              of {online.length} online now, picked at random
            </span>
          </div>
        )}
        {to === "all" && (
          <p className="note">
            Every player who opens the game in the next two weeks gets it, once.
          </p>
        )}
        {to === "pick" && count > 0 && (
          <div className="adm-picked">
            <span className="eyebrow">Selected · {count}</span>
            {targets.map((key, i) => (
              <button key={key} aria-label={"Remove " + names[i]} onClick={() => {
                if (manual === key) setRecipient("");
                setPicked(p => { const next = new Map(p); next.delete(key); return next; });
              }}>
                {names[i]}
                {picked.has(key) && !online.some(o => o.pubkey === key) && " · Offline"}
                <b aria-hidden="true">×</b>
              </button>
            ))}
          </div>
        )}

        <button
          className="btn gold"
          disabled={!recipientReady || busy}
          onClick={() => changeFlow(1)}
        >
          {direct ? "CHOOSE QUANTITY" : "CHOOSE REWARDS"}
        </button>
      </div>
      <div hidden={flow !== 1}>
        <div className="adm-context">
          <span>
            To: <b>{recipientLabel}</b>
          </span>
          <button onClick={() => changeFlow(0)}>CHANGE</button>
        </div>
        {direct ? (
          <div className="adm-direct">
            <div className="admin-pack">
              <PackArt kind={direct.kind} label={PACK_NAME[direct.kind].toUpperCase()} sport={SPORT} small />
              <b>{PACK_NAME[direct.kind]}</b>
              <button className="chip" disabled={direct.count <= 1}
                aria-label={"One less " + PACK_NAME[direct.kind] + " pack"}
                onClick={() => setDirect({ ...direct, count: direct.count - 1 })}>−</button>
              <i className="num">{direct.count}</i>
              <button className="chip" disabled={direct.count >= MAX_GIFT_PACKS}
                aria-label={"One more " + PACK_NAME[direct.kind] + " pack"}
                onClick={() => setDirect({ ...direct, count: direct.count + 1 })}>+</button>
            </div>
            <p className="adm-note">{packDefs(SPORT)[direct.kind].blurb}.</p>
          </div>
        ) : (
        <>
        <h4 className="adm-step-title">What would you like to give?</h4>
        <div
          className="adm-categories"
          role="group"
          aria-label="Reward categories"
        >
          {[
            ["packs", "Packs"],
            ["cards", "Player cards"],
            ["progress", "Coins, XP & boosters"],
            ["bundles", "Reward bundles"],
          ].map(([id, name]) => (
            <button
              key={id}
              aria-pressed={category === id}
              onClick={() => setCategory(id)}
            >
              {name}
            </button>
          ))}
        </div>
        <div hidden={category !== "packs"}>
          {" "}
          {[
            {
              title: "Special packs",
              kinds: ["goat", "icon", "squad", "iconteam"],
            },
            {
              title: "Club Collection packs",
              kinds: ["roster", "captains", "dynasty"],
            },
            {
              title: "Classic & premium packs",
              kinds: [
                "bronze",
                "silver",
                "gold",
                "premium",
                "elite",
                "jumbo",
                "standout",
              ],
            },
          ].map((group, i) => (
            <details
              className="adm-details adm-pack-group"
              key={group.title}
              open={i === 0 || undefined}
            >
              <summary>
                {group.title}
                <span>
                  {group.kinds.reduce(
                    (sum, k) => sum + packs[k as GiftPack],
                    0,
                  ) || "ADD"}
                </span>
              </summary>
              <div className="admin-packs">
                {(group.kinds as GiftPack[])
                  .filter((k) => k !== "goat" || SPORT !== "soccer")
                  .map((k) => (
                    <span key={k} className="admin-pack">
                      <PackArt kind={packWrapper[k] ?? k}
                        label={PACK_NAME[k].toUpperCase()} sport={SPORT} small />
                      <b>{PACK_NAME[k]}{k === "goat" && goat && <small>{goat.line.name}</small>}</b>
                      <button
                        className="chip"
                        onClick={() => step(k, -1)}
                        aria-label={"One less " + PACK_NAME[k] + " pack"}
                        disabled={!packs[k]}
                      >
                        −
                      </button>
                      <i className="num">{packs[k]}</i>
                      <button
                        className="chip"
                        disabled={packs[k] >= MAX_GIFT_PACKS}
                        onClick={() => step(k, 1)}
                        aria-label={"One more " + PACK_NAME[k] + " pack"}
                      >
                        +
                      </button>
                    </span>
                  ))}
              </div>
            </details>
          ))}
          <div className="adm-direct-choice">
            <span className="eyebrow">GAME CHANGERS</span>
            <p className="adm-note">Send separately to yourself or one player. Your regular rewards stay here.</p>
            {MATCH_PACKS.map((kind) => (
              <button key={kind} className="btn"
                disabled={!singleRecipient}
                onClick={() => startDirect(kind)}>
                {PACK_NAME[kind]}
              </button>
            ))}
          </div>
        </div>
        <div hidden={category !== "cards"}>
          {" "}
          <details className="adm-details" open>
            <summary>
              Choose a specific player <span>SEARCH</span>
            </summary>
            <AdminPlayerPicker
              pool={category === "cards" ? pool : undefined}
              selected={goatCardId ?? player?.cardId}
              onSelect={(c) => {
                if (c.tier === "goat") {
                  if (!goatCardId) previousGoats.current = packs.goat;
                  setGoatCardId(c.line.id);
                  setPacks((p) => ({ ...p, goat: Math.max(1, p.goat) }));
                  setPlayer(undefined);
                } else {
                  setPlayer({ cardId: c.line.id, name: c.line.name, count: 1 });
                  clearGoat();
                }
                onToast(c.line.name + " selected.");
              }}
            />
            {player && (
              <div className="admin-studio">
                <p>Selected · {edition ? editionLabel(edition) : player.name}</p>
                <label>
                  Copies to give
                  <input
                    aria-label="Player reward copies"
                    type="number"
                    min={1}
                    max={50}
                    value={player.count}
                    onChange={(e) =>
                      setPlayer((p) =>
                        p ? { ...p, count: Number(e.target.value) } : undefined,
                      )
                    }
                  />
                </label>
                <button className="btn" onClick={() => setPlayer(undefined)}>
                  CLEAR PLAYER
                </button>
              </div>
            )}
            {goatCardId && (
              <p className="adm-note">
                {goat ? editionLabel(goat) : "GOAT"} selected. The GOAT packs will award
                that edition, each with its own registry serial.
                <button
                  className="adm-quiet"
                  onClick={clearGoat}
                >
                  CLEAR GOAT SELECTION
                </button>
              </p>
            )}
          </details>
        </div>
        <div hidden={category !== "progress"}>
          <label className="adm-input-label">Coins</label>{" "}
          <input
            className="admin-num"
            inputMode="numeric"
            placeholder="Coins (any amount)"
            value={coins}
            onChange={(e) =>
              setCoins(
                String(
                  Math.min(
                    MAX_GIFT_COINS,
                    Number(e.target.value.replace(/[^\d]/g, "").slice(0, 8)) ||
                      0,
                  ) || "",
                ),
              )
            }
            aria-label="Gift coins"
          />
          <details className="adm-details" open>
            <summary>
              XP & boosters <span>EDIT</span>
            </summary>
            <div className="admin-studio">
              <label>
                Account XP
                <input
                  aria-label="Gift account XP"
                  type="number"
                  min={0}
                  max={100000}
                  value={xp}
                  onChange={(e) => setXp(e.target.value)}
                />
              </label>
              <label>
                XP for each equipped card
                <input
                  aria-label="Gift squad card XP"
                  type="number"
                  min={0}
                  max={700}
                  value={cardXp}
                  onChange={(e) => setCardXp(e.target.value)}
                />
              </label>
              <p>
                Training applies to the recipient’s equipped squad, up to the
                existing level cap.
              </p>
              <div className="admin-recipe">
                {BOOSTERS.map((b) => (
                  <label key={b}>
                    {BOOSTER_NAMES[b]} boosters
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={boosterRewards[b] ?? 0}
                      onChange={(e) =>
                        setBoosterRewards((v) => ({
                          ...v,
                          [b]: Number(e.target.value),
                        }))
                      }
                    />
                  </label>
                ))}
              </div>
            </div>
          </details>
        </div>
        <div hidden={category !== "bundles"}>
          <p className="adm-note">
            Choose a bundle to fill your rewards. You can customize it before
            sending.
          </p>{" "}
          <div className="adm-presets">
            {[
              ...BUILTIN_REWARDS,
              ...(SPORT !== "soccer"
                ? [
                    {
                      name: "GOAT Bundle",
                      gift: {
                        coins: 5000,
                        packs: { goat: 1, icon: 1 },
                        note: "An all-time reward.",
                      },
                    },
                  ]
                : []),
              ...presets,
            ].map((r, i) => (
              <button
                key={i}
                onClick={() => {
                  const g = contentOf(r.gift);
                  if (!g) return;
                  setCoins(String(g.coins || ""));
                  setPacks(
                    Object.fromEntries(
                      GIFT_PACKS.map((k) => [k, g.packs[k] ?? 0]),
                    ) as Record<GiftPack, number>,
                  );
                  setXp(String(g.xp ?? ""));
                  setCardXp(String(g.cardXp ?? ""));
                  setBoosterRewards(g.boosters ?? {});
                  setNote(g.note);
                  setPlayer(g.player);
                  previousGoats.current = 0;
                  setGoatCardId(g.packs.goat ? g.goatCardId : undefined);
                }}
              >
                {r.name}
              </button>
            ))}
          </div>
          <details className="adm-details">
            <summary>
              Save a reward preset <span>SAVE</span>
            </summary>
            <div className="admin-studio">
              <label>
                Preset name
                <input
                  value={presetName}
                  maxLength={28}
                  onChange={(e) => setPresetName(e.target.value)}
                />
              </label>
              <button
                className="btn"
                disabled={!gift || !presetName.trim()}
                onClick={() => {
                  if (gift) {
                    setPresets(saveRewardPreset(presetName, gift));
                    setPresetName("");
                    onToast("Reward preset saved.");
                  }
                }}
              >
                SAVE CURRENT REWARDS
              </button>
            </div>
          </details>
        </div>
        </>
        )}
        <details className="adm-details adm-selection">
          <summary>
            Selected rewards <span>{lines.length}</span>
          </summary>
          {gift ? (
            <ul>
              {lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          ) : (
            <p className="adm-note">No rewards selected yet.</p>
          )}
        </details>
        <button
          className="btn gold"
          disabled={!gift || (!recipientReady && !retry) || busy}
          onClick={() => changeFlow(2)}
        >
          REVIEW GIFT
        </button>
        <button
          className="adm-quiet"
          onClick={() => {
            if (direct) {
              returnToRegular(1);
              return;
            }
            setCoins("");
            setPacks(
              Object.fromEntries(GIFT_PACKS.map((k) => [k, 0])) as Record<
                GiftPack,
                number
              >,
            );
            setXp("");
            setCardXp("");
            setBoosterRewards({});
            setPlayer(undefined);
            setGoatCardId(undefined);
            setNote("");
          }}
        >
          {direct ? "BACK TO REGULAR REWARDS" : "CLEAR REWARDS"}
        </button>
      </div>
      <div hidden={flow !== 2}>
        <h4 className="adm-step-title">
          {sent ? "Gift complete" : "Review your gift"}
        </h4>
        <div className="adm-gift-review">
          <span className="eyebrow">RECIPIENTS</span>
          <b>{attempt?.who ?? recipientLabel}</b>
          <span className="eyebrow">REWARDS</span>
          <ul>
            {lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
        <input
          className="admin-num"
          placeholder="A note with it (optional)"
          disabled={busy || sent}
          maxLength={140}
          value={direct?.note ?? note}
          onChange={(e) => direct ? setDirect({ ...direct, note: e.target.value }) : setNote(e.target.value)}
          aria-label="Note"
        />
        {!sent && !busy && delivery && (
          <p className="adm-delivery" role="status">
            {retry
              ? "Delivery unconfirmed. The original may still arrive. Retrying keeps the same gift ID."
              : "The previous gift may still arrive. Sending these changes creates a new gift."}
          </p>
        )}
        {!sent && !delivery && to !== "me" && (direct || gift?.goatCardId || gift?.packs.goat || gift?.player) && (
          <p className="adm-note">
            {direct ? "The player must open " : "Recipients must open "}{SPORT_NAME[SPORT]}{direct ? " on the updated app" : ""} within 14 days.
          </p>
        )}
        {unresolved && !retry && !sent && (
          <p className="adm-delivery" role="status">
            {pool === undefined ? "Loading the selected edition…" : "Edition unavailable. Check Player cards before sending."}
          </p>
        )}

        {sent ? (
          <>
            <p className="adm-success" role="status">
              {to === "me"
                ? "Rewards added to your account. Open packs in Ultimate Team → Store."
                : "Gift accepted by the relays. Players can collect it when they open the game."}
            </p>
            <button className="btn gold" onClick={() => changeFlow(1)}>
              EDIT / SEND ANOTHER
            </button>
          </>
        ) : (
          <button className="btn gold" disabled={!ready} onClick={send}>
            {label}
          </button>
        )}
        <button
          className="adm-quiet"
          disabled={busy}
          onClick={() => changeFlow(1)}
        >
          BACK TO REWARDS
        </button>
      </div>
      <details className="adm-details">
        <summary>
          Gift history <span>{history.length}</span>
        </summary>
        {history.length ? (
          history.map((h) => (
            <p className="adm-note" key={h.id}>
              <b>{h.who}</b> · {new Date(h.at).toLocaleString()}
              <br />
              {h.summary}
            </p>
          ))
        ) : (
          <p className="adm-note">
            Your recent gifts will appear here. Sent means accepted by the
            relays, not a confirmed player claim.
          </p>
        )}
      </details>
      {log.length > 0 && (
        <div className="admin-log">
          {log.map((l, i) => (
            <small key={i}>{l}</small>
          ))}
        </div>
      )}
    </section>
  );
}

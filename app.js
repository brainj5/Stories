// vip.js: Stories From Beyond VIP front end
// Display only. Every real check (VIP status, gifts, cosmetics, Ink) happens on the server.
//
// Setup on any page that needs VIP:
//   <link rel="stylesheet" href="vip.css">
//   <script src="vip.js"></script>
//   await VIP.init(supabaseClient);   // your existing Supabase client

const VIP = (() => {
  let sb = null;
  let status = { is_vip: false, is_official: false, in_grace: false, level: "none" };
  let audio = null;

  const PRICE_LABEL = "$9.99/month";

  const GIFTS = {
    bookmark: { name: "Gilded Bookmark", price: 99 },
    seal: { name: "Wax Seal", price: 299 },
    quill: { name: "Golden Quill", price: 799 },
    book: { name: "First Edition", price: 1999 },
    library: { name: "The Grand Library", price: 4999 },
  };

  const FRAME_MONTHS = { none: 0, bronze: 1, silver: 3, gold: 6, amethyst: 12 };

  // ---------------------------------------------------------------
  // Status
  // ---------------------------------------------------------------
  async function init(client) {
    sb = client;
    await refresh();
    await handleCheckoutReturn();
    bindLocks(document);
    return status;
  }

  async function refresh() {
    const { data: sessionData } = await sb.auth.getSession();
    if (!sessionData.session) {
      status = { is_vip: false, is_official: false, in_grace: false, level: "none" };
    } else {
      const { data, error } = await sb.rpc("my_vip_status");
      if (!error && data) status = data;
    }
    document.documentElement.classList.toggle("is-vip", !!status.is_vip);
    return status;
  }

  function isVip() {
    return !!status.is_vip;
  }

  function getStatus() {
    return { ...status };
  }

  // After Stripe sends them back, wait for the webhook to mark them VIP
  async function handleCheckoutReturn() {
    const params = new URLSearchParams(location.search);
    if (params.get("status") !== "success") return;
    for (let i = 0; i < 10 && !isVip(); i++) {
      await new Promise((r) => setTimeout(r, 1500));
      await refresh();
    }
    toast(isVip()
      ? "Welcome to VIP! Your 800 Ink is on its way."
      : "Payment received. Your VIP will turn on in a moment, try refreshing shortly.");
    history.replaceState(null, "", location.pathname);
  }

  // ---------------------------------------------------------------
  // Checkout and portal
  // ---------------------------------------------------------------
  async function errorCode(error) {
    try {
      const body = await error.context.json();
      return body.error;
    } catch (_) {
      return null;
    }
  }

  async function startCheckout(button) {
    const { data: sessionData } = await sb.auth.getSession();
    if (!sessionData.session) {
      toast("Sign in first to become a VIP.");
      return;
    }
    if (button) button.disabled = true;
    const { data, error } = await sb.functions.invoke("create-vip-checkout", { method: "POST" });
    if (button) button.disabled = false;

    if (error) {
      const code = await errorCode(error);
      if (code === "ALREADY_VIP") return openPortal();
      toast("Couldn't start checkout. Please try again.");
      return;
    }
    if (data && data.url) location.href = data.url;
  }

  async function openPortal() {
    const { data, error } = await sb.functions.invoke("vip-portal", { method: "POST" });
    if (error || !data || !data.url) {
      toast("Couldn't open your billing page. Please try again.");
      return;
    }
    location.href = data.url;
  }

  // ---------------------------------------------------------------
  // Upsell modal
  // ---------------------------------------------------------------
  function showUpsell(options) {
    const opts = options || {};
    closeUpsell();

    const backdrop = document.createElement("div");
    backdrop.className = "vip-modal-backdrop";
    backdrop.id = "vip-upsell";

    const modal = document.createElement("div");
    modal.className = "vip-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "vip-upsell-title");

    const kicker = document.createElement("div");
    kicker.className = "vip-modal-kicker";
    kicker.textContent = opts.kicker || "VIP ONLY";

    const title = document.createElement("h2");
    title.className = "vip-modal-title";
    title.id = "vip-upsell-title";
    title.textContent = opts.title || "This is a VIP feature";

    const text = document.createElement("p");
    text.className = "vip-modal-text";
    text.textContent = opts.text || "VIP members get 800 Ink every month, all five VIP gifts, bonus Ink on big packs and profile customization.";

    const buy = document.createElement("button");
    buy.className = "vip-modal-buy";
    buy.type = "button";
    buy.textContent = "Become a VIP · " + PRICE_LABEL;
    buy.addEventListener("click", () => startCheckout(buy));

    const close = document.createElement("button");
    close.className = "vip-modal-close";
    close.type = "button";
    close.textContent = "Not now";
    close.addEventListener("click", closeUpsell);

    modal.append(kicker, title, text, buy, close);
    backdrop.append(modal);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeUpsell();
    });
    backdrop.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeUpsell();
    });
    document.body.append(backdrop);
    buy.focus();
  }

  function closeUpsell() {
    const old = document.getElementById("vip-upsell");
    if (old) old.remove();
  }

  // Use before any VIP-only action. Returns true if allowed.
  function requireVip(title, text) {
    if (isVip()) return true;
    showUpsell({ title, text });
    return false;
  }

  // Anything with data-vip-only (gift buttons) or data-vip-feature (customization)
  // stays visible to everyone but opens the upsell for non-VIP users.
  function bindLocks(root) {
    root.addEventListener("click", (e) => {
      const el = e.target.closest("[data-vip-only], [data-vip-feature]");
      if (!el || isVip()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (el.hasAttribute("data-vip-only")) {
        const gift = GIFTS[el.dataset.vipOnly];
        showUpsell({
          kicker: "VIP GIFT",
          title: (gift ? gift.name : "This gift") + " is a VIP gift",
        });
      } else {
        showUpsell({
          kicker: "VIP FEATURE",
          title: "Profile customization is for VIP members",
          text: "Get name colors, avatar frames, banners and reading themes, plus 800 Ink every month and all five VIP gifts.",
        });
      }
    }, true);
  }

  // ---------------------------------------------------------------
  // Ink store helper
  // pack = { price_cents, base, amount }  e.g. { 999, 1000, 1050 }
  // ---------------------------------------------------------------
  function inkPackDisplay(pack) {
    const vipBonus = isVip() && pack.price_cents >= 1999 ? Math.floor(pack.amount * 0.1) : 0;
    const total = pack.amount + vipBonus;
    return {
      crossedOut: total !== pack.base ? (vipBonus ? pack.amount : pack.base) : null,
      total,
      vipBonus,
    };
  }

  // ---------------------------------------------------------------
  // Profile cosmetics
  // ---------------------------------------------------------------
  function isOfficial() {
    return !!status.is_official;
  }

  function canUseFrame(frameId) {
    if (!(frameId in FRAME_MONTHS)) return false;
    if (isOfficial()) return true;
    return (status.loyalty_months || 0) >= FRAME_MONTHS[frameId];
  }

  async function saveCosmetics(choice) {
    if (!requireVip("Profile customization is for VIP members")) return false;
    const { error } = await sb.rpc("set_profile_cosmetics", {
      p_name_color: choice.name_color ?? null,
      p_frame_id: choice.frame_id ?? null,
      p_banner_id: choice.banner_id ?? null,
      p_reading_theme: choice.reading_theme ?? null,
    });
    if (error) {
      const messages = {
        VIP_REQUIRED: "Your VIP isn't active.",
        FRAME_LOCKED: "That frame unlocks at a higher loyalty level.",
      };
      const key = Object.keys(messages).find((k) => (error.message || "").includes(k));
      toast(key ? messages[key] : "Couldn't save your changes.");
      return false;
    }
    toast("Saved!");
    return true;
  }

  // Load public flair for many users at once (e.g. a comment list)
  async function loadFlair(userIds) {
    const unique = [...new Set(userIds)].filter(Boolean);
    if (!unique.length) return {};
    const { data, error } = await sb.rpc("get_flair", { p_users: unique });
    if (error || !data) return {};
    const map = {};
    data.forEach((row) => { map[row.user_id] = row; });
    return map;
  }

  // Apply flair to a name element and optional avatar element.
  // The official account gets its look but keeps its own Official badge, never VIP.
  function applyFlair(nameEl, avatarEl, flair) {
    if (!flair) return;
    if (flair.name_color) nameEl.classList.add("name-" + flair.name_color);
    if (avatarEl && flair.frame_id && flair.frame_id !== "none") {
      avatarEl.classList.add("frame-" + flair.frame_id);
    }
    if (flair.show_vip_badge && !nameEl.parentElement.querySelector(".vip-badge")) {
      const badge = document.createElement("span");
      badge.className = "vip-badge";
      badge.textContent = "VIP";
      nameEl.after(" ", badge);
    }
  }

  // ---------------------------------------------------------------
  // Sound effects (generated in the browser, no audio files needed)
  // ---------------------------------------------------------------
  function soundOn() {
    try {
      return localStorage.getItem("sfb_gift_sound") !== "off";
    } catch (_) {
      return true;
    }
  }

  function setSound(on) {
    try {
      localStorage.setItem("sfb_gift_sound", on ? "on" : "off");
    } catch (_) {
      // storage blocked, ignore
    }
  }

  function ctx() {
    if (!audio) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audio = new AC();
    }
    if (audio.state === "suspended") audio.resume();
    return audio;
  }

  function tone(freq, start, dur, type, vol) {
    const ac = ctx();
    if (!ac) return;
    const t = ac.currentTime + start;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  function noise(start, dur, freq, q, vol) {
    const ac = ctx();
    if (!ac) return;
    const t = ac.currentTime + start;
    const buffer = ac.createBuffer(1, Math.max(1, Math.floor(ac.sampleRate * dur)), ac.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buffer;
    const filter = ac.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    src.start(t);
  }

  const SOUNDS = {
    bookmark() {
      noise(0, 0.5, 2500, 0.8, 0.25);
      tone(1318, 0.9, 0.6, "sine", 0.15);
      tone(1760, 1.0, 0.8, "sine", 0.12);
    },
    seal() {
      tone(90, 0.45, 0.35, "sine", 0.5);
      noise(0.45, 0.12, 300, 1, 0.4);
      noise(0.6, 0.9, 5000, 0.5, 0.06);
      tone(523, 0.7, 0.5, "triangle", 0.1);
    },
    quill() {
      for (let i = 0; i < 12; i++) noise(i * 0.14, 0.09, 3500 + (i % 3) * 600, 2, 0.18);
      [784, 988, 1175, 1568].forEach((f, i) => tone(f, 1.6 + i * 0.08, 0.6, "sine", 0.1));
    },
    book() {
      tone(70, 0, 0.4, "sine", 0.5);
      noise(0.75, 0.5, 1800, 0.7, 0.15);
      [262, 330, 392, 523].forEach((f) => tone(f, 0.9, 1.8, "triangle", 0.07));
    },
    library() {
      [262, 330, 392, 523, 659, 784].forEach((f, i) => tone(f, i * 0.12, 0.5, "triangle", 0.1));
      [262, 392, 523, 659].forEach((f) => tone(f, 0.8, 2.4, "sine", 0.06));
      [1568, 2093, 2637].forEach((f, i) => tone(f, 1.3 + i * 0.1, 0.9, "sine", 0.05));
    },
  };

  // ---------------------------------------------------------------
  // Gift animations
  // ---------------------------------------------------------------
  const ART = {
    bookmark: '<svg class="vip-anim-bookmark" viewBox="0 0 80 112" aria-hidden="true"><path d="M18 4h44v92L40 78 18 96z" fill="#e6b94a"/><path d="M24 10h32v74L40 70 24 84z" fill="none" stroke="#fff2c4" stroke-width="2" opacity="0.6"/><circle cx="40" cy="32" r="8" fill="#5b3fa3"/><path d="M40 96v8" stroke="#7c5cd6" stroke-width="3"/><path d="M34 104h12l-2 6h-8z" fill="#7c5cd6"/></svg>',
    seal: '<div class="vip-anim-seal"><svg viewBox="0 0 110 110" aria-hidden="true"><path d="M55 6l9 7 11-3 4 10 11 3-1 11 8 8-6 9 3 11-10 5-2 11-11 1-7 9-9-6-10 4-5-10-11-2 1-11-8-8 6-9-3-11 10-5 2-11 11-1z" fill="#5b3fa3"/><circle cx="55" cy="55" r="32" fill="#6b4cc0" stroke="#4a3290" stroke-width="3"/><path d="M37 66h36l-4-20-9 8-5-14-5 14-9-8z" fill="#e6b94a"/><rect x="37" y="68" width="36" height="5" rx="2" fill="#e6b94a"/></svg></div>',
    quill: '<div class="vip-anim-quill"><svg class="vip-flourish" viewBox="0 0 900 200" preserveAspectRatio="none" aria-hidden="true"><path d="M20 140c80-80 140 40 220-20s120-60 200 0 140 40 220-30 140 10 220 20" fill="none" stroke="#e6b94a" stroke-width="6" stroke-linecap="round"/></svg><svg class="vip-quill" viewBox="0 0 120 116" aria-hidden="true"><path d="M96 6C70 10 46 30 34 62l-6 24 16-18C66 60 86 38 96 6z" fill="#e6b94a"/><path d="M96 6C78 26 56 48 32 80" stroke="#a67c1f" stroke-width="2" fill="none"/><path d="M28 86l-6 14" stroke="#e6b94a" stroke-width="3" stroke-linecap="round"/></svg></div>',
    book: '<div class="vip-anim-book"><div class="vip-book-glow"></div><div class="vip-book-pages"></div><div class="vip-book-cover"></div></div>',
    library: '<div class="vip-anim-library"><svg class="vip-shelf" viewBox="0 0 300 640" preserveAspectRatio="none" aria-hidden="true"><rect width="300" height="640" fill="#2a1f4d"/><path d="M0 160h300M0 320h300M0 480h300" stroke="#e6b94a" stroke-width="6"/><path d="M30 160v-70M60 160v-90M90 160v-60M150 160v-80M190 160v-70M240 160v-90M40 320v-80M80 320v-60M130 320v-90M200 320v-70M260 320v-80M30 480v-70M100 480v-90M160 480v-60M220 480v-80" stroke="#c9a2ff" stroke-width="18"/></svg><svg class="vip-shelf" viewBox="0 0 300 640" preserveAspectRatio="none" aria-hidden="true"><rect width="300" height="640" fill="#2a1f4d"/><path d="M0 160h300M0 320h300M0 480h300" stroke="#e6b94a" stroke-width="6"/><path d="M30 160v-80M80 160v-60M130 160v-90M200 160v-70M260 160v-80M40 320v-70M90 320v-90M150 320v-60M220 320v-80M60 480v-80M120 480v-70M190 480v-90M250 480v-60" stroke="#f3d27e" stroke-width="18"/></svg></div><svg class="vip-library-star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1l3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1z" fill="#e6b94a"/></svg>',
  };

  // Play a VIP gift. Call this after the server confirms the gift was sent,
  // and for everyone reading the chapter when a gift arrives.
  // opts = { senderName, anonymous }
  function playGift(giftKey, opts) {
    const gift = GIFTS[giftKey];
    if (!gift) return;
    const options = opts || {};

    const old = document.getElementById("vip-stage");
    if (old) old.remove();

    const stage = document.createElement("div");
    stage.className = "vip-stage";
    stage.id = "vip-stage";
    stage.setAttribute("role", "status");
    stage.innerHTML = ART[giftKey];

    const label = document.createElement("div");
    label.className = "vip-stage-label";
    const who = document.createElement("strong");
    who.textContent = options.anonymous ? "Someone" : (options.senderName || "A reader");
    label.append(who, " sent a " + gift.name);
    stage.append(label);

    document.body.append(stage);
    if (soundOn()) SOUNDS[giftKey]();
    setTimeout(() => stage.remove(), 3700);
  }

  // ---------------------------------------------------------------
  // Toast
  // ---------------------------------------------------------------
  function toast(message) {
    const old = document.getElementById("vip-toast");
    if (old) old.remove();
    const el = document.createElement("div");
    el.className = "vip-toast";
    el.id = "vip-toast";
    el.setAttribute("role", "status");
    el.textContent = message;
    document.body.append(el);
    setTimeout(() => el.remove(), 4000);
  }

  return {
    GIFTS,
    init,
    refresh,
    isVip,
    isOfficial,
    getStatus,
    startCheckout,
    openPortal,
    showUpsell,
    closeUpsell,
    requireVip,
    inkPackDisplay,
    canUseFrame,
    saveCosmetics,
    loadFlair,
    applyFlair,
    playGift,
    soundOn,
    setSound,
    toast,
  };
})();

window.VIP = VIP;

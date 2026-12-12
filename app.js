(() => {
  'use strict';

  /* 1. Utilities ---------------------------------------------------------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36);
  const now = () => Date.now();
  const DAY = 86400000;
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const slugify = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'untitled';
  /* Parse HTML into a detached document that never runs scripts or loads images.
     (A div made with document.createElement would run onerror="" handlers in chapter text.) */
  const inert = (html) => new DOMParser().parseFromString(String(html ?? ''), 'text/html').body;
  const stripHtml = (h) => inert(h).textContent || '';
  const wordCount = (h) => (stripHtml(h).trim().match(/\S+/g) || []).length;
  const readMin = (w) => Math.max(1, Math.round(w / 230));
  const initials = (n) => (n || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const pl = (n, one) => (n === 1 ? one : one + 's'); // word only, for numbers shown with compact()
  const initial = (t) => ((t || '').match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase(); // first letter or digit, skipping symbols like [
  const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : (many || one + 's')}`;
  const compact = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K' : String(n);
  const timeAgo = (ts) => {
    if (!ts) return '';
    const s = Math.floor((now() - ts) / 1000);
    if (s < 60) return 'just now';
    const m = Math.floor(s / 60); if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60); if (h < 24) return `${h}h ago`;
    const d = Math.floor(h / 24); if (d < 7) return `${d}d ago`;
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  const fmtDate = (ts) => new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

  function toast(msg, link) {
    const el = document.createElement('div'); el.className = 'toast';
    el.innerHTML = `<span>${esc(msg)}</span>${link ? `<a href="${esc(link.href)}">${esc(link.label)}</a>` : ''}`;
    $('#toasts').appendChild(el); setTimeout(() => el.remove(), link ? 7000 : 3200);
  }

  /* Site theme: 'light' | 'dark' | 'system', saved in this browser. index.html applies it before paint. */
  const THEME_KEY = 'sfb.theme';
  const THEMES = [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']];
  const darkQuery = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  const theme = {
    get() { try { const v = localStorage.getItem(THEME_KEY); return THEMES.some(([k]) => k === v) ? v : 'light'; } catch { return 'light'; } },
    apply() {
      const pref = theme.get();
      const dark = pref === 'dark' || (pref === 'system' && !!darkQuery?.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      $('meta[name="theme-color"]')?.setAttribute('content', dark ? '#141519' : '#ffffff');
      $$('[data-theme-choice]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeChoice === pref)));
    },
    set(pref) {
      try { localStorage.setItem(THEME_KEY, pref); } catch {}
      // Picking Light/Dark/System for the site also puts the reader back on Auto, so they always match.
      if (prefs.get().theme !== 'sepia') prefs.set({ theme: 'auto' });
      theme.apply();
    },
  };
  darkQuery?.addEventListener?.('change', () => { if (theme.get() === 'system') theme.apply(); });
  /** Light / Dark / System buttons. labelId names the element that labels the group. */
  const themeSeg = (labelId) => { const cur = theme.get(); return `<div class="theme-seg" role="group" aria-labelledby="${labelId}">${THEMES.map(([k, label]) => `<button type="button" data-theme-choice="${k}" aria-pressed="${k === cur}">${label}</button>`).join('')}</div>`; };

  const ALLOWED = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'H2', 'H3', 'BLOCKQUOTE', 'HR', 'UL', 'OL', 'LI']);
  function sanitize(html) {
    const root = inert(html); const doc = root.ownerDocument;
    const walk = (node) => Array.from(node.childNodes).forEach((c) => {
      if (c.nodeType === 3) return;
      if (c.nodeType !== 1) { c.remove(); return; }
      if (/^(SCRIPT|STYLE|TEMPLATE|IFRAME|OBJECT|EMBED|NOSCRIPT|TITLE|META|LINK)$/.test(c.tagName)) { c.remove(); return; }
      walk(c);
      let tag = c.tagName; if (tag === 'DIV') tag = 'P'; if (/^H[1456]$/.test(tag)) tag = 'H3';
      if (!ALLOWED.has(tag)) { c.replaceWith(...c.childNodes); return; }
      const clean = doc.createElement(tag); clean.append(...c.childNodes); c.replaceWith(clean);
    });
    walk(root);
    Array.from(root.childNodes).forEach((n) => { if (n.nodeType === 3) { if (n.textContent.trim()) { const p = doc.createElement('p'); n.replaceWith(p); p.append(n); } else n.remove(); } });
    return root.innerHTML;
  }

  /** Clean text pasted from Google Docs / Word: keep bold and italics, drop everything else. */
  function cleanPaste(html) {
    const root = inert(html); const doc = root.ownerDocument;
    root.querySelectorAll('b[id^="docs-internal-guid"]').forEach((b) => b.replaceWith(...b.childNodes)); // Google Docs wraps everything in <b>
    root.querySelectorAll('span[style]').forEach((s) => {
      const st = s.getAttribute('style') || ''; let node = doc.createDocumentFragment(); node.append(...s.childNodes);
      if (/font-style:\s*italic/i.test(st)) { const em = doc.createElement('em'); em.append(node); node = em; }
      if (/font-weight:\s*(bold|[6-9]00)/i.test(st)) { const b = doc.createElement('strong'); b.append(node); node = b; }
      s.replaceWith(node);
    });
    return sanitize(root.innerHTML);
  }

  /* 2. Supabase connection + in-memory cache ------------------------------
     Everything is loaded from Supabase at start-up into `db`, so the views can
     read synchronously. Every write goes to Supabase first, then updates `db`.
     Row level security (supabase-schema.sql) decides who may change what. */
  const SUPABASE_URL = 'https://roeibtcsrgegskslvlbd.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_4g7D5_4SCj2GiEgue6fbgg_veUSxtmq';
  const BOOT_HASH = location.hash; // read before Supabase tidies the address bar after an email link
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const FEATURED_KEY = 'sfb.featured';
  /* Payments are paused. Set to true to show gifts and Ink again (gifting.sql and Stripe must be set up). */
  const PAYMENTS_ON = true;
  const noop = () => {};
  let db = null;
  let sessionUid = null;
  /* Reviews, reports, writer notifications, scheduling, cover uploads and maturity ratings need
     supabase-update-nov-2026.sql. Until it's run, those features stay hidden and the rest still works. */
  const features = { sql: false, mod: false };

  /** Await a Supabase query; throw a readable error if it failed. */
  async function must(q) { const { data, error } = await q; if (error) throw new Error(error.message || 'Something went wrong talking to the server.'); return data; }

  /* Supabase returns at most 1,000 rows per request, so read each table in pages. */
  const PAGE = 1000;
  async function fetchAll(table, order) {
    const out = [];
    for (let from = 0; ; from += PAGE) {
      let q = sb.from(table).select('*');
      order.forEach((col) => { q = q.order(col, { ascending: true }); });
      const { data, error } = await q.range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      out.push(...(data || []));
      if (!data || data.length < PAGE) return out;
    }
  }
  const TABLES = [
    ['profiles', ['created_at', 'id']], ['novels', ['created_at', 'id']], ['chapters', ['created_at', 'id']],
    ['chapter_comments', ['created_at', 'id']], ['chapter_likes', ['created_at', 'user_id', 'chapter_id']],
    ['subscriptions', ['created_at', 'user_id', 'novel_id']], ['favorites', ['created_at', 'user_id', 'novel_id']],
    ['notifications', ['created_at', 'id']], ['friendships', ['created_at', 'id']], ['reading_progress', ['at', 'user_id', 'novel_id']],
  ];
  async function loadAll() {
    const [res, upcoming, reviews, notices, mod, chRatings] = await Promise.all([
      Promise.all(TABLES.map(([t, order]) => fetchAll(t, order))),
      sb.rpc('upcoming_releases'),
      fetchAll('reviews', ['created_at', 'id']).catch(() => null),
      sessionUid ? sb.from('notices').select('*').order('created_at', { ascending: false }).limit(300) : Promise.resolve({ data: [] }),
      sessionUid ? sb.rpc('is_mod') : Promise.resolve({ data: false }),
      fetchAll('chapter_ratings', ['created_at', 'chapter_id', 'user_id']).catch(() => null),
    ]);
    const [users, novels, chapters, chapter_comments, chapter_likes, subscriptions, favorites, notifications, friendships, progress] = res;
    features.sql = !upcoming.error && reviews !== null;
    features.mod = features.sql && mod.data === true;
    features.chRatings = features.sql && chRatings !== null; // needs supabase-chapter-ratings.sql
    // Chapter recaps, the "In this chapter" strip and "About this story" need story-bible-v3.sql (adds chapters.recap and novels.about).
    features.v3 = chapters.length ? 'recap' in chapters[0] : novels.length ? 'about' in novels[0] : false;
    const reading_progress = {}, reading_log = {}, reading_pct = {};
    progress.forEach((p) => {
      (reading_progress[p.user_id] ||= {})[p.novel_id] = p.chapter_id;
      if (p.pct != null) (reading_pct[p.user_id] ||= {})[p.novel_id] = p.pct;
      if (!reading_log[p.user_id] || reading_log[p.user_id].at < p.at) reading_log[p.user_id] = { novel_id: p.novel_id, chapter_id: p.chapter_id, at: p.at };
    });
    let featured_daily = null; try { featured_daily = JSON.parse(localStorage.getItem(FEATURED_KEY)); } catch {}
    db = {
      users, chapters, chapter_comments, chapter_likes, subscriptions, favorites, notifications, reading_progress, reading_log, reading_pct, featured_daily,
      novels: novels.map((n) => ({ ...n, genres: n.genres || [], tags: n.tags || [], maturity: n.maturity || 'everyone' })),
      friendships: friendships.map((f) => ({ ...f, from: f.from_id, to: f.to_id })),
      reviews: reviews || [],
      chapter_ratings: chRatings || [],
      notices: notices.error ? [] : notices.data || [],
      upcoming: Object.fromEntries((upcoming.data || []).map((u) => [u.novel_id, { at: Number(u.next_at), queued: u.queued }])),
    };
    if (PAYMENTS_ON) { try { await gifting.load(); } catch { gifting.ready = false; } } // the site still works if gifting.sql hasn't been run
    else gifting.ready = false;
    if (PAYMENTS_ON) { try { await vip.load(); } catch { vip.ready = false; } } // the site still works if vip_schema.sql hasn't been run
    else vip.ready = false;
  }

  const GENRES = ['Fantasy', 'Romance', 'Mystery', 'Sci-fi', 'Thriller', 'Drama', 'Horror', 'Slice of life', 'Historical', 'Comedy'];
  const COVERS = ['#2b3be8', '#17181c', '#0f766e', '#b91c1c', '#7c3aed', '#c2410c', '#0369a1', '#4d7c0f', '#9d174d', '#78350f'];

  /* 3. Data API (reads come from the cache, writes go to Supabase) -------- */
  const api = {
    users: {
      byId: (id) => db.users.find((u) => u.id === id),
      byUsername: (u) => db.users.find((x) => x.username.toLowerCase() === String(u).toLowerCase()),
      async update(id, patch) { await must(sb.from('profiles').update(patch).eq('id', id)); Object.assign(api.users.byId(id), patch); },
    },
    novels: {
      byId: (id) => db.novels.find((n) => n.id === id),
      /** Finds a series by its current link, or by an old one from before it was renamed. */
      bySlug: (slug) => db.novels.find((n) => n.slug === slug) || db.novels.find((n) => (n.old_slugs || []).includes(slug)),
      published: (novelId) => db.chapters.filter((c) => c.novel_id === novelId && c.status === 'published').sort((a, b) => a.chapter_number - b.chapter_number),
      all: (novelId) => db.chapters.filter((c) => c.novel_id === novelId).sort((a, b) => a.chapter_number - b.chapter_number),
      isPublic: (n) => n.status !== 'draft' && api.novels.published(n.id).length > 0,
      /** Public series for lists (home, browse, schedule). Mature series are left out unless the reader turned them on in Settings. */
      listPublic: () => db.novels.filter((n) => api.novels.isPublic(n) && (n.maturity !== 'mature' || contentPrefs.showMature())),
      byAuthor: (authorId) => db.novels.filter((n) => n.author_id === authorId).sort((a, b) => b.updated_at - a.updated_at),
      subscribers: (n) => (n.subscriber_count || 0) + (n.subscriber_offset || 0),
      stats(n) {
        const chs = api.novels.published(n.id);
        const words = chs.reduce((a, c) => a + wordCount(c.content), 0);
        const likes = chs.reduce((a, c) => a + c.likes, 0);
        const comments = db.chapter_comments.filter((c) => chs.some((x) => x.id === c.chapter_id)).length;
        const subs = api.novels.subscribers(n);
        return { chapters: chs.length, words, likes, comments, subs, views: n.views, trend: n.views + subs * 12 + likes * 3 + comments * 5 };
      },
      hasUpToday: (n) => (n.last_published_at || 0) > now() - DAY,
      isNew: (n) => n.created_at > now() - 21 * DAY,
      async create(authorId) {
        const n = { id: 'n_' + uid(), slug: '', author_id: authorId, title: '', synopsis: '', cover_image: '', cover_color: COVERS[Math.floor(Math.random() * COVERS.length)], genres: [], tags: [], status: 'draft', update_day: null, featured: false, views: 0, subscriber_offset: 0, created_at: now(), updated_at: now(), last_published_at: null };
        await must(sb.from('novels').insert(n)); db.novels.push(n); return n;
      },
      async update(id, patch) {
        const n = api.novels.byId(id); const p = { ...patch, updated_at: now() };
        if (!features.sql) delete p.maturity;
        if (patch.title !== undefined) {
          const taken = (s) => db.novels.some((x) => x.id !== id && (x.slug === s || (x.old_slugs || []).includes(s)));
          const base = slugify(patch.title || 'untitled'); let s = base, i = 2;
          if ((n.old_slugs || []).includes(s) || s === n.slug) { /* renaming back is fine */ } else while (taken(s)) s = `${base}-${i++}`;
          if (s !== n.slug) {
            p.slug = s;
            // Keep the old link working after a rename (needs the November SQL update).
            if (features.sql && n.slug) p.old_slugs = [...new Set([...(n.old_slugs || []), n.slug])].filter((x) => x !== s).slice(-20);
          }
        }
        await must(sb.from('novels').update(p).eq('id', id)); Object.assign(n, p); return n;
      },
      setStatus: (id, status) => api.novels.update(id, { status }),
      async remove(id) {
        await must(sb.from('novels').delete().eq('id', id)); // chapters, comments, likes, subscriptions etc. cascade in the database
        const ids = db.chapters.filter((c) => c.novel_id === id).map((c) => c.id);
        db.chapters = db.chapters.filter((c) => c.novel_id !== id);
        db.chapter_comments = db.chapter_comments.filter((c) => !ids.includes(c.chapter_id));
        db.chapter_likes = db.chapter_likes.filter((l) => !ids.includes(l.chapter_id));
        db.subscriptions = db.subscriptions.filter((s) => s.novel_id !== id);
        db.notifications = db.notifications.filter((x) => x.novel_id !== id);
        db.favorites = db.favorites.filter((f) => f.novel_id !== id);
        db.novels = db.novels.filter((n) => n.id !== id);
      },
      /** Counts a view once per chapter per browser session, only when the reader actually reaches it, and never for the author. */
      recordView(novelId, chapterId) {
        if (sessionUid && api.novels.byId(novelId)?.author_id === sessionUid) return;
        const k = 'v:' + chapterId; if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1');
        api.novels.byId(novelId).views++; api.chapters.byId(chapterId).views++;
        sb.rpc('record_view', { p_chapter: chapterId }).then(noop, noop);
      },
    },
    chapters: {
      byId: (id) => db.chapters.find((c) => c.id === id),
      async create(novelId) {
        const c = { id: 'c_' + uid(), novel_id: novelId, chapter_number: api.novels.all(novelId).length + 1, title: '', content: '', author_note: '', status: 'draft', views: 0, likes: 0, created_at: now(), updated_at: now(), published_at: null };
        await must(sb.from('chapters').insert(c)); db.chapters.push(c); return c;
      },
      async update(id, patch) {
        const c = api.chapters.byId(id); const p = { ...patch, updated_at: now() };
        if (p.content !== undefined) p.content = sanitize(p.content);
        if (p.author_note !== undefined) p.author_note = String(p.author_note).slice(0, 1000);
        if (p.recap !== undefined) p.recap = String(p.recap).slice(0, 400);
        await must(sb.from('chapters').update(p).eq('id', id)); Object.assign(c, p);
        const n = api.novels.byId(c.novel_id); n.updated_at = now(); sb.from('novels').update({ updated_at: n.updated_at }).eq('id', n.id).then(noop, noop);
        return c;
      },
      /** Publish: chapter goes live, novel goes live if it was a draft, every subscriber gets a notification. */
      async publish(id) {
        const c = api.chapters.byId(id); const n = api.novels.byId(c.novel_id);
        const first = !c.published_at; const t = now();
        const cp = { status: 'published', published_at: c.published_at || t, updated_at: t };
        if (features.sql) cp.scheduled_at = null; // publishing now cancels any schedule
        await must(sb.from('chapters').update(cp).eq('id', id)); Object.assign(c, cp);
        if (features.sql) api.chapters.refreshUpcoming(n.id);
        const novelWentLive = n.status === 'draft';
        const np = { last_published_at: t, updated_at: t, ...(novelWentLive ? { status: 'ongoing' } : {}) };
        await must(sb.from('novels').update(np).eq('id', n.id)); Object.assign(n, np);
        const notified = first ? (await must(sb.rpc('notify_new_chapter', { p_chapter: id }))) || 0 : 0;
        return { chapter: c, novel: n, novelWentLive, notified };
      },
      async unpublish(id) { const p = { status: 'draft', updated_at: now() }; await must(sb.from('chapters').update(p).eq('id', id)); Object.assign(api.chapters.byId(id), p); },
      /** Scheduling: the chapter stays a draft with a release time. The database publishes it when the time comes. */
      async schedule(id, at) {
        const p = { scheduled_at: at, updated_at: now() }; await must(sb.from('chapters').update(p).eq('id', id)); Object.assign(api.chapters.byId(id), p);
        api.chapters.refreshUpcoming(api.chapters.byId(id).novel_id);
      },
      async unschedule(id) {
        const p = { scheduled_at: null, updated_at: now() }; await must(sb.from('chapters').update(p).eq('id', id)); Object.assign(api.chapters.byId(id), p);
        api.chapters.refreshUpcoming(api.chapters.byId(id).novel_id);
      },
      refreshUpcoming(novelId) {
        const q = api.novels.all(novelId).filter((c) => c.status !== 'published' && c.scheduled_at);
        if (q.length) db.upcoming[novelId] = { at: Math.min(...q.map((c) => c.scheduled_at)), queued: q.length }; else delete db.upcoming[novelId];
      },
      /** 'published' | 'scheduled' | 'draft' */
      state: (c) => (c.status === 'published' ? 'published' : c.scheduled_at ? 'scheduled' : 'draft'),
      async remove(id) {
        const c = api.chapters.byId(id);
        await must(sb.from('chapters').delete().eq('id', id));
        db.chapters = db.chapters.filter((x) => x.id !== id);
        db.chapter_comments = db.chapter_comments.filter((x) => x.chapter_id !== id);
        db.chapter_likes = db.chapter_likes.filter((x) => x.chapter_id !== id);
        db.notifications = db.notifications.filter((x) => x.chapter_id !== id);
        const moved = api.novels.all(c.novel_id).filter((x, i) => x.chapter_number !== i + 1 && ((x.chapter_number = i + 1), true));
        await Promise.all(moved.map((x) => must(sb.from('chapters').update({ chapter_number: x.chapter_number }).eq('id', x.id))));
      },
      async move(id, dir) {
        const c = api.chapters.byId(id); const list = api.novels.all(c.novel_id); const i = list.indexOf(c), j = i + dir;
        if (j < 0 || j >= list.length) return;
        const a = list[i], b = list[j]; const na = b.chapter_number, nb = a.chapter_number;
        await Promise.all([must(sb.from('chapters').update({ chapter_number: na }).eq('id', a.id)), must(sb.from('chapters').update({ chapter_number: nb }).eq('id', b.id))]);
        a.chapter_number = na; b.chapter_number = nb;
      },
    },
    comments: {
      forChapter: (id) => db.chapter_comments.filter((c) => c.chapter_id === id).sort((a, b) => b.created_at - a.created_at),
      async add(chapterId, userId, body) { const c = { id: 'cm_' + uid(), chapter_id: chapterId, user_id: userId, body: body.trim().slice(0, 2000), created_at: now() }; await must(sb.from('chapter_comments').insert(c)); db.chapter_comments.push(c); return c; },
      async remove(id) { await must(sb.from('chapter_comments').delete().eq('id', id)); db.chapter_comments = db.chapter_comments.filter((c) => c.id !== id); },
    },
    likes: {
      has: (userId, chapterId) => db.chapter_likes.some((l) => l.user_id === userId && l.chapter_id === chapterId),
      async toggle(userId, chapterId) {
        const on = await must(sb.rpc('toggle_like', { p_chapter: chapterId })); const c = api.chapters.byId(chapterId);
        db.chapter_likes = db.chapter_likes.filter((l) => !(l.user_id === userId && l.chapter_id === chapterId));
        if (on) { db.chapter_likes.push({ user_id: userId, chapter_id: chapterId, created_at: now() }); c.likes++; } else c.likes = Math.max(0, c.likes - 1);
        return on;
      },
    },
    subscriptions: {
      has: (userId, novelId) => db.subscriptions.some((s) => s.user_id === userId && s.novel_id === novelId),
      forUser: (userId) => db.subscriptions.filter((s) => s.user_id === userId).sort((a, b) => b.created_at - a.created_at),
      async toggle(userId, novelId) {
        const novel = db.novels.find((x) => x.id === novelId);
        if (api.subscriptions.has(userId, novelId)) {
          await must(sb.from('subscriptions').delete().eq('user_id', userId).eq('novel_id', novelId));
          db.subscriptions = db.subscriptions.filter((s) => !(s.user_id === userId && s.novel_id === novelId));
          if (novel) novel.subscriber_count = Math.max((novel.subscriber_count || 0) - 1, 0);
          return false;
        }
        const s = { user_id: userId, novel_id: novelId, created_at: now() };
        await must(sb.from('subscriptions').insert(s));
        db.subscriptions.push(s);
        if (novel) novel.subscriber_count = (novel.subscriber_count || 0) + 1;
        return true;
      },
    },
    notifications: {
      forUser: (userId) => db.notifications.filter((n) => n.user_id === userId).sort((a, b) => b.created_at - a.created_at),
      unread: (userId) => db.notifications.filter((n) => n.user_id === userId && !n.read_at).length + db.notices.filter((n) => n.user_id === userId && !n.read_at).length,
      async markAllRead(userId) {
        const t = now();
        if (db.notifications.some((n) => n.user_id === userId && !n.read_at)) {
          await must(sb.from('notifications').update({ read_at: t }).eq('user_id', userId).is('read_at', null));
          db.notifications.forEach((n) => { if (n.user_id === userId && !n.read_at) n.read_at = t; });
        }
        if (db.notices.some((n) => n.user_id === userId && !n.read_at)) {
          await must(sb.from('notices').update({ read_at: t }).eq('user_id', userId).is('read_at', null));
          db.notices.forEach((n) => { if (n.user_id === userId && !n.read_at) n.read_at = t; });
        }
      },
    },
    progress: {
      get: (userId, novelId) => db.reading_progress?.[userId]?.[novelId] || null,
      /** Last chapter opened in a series (synced). pct = how far into that chapter, synced so another device can resume. */
      set(userId, novelId, chapterId, pct) {
        const at = now();
        (db.reading_progress[userId] ||= {})[novelId] = chapterId;
        if (pct != null) (db.reading_pct[userId] ||= {})[novelId] = Math.round(pct);
        db.reading_log[userId] = { novel_id: novelId, chapter_id: chapterId, at }; // most recent read, shown to friends
        const row = { user_id: userId, novel_id: novelId, chapter_id: chapterId, at };
        if (features.sql && pct != null) row.pct = Math.round(pct);
        if (userId === sessionUid) sb.from('reading_progress').upsert(row).then(noop, noop);
      },
      pct: (userId, novelId) => db.reading_pct?.[userId]?.[novelId] ?? null,
      readSet: (userId) => { const s = new Set(); try { Object.values(db.reading_progress[userId] || {}).forEach((id) => s.add(id)); } catch {} return s; },
    },
    favorites: {
      has: (userId, novelId) => db.favorites.some((f) => f.user_id === userId && f.novel_id === novelId),
      forUser: (userId) => db.favorites.filter((f) => f.user_id === userId).sort((a, b) => b.created_at - a.created_at).map((f) => api.novels.byId(f.novel_id)).filter((n) => n && api.novels.isPublic(n)),
      async toggle(userId, novelId) {
        if (api.favorites.has(userId, novelId)) { await must(sb.from('favorites').delete().eq('user_id', userId).eq('novel_id', novelId)); db.favorites = db.favorites.filter((f) => !(f.user_id === userId && f.novel_id === novelId)); return false; }
        const f = { user_id: userId, novel_id: novelId, created_at: now() }; await must(sb.from('favorites').insert(f)); db.favorites.push(f); return true;
      },
    },
    /** Friendships are requests: pending until the recipient accepts. */
    friends: {
      pair: (a, b) => db.friendships.find((f) => (f.from === a && f.to === b) || (f.from === b && f.to === a)),
      status(me, other) { const f = api.friends.pair(me, other); if (!f) return 'none'; if (f.status === 'accepted') return 'friends'; return f.from === me ? 'outgoing' : 'incoming'; },
      list: (userId) => db.friendships.filter((f) => f.status === 'accepted' && (f.from === userId || f.to === userId)).map((f) => api.users.byId(f.from === userId ? f.to : f.from)).filter(Boolean),
      incoming: (userId) => db.friendships.filter((f) => f.status === 'pending' && f.to === userId),
      async request(from, to) {
        if (from === to || api.friends.pair(from, to)) return;
        const f = { id: 'fr_' + uid(), from_id: from, to_id: to, status: 'pending', created_at: now() };
        await must(sb.from('friendships').insert(f)); db.friendships.push({ ...f, from, to });
      },
      async accept(me, other) {
        const f = api.friends.pair(me, other); if (!f || f.to !== me) return;
        const p = { status: 'accepted', accepted_at: now() }; await must(sb.from('friendships').update(p).eq('id', f.id)); Object.assign(f, p);
      },
      async remove(me, other) { const f = api.friends.pair(me, other); if (!f) return; await must(sb.from('friendships').delete().eq('id', f.id)); db.friendships = db.friendships.filter((x) => x !== f); },
      /** Each friend with the book they most recently read, newest first. */
      activity(userId) {
        return api.friends.list(userId).map((user) => {
          const log = db.reading_log?.[user.id]; const n = log && api.novels.byId(log.novel_id); const c = log && api.chapters.byId(log.chapter_id);
          if (!n || !c || !api.novels.isPublic(n) || c.status !== 'published') return { user, at: 0 };
          return { user, novel: n, chapterNo: api.novels.published(n.id).indexOf(c) + 1, at: log.at };
        }).sort((a, b) => b.at - a.at);
      },
    },
    /** Reviews: one per reader per series, 0 to 5 stars. */
    reviews: {
      forNovel: (novelId) => db.reviews.filter((r) => r.novel_id === novelId),
      mine: (userId, novelId) => db.reviews.find((r) => r.novel_id === novelId && r.user_id === userId) || null,
      summary(novelId) {
        const list = api.reviews.forNovel(novelId); const count = list.length;
        const hist = [0, 0, 0, 0, 0, 0]; list.forEach((r) => { hist[r.rating]++; });
        const avg = count ? list.reduce((t, r) => t + r.rating, 0) / count : 0;
        return { count, avg, hist };
      },
      async save(userId, novelId, { rating, body, spoiler }) {
        const mine = api.reviews.mine(userId, novelId);
        const p = { rating, body: String(body || '').trim().slice(0, 4000), spoiler: !!spoiler };
        if (mine) { const row = await must(sb.from('reviews').update(p).eq('id', mine.id).select().single()); Object.assign(mine, row); return mine; }
        const row = await must(sb.from('reviews').insert({ ...p, novel_id: novelId, user_id: userId }).select().single());
        db.reviews.push(row); return row;
      },
      async remove(id) { await must(sb.from('reviews').delete().eq('id', id)); db.reviews = db.reviews.filter((r) => r.id !== id); },
      /** One-tap series rating. Keeps any written review the reader already left. */
      setRating(userId, novelId, rating) { const my = api.reviews.mine(userId, novelId); return api.reviews.save(userId, novelId, { rating, body: my?.body || '', spoiler: my?.spoiler || false }); },
      async reply(id, text) {
        await must(sb.rpc('reply_to_review', { p_review: id, p_reply: text }));
        const r = db.reviews.find((x) => x.id === id); if (r) { r.author_reply = text.trim() || null; r.author_reply_at = text.trim() ? now() : null; }
      },
    },
    /** Quick star ratings for single chapters (0 to 5). One per reader per chapter. */
    chRatings: {
      mine: (userId, chapterId) => db.chapter_ratings.find((r) => r.user_id === userId && r.chapter_id === chapterId)?.rating ?? null,
      summary(chapterId) { const l = db.chapter_ratings.filter((r) => r.chapter_id === chapterId); return { count: l.length, avg: l.length ? l.reduce((t, r) => t + r.rating, 0) / l.length : 0 }; },
      async set(userId, chapterId, rating) {
        await must(sb.from('chapter_ratings').upsert({ chapter_id: chapterId, user_id: userId, rating }, { onConflict: 'chapter_id,user_id' }));
        const r = db.chapter_ratings.find((x) => x.user_id === userId && x.chapter_id === chapterId);
        if (r) r.rating = rating; else db.chapter_ratings.push({ chapter_id: chapterId, user_id: userId, rating, created_at: now() });
      },
    },
    /** Reports go to the moderators. The database fills in who owns the reported thing. */
    reports: {
      async file({ type, id, reason, details }) {
        const { error } = await sb.from('reports').insert({ target_type: type, target_id: String(id), reason, details: String(details || '').trim().slice(0, 1000) });
        if (error) throw new Error(/duplicate|unique/i.test(error.message) ? 'You already reported this. A moderator will look at it.' : error.message);
      },
      open: () => must(sb.from('reports').select('*').eq('status', 'open').order('created_at', { ascending: true }).limit(500)),
      closed: () => must(sb.from('reports').select('*').neq('status', 'open').order('resolved_at', { ascending: false }).limit(50)),
      resolve: (reportId, action, note) => must(sb.rpc('mod_resolve', { p_report: reportId, p_action: action, p_note: note || null })),
    },
    /** Cover images live in the Supabase Storage bucket "covers", in a folder named after the writer. */
    covers: {
      async upload(userId, novelId, blob) {
        const path = `${userId}/${novelId}-${Date.now()}.jpg`;
        const { error } = await sb.storage.from('covers').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
        if (error) throw new Error(/bucket|not found/i.test(error.message) ? 'Cover uploads aren’t set up yet. Run the November SQL update in Supabase.' : error.message);
        return sb.storage.from('covers').getPublicUrl(path).data.publicUrl;
      },
      /** Deletes an old upload. Ignores links to images hosted elsewhere. */
      async remove(url) {
        const m = /\/storage\/v1\/object\/public\/covers\/(.+)$/.exec(url || ''); if (!m) return;
        await sb.storage.from('covers').remove([decodeURIComponent(m[1])]).catch(noop);
      },
    },
    /** Featured: the top 5 up-and-coming series, picked once per local day (remembered in this browser). */
    featured: {
      today: () => new Date().toLocaleDateString('en-CA'),
      nextRefresh: () => { const d = new Date(); d.setHours(24, 0, 0, 0); return d.getTime(); },
      picks() {
        const day = api.featured.today();
        const cached = db.featured_daily;
        if (cached?.date === day) { const list = cached.ids.map(api.novels.byId).filter((n) => n && api.novels.isPublic(n) && (n.maturity !== 'mature' || contentPrefs.showMature())); if (list.length) return list; }
        // Momentum, weighted toward younger series so new work can surface.
        const scored = api.novels.listPublic().map((n) => {
          const st = api.novels.stats(n); const ageDays = Math.max(7, (now() - n.created_at) / DAY);
          const fresh = (n.last_published_at || 0) > now() - 7 * DAY ? 1.25 : 1;
          return { n, score: ((st.subs + st.likes * 0.5 + st.comments * 20) / Math.sqrt(ageDays)) * fresh };
        }).sort((a, b) => b.score - a.score).slice(0, 5).map((x) => x.n);
        db.featured_daily = { date: day, ids: scored.map((n) => n.id) };
        try { localStorage.setItem(FEATURED_KEY, JSON.stringify(db.featured_daily)); } catch {}
        return scored;
      },
    },
  };

  /* Maturity ratings. Everyone and Teen show everywhere; Mature (17+) is hidden from lists until the
     reader switches it on in Settings, and opening one asks first. Saved in this browser. */
  const MATURITY = {
    everyone: { label: 'Everyone', short: '', hint: 'Fine for all ages.' },
    teen: { label: 'Teen 13+', short: '13+', hint: 'Some violence, language or dark themes. Nothing explicit.' },
    mature: { label: 'Mature 17+', short: '17+', hint: 'Graphic violence, strong language, sexual content or disturbing themes.' },
  };
  const contentPrefs = {
    showMature() { try { return localStorage.getItem('sfb.showMature') === '1'; } catch { return false; } },
    setShowMature(v) { try { localStorage.setItem('sfb.showMature', v ? '1' : '0'); } catch {} },
    okMature(novelId) { try { return contentPrefs.showMature() || sessionStorage.getItem('sfb.mature.' + novelId) === '1'; } catch { return false; } },
    allowMature(novelId) { try { sessionStorage.setItem('sfb.mature.' + novelId, '1'); } catch {} },
  };
  const ICON_CLOCK = '<svg class="ico-clock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  const ICON_FLAG = '<svg class="ico-flag" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4h11l-1.5 4L16 12H5"/></svg>';
  const maturityBadge = (n) => (MATURITY[n.maturity]?.short ? `<span class="badge badge-age ${n.maturity === 'mature' ? 'm' : ''}" title="${esc(MATURITY[n.maturity].label)}">${MATURITY[n.maturity].short}</span>` : '');
  /** "Are you sure?" screen before a Mature series. Returns true if the page should stop here. */
  function matureGate(app, n) {
    if (n.maturity !== 'mature' || contentPrefs.okMature(n.id) || auth.current()?.id === n.author_id) return false;
    setTitle(n.title);
    app.innerHTML = `<section class="auth mature-gate"><span class="badge badge-age m">17+</span><h1>${esc(n.title)} is rated Mature</h1>
      <p class="lead">${esc(MATURITY.mature.hint)} It’s meant for readers 17 and older.</p>
      <div class="row" style="gap:10px;justify-content:center"><button class="btn btn-primary" id="mgYes">I’m 17 or older, continue</button><a class="btn btn-ghost" href="#/browse">Go back</a></div>
      <p class="alt">To stop seeing this, turn on Mature series in <a href="#/settings">Settings</a>.</p></section>`;
    $('#mgYes').addEventListener('click', () => { contentPrefs.allowMature(n.id); render(); });
    return true;
  }

  /* Dates for scheduling: "Thu, Dec 3 · 6:00 PM" in the reader's own time zone. */
  const fmtWhen = (ts) => new Date(ts).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const fmtIn = (ts) => {
    const ms = ts - now(); if (ms <= 60000) return 'any minute now';
    const m = Math.round(ms / 60000); if (m < 60) return `in ${m} min`;
    const h = Math.round(m / 60); if (h < 48) return `in ${h} ${h === 1 ? 'hour' : 'hours'}`;
    return `in ${Math.round(h / 24)} days`;
  };
  const stars = (r, { small = false } = {}) => { const full = Math.round(r * 2) / 2; return `<span class="stars ${small ? 'sm' : ''}" aria-label="${(Math.round(r * 10) / 10).toLocaleString()} out of 5 stars">${[1, 2, 3, 4, 5].map((i) => `<i class="${full >= i ? 'on' : full >= i - 0.5 ? 'half' : ''}" aria-hidden="true">★</i>`).join('')}</span>`; };
  const ratingText = (avg) => (Math.round(avg * 10) / 10).toFixed(1);
  /** Tappable 0-5 stars. key says what's being rated ("series" or "ch:<id>"); value is the current rating or null. */
  const starPick = (key, value, label) => `<div class="star-pick" role="radiogroup" aria-label="${esc(label)}" data-sp="${esc(key)}">${[0, 1, 2, 3, 4, 5].map((v) => `<button type="button" role="radio" aria-checked="${value === v}" data-v="${v}" class="${v === 0 ? 'zero' : value !== null && value !== undefined && v <= value ? 'on' : ''}" aria-label="${v} out of 5" title="${v} out of 5">${v === 0 ? '0' : '★'}</button>`).join('')}</div>`;

  /* 3b. Gifting + Ink ------------------------------------------------------
     Prices, balances and the 60/40 split all live in Supabase (supabase/gifting.sql).
     The browser only displays them and asks the database to act. */
  const money = (cents) => '$' + (cents / 100).toFixed(2);
  const gifting = {
    ready: false, catalog: [], packs: [], ink: 0, crowned: new Set(),
    async load() {
      const [cat, packs, crowns] = await Promise.all([
        sb.from('gift_catalog').select('*').order('sort'),
        sb.from('ink_packs').select('*').order('sort'),
        sb.rpc('crowned_authors'),
      ]);
      if (cat.error || packs.error) { gifting.ready = false; return; }
      gifting.catalog = cat.data || []; gifting.packs = packs.data || [];
      gifting.crowned = new Set(crowns.error ? [] : (crowns.data || []).map((r) => (typeof r === 'string' ? r : r.crowned_authors)));
      gifting.ready = gifting.catalog.length > 0;
      await gifting.refreshWallet();
    },
    async refreshWallet() {
      if (!sessionUid) { gifting.ink = 0; return 0; }
      const { data } = await sb.from('wallets').select('ink').eq('user_id', sessionUid).maybeSingle();
      gifting.ink = data?.ink || 0; return gifting.ink;
    },
    byId: (id) => gifting.catalog.find((g) => g.id === id),
    tier: (t) => gifting.catalog.filter((g) => g.tier === t && (!g.vip_only || vip.ready)),
    /** For now only the official account's stories take gifts (writer payouts aren't open yet). The database enforces this too. */
    openFor: (n) => !!(n && api.users.byId(n.author_id)?.official),
    async send({ giftId, novelId, chapterId, anonymous, note }) {
      const res = await must(sb.rpc('send_gift', { p_gift: giftId, p_novel: novelId, p_chapter: chapterId || null, p_anonymous: !!anonymous, p_note: note || null }));
      gifting.ink = res.ink_left;
      const n = api.novels.byId(novelId); if (n) n.gift_count = (n.gift_count || 0) + 1;
      const c = chapterId && api.chapters.byId(chapterId); if (c) c.gift_count = (c.gift_count || 0) + 1;
      if (giftId === 'crown' && n) gifting.crowned.add(n.author_id);
      return res;
    },
    supporters: (novelId) => must(sb.rpc('top_supporters', { p_novel: novelId })),
    summary: () => must(sb.rpc('my_gift_summary')),
    lastPurchase: () => must(sb.from('ink_purchases').select('status, ink').order('created_at', { ascending: false }).limit(1).maybeSingle()),
    /** Ask the server for a Stripe Checkout link, then go there. */
    async checkout(packId) {
      const { data, error } = await sb.functions.invoke('create-ink-checkout', { body: { pack: packId } });
      if (error) {
        let msg = 'Payments are not available right now. Try again in a moment.';
        try { const body = await error.context?.json?.(); if (body?.error) msg = body.error; } catch {}
        throw new Error(msg);
      }
      if (!data?.url) throw new Error('Payments are not available right now. Try again in a moment.');
      location.href = data.url;
    },
  };

  /* 3c. VIP membership ------------------------------------------------------
     Who is VIP, loyalty levels, monthly Ink and every perk live in Supabase (vip_schema.sql) and Stripe.
     The browser only shows them and asks the server to act. Until vip_schema.sql has been run (or if the
     plan is switched off in sub_plans), vip.ready stays false and every VIP part of the site stays hidden. */
  const VIP_PRICE = '$9.99';
  const VIP_PACK_MIN_CENTS = 1999; // the +10% VIP bonus applies to the $19.99 and $49.99 packs
  const VIP_NAME_COLORS = [['gold', 'Gold'], ['lavender', 'Lavender'], ['sky', 'Sky'], ['mint', 'Mint'], ['rose', 'Rose'], ['ember', 'Ember']];
  const VIP_FRAMES = [['none', 'None', 0], ['bronze', 'Bronze', 1], ['silver', 'Silver', 3], ['gold', 'Gold', 6], ['amethyst', 'Amethyst', 12]];
  const VIP_BANNERS = [['none', 'None'], ['library', 'Midnight Library'], ['ember', 'Ember Dusk'], ['forest', 'Deep Forest'], ['tide', 'Night Tide']];
  const VIP_LEVELS = [['bronze', 'Bronze', 1, '1 month'], ['silver', 'Silver', 3, '3 months'], ['gold', 'Gold', 6, '6 months'], ['amethyst', 'Amethyst', 12, '12 months']];
  const VIP_READER_THEMES = new Set(['midnight', 'forest']);
  const ICON_VIP = '<svg class="ico-vip" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18l-2-10-5 4-2-7-2 7-5-4z" fill="currentColor"/></svg>';
  const vip = {
    ready: false, me: null, flair: new Map(),
    async load() {
      const ids = (db?.users || []).map((u) => u.id);
      const chunks = []; for (let i = 0; i < ids.length; i += 500) chunks.push(ids.slice(i, i + 500));
      const [plan, st, ...fl] = await Promise.all([
        sb.from('sub_plans').select('key, active').eq('key', 'reader_premium').maybeSingle(),
        sessionUid ? sb.rpc('my_vip_status') : Promise.resolve({ data: null, error: null }),
        ...chunks.map((c) => sb.rpc('get_flair', { p_users: c })),
      ]);
      if (plan.error || !plan.data?.active || st.error || fl.some((r) => r.error)) { vip.ready = false; vip.me = null; vip.flair = new Map(); return; }
      const flair = new Map(); fl.forEach((r) => (r.data || []).forEach((row) => flair.set(row.user_id, row)));
      vip.flair = flair;
      vip.me = st.data || { is_vip: false, is_official: false, in_grace: false, level: 'none', loyalty_months: 0 };
      vip.ready = true;
    },
    isVip: () => !!(vip.ready && vip.me?.is_vip),
    isOfficial: () => !!(vip.ready && vip.me?.is_official),
    /** Public look for a user: VIP badge (never for the official account), name color, frame, banner. No membership length. */
    flairOf: (u) => (vip.ready && u ? vip.flair.get(u.id) || null : null),
    canUseFrame(id) {
      const f = VIP_FRAMES.find((x) => x[0] === id); if (!f || !vip.isVip()) return false;
      return vip.isOfficial() || (vip.me.loyalty_months || 0) >= f[2];
    },
    /** Extra Ink a VIP gets on this pack. The server adds it after payment; this is only for display. */
    packBonus: (p) => (vip.isVip() && p.price_cents >= VIP_PACK_MIN_CENTS ? Math.floor(p.ink * 0.1) : 0),
    async call(fn) {
      const { data, error } = await sb.functions.invoke(fn, { body: {} });
      if (error) { let code = ''; try { code = (await error.context?.json?.())?.error || ''; } catch {} return { error: code || 'FAILED' }; }
      return { data };
    },
    async checkout() {
      const res = await vip.call('create-vip-checkout');
      if (res.error === 'ALREADY_VIP') return vip.portal();
      if (res.error || !res.data?.url) throw new Error('VIP checkout isn’t available right now. Try again in a moment.');
      location.href = res.data.url;
    },
    async portal() {
      const res = await vip.call('vip-portal');
      if (res.error || !res.data?.url) throw new Error('Couldn’t open your billing page. Try again in a moment.');
      location.href = res.data.url;
    },
    async saveLook(look) {
      const { error } = await sb.rpc('set_profile_cosmetics', {
        p_name_color: look.name_color || null,
        p_frame_id: look.frame_id && look.frame_id !== 'none' ? look.frame_id : 'none',
        p_banner_id: look.banner_id && look.banner_id !== 'none' ? look.banner_id : null,
        p_reading_theme: null,
      });
      if (error) {
        const m = error.message || '';
        throw new Error(/VIP_REQUIRED/.test(m) ? 'Your VIP isn’t active.' : /FRAME_LOCKED/.test(m) ? 'That frame unlocks at a higher loyalty level.' : 'Couldn’t save your look. Try again.');
      }
      await vip.load();
    },
  };
  /** Extra avatar class for a VIP frame (or ''). */
  const avFrame = (u) => { const f = vip.flairOf(u)?.frame_id; return f && f !== 'none' ? ` fr-${esc(f)}` : ''; };

  /* 4. Auth (Supabase Auth: email + password) ------------------------------ */
  /** Make sure a signed-in user has a profile row (the database trigger normally creates it). */
  async function ensureProfile(user) {
    if (!user || api.users.byId(user.id)) return;
    const m = user.user_metadata || {};
    const p = { id: user.id, username: m.username || 'reader_' + user.id.slice(0, 8), name: m.name || 'New reader', bio: '', created_at: now() };
    const { error } = await sb.from('profiles').insert(p); if (!error) db.users.push(p);
  }
  const auth = {
    current: () => (sessionUid ? api.users.byId(sessionUid) || null : null),
    async signup({ name, username, email, password }) {
      if (!name.trim()) throw new Error('Enter your name.');
      if (!/^[a-z0-9_]{3,20}$/i.test(username)) throw new Error('Usernames are 3 to 20 letters, numbers or underscores.');
      if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email address.');
      if (password.length < 8) throw new Error('Passwords need at least 8 characters.');
      if (api.users.byUsername(username)) throw new Error('That username is taken.');
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: { username, name: name.trim() }, emailRedirectTo: location.origin + location.pathname } });
      if (error) throw new Error(error.message);
      if (!data.session) return { pending: true, name: name.trim() }; // email confirmation is switched on
      sessionUid = data.user.id; await loadAll(); await ensureProfile(data.user); return auth.current();
    },
    async login(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw new Error(/confirm/i.test(error.message) ? 'Confirm your email first. Check your inbox for the link.' : 'No account matches that email and password.');
      sessionUid = data.user.id; await loadAll(); await ensureProfile(data.user); return auth.current();
    },
    async logout() { sessionUid = null; await sb.auth.signOut(); await loadAll(); },
    /** Ends the session on every device, this one included. */
    async logoutEverywhere() { const { error } = await sb.auth.signOut({ scope: 'global' }); if (error) throw new Error(error.message); sessionUid = null; await loadAll(); },
  };

  /* 5. Router + shell ----------------------------------------------------- */
  const routes = [];
  const route = (pattern, handler) => { const keys = []; const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$'); routes.push({ re, keys, handler }); };
  const go = (h) => { location.hash = h; };
  const parseHash = () => { const raw = location.hash.replace(/^#/, '') || '/'; const [path, qs] = raw.split('?'); return { path, query: Object.fromEntries(new URLSearchParams(qs || '')) }; };
  const setTitle = (t) => { document.title = t ? `${t} · Stories From Beyond` : 'Stories From Beyond'; };
  let cleanup = null; // per-view teardown (observers, scroll listeners)
  let renderSeq = 0;  // bumps on every navigation, so a slow page can tell it's been left and stop drawing

  async function render() {
    if (cleanup) { cleanup(); cleanup = null; }
    const seq = ++renderSeq; const stale = () => seq !== renderSeq;
    document.body.classList.remove('reading', 'home');
    $$('dialog[open]').forEach((d) => d.close());
    const { path, query } = parseHash(); const app = $('#app');
    const si = $('#searchInput'); if (si && document.activeElement !== si) si.value = path === '/browse' ? (query.q || '') : '';
    for (const r of routes) {
      const m = path.match(r.re);
      if (m) {
        const params = {}; r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); }); app.innerHTML = '';
        await r.handler({ params, query, app, stale });
        if (stale()) return;
        if (!app.dataset.keepScroll) window.scrollTo(0, 0); delete app.dataset.keepScroll; renderShell(); return;
      }
    }
    notFound(app, 'That page does not exist.'); renderShell();
  }
  function notFound(app, msg) { setTitle('Not found'); app.innerHTML = `<div class="page"><h1>Not available</h1><p class="muted">${esc(msg)} <a href="#/" style="color:var(--ultra);font-weight:600">Back home</a>.</p></div>`; }

  function renderShell() {
    const u = auth.current(); const { path } = parseHash();
    const unread = u ? api.notifications.unread(u.id) + api.friends.incoming(u.id).length : 0;
    $('#accountMenu').innerHTML = u
      ? `<a class="bell" href="#/notifications" aria-label="Notifications${unread ? `, ${unread} unread` : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>${unread ? `<span class="dot">${unread > 9 ? '9+' : unread}</span>` : ''}</a>
         <button type="button" class="avatar am-btn${avFrame(u)}" id="amBtn" aria-haspopup="true" aria-expanded="false" aria-controls="amPanel" aria-label="Account menu">${esc(initials(u.name))}</button>
         <div class="am-panel" id="amPanel" hidden>
           <a class="am-item am-profile" href="#/u/${esc(u.username)}"><span class="avatar${avFrame(u)}" aria-hidden="true">${esc(initials(u.name))}</span><span class="am-who"><span class="am-name">${nm(u)}</span><span class="am-sub">View profile</span></span></a>
           <div class="am-div" role="separator"></div>
           ${gifting.ready ? `<a class="am-item am-ink" href="#/ink"><span>Ink</span><span class="ink-pill">${ICON_DROP}${gifting.ink.toLocaleString()}</span></a>` : ''}
           ${vip.ready ? `<a class="am-item am-vip" href="#/vip"><span>${ICON_VIP}VIP</span>${vip.isVip() ? '<span class="vip-tag">Active</span>' : ''}</a>` : ''}
           ${features.mod ? '<a class="am-item" href="#/mod">Moderation</a>' : ''}
           <a class="am-item" href="#/settings">Settings</a>
           <div class="am-theme"><span id="amThemeLbl">Theme</span>${themeSeg('amThemeLbl')}</div>
           <a class="am-item" href="#/help">Help &amp; safety</a>
           <button type="button" class="am-item" data-am="switch">Switch account</button>
           <div class="am-div" role="separator"></div>
           <button type="button" class="am-item am-danger" data-am="logout">Sign out</button>
         </div>`
      : `<a class="btn btn-ghost btn-sm" href="#/login">Log in</a><a class="btn btn-sm" href="#/signup">Sign up</a>`;
    $$('[data-auth="in"]').forEach((el) => { el.style.display = u ? '' : 'none'; });
    $$('[data-vip-link]').forEach((el) => { el.hidden = !vip.ready; });
    $$('.topnav a').forEach((a) => { const h = a.getAttribute('href').slice(1); a.classList.toggle('active', h === '/' ? path === '/' : path.startsWith(h)); });
  }
  function requireAuth(next) { if (auth.current()) return true; go('/login?next=' + encodeURIComponent(next || parseHash().path)); return false; }

  /** Account menu: opens from the avatar, closes on outside click, Escape, Tab away or navigation. */
  const menu = {
    panel: () => $('#amPanel'),
    items: () => $$('#amPanel a, #amPanel button'),
    isOpen: () => !!menu.panel() && !menu.panel().hidden,
    open() { const p = menu.panel(); if (!p) return; p.hidden = false; $('#amBtn').setAttribute('aria-expanded', 'true'); menu.items()[0]?.focus(); },
    close(returnFocus) { if (!menu.isOpen()) return; menu.panel().hidden = true; $('#amBtn').setAttribute('aria-expanded', 'false'); if (returnFocus) $('#amBtn').focus(); },
    toggle() { if (menu.isOpen()) menu.close(false); else menu.open(); },
  };
  async function signOut(next) {
    menu.close(false); await auth.logout();
    toast(next ? 'Signed out. Log in with the other account.' : 'Signed out');
    const target = next || '/';
    if (parseHash().path === target) render(); else go(target);
  }
  function initAccountMenu() {
    document.addEventListener('click', async (e) => {
      const choice = e.target.closest('[data-theme-choice]');
      if (choice) { theme.set(choice.dataset.themeChoice); return; }
      if (e.target.closest('#amBtn')) { menu.toggle(); return; }
      const act = e.target.closest('[data-am]');
      if (act) { await signOut(act.dataset.am === 'switch' ? '/login' : null); return; }
      if (e.target.closest('#amPanel a')) { menu.close(false); return; }
      if (menu.isOpen() && !e.target.closest('#amPanel')) menu.close(false);
    });
    document.addEventListener('keydown', (e) => {
      if (!menu.isOpen()) return;
      if (e.key === 'Escape') { e.preventDefault(); menu.close(true); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const items = menu.items(); const i = items.indexOf(document.activeElement);
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    });
    $('#accountMenu').addEventListener('focusout', (e) => { if (menu.isOpen() && !$('#accountMenu').contains(e.relatedTarget) && e.relatedTarget) menu.close(false); });
  }

  /* 6. Partials ------------------------------------------------------------ */
  const thumb = (n, { sm = false, badge = true } = {}) => {
    const b = badge ? (api.novels.hasUpToday(n) ? '<span class="badge badge-up">UP</span>' : api.novels.isNew(n) ? '<span class="badge badge-new">NEW</span>' : '') : '';
    return `<div class="thumb ${sm ? 'sm' : ''} ${n.cover_image ? 'has-image' : ''}" style="--cv:${esc(n.cover_color)};${n.cover_image ? `background-image:url('${esc(n.cover_image)}')` : ''}" aria-hidden="true">${b}${n.cover_image ? '' : `<span class="big">${esc(initial(n.title))}</span>`}<span class="tt">${esc(n.title || 'Untitled')}</span></div>`;
  };
  const sCard = (n, { when = null } = {}) => {
    const a = api.users.byId(n.author_id); const st = api.novels.stats(n);
    const rv = features.sql ? api.reviews.summary(n.id) : { count: 0 };
    return `<a class="s-card" href="#/novel/${esc(n.slug)}">${thumb(n)}<div class="st">${esc(n.title)}${maturityBadge(n)}</div><div class="sm">${nm(a)} · ${compact(st.subs)} ${pl(st.subs, 'follower')}${rv.count ? ` · <span class="sc-rate">★ ${ratingText(rv.avg)}</span>` : ''}</div>${when ? `<div class="sm sc-when">${esc(when)}</div>` : ''}</a>`;
  };
  const rail = (list) => `<div class="rail">${list.map(sCard).join('')}</div>`;
  const dayLink = (d, sel, today) => `<a href="#/daily/${d}" class="${d === sel ? 'on' : ''} ${d === today ? 'today' : ''}"><span>${DAYS[d]}</span>${d === today ? '<span class="d">today</span>' : ''}</a>`;

  /* 6a. Home --------------------------------------------------------------- */
  const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>';
  const chev = (dir) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${dir < 0 ? 'M15 18l-6-6 6-6' : 'M9 6l6 6-6 6'}"/></svg>`;
  /** A display name, with a check badge for official accounts (set in Supabase, not editable by users). */
  const OFFICIAL_BADGE = '<span class="official" title="Official Stories From Beyond account" aria-label="Official account"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.6 2.2 3.4-.3.9 3.3 3 1.7-1.2 3.1 1.2 3.1-3 1.7-.9 3.3-3.4-.3L12 22l-2.6-2.2-3.4.3-.9-3.3-3-1.7L3.3 12 2.1 8.9l3-1.7.9-3.3 3.4.3z" fill="currentColor"/><path d="M8 12.2l2.7 2.6L16 9.6" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
  /** A user's display name with their VIP name color and badge. The official account shows its Official badge, never VIP. */
  const nm = (u) => {
    const f = vip.flairOf(u); const name = esc(u?.name || 'Deleted user');
    return `${f?.name_color ? `<span class="nc nc-${esc(f.name_color)}">${name}</span>` : name}${u?.official ? OFFICIAL_BADGE : ''}${f?.show_vip_badge ? '<span class="vip-tag" title="VIP member">VIP</span>' : ''}`;
  };
  const userLink = (u) => `<a class="avatar${avFrame(u)}" href="#/u/${esc(u.username)}" aria-label="${esc(u.name)}'s profile">${esc(initials(u.name))}</a>`;

  route('/', async ({ app }) => {
    setTitle(''); document.body.classList.add('home');
    const me = auth.current();
    const pub = api.novels.listPublic();
    const picks = api.featured.picks();
    const trending = pub.map((n) => ({ n, st: api.novels.stats(n) })).sort((a, b) => b.st.trend - a.st.trend).slice(0, 12);
    const fresh = [...pub].sort((a, b) => b.created_at - a.created_at).slice(0, 10);
    const byGenre = GENRES.map((g) => ({ g, list: pub.filter((n) => n.genres.includes(g)) })).filter((x) => x.list.length).slice(0, 3);

    const slide = (n, i) => {
      const a = api.users.byId(n.author_id); const st = api.novels.stats(n);
      return `<article class="feat-slide" aria-roledescription="slide" aria-label="${i + 1} of ${picks.length}: ${esc(n.title)}" ${i ? 'hidden' : ''}>
        <a class="feat-art ${n.cover_image ? 'has-image' : ''}" href="#/novel/${esc(n.slug)}" style="--cv:${esc(n.cover_color)};${n.cover_image ? `background-image:url('${esc(n.cover_image)}')` : ''}">
          <span class="feat-letter" aria-hidden="true">${esc(initial(n.title))}</span>
          <span class="feat-rank">#${i + 1} up and coming</span>
          <span class="feat-title">${esc(n.title)}</span>
        </a>
        <div class="feat-info">
          <div><div class="feat-by">${esc(n.genres[0] || 'Series')} by <a href="#/u/${esc(a.username)}">${nm(a)}</a></div><p>${esc(n.synopsis)}</p></div>
          <ul class="feat-stats"><li><b>${compact(st.subs)}</b> ${pl(st.subs, 'follower')}</li><li><b>${st.chapters}</b> ${st.chapters === 1 ? 'chapter' : 'chapters'}</li><li><b>${compact(st.likes)}</b> ${pl(st.likes, 'like')}</li></ul>
        </div></article>`;
    };

    const featured = picks.length ? `
      <div class="feat" id="feat" role="region" aria-roledescription="carousel" aria-label="Featured series">
        <div class="feat-stage">${picks.map(slide).join('')}
          ${picks.length > 1 ? `<button class="feat-arrow prev" id="featPrev" aria-label="Previous featured series">${chev(-1)}</button><button class="feat-arrow next" id="featNext" aria-label="Next featured series">${chev(1)}</button>` : ''}
        </div>
        ${picks.length > 1 ? `<div class="feat-thumbs" role="tablist" aria-label="Choose a featured series">${picks.map((n, i) => `<button role="tab" aria-selected="${i === 0}" aria-label="${esc(n.title)}" data-i="${i}">${thumb(n, { sm: true, badge: false })}</button>`).join('')}</div>` : ''}
      </div>` : `<div class="hub-empty"><p>Nothing to feature yet. Published series show up here.</p></div>`;

    let friendsBody;
    if (!me) friendsBody = `<div class="hub-empty"><p>Log in to see what your friends are reading.</p><a class="btn btn-sm" href="#/login">Log in</a></div>`;
    else {
      const requests = api.friends.incoming(me.id).map((r) => api.users.byId(r.from)).filter(Boolean);
      const activity = api.friends.activity(me.id);
      friendsBody = (requests.length || activity.length) ? `<ul class="hub-list">
        ${requests.map((u) => `<li class="fr fr-req">${userLink(u)}<div class="fr-main"><a class="fr-name" href="#/u/${esc(u.username)}">${esc(u.name)}</a><div class="fr-act">Wants to be friends</div><div class="row fr-btns"><button class="btn btn-primary btn-sm" data-accept="${u.id}">Accept</button><button class="btn btn-ghost btn-sm" data-decline="${u.id}">Decline</button></div></div></li>`).join('')}
        ${activity.map(({ user, novel, chapterNo, at }) => `<li class="fr">${userLink(user)}<div class="fr-main"><a class="fr-name" href="#/u/${esc(user.username)}">${esc(user.name)}</a>
          ${novel ? `<div class="fr-act">Reading <a href="#/novel/${esc(novel.slug)}">${esc(novel.title)}</a></div><div class="fr-time">Chapter ${chapterNo}, ${esc(timeAgo(at))}</div>` : '<div class="fr-time">Hasn’t read anything yet</div>'}</div>
          ${novel ? `<a class="go" href="#/novel/${esc(novel.slug)}" aria-label="Open ${esc(novel.title)}">${ICON_PLAY}</a>` : ''}</li>`).join('')}
      </ul>` : `<div class="hub-empty"><p>No friends yet. Open someone’s profile and choose Add friend.</p><a class="btn btn-ghost btn-sm" href="#/browse">Find authors</a></div>`;
    }

    let favBody;
    if (!me) favBody = `<div class="hub-empty"><p>Log in and favorite a series to keep it here.</p><a class="btn btn-sm" href="#/signup">Sign up</a></div>`;
    else {
      const favs = api.favorites.forUser(me.id);
      favBody = favs.length ? `<ul class="hub-list">${favs.map((n) => {
        const sp = seriesProgress(me, n);
        return `<li class="fav"><a href="#/novel/${esc(n.slug)}" tabindex="-1" aria-hidden="true">${thumb(n, { sm: true })}</a><div class="fav-main"><a class="fav-t" href="#/novel/${esc(n.slug)}">${esc(n.title)}</a>
          <div class="fav-m">${esc(n.genres[0] || '')}${n.genres[0] ? ', ' : ''}${compact(api.novels.subscribers(n))} ${pl(api.novels.subscribers(n), 'follower')}</div>
          <div class="fav-m">${sp.started ? (sp.caughtUp ? `All ${sp.chs.length} read` : `Read ${sp.doneCount} of ${sp.chs.length}`) : `${plural(sp.chs.length, 'chapter')}, not started`}</div>
          <div class="fav-bar" aria-hidden="true"><i style="width:${sp.overall}%"></i></div></div>
          <a class="go" href="#/novel/${esc(n.slug)}/ch/${sp.resumeIdx + 1}" aria-label="${sp.started ? 'Continue' : 'Start'} ${esc(n.title)}">${ICON_PLAY}</a></li>`;
      }).join('')}</ul>` : `<div class="hub-empty"><p>No favorites yet. Choose Favorite on any series page to pin it here.</p><a class="btn btn-ghost btn-sm" href="#/browse">Browse series</a></div>`;
    }

    const tCard = ({ n, st }) => `<a class="s-card t-card" href="#/novel/${esc(n.slug)}">${thumb(n)}<div class="st">${esc(n.title)}</div><div class="t-meta"><span>♥ ${compact(st.likes)}</span><span>${compact(st.subs)} subs</span></div></a>`;

    app.innerHTML = `
      <section class="hub">
        <div class="hub-feat">
          <div class="hub-head"><h1>Featured</h1><span class="refresh"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span id="featRefresh"></span></span></div>
          ${featured}
        </div>
        <div class="hub-col" id="hubFriends"><div class="hub-head"><h2>Friend activity</h2>${me ? `<a href="#/u/${esc(me.username)}">Your friends</a>` : ''}</div>${friendsBody}</div>
        <div class="hub-col"><div class="hub-head"><h2>Your favorites</h2>${me ? `<a href="#/u/${esc(me.username)}">See all</a>` : ''}</div>${favBody}</div>
      </section>
      <section class="section trend"><div class="section-head"><h2>Top trending</h2><a href="#/browse?sort=trending">See all</a></div>
        <div class="trend-wrap"><button class="rail-arrow prev" id="trPrev" aria-label="Scroll trending back">${chev(-1)}</button><div class="rail" id="trendRail">${trending.map(tCard).join('')}</div><button class="rail-arrow next" id="trNext" aria-label="Scroll trending forward">${chev(1)}</button></div></section>
      <section class="section"><div class="section-head"><h2>New series</h2><a href="#/browse?sort=new">See all</a></div>${rail(fresh)}</section>
      ${byGenre.map(({ g, list }) => `<section class="section"><div class="section-head"><h2>${esc(g)}</h2><a href="#/browse?genre=${encodeURIComponent(g)}">See all</a></div>${rail(list)}</section>`).join('')}`;

    // Featured carousel
    const slides = $$('.feat-slide', app), tabs = $$('.feat-thumbs button', app); let cur = 0;
    const show = (i) => { cur = (i + slides.length) % slides.length; slides.forEach((s, k) => { s.hidden = k !== cur; }); tabs.forEach((t, k) => t.setAttribute('aria-selected', String(k === cur))); };
    $('#featPrev')?.addEventListener('click', () => show(cur - 1));
    $('#featNext')?.addEventListener('click', () => show(cur + 1));
    tabs.forEach((t) => t.addEventListener('click', () => show(+t.dataset.i)));
    $('#feat')?.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') show(cur - 1); if (e.key === 'ArrowRight') show(cur + 1); });

    // Countdown to the daily refresh
    const tick = () => {
      const ms = api.featured.nextRefresh() - now();
      if (api.featured.today() !== db.featured_daily?.date) { render(); return; }
      const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
      $('#featRefresh').textContent = `New picks in ${h}h ${m}m`;
    };
    tick(); const timer = setInterval(tick, 30000);

    // Friend requests
    $('#hubFriends').addEventListener('click', async (e) => {
      const acc = e.target.closest('[data-accept]'); const dec = e.target.closest('[data-decline]');
      if (acc) { await api.friends.accept(me.id, acc.dataset.accept); toast(`You and ${api.users.byId(acc.dataset.accept).name} are now friends`); render(); }
      if (dec) { await api.friends.remove(me.id, dec.dataset.decline); toast('Friend request declined'); render(); }
    });

    // Trending rail arrows
    const tr = $('#trendRail'), trPrev = $('#trPrev'), trNext = $('#trNext');
    const upd = () => { trPrev.disabled = tr.scrollLeft < 4; trNext.disabled = tr.scrollLeft + tr.clientWidth >= tr.scrollWidth - 4; };
    tr.addEventListener('scroll', upd, { passive: true }); window.addEventListener('resize', upd); upd();
    trPrev.addEventListener('click', () => tr.scrollBy({ left: -tr.clientWidth * 0.8, behavior: 'smooth' }));
    trNext.addEventListener('click', () => tr.scrollBy({ left: tr.clientWidth * 0.8, behavior: 'smooth' }));

    cleanup = () => { clearInterval(timer); window.removeEventListener('resize', upd); };
  });

  /* 6b. Schedule ------------------------------------------------------------ */
  route('/daily', async () => go('/daily/' + new Date().getDay()));
  route('/daily/:d', async ({ app, params }) => {
    if (!/^[0-6]$/.test(params.d)) { location.replace('#/daily'); return; }
    const sel = +params.d; const today = new Date().getDay();
    setTitle(`${DAYS_LONG[sel]} releases`);
    // A series shows on a day if that's its release day, or a chapter is scheduled for that day in the next week.
    const soon = (n) => { const u = db.upcoming[n.id]; return u && u.at - now() < 7 * DAY && new Date(u.at).getDay() === sel ? u.at : null; };
    const list = api.novels.listPublic().filter((n) => n.update_day === sel || soon(n)).sort((a, b) => (soon(a) || Infinity) - (soon(b) || Infinity) || api.novels.stats(b).trend - api.novels.stats(a).trend);
    const whenFor = (n) => { const at = soon(n); return at ? `Next: ${new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}${sel === today ? '' : ` ${DAYS[sel]}`}` : null; };
    app.innerHTML = `<section class="sched"><div class="sched-head"><h1>Release schedule</h1></div>
      <nav class="days" aria-label="Release days">${[1, 2, 3, 4, 5, 6, 0].map((d) => dayLink(d, sel, today)).join('')}</nav>
      <h2 style="margin:22px 0 4px">${DAYS_LONG[sel]}${sel === today ? ' · today' : ''}<span class="sub muted" style="font-weight:400;font-size:var(--t-sm);margin-left:8px">${plural(list.length, 'series', 'series')}</span></h2>
      <div class="grid">${list.map((n) => sCard(n, { when: whenFor(n) })).join('') || `<div class="empty" style="grid-column:1/-1"><h3>Nothing releases on ${DAYS_LONG[sel]}s yet</h3><p>Authors choose a release day in the Studio.</p></div>`}</div></section>`;
  });

  /* 6c. Browse ------------------------------------------------------------- */
  route('/browse', async ({ app, query }) => {
    setTitle('Browse');
    const q = (query.q || '').trim().toLowerCase(); const genre = query.genre || ''; const sort = query.sort || 'trending';
    let list = api.novels.listPublic().map((n) => ({ n, st: api.novels.stats(n), a: api.users.byId(n.author_id) }));
    const hiddenMature = contentPrefs.showMature() ? 0 : db.novels.filter((n) => api.novels.isPublic(n) && n.maturity === 'mature' && (!genre || n.genres.includes(genre))).length;
    if (q) list = list.filter(({ n, a }) => [n.title, n.synopsis, a.name, a.username, ...n.tags, ...n.genres].join(' ').toLowerCase().includes(q));
    if (genre) list = list.filter(({ n }) => n.genres.includes(genre));
    // Top rated: a few reviews shouldn't beat many, so blend each average toward 3 stars until it has ~5 reviews.
    const score = (n) => { const s = api.reviews.summary(n.id); return s.count ? (s.avg * s.count + 3 * 5) / (s.count + 5) : -1; };
    list.sort((x, y) => sort === 'updated' ? (y.n.last_published_at || 0) - (x.n.last_published_at || 0) : sort === 'new' ? y.n.created_at - x.n.created_at : sort === 'subs' ? y.st.subs - x.st.subs : sort === 'rated' ? score(y.n) - score(x.n) : y.st.trend - x.st.trend);
    const link = (patch) => '#/browse?' + new URLSearchParams(Object.fromEntries(Object.entries({ q: query.q, genre, sort, ...patch }).filter(([, v]) => v))).toString();
    app.innerHTML = `<div class="browse-head"><div><h1>${q ? `Results for “${esc(query.q)}”` : genre ? esc(genre) : 'All series'}</h1><p class="muted small" style="margin:4px 0 0">${plural(list.length, 'series', 'series')}${hiddenMature ? ` · ${hiddenMature} Mature hidden (<a href="#/settings" style="color:var(--ultra);font-weight:600">show</a>)` : ''}</p></div>
      <select class="select" id="sortSel" aria-label="Sort" style="width:auto"><option value="trending" ${sort === 'trending' ? 'selected' : ''}>Trending</option><option value="subs" ${sort === 'subs' ? 'selected' : ''}>Most followed</option>${features.sql ? `<option value="rated" ${sort === 'rated' ? 'selected' : ''}>Top rated</option>` : ''}<option value="updated" ${sort === 'updated' ? 'selected' : ''}>Recently updated</option><option value="new" ${sort === 'new' ? 'selected' : ''}>Newest</option></select></div>
      <div class="chip-set"><a class="chip ${!genre ? 'on' : ''}" href="${link({ genre: '' })}">All</a>${GENRES.map((g) => `<a class="chip ${genre === g ? 'on' : ''}" href="${link({ genre: g })}">${esc(g)}</a>`).join('')}</div>
      <div class="grid">${list.map(({ n }) => sCard(n)).join('') || `<div class="empty" style="grid-column:1/-1"><h3>No series match</h3><p>Try another word or clear the genre.</p><a class="btn btn-ghost btn-sm" href="#/browse">Clear filters</a></div>`}</div>`;
    $('#sortSel').addEventListener('change', (e) => go(link({ sort: e.target.value })));
  });

  /* 6d. Novel landing page -------------------------------------------------- */
  /* Follow (was "Subscribe": the word is saved for paid writer subscriptions later).
     The database table is still called subscriptions; only the words readers see changed. */
  const ICON_BELL = '<svg class="ico-bell" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';
  const followLabel = (on, long = false) => (on ? `${ICON_BELL}Following` : `${ICON_BELL}${long ? 'Follow for updates' : 'Follow'}`);

  /* How far into each chapter a reader got, saved in this browser.
     p = where they are now (0-100), d = finished it at least once. */
  const readPos = {
    all() { try { return JSON.parse(localStorage.getItem('sfb.readpos') || '{}'); } catch { return {}; } },
    get: (chId) => readPos.all()[chId] || { p: 0, d: false },
    set(chId, pct) {
      const all = readPos.all(); const prev = all[chId] || { p: 0, d: false };
      all[chId] = { p: Math.round(pct), d: prev.d || pct >= 97 };
      try { localStorage.setItem('sfb.readpos', JSON.stringify(all)); } catch {}
    },
  };

  /** Where a reader is in a series. Used by the series page and Favorites so they always agree.
      A chapter counts as read if they finished it, or have moved past it. Resume = the chapter they're in,
      or the next one if they finished it. */
  function seriesProgress(me, n) {
    const chs = api.novels.published(n.id);
    const prog = me ? api.progress.get(me.id, n.id) : null; const progIdx = prog ? chs.findIndex((c) => c.id === prog) : -1;
    const readSet = me ? api.progress.readSet(me.id) : new Set();
    const states = chs.map((c, i) => { const pos = readPos.get(c.id); const done = pos.d || (progIdx > i) || (readSet.has(c.id) && pos.p >= 97); return { done, pct: done ? 100 : pos.p }; });
    const doneCount = states.filter((s) => s.done).length;
    const overall = chs.length ? Math.round(states.reduce((t, s) => t + s.pct, 0) / chs.length) : 0;
    const started = progIdx >= 0 || states.some((s) => s.pct > 0);
    let resumeIdx = progIdx >= 0 ? progIdx : Math.max(0, states.findIndex((s) => !s.done));
    if (progIdx >= 0 && states[progIdx]?.done && progIdx + 1 < chs.length) resumeIdx = progIdx + 1;
    return { chs, progIdx, states, doneCount, overall, started, resumeIdx, caughtUp: chs.length > 0 && doneCount === chs.length };
  }

  route('/novel/:slug', async ({ app, params, query }) => {
    const n = api.novels.bySlug(params.slug); const me = auth.current();
    if (!n) return notFound(app, 'That series does not exist.');
    const mine = me && me.id === n.author_id;
    if (!api.novels.isPublic(n) && !mine) return notFound(app, 'This series has not been published yet.');
    if (n.slug !== params.slug) { location.replace(`#/novel/${n.slug}${location.hash.includes('?') ? '?' + location.hash.split('?')[1] : ''}`); return; } // old link from before a rename
    if (matureGate(app, n)) return;
    setTitle(n.title);
    const a = api.users.byId(n.author_id); const st = api.novels.stats(n);
    const following = me ? api.subscriptions.has(me.id, n.id) : false;
    const faved = me ? api.favorites.has(me.id, n.id) : false;
    const canGift = gifting.ready && gifting.openFor(n) && !mine && api.novels.isPublic(n);
    const asc = query.sort === 'asc';
    const { chs, states, doneCount, overall, started, resumeIdx, caughtUp } = seriesProgress(me, n);
    const list = asc ? chs : [...chs].reverse();
    const next = features.sql ? db.upcoming[n.id] : null;
    const nextLine = next && next.at > now() ? `<div class="next-up">${ICON_CLOCK}<span>Next chapter <b>${esc(fmtWhen(next.at))}</b> <span class="muted">(${esc(fmtIn(next.at))})</span></span></div>` : '';

    const row = (c) => {
      const i = chs.indexOf(c); const s = states[i]; const isNew = c.published_at > now() - 7 * DAY;
      const right = s.done ? '<span class="r done">✓ Read</span>' : s.pct > 0 ? `<span class="r">${s.pct}%</span>` : '<span class="r"></span>';
      return `<li class="${s.done ? 'read' : ''}${canGift ? ' has-gift' : ''}">
        <a href="#/novel/${esc(n.slug)}/ch/${i + 1}"><span class="n"><small>Ch.</small>${i + 1}</span>
          <div><div class="t">${esc(c.title)}${isNew ? '<span class="badge badge-up">NEW</span>' : ''}</div>
            <div class="m">${esc(fmtDate(c.published_at))} · ${readMin(wordCount(c.content))} min · ♥ ${compact(c.likes)}${features.chRatings && api.chRatings.summary(c.id).count ? ` · ★ ${ratingText(api.chRatings.summary(c.id).avg)}` : ''}<span class="row-gifts" data-row-gifts="${c.id}">${c.gift_count ? ` · ${giftCountText(c.gift_count)}` : ''}</span></div>
            ${!s.done && s.pct > 0 ? `<div class="ep-prog" aria-hidden="true"><i style="width:${s.pct}%"></i></div>` : ''}</div>
          ${right}</a>
        ${canGift ? `<button type="button" class="ep-gift" data-gift-ch="${c.id}" aria-label="Send a gift for chapter ${i + 1}" title="Gift this chapter">${ICON_GIFT}</button>` : ''}
      </li>`;
    };

    app.innerHTML = `
      ${mine && !api.novels.isPublic(n) ? `<div class="pub-state" style="margin-top:16px">Draft preview. Only you can see this. <a href="#/studio/novel/${n.id}">Manage in Studio</a></div>` : ''}
      <div class="series-band" style="--cv:${esc(n.cover_color)}">
        <div class="series-top">${thumb(n, { badge: false })}
          <div><div class="chip-set" style="margin-bottom:8px">${n.genres.map((g) => `<a class="chip" href="#/browse?genre=${encodeURIComponent(g)}">${esc(g)}</a>`).join('')}</div>
            <h1>${esc(n.title)}${maturityBadge(n)}</h1><div class="by">by <a href="#/u/${esc(a.username)}">${nm(a)}</a></div>
            <div class="series-meta">${features.sql && api.reviews.summary(n.id).count ? `<a href="#rvSection" class="sm-rate" data-jump="rvSection">${stars(api.reviews.summary(n.id).avg, { small: true })}<b>${ratingText(api.reviews.summary(n.id).avg)}</b> (${api.reviews.summary(n.id).count})</a>` : ''}<span><b>${compact(st.subs)}</b> ${pl(st.subs, 'follower')}</span><span><b>${compact(st.views)}</b> ${pl(st.views, 'view')}</span><span><b>${compact(st.likes)}</b> ${pl(st.likes, 'like')}</span>${gifting.ready && gifting.openFor(n) ? `<span class="gift-pill" id="giftCount">${giftCountText(n.gift_count)}</span>` : ''}<span>${n.status === 'completed' ? '<b>Completed</b>' : n.update_day === null ? '<b>Ongoing</b>' : `Updates <b>${DAYS_LONG[n.update_day]}s</b>`}</span></div>
            ${nextLine}
            <div class="series-cta">
              ${chs.length ? `<a class="btn btn-primary btn-lg" href="#/novel/${esc(n.slug)}/ch/${started ? resumeIdx + 1 : 1}">${!started ? 'Read first chapter' : caughtUp ? `Reread · Ch. ${resumeIdx + 1}` : `Continue · Ch. ${resumeIdx + 1}`}</a>` : '<span></span>'}
              <button class="btn btn-ghost btn-lg sub-btn" id="subBtn" aria-pressed="${following}">${followLabel(following)}</button>
              ${features.v3 && n.status === 'completed' && chs.length ? `<a class="btn btn-ghost btn-lg" href="#/novel/${esc(n.slug)}/about">About this story</a>` : ''}
              <button class="btn btn-ghost btn-lg fav-btn" id="favBtn" aria-pressed="${faved}">${faved ? '★ Favorited' : '☆ Favorite'}</button>
              ${canGift ? `<button class="btn btn-ghost btn-lg gift-btn" id="giftBtn">${ICON_GIFT}Gift series</button>` : ''}
            </div>
            ${features.sql && !mine && chs.length ? quickRate(n, me) : ''}
            ${me && started && chs.length ? `<div class="series-prog"><div class="sp-row"><span>Your progress</span><b>${doneCount} of ${plural(chs.length, 'chapter')} read</b></div><div class="sp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${overall}" aria-label="Series progress"><i style="width:${overall}%"></i></div></div>` : ''}
          </div></div></div>
      <div class="series-body series-layout">
        <div>
          <div class="ep-head"><h2>${plural(chs.length, 'chapter')}</h2><button class="btn btn-soft btn-sm" id="sortBtn">${asc ? 'Oldest first' : 'Newest first'}</button></div>
          <ol class="ep-list" id="epList">${list.map(row).join('') || '<li class="muted small" style="padding:12px 0">No chapters published yet.</li>'}</ol>
          ${features.sql ? '<section class="reviews" id="rvSection" aria-labelledby="rvTitle"></section>' : ''}
        </div>
        <aside>
          <h2 style="font-size:var(--t-md);margin:24px 0 8px">About</h2>
          <p class="series-syn clamp" id="syn">${esc(n.synopsis) || '<span class="muted">No synopsis yet.</span>'}</p><button class="series-more" id="synMore">Read more</button>
          <div class="chip-set" style="margin-top:12px">${n.tags.map((t) => `<a class="chip" href="#/browse?q=${encodeURIComponent(t)}">#${esc(t)}</a>`).join('')}</div>
          ${gifting.ready && gifting.openFor(n) ? '<section class="supporters" id="supporters" aria-labelledby="supTitle"><div class="sup-head"><h2 id="supTitle">Top supporters</h2></div><p class="muted small">Loading…</p></section>' : ''}
          <a class="author-row" href="#/u/${esc(a.username)}">${crownedAvatar(a)}<div><div class="n">${nm(a)}</div><div class="b">${esc(a.bio) || 'No bio yet.'}</div></div></a>
          ${mine ? `<a class="btn btn-ghost btn-block" style="margin-top:14px" href="#/studio/novel/${n.id}">Edit in Studio</a>` : ''}
          ${features.sql && !mine ? `<button type="button" class="report-link" data-report="novel" data-report-id="${esc(n.id)}" data-report-label="${esc(n.title)}">${ICON_FLAG}Report this series</button>` : ''}
        </aside></div>`;

    if (features.sql) paintReviews({ n, host: $('#rvSection'), me, mine, sort: query.rsort || 'new' });
    if (query.go === 'reviews') setTimeout(() => $('#rvSection')?.scrollIntoView({ block: 'start' }), 50);
    app.querySelectorAll('[data-jump]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); $('#rvSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); if (a.dataset.jump === 'write') setTimeout(() => { $('#rvSection [data-edit]')?.click(); $('#rvBody')?.focus(); }, 350); }));
    // One-tap series rating at the top of the page.
    $('#qrSeries')?.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-v]'); if (!b) return;
      if (!requireAuth()) return;
      const v = +b.dataset.v; $$('#qrSeries button').forEach((x) => { x.disabled = true; });
      try { await api.reviews.setRating(me.id, n.id, v); toast(`You rated ${n.title} ${v}/5`); app.dataset.keepScroll = '1'; render(); }
      catch (err) { toast(err.message); $$('#qrSeries button').forEach((x) => { x.disabled = false; }); }
    });

    if (gifting.ready && gifting.openFor(n)) paintSupporters(n, $('#supporters'), mine);
    const afterGift = ({ chapterId } = {}) => {
      $('#giftCount').textContent = giftCountText(n.gift_count);
      if (chapterId) { const el = $(`[data-row-gifts="${chapterId}"]`); if (el) el.textContent = ` · ${giftCountText(api.chapters.byId(chapterId).gift_count)}`; }
      paintSupporters(n, $('#supporters'), mine);
      const av = $('.author-row .av-wrap'); if (av) av.outerHTML = crownedAvatar(a);
    };
    $('#giftBtn')?.addEventListener('click', () => openGiftSheet({ novel: n, onSent: afterGift }));
    $('#epList').addEventListener('click', (e) => {
      const b = e.target.closest('[data-gift-ch]'); if (!b) return;
      openGiftSheet({ novel: n, chapter: api.chapters.byId(b.dataset.giftCh), onSent: afterGift });
    });
    $('#sortBtn').addEventListener('click', () => go(`/novel/${n.slug}${asc ? '' : '?sort=asc'}`));
    $('#synMore').addEventListener('click', () => { const s = $('#syn'); s.classList.toggle('clamp'); $('#synMore').textContent = s.classList.contains('clamp') ? 'Read more' : 'Show less'; });
    $('#subBtn').addEventListener('click', async () => {
      if (!requireAuth()) return;
      const on = await api.subscriptions.toggle(me.id, n.id);
      toast(on ? `Following ${n.title}. You’ll be notified when ${a.name} posts a new chapter.` : `Unfollowed ${n.title}`); render();
    });
    $('#favBtn').addEventListener('click', async () => {
      if (!requireAuth()) return;
      const on = await api.favorites.toggle(me.id, n.id);
      toast(on ? `Added ${n.title} to your favorites` : `Removed ${n.title} from your favorites`); render();
    });
  });

  /* 6e. Reader (continuous scroll) ------------------------------------------ */
  /* Reader theme: 'auto' follows the site theme (Light/Dark/System in the account menu).
     A Light or Dark picked inside the reader used to stick forever, so the reader stayed white
     after switching the site to dark. v:3 resets light/dark once to 'auto' (sepia is kept), and
     changing the site theme now resets it too (see theme.set). */
  const READER_DEFAULTS = { v: 3, theme: 'auto', size: 18, lh: 'normal', font: 'serif' };
  const prefs = {
    get: () => {
      try {
        const saved = JSON.parse(localStorage.getItem('sfb.prefs') || localStorage.getItem('chapterhouse.v2.prefs') || '{}');
        if (saved.v !== 3) { if (saved.theme !== 'sepia') saved.theme = 'auto'; saved.v = 3; }
        return { ...READER_DEFAULTS, ...saved };
      } catch { return { ...READER_DEFAULTS }; }
    },
    set: (p) => { try { localStorage.setItem('sfb.prefs', JSON.stringify({ ...prefs.get(), ...p })); localStorage.removeItem('chapterhouse.v2.prefs'); } catch {} },
  };
  const LH = { tight: 1.5, normal: 1.7, loose: 1.95 };
  const readerTheme = (t) => (t === 'auto' ? (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light') : t);

  /* Permanent chapter links (used by notifications and shares). Chapter positions can shift when a draft
     in the middle gets published; the chapter id never changes. Sends you to the chapter's current number. */
  route('/novel/:slug/c/:cid', async ({ app, params, query }) => {
    const n = api.novels.bySlug(params.slug); const c = api.chapters.byId(params.cid);
    if (!n || !c || c.novel_id !== n.id) return notFound(app, 'That chapter does not exist.');
    const i = api.novels.published(n.id).indexOf(c);
    if (i < 0) return notFound(app, 'That chapter isn’t available right now. The writer may have taken it down.');
    const qs = new URLSearchParams(query).toString();
    location.replace(`#/novel/${n.slug}/ch/${i + 1}${qs ? '?' + qs : ''}`);
  });
  const chapterLink = (n, c) => `#/novel/${n.slug}/c/${c.id}`;

  route('/novel/:slug/ch/:n', async ({ app, params, query }) => {
    const n = api.novels.bySlug(params.slug); const me = auth.current();
    if (!n) return notFound(app, 'That series does not exist.');
    const mine = me && me.id === n.author_id;
    if (!api.novels.isPublic(n) && !mine) return notFound(app, 'This series has not been published yet.');
    if (n.slug !== params.slug) { location.replace(`#/novel/${n.slug}/ch/${params.n}`); return; }
    if (matureGate(app, n)) return;
    const chs = api.novels.published(n.id); const startIdx = parseInt(params.n, 10) - 1;
    if (!chs[startIdx]) return notFound(app, 'That chapter does not exist.');
    const upcoming = features.sql ? db.upcoming[n.id] : null;
    const a = api.users.byId(n.author_id); const p = prefs.get();
    if (VIP_READER_THEMES.has(p.theme) && !vip.isVip()) p.theme = 'auto'; // VIP reading themes end with VIP
    const following = () => (me ? api.subscriptions.has(me.id, n.id) : false);
    document.body.classList.add('reading');

    const svgBack = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>';
    const svgList = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>';
    const svgType = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V4h16v3M9 20h6M12 4v16"/></svg>';

    app.innerHTML = `<div class="reader" id="reader" data-theme="${esc(readerTheme(p.theme))}" data-font="${esc(p.font)}" style="--rd-size:${p.size}px;--rd-lh:${LH[p.lh] || 1.7}">
      <div class="rd-progress" id="rdProgress" role="progressbar" aria-label="Chapter progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="rdBar"></i></div>
      <div class="rd-top" id="rdTop"><div class="rd-top-in">
        <a class="back" href="#/novel/${esc(n.slug)}" aria-label="Back to series">${svgBack}</a>
        <div class="meta"><div class="s">${esc(n.title)}</div><div class="e"><span id="rdNow"></span><span class="rd-left" id="rdLeft"></span></div></div>
        <button class="tool" id="rdWhoBtn" aria-label="Who’s who: characters and places so far" title="Who’s who" hidden>${ICON_PEOPLE}</button>
        <button class="tool" id="rdSettingsBtn" aria-expanded="false" aria-controls="rdSettings" aria-label="Reading settings">${svgType}</button>
        <a class="tool" href="#/novel/${esc(n.slug)}" aria-label="Chapter list">${svgList}</a>
      </div></div>
      <div class="rd-settings" id="rdSettings" hidden>
        <div class="grp"><div class="lbl">Theme</div><div class="seg" id="segTheme">
          <button data-v="auto" aria-pressed="${p.theme === 'auto'}"><span class="sw sw-auto"></span>Auto</button>
          <button data-v="light" aria-pressed="${p.theme === 'light'}"><span class="sw" style="background:#fff"></span>Light</button>
          <button data-v="sepia" aria-pressed="${p.theme === 'sepia'}"><span class="sw" style="background:#f3ead8"></span>Sepia</button>
          <button data-v="dark" aria-pressed="${p.theme === 'dark'}"><span class="sw" style="background:#121317"></span>Dark</button>${vip.ready ? `
          <button data-v="midnight" data-vip-theme aria-pressed="${p.theme === 'midnight'}"><span class="sw" style="background:#1d1836"></span>Midnight<span class="vip-tag sm">VIP</span></button>
          <button data-v="forest" data-vip-theme aria-pressed="${p.theme === 'forest'}"><span class="sw" style="background:#14261d"></span>Forest<span class="vip-tag sm">VIP</span></button>` : ''}</div>
          <p class="rd-hint">Auto matches the site theme from your account menu.</p></div>
        <div class="grp"><div class="lbl">Text size</div><div class="stepper"><button id="szDown" aria-label="Smaller text">A−</button><output id="szOut">${p.size}px</output><button id="szUp" aria-label="Larger text">A+</button></div></div>
        <div class="grp"><div class="lbl">Line spacing</div><div class="seg" id="segLh"><button data-v="tight" aria-pressed="${p.lh === 'tight'}">Tight</button><button data-v="normal" aria-pressed="${p.lh === 'normal'}">Normal</button><button data-v="loose" aria-pressed="${p.lh === 'loose'}">Loose</button></div></div>
        <div class="grp"><div class="lbl">Typeface</div><div class="seg" id="segFont"><button data-v="serif" aria-pressed="${p.font === 'serif'}" style="font-family:var(--read)">Serif</button><button data-v="sans" aria-pressed="${p.font === 'sans'}">Sans</button></div></div>
      </div>
      <div class="rd-canvas" id="rdCanvas"></div>
      <div class="rd-bottom" id="rdBottom"><div class="rd-bottom-in">
        <a class="nav" id="navPrev">${svgBack}<span>Prev</span></a>
        <select id="navSel" aria-label="Jump to chapter">${chs.map((c, i) => `<option value="${i + 1}">Ch. ${i + 1} · ${esc(c.title)}</option>`).join('')}</select>
        <a class="nav" id="navNext"><span>Next</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></a>
      </div></div></div>`;

    const reader = $('#reader'), canvas = $('#rdCanvas');
    const loaded = new Set(); let current = startIdx;

    /** "Rate this chapter" row at the end of each chapter (the writer just sees the score). */
    const rateBlock = (c) => {
      if (!features.chRatings) return '';
      const sm = api.chRatings.summary(c.id);
      const avg = sm.count ? `${stars(sm.avg, { small: true })} <b>${ratingText(sm.avg)}</b> from ${plural(sm.count, 'reader')}` : '';
      if (mine) return `<div class="ep-rate mine"><b>Reader rating</b><span class="er-avg">${avg || 'No ratings yet'}</span></div>`;
      const my = me ? api.chRatings.mine(me.id, c.id) : null;
      return `<div class="ep-rate" data-rate-ch="${c.id}"><b>${my !== null ? 'Your rating' : 'Rate this chapter'}</b>${starPick('ch:' + c.id, my, 'Rate this chapter from 0 to 5 stars')}<span class="er-avg">${avg}</span></div>`;
    };
    const seriesPick = () => starPick('series', me ? api.reviews.mine(me.id, n.id)?.rating ?? null : null, `Rate ${n.title} from 0 to 5 stars`);

    /** "Previously": the last chapter's recap, collapsed if the reader finished that chapter in the last day. */
    const previously = (idx) => {
      const prev = chs[idx - 1]; if (!features.v3 || !prev || !prev.recap) return '';
      const log = me ? db.reading_log[me.id] : null;
      const fresh = log && log.novel_id === n.id && log.chapter_id === prev.id && now() - log.at < DAY;
      return `<details class="ep-prev" ${fresh ? '' : 'open'}><summary><b>Previously</b><span>Ch. ${idx} recap</span></summary><p>${esc(prev.recap)}</p></details>`;
    };
    const chapterBlock = (idx) => {
      const c = chs[idx]; const words = wordCount(c.content);
      return `<article class="ep" id="ch-${idx + 1}" data-idx="${idx}">
        <header class="ep-head"><div class="k">Chapter ${idx + 1} of ${chs.length}</div><h1>${esc(c.title)}</h1><div class="d">${esc(fmtDate(c.published_at))} · ${readMin(words)} min read · ${compact(c.views)} ${pl(c.views, 'view')}</div></header>
        ${previously(idx)}
        <div class="ep-body">${sanitize(c.content)}</div>
        ${c.author_note ? `<aside class="note"><span class="avatar" aria-hidden="true">${esc(initials(a.name))}</span><div><div class="nh">Author's note</div><div class="nn">${nm(a)}</div><div class="nb">${esc(c.author_note)}</div></div></aside>` : ''}
        ${features.v3 ? `<section class="ep-cast" id="cast-${c.id}" aria-labelledby="castH-${c.id}" hidden></section>` : ''}
        <div class="ep-actions">
          <button class="like" data-like="${c.id}" aria-pressed="${me ? api.likes.has(me.id, c.id) : false}">♥ <span>${compact(c.likes)}</span></button>
          <button class="subq" data-sub aria-pressed="${following()}">${followLabel(following())}</button>
          ${features.sql && !mine ? `<button type="button" class="report-link rd" data-report="chapter" data-report-id="${esc(c.id)}" data-report-label="Chapter ${idx + 1}: ${esc(c.title)}" aria-label="Report this chapter">${ICON_FLAG}<span>Report</span></button>` : ''}
          <span class="sp"></span>
          ${idx + 1 < chs.length ? `<a href="#/novel/${esc(n.slug)}/ch/${idx + 2}" data-next="${idx + 1}">Next chapter</a>` : ''}
        </div>
        ${rateBlock(c)}
        ${!gifting.ready || !gifting.openFor(n) ? '' : mine
          ? `<div class="gift-band mine"><span class="gb-art">${giftSvg('candle', 40)}</span><div class="gb-t"><b>Gifts on this chapter</b><span data-gift-count="${c.id}">${giftCountText(c.gift_count, 'No gifts yet')}</span></div></div>`
          : `<div class="gift-band"><span class="gb-art">${giftSvg('candle', 40)}</span><div class="gb-t"><b>Enjoyed this chapter?</b><span>Send ${esc(a.name)} a gift. <span class="gb-count" data-gift-count="${c.id}">${c.gift_count ? giftCountText(c.gift_count) + ' so far.' : ''}</span></span></div><button type="button" class="gb-btn" data-gift="${c.id}">${ICON_GIFT}Send a gift</button></div>`}
        <section class="ep-comments" id="cmts-${c.id}"></section>
        ${idx + 1 < chs.length ? `<div class="ep-next" data-sentinel="${idx + 1}"></div>` : `${n.status === 'completed' && features.v3 && !(upcoming && upcoming.at > now()) ? `<section class="ep-fin" aria-label="The end"><div class="k">The end</div><h2>You finished ${esc(n.title)}</h2><p>Endings are unlocked now. See where everyone ended up, and read what ${esc(a.name)} has to say.</p><a class="btn btn-primary" href="#/novel/${esc(n.slug)}/about">About this story</a></section>` : ''}<div class="ep-end"><b>You are caught up</b>${upcoming && upcoming.at > now() ? `The next chapter arrives ${esc(fmtWhen(upcoming.at))} (${esc(fmtIn(upcoming.at))}).` : n.status === 'completed' ? 'This series is complete.' : n.update_day !== null ? `New chapters arrive on ${DAYS_LONG[n.update_day]}s.` : 'More is on the way.'}${features.sql && !mine ? `<div class="ep-series-rate"><span>How’s the series so far?</span>${seriesPick()}<a class="ep-review" href="#/novel/${esc(n.slug)}?go=reviews">${api.reviews.mine(me?.id, n.id)?.body ? 'Edit your review' : 'Write a review'}</a></div>` : ''}<br><button class="btn btn-sm" data-sub data-long aria-pressed="${following()}" style="margin-top:12px">${followLabel(following(), true)}</button></div>`}
      </article>`;
    };

    function renderComments(c) {
      const host = $(`#cmts-${c.id}`); if (!host) return;
      const list = api.comments.forChapter(c.id);
      host.innerHTML = `<h2>Comments <span class="c">${list.length}</span></h2>
        ${me ? `<form class="c-form" data-ch="${c.id}"><label class="sr-only" for="cb-${c.id}">Comment on chapter ${c.chapter_number}</label><textarea id="cb-${c.id}" placeholder="Leave a comment on this chapter" maxlength="2000" required></textarea><div class="row"><button class="btn btn-sm" type="submit">Post</button></div></form>`
             : `<div class="c-login"><a href="#/login?next=${encodeURIComponent(parseHash().path)}">Log in</a> to comment on this chapter.</div>`}
        ${list.map((cm) => { const u = api.users.byId(cm.user_id); return `<div class="comment"><span class="avatar${avFrame(u)}" aria-hidden="true">${esc(initials(u?.name))}</span><div><div class="w"><b>${nm(u)}</b>${u?.id === n.author_id ? '<span class="badge badge-new">Author</span>' : ''}<time>${esc(timeAgo(cm.created_at))}</time>${me && (me.id === cm.user_id || mine) ? `<button class="del" data-del="${cm.id}">Delete</button>` : ''}${features.sql && me?.id !== cm.user_id ? `<button class="del" data-report="comment" data-report-id="${esc(cm.id)}" data-report-label="${esc(u?.name || 'someone')}’s comment">Report</button>` : ''}</div><div class="b">${esc(cm.body)}</div></div></div>`; }).join('') || `<p class="small" style="color:var(--rd-muted);padding:12px 0">No comments yet. Be the first.</p>`}`;
      host.querySelector('form')?.addEventListener('submit', async (e) => { e.preventDefault(); const ta = e.target.querySelector('textarea'); if (!ta.value.trim()) return; const btn = e.submitter; if (btn) btn.disabled = true; try { await api.comments.add(c.id, me.id, ta.value); toast('Comment posted'); renderComments(c); } finally { if (btn) btn.disabled = false; } });
      host.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => { if (!(await askConfirm('This comment will be deleted for everyone.', { title: 'Delete comment?', ok: 'Delete', danger: true }))) return; await api.comments.remove(b.dataset.del); renderComments(c); }));
    }

    /* "In this chapter": visible bible entries this chapter mentions, as of this chapter (from chapter_cast()). */
    async function renderCast(c, idx) {
      const host = $(`#cast-${c.id}`); if (!host) return;
      const { data, error } = await sb.rpc('chapter_cast', { p_novel: n.id, p_chapter: c.id });
      const list = (!error && data?.entries) || []; if (!list.length) return;
      let sel = null;
      const card = (e) => `<div class="ec-card">${bibleAvatar(e, 'lg')}<div><b>${esc(e.name)}</b>${e.say ? ` <span class="ww-say">say “${esc(e.say)}”</span>` : ''}${e.role ? `<span class="ww-role">${esc(e.role)}</span>` : ''}${e.summary ? `<p>${esc(e.summary)}</p>` : ''}
          ${(e.links || []).length ? `<div class="ww-links"><span>Linked</span>${e.links.map((l) => `<button type="button" class="ww-link" data-cast-go="${esc(l.id)}">${bibleAvatar(l, 'xs')}${esc(l.label)} · ${esc(l.name)}</button>`).join('')}</div>` : ''}</div></div>`;
      const paint = () => {
        const e = list.find((x) => x.id === sel);
        host.innerHTML = `<div class="ec-head"><h2 id="castH-${c.id}">In this chapter</h2><button type="button" class="ec-all" data-cast-all>Full Who’s who</button></div>
          <ul class="ec-row">${list.map((x) => `<li><button type="button" data-cast-pick="${esc(x.id)}" aria-pressed="${x.id === sel}">${bibleAvatar(x, 'lg')}<span>${esc(x.name)}</span></button></li>`).join('')}</ul>
          ${e ? card(e) : '<p class="ec-hint">Tap a name for a spoiler-free reminder.</p>'}`;
      };
      host.addEventListener('click', async (ev) => {
        const b = ev.target.closest('[data-cast-pick]'); if (b) { sel = sel === b.dataset.castPick ? null : b.dataset.castPick; paint(); return; }
        const g = ev.target.closest('[data-cast-go]'); if (g) { if (list.some((x) => x.id === g.dataset.castGo)) { sel = g.dataset.castGo; paint(); } else openGuide(idx + 1); return; }
        if (ev.target.closest('[data-cast-all]')) openGuide(idx + 1);
      });
      paint(); host.hidden = false;
    }
    async function openGuide(upto) {
      const data = await bible.forReader(n.id, upto);
      if (!data) { toast('Couldn’t load the guide. Try again in a moment.'); return; }
      openWhosWho({ n, upto, data, mount: reader });
    }

    function appendChapter(idx) {
      if (loaded.has(idx) || !chs[idx]) return;
      loaded.add(idx);
      canvas.insertAdjacentHTML('beforeend', chapterBlock(idx));
      renderComments(chs[idx]);
      renderCast(chs[idx], idx);
      const sentinel = canvas.querySelector(`[data-sentinel="${idx + 1}"]`); if (sentinel) io.observe(sentinel);
      headIO.observe($(`#ch-${idx + 1}`));
    }

    // Continuous scroll: when the end of a chapter comes into view, append the next one.
    const io = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); appendChapter(+e.target.dataset.sentinel); } }), { rootMargin: '600px 0px' });
    // Track which chapter is "current" for the top bar, dropdown, URL and progress.
    const headIO = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) setCurrent(+e.target.dataset.idx); }), { rootMargin: '-40% 0px -55% 0px' });
    function setCurrent(idx) {
      if (idx === current && $('#rdNow').textContent) return;
      current = idx; const c = chs[idx];
      $('#rdNow').textContent = `Ch. ${idx + 1} · ${c.title}`;
      $('#navSel').value = String(idx + 1);
      $('#navPrev').setAttribute('aria-disabled', idx === 0); $('#navPrev').href = idx > 0 ? `#/novel/${n.slug}/ch/${idx}` : '#';
      $('#navNext').setAttribute('aria-disabled', idx + 1 >= chs.length); $('#navNext').href = idx + 1 < chs.length ? `#/novel/${n.slug}/ch/${idx + 2}` : '#';
      history.replaceState(null, '', `#/novel/${n.slug}/ch/${idx + 1}`);
      setTitle(`Ch. ${idx + 1} · ${n.title}`);
      api.novels.recordView(n.id, c.id); // counted when the reader actually reaches the chapter, not when it preloads
      if (me) api.progress.set(me.id, n.id, c.id, idx === startIdx && !leftStart ? spot.p : 0);
      if (idx !== startIdx) leftStart = true;
      updateProgress();
    }
    // Sync how far into the chapter you are every 20 seconds, so another device can pick up the same spot.
    const syncTimer = me ? setInterval(() => { const p = chapterPct(current); if (p >= 0) api.progress.set(me.id, n.id, chs[current].id, p); }, 20000) : null;

    /* Chapter progress: how far through the current chapter's text you are (not the whole page,
       which keeps growing as chapters load). Also shows minutes left and saves your spot. */
    let saveAt = 0;
    function chapterPct(idx) {
      const body = $(`#ch-${idx + 1} .ep-body`); if (!body) return -1;
      const r = body.getBoundingClientRect(); const view = window.innerHeight;
      const total = r.height - view * 0.6; if (total <= 0) return r.top < view ? 100 : 0;
      return Math.min(100, Math.max(0, ((view * 0.4 - r.top) / total) * 100));
    }
    function updateProgress() {
      const pct = chapterPct(current); const c = chs[current]; if (pct < 0) return;
      $('#rdBar').style.width = pct + '%';
      $('#rdProgress').setAttribute('aria-valuenow', String(Math.round(pct)));
      const left = Math.ceil(readMin(wordCount(c.content)) * (1 - pct / 100));
      $('#rdLeft').textContent = pct >= 99 ? ' · Finished' : ` · ${Math.round(pct)}% · ${left} min left`;
      const t = Date.now(); if (t - saveAt > 600 || pct >= 97) { saveAt = t; readPos.set(c.id, pct); }
    }

    // Pick up where you left off in this chapter (read before anything saves a new position).
    const spot = { ...readPos.get(chs[startIdx].id) };
    // Nothing saved on this device? Use the spot saved to the account from another device.
    if (me && !spot.p && !spot.d && api.progress.get(me.id, n.id) === chs[startIdx].id) spot.p = api.progress.pct(me.id, n.id) || 0;
    const toComments = query.to === 'comments';
    let leftStart = false;
    appendChapter(startIdx); setCurrent(startIdx);
    if (toComments) requestAnimationFrame(() => setTimeout(() => $(`#cmts-${chs[startIdx].id}`)?.scrollIntoView({ block: 'start' }), 60));
    else if (spot.p > 3 && spot.p < 97) {
      requestAnimationFrame(() => setTimeout(() => {
        const body = $(`#ch-${startIdx + 1} .ep-body`); if (!body) return;
        const r = body.getBoundingClientRect(); const view = window.innerHeight;
        const y = window.scrollY + r.top - view * 0.4 + (spot.p / 100) * (r.height - view * 0.6);
        window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
        toast(`Picked up where you left off (${spot.p}%)`);
      }, 60));
    }

    // Who's who: only shows up if the writer has made bible entries visible to readers.
    const whoBtn = $('#rdWhoBtn');
    bible.forReader(n.id, chs.length).then((all) => { if (all && (all.entries.length || all.locked)) whoBtn.hidden = false; });
    whoBtn.addEventListener('click', () => openGuide(current + 1));

    // Hide chrome on scroll down, reveal on scroll up; progress bar.
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY; const dy = y - lastY; lastY = y;
      if (Math.abs(dy) > 6 && settings.hidden) { const hide = dy > 0 && y > 80; $('#rdTop').classList.toggle('hide', hide); $('#rdBottom').classList.toggle('hide', hide); reader.classList.toggle('chrome-hidden', hide); }
      updateProgress();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    const saveOnLeave = () => { const c = chs[current]; const pct = chapterPct(current); if (c && pct >= 0) { readPos.set(c.id, pct); if (me) api.progress.set(me.id, n.id, c.id, pct); } };
    window.addEventListener('pagehide', saveOnLeave);

    // Settings popover
    const settings = $('#rdSettings'), sBtn = $('#rdSettingsBtn');
    const closeSettings = () => { settings.hidden = true; sBtn.setAttribute('aria-expanded', 'false'); };
    sBtn.addEventListener('click', () => { settings.hidden = !settings.hidden; sBtn.setAttribute('aria-expanded', String(!settings.hidden)); });
    const onDocClick = (e) => { if (!settings.hidden && !settings.contains(e.target) && e.target !== sBtn && !sBtn.contains(e.target)) closeSettings(); };
    document.addEventListener('click', onDocClick);
    const seg = (id, key, apply) => $(id).addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (!b) return; prefs.set({ [key]: b.dataset.v }); $$('button', $(id)).forEach((x) => x.setAttribute('aria-pressed', x === b)); apply(b.dataset.v); });
    // VIP reading themes: everyone sees them, only VIP members can pick them.
    $('#segTheme').addEventListener('click', (e) => { if (e.target.closest('button[data-vip-theme]') && !vip.isVip()) { e.stopImmediatePropagation(); go('/vip?from=theme'); } }, true);
    seg('#segTheme', 'theme', (v) => { reader.dataset.theme = readerTheme(v); });
    seg('#segLh', 'lh', (v) => { reader.style.setProperty('--rd-lh', LH[v]); updateProgress(); });
    seg('#segFont', 'font', (v) => { reader.dataset.font = v; updateProgress(); });
    const setSize = (d) => { const size = Math.min(26, Math.max(14, prefs.get().size + d)); prefs.set({ size }); reader.style.setProperty('--rd-size', size + 'px'); $('#szOut').textContent = size + 'px'; updateProgress(); };
    $('#szDown').addEventListener('click', () => setSize(-1)); $('#szUp').addEventListener('click', () => setSize(1));
    // If the reader is on Auto and the site theme changes (e.g. System and the device flips), follow it.
    const themeObs = new MutationObserver(() => { if (prefs.get().theme === 'auto') reader.dataset.theme = readerTheme('auto'); });
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    // Bottom nav
    $('#navSel').addEventListener('change', (e) => go(`/novel/${n.slug}/ch/${e.target.value}`));
    canvas.addEventListener('click', async (e) => {
      const star = e.target.closest('[data-sp] [data-v]');
      if (star) {
        if (!requireAuth()) return;
        const key = star.closest('[data-sp]').dataset.sp; const v = +star.dataset.v;
        try {
          if (key.startsWith('ch:')) {
            const id = key.slice(3); await api.chRatings.set(me.id, id, v);
            const blk = canvas.querySelector(`[data-rate-ch="${id}"]`); if (blk) blk.outerHTML = rateBlock(api.chapters.byId(id));
            toast(`You rated this chapter ${v}/5`);
          } else {
            await api.reviews.setRating(me.id, n.id, v);
            canvas.querySelectorAll('[data-sp="series"]').forEach((el) => { el.outerHTML = seriesPick(); });
            toast(`You rated ${n.title} ${v}/5`);
          }
        } catch (err) { toast(err.message); }
        return;
      }
      const nxt = e.target.closest('[data-next]');
      if (nxt) { const block = $(`#ch-${+nxt.dataset.next + 1}`); if (block) { e.preventDefault(); block.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; } }
      const gift = e.target.closest('[data-gift]');
      if (gift) {
        const gc = api.chapters.byId(gift.dataset.gift);
        openGiftSheet({ novel: n, chapter: gc, onSent: ({ chapterId }) => { if (!chapterId) return; $$(`[data-gift-count="${chapterId}"]`, canvas).forEach((el) => { el.textContent = giftCountText(api.chapters.byId(chapterId).gift_count) + ' so far.'; }); } });
        return;
      }
      const like = e.target.closest('[data-like]'); const sub = e.target.closest('[data-sub]');
      if (like) { if (!requireAuth()) return; const on = await api.likes.toggle(me.id, like.dataset.like); like.setAttribute('aria-pressed', on); like.querySelector('span').textContent = compact(api.chapters.byId(like.dataset.like).likes); }
      if (sub) {
        if (!requireAuth()) return;
        const on = await api.subscriptions.toggle(me.id, n.id);
        $$('[data-sub]', canvas).forEach((b) => { b.setAttribute('aria-pressed', on); b.innerHTML = followLabel(on, b.hasAttribute('data-long')); });
        toast(on ? `Following ${n.title}. You’ll hear about new chapters.` : `Unfollowed ${n.title}`);
      }
    });
    const onKey = (e) => { if (e.target.matches('input, textarea, select, [contenteditable]')) return; if (e.key === 'ArrowRight' && current + 1 < chs.length) go(`/novel/${n.slug}/ch/${current + 2}`); if (e.key === 'ArrowLeft' && current > 0) go(`/novel/${n.slug}/ch/${current}`); if (e.key === 'Escape') closeSettings(); };
    document.addEventListener('keydown', onKey);
    cleanup = () => { saveOnLeave(); clearInterval(syncTimer); io.disconnect(); headIO.disconnect(); themeObs.disconnect(); window.removeEventListener('scroll', onScroll); window.removeEventListener('pagehide', saveOnLeave); document.removeEventListener('click', onDocClick); document.removeEventListener('keydown', onKey); };
  });

  /* 6f. Auth views ---------------------------------------------------------- */
  route('/login', async ({ app, query }) => {
    setTitle('Log in');
    app.innerHTML = `<section class="auth"><h1>Welcome back</h1><p class="lead">Pick up where you left off.</p>
      <form id="loginForm" novalidate><div class="field"><label for="li_id">Email</label><input class="input" id="li_id" type="email" autocomplete="email" required></div>
      <div class="field"><div class="row between"><label for="li_pw">Password</label><a class="forgot" href="#/forgot" id="forgotLink">Forgot password?</a></div><input class="input" id="li_pw" type="password" autocomplete="current-password" required></div>
      <div class="form-error" id="err" role="alert"></div><button class="btn btn-primary btn-block btn-lg" type="submit">Log in</button></form>
      <p class="alt">New here? <a href="#/signup">Create an account</a></p></section>`;
    // Carry the typed email over to the reset page.
    $('#forgotLink').addEventListener('click', (e) => { const v = $('#li_id').value.trim(); if (v) { e.preventDefault(); go('/forgot?email=' + encodeURIComponent(v)); } });
    $('#loginForm').addEventListener('submit', async (e) => { e.preventDefault(); const btn = e.submitter; if (btn) btn.disabled = true; try { const u = await auth.login($('#li_id').value, $('#li_pw').value); toast(u ? `Logged in as ${u.name}` : 'Logged in'); go(query.next || '/'); } catch (err) { $('#err').textContent = err.message; } finally { if (btn) btn.disabled = false; } });
  });
  route('/signup', async ({ app, query }) => {
    setTitle('Sign up');
    app.innerHTML = `<section class="auth"><h1>Create your account</h1><p class="lead">Follow series, comment on chapters, write your own.</p>
      <form id="signupForm" novalidate>
      <div class="field"><label for="su_name">Display name</label><input class="input" id="su_name" autocomplete="name" required></div>
      <div class="field"><label for="su_user">Username</label><input class="input" id="su_user" autocomplete="username" required><span class="hint">Letters, numbers, underscores. This is your public handle.</span></div>
      <div class="field"><label for="su_email">Email</label><input class="input" id="su_email" type="email" autocomplete="email" required></div>
      <div class="field"><label for="su_pw">Password</label><input class="input" id="su_pw" type="password" autocomplete="new-password" required><span class="hint">At least 8 characters.</span></div>
      <div class="form-error" id="err" role="alert"></div><button class="btn btn-primary btn-block btn-lg" type="submit">Create account</button></form>
      <p class="alt">Already have one? <a href="#/login">Log in</a></p></section>`;
    $('#signupForm').addEventListener('submit', async (e) => {
      e.preventDefault(); const btn = e.submitter; if (btn) btn.disabled = true;
      try {
        const email = $('#su_email').value.trim();
        const u = await auth.signup({ name: $('#su_name').value, username: $('#su_user').value.trim(), email, password: $('#su_pw').value });
        if (u?.pending) { app.innerHTML = `<section class="auth"><h1>Check your email</h1><p class="lead">We sent a confirmation link to <b>${esc(email)}</b>. Open it to finish creating your account, then you will be logged in.</p><p class="alt"><a href="#/login">Back to log in</a></p></section>`; return; }
        toast(`Welcome, ${u?.name || 'reader'}`); go(query.next || '/');
      } catch (err) { $('#err').textContent = err.message; } finally { if (btn) btn.disabled = false; }
    });
  });

  /* Forgot password: Supabase emails a link. Opening it signs you in for a moment and lands on #/reset-password.
     In Supabase > Authentication > URL Configuration, the site's address must be in Redirect URLs. */
  route('/forgot', async ({ app, query }) => {
    setTitle('Reset your password');
    app.innerHTML = `<section class="auth"><h1>Reset your password</h1><p class="lead">Enter the email you signed up with. We’ll send you a link to choose a new password.</p>
      ${query.expired ? '<div class="pub-state" role="status" style="margin-bottom:16px">That reset link expired or was already used. Request a new one below.</div>' : ''}
      <form id="fgForm" novalidate><div class="field"><label for="fg_email">Email</label><input class="input" id="fg_email" type="email" autocomplete="email" value="${esc(query.email || '')}" required></div>
      <div class="form-error" id="err" role="alert"></div><button class="btn btn-primary btn-block btn-lg" type="submit">Send reset link</button></form>
      <p class="alt">Remembered it? <a href="#/login">Log in</a></p></section>`;
    $('#fgForm').addEventListener('submit', async (e) => {
      e.preventDefault(); const btn = e.submitter; const email = $('#fg_email').value.trim(); $('#err').textContent = '';
      if (!/^\S+@\S+\.\S+$/.test(email)) { $('#err').textContent = 'Enter a valid email address.'; return; }
      if (btn) btn.disabled = true;
      try {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
        if (error) throw new Error(/rate|seconds/i.test(error.message) ? 'Too many tries. Wait a minute, then try again.' : error.message);
        // Same message whether or not the account exists, so this page can't be used to check who has an account.
        app.innerHTML = `<section class="auth"><h1>Check your email</h1><p class="lead">If an account uses <b>${esc(email)}</b>, a reset link is on its way. It works once and expires after an hour.</p><p class="muted small">Nothing after a few minutes? Check spam, or <a href="#/forgot?email=${encodeURIComponent(email)}" style="color:var(--ultra);font-weight:600">send it again</a>.</p><p class="alt"><a href="#/login">Back to log in</a></p></section>`;
      } catch (err) { $('#err').textContent = err.message; } finally { if (btn) btn.disabled = false; }
    });
  });

  route('/reset-password', async ({ app, stale }) => {
    setTitle('Choose a new password');
    const { data } = await sb.auth.getSession(); if (stale()) return;
    if (!data.session) {
      app.innerHTML = `<section class="auth"><h1>Link expired</h1><p class="lead">This reset link has expired or was already used.</p><a class="btn btn-primary btn-block btn-lg" href="#/forgot">Send a new link</a></section>`;
      return;
    }
    app.innerHTML = `<section class="auth"><h1>Choose a new password</h1><p class="lead">For ${esc(data.session.user.email || 'your account')}.</p>
      <form id="rpForm" novalidate>
        <div class="field"><label for="rp_pw">New password</label><input class="input" id="rp_pw" type="password" autocomplete="new-password" required><span class="hint">At least 8 characters.</span></div>
        <div class="field"><label for="rp_again">Confirm new password</label><input class="input" id="rp_again" type="password" autocomplete="new-password" required></div>
        <div class="form-error" id="err" role="alert"></div><button class="btn btn-primary btn-block btn-lg" type="submit">Save new password</button></form></section>`;
    $('#rpForm').addEventListener('submit', async (e) => {
      e.preventDefault(); const btn = e.submitter; const pw = $('#rp_pw').value, again = $('#rp_again').value; $('#err').textContent = '';
      if (pw.length < 8) { $('#err').textContent = 'Passwords need at least 8 characters.'; return; }
      if (pw !== again) { $('#err').textContent = 'The passwords don’t match.'; return; }
      if (btn) btn.disabled = true;
      try {
        const { error } = await sb.auth.updateUser({ password: pw });
        if (error) throw new Error(/different|same/i.test(error.message) ? 'Choose a password you haven’t used on this account.' : error.message);
        toast('Password changed. You’re logged in.'); go('/');
      } catch (err) { $('#err').textContent = err.message; } finally { if (btn) btn.disabled = false; }
    });
  });

  /* 6g. Profile + notifications -------------------------------------------- */
  route('/u/:username', async ({ app, params }) => {
    const u = api.users.byUsername(params.username); if (!u) return notFound(app, 'No one has that username.');
    setTitle(u.name); const me = auth.current(); const mine = me && me.id === u.id;
    const published = api.novels.byAuthor(u.id).filter(api.novels.isPublic);
    const subs = api.subscriptions.forUser(u.id).map((s) => api.novels.byId(s.novel_id)).filter((n) => n && api.novels.isPublic(n));
    const favs = api.favorites.forUser(u.id); const friends = api.friends.list(u.id);
    const fs = me && !mine ? api.friends.status(me.id, u.id) : 'none';
    const actions = mine ? '<button class="btn btn-ghost btn-sm" id="editProfile">Edit profile</button><button class="btn btn-soft btn-sm" id="logoutBtn">Log out</button>'
      : fs === 'friends' ? '<span class="fr-state">✓ Friends</span><button class="btn btn-ghost btn-sm" data-fr="remove">Remove friend</button>'
      : fs === 'outgoing' ? '<span class="fr-state">Friend request sent</span><button class="btn btn-ghost btn-sm" data-fr="remove">Cancel request</button>'
      : fs === 'incoming' ? '<button class="btn btn-primary btn-sm" data-fr="accept">Accept friend request</button><button class="btn btn-ghost btn-sm" data-fr="remove">Decline</button>'
      : '<button class="btn btn-primary btn-sm" data-fr="request">Add friend</button>';
    const reportBtn = features.sql && !mine ? `<button type="button" class="report-link" data-report="user" data-report-id="${esc(u.id)}" data-report-label="@${esc(u.username)}">${ICON_FLAG}Report</button>` : '';
    const banner = vip.flairOf(u)?.banner_id;
    app.innerHTML = `${banner ? `<div class="vip-banner bn-${esc(banner)}" aria-hidden="true"></div>` : ''}<header class="profile-head${banner ? ' has-banner' : ''}"><span class="avatar lg${avFrame(u)}" aria-hidden="true">${esc(initials(u.name))}</span><div><h1>${nm(u)}</h1><div class="h">@${esc(u.username)} · joined ${esc(fmtDate(u.created_at))}</div><p class="bio">${esc(u.bio) || (mine ? 'Add a short bio so readers know who you are.' : '')}</p></div><div class="row profile-actions">${actions}${reportBtn}</div></header>
      <div id="profileEdit"></div>
      <section class="section"><div class="section-head"><h2>Friends<span class="sub">${friends.length}</span></h2></div>${friends.length ? `<ul class="friend-chips">${friends.map((f) => `<li><a href="#/u/${esc(f.username)}"><span class="avatar" aria-hidden="true">${esc(initials(f.name))}</span>${esc(f.name)}</a></li>`).join('')}</ul>` : `<div class="empty"><h3>No friends yet</h3><p>${mine ? 'Open someone’s profile and choose Add friend.' : 'Send a friend request to be the first.'}</p></div>`}</section>
      <section class="section"><div class="section-head"><h2>Favorites<span class="sub">${favs.length}</span></h2></div><div class="grid">${favs.map(sCard).join('') || `<div class="empty" style="grid-column:1/-1"><h3>No favorites yet</h3><p>${mine ? 'Choose Favorite on a series page to keep it here.' : 'Nothing favorited yet.'}</p></div>`}</div></section>
      <section class="section"><div class="section-head"><h2>${mine ? 'Your series' : `Series by ${esc(u.name)}`}</h2></div><div class="grid">${published.map(sCard).join('') || `<div class="empty" style="grid-column:1/-1"><h3>Nothing published yet</h3><p>${mine ? 'Series you publish show up here.' : 'Check back later.'}</p>${mine ? '<a class="btn btn-sm" href="#/studio">Open Studio</a>' : ''}</div>`}</div></section>
      <section class="section"><div class="section-head"><h2>Following<span class="sub">${subs.length}</span></h2></div><div class="grid">${subs.map(sCard).join('') || `<div class="empty" style="grid-column:1/-1"><h3>Not following anything yet</h3><p>Follow a series and new chapters will show up in your notifications.</p><a class="btn btn-ghost btn-sm" href="#/browse">Browse series</a></div>`}</div></section>`;
    $('#logoutBtn')?.addEventListener('click', async () => { await auth.logout(); toast('Logged out'); if (location.hash === '#/') render(); else go('/'); });
    $$('[data-fr]', app).forEach((b) => b.addEventListener('click', async () => {
      if (!requireAuth()) return;
      const act = b.dataset.fr;
      if (act === 'request') { await api.friends.request(me.id, u.id); toast(`Friend request sent to ${u.name}`); }
      if (act === 'accept') { await api.friends.accept(me.id, u.id); toast(`You and ${u.name} are now friends`); }
      if (act === 'remove') { const label = fs === 'friends' ? `Remove ${u.name} from your friends?` : null; if (label && !(await askConfirm(label, { ok: 'Remove friend', danger: true }))) return; await api.friends.remove(me.id, u.id); toast(fs === 'friends' ? 'Friend removed' : fs === 'incoming' ? 'Friend request declined' : 'Friend request canceled'); }
      render();
    }));
    $('#editProfile')?.addEventListener('click', () => {
      $('#profileEdit').innerHTML = `<form class="card" id="pf" style="max-width:520px;margin-bottom:8px"><div class="field"><label for="pf_name">Display name</label><input class="input" id="pf_name" value="${esc(u.name)}" required></div><div class="field"><label for="pf_bio">Bio</label><textarea class="textarea" id="pf_bio" maxlength="280">${esc(u.bio)}</textarea></div><div class="row"><button class="btn" type="submit">Save changes</button><button class="btn btn-ghost" type="button" id="pfCancel">Cancel</button></div></form>`;
      $('#pfCancel').addEventListener('click', () => { $('#profileEdit').innerHTML = ''; });
      $('#pf').addEventListener('submit', async (e) => { e.preventDefault(); await api.users.update(u.id, { name: $('#pf_name').value.trim() || u.name, bio: $('#pf_bio').value.trim() }); toast('Profile saved'); render(); });
    });
  });

  /* Notifications. Reading: new chapters from series you follow, friend requests, report updates.
     Your writing: comments, follows, likes, reviews, milestones and scheduled releases on your series.
     Likes and follows on the same thing on the same day are grouped into one line. */
  const NOTICE_KINDS = [
    ['comment', 'Comments on your chapters'], ['review', 'Reviews of your series'], ['follow', 'New followers'],
    ['like', 'Likes on your chapters'], ['milestone', 'Follower milestones'], ['released', 'Scheduled chapters going live'],
  ];
  const WRITING_KINDS = new Set(['comment', 'review', 'follow', 'like', 'milestone', 'released', 'removed']);
  const REPORT_WHAT = { novel: 'series', chapter: 'chapter', comment: 'comment', review: 'review', user: 'profile' };

  function noticeItems(me) {
    const items = [];
    api.notifications.forUser(me.id).forEach((x) => {
      const n = api.novels.byId(x.novel_id); const c = api.chapters.byId(x.chapter_id);
      if (!n || !c || c.status !== 'published' || !api.novels.isPublic(n)) return;
      const a = api.users.byId(n.author_id); const i = api.novels.published(n.id).indexOf(c) + 1;
      items.push({ tab: 'reading', at: x.created_at, unread: !x.read_at, n, href: chapterLink(n, c), html: `<b>${esc(a?.name || 'A writer')}</b> posted Chapter ${i} of <b>${esc(n.title)}</b>: ${esc(c.title)}` });
    });
    // Group likes (per chapter) and follows (per series) that happened on the same day.
    const groups = new Map();
    db.notices.filter((x) => x.user_id === me.id).forEach((x) => {
      const day = new Date(Number(x.created_at)).toDateString();
      const key = x.kind === 'like' ? `like:${x.chapter_id}:${day}` : x.kind === 'follow' ? `follow:${x.novel_id}:${day}` : `one:${x.id}`;
      const g = groups.get(key); if (g) { g.list.push(x); g.at = Math.max(g.at, Number(x.created_at)); g.unread ||= !x.read_at; }
      else groups.set(key, { list: [x], at: Number(x.created_at), unread: !x.read_at });
    });
    groups.forEach(({ list, at, unread }) => {
      const x = list[0]; const n = api.novels.byId(x.novel_id); const c = x.chapter_id ? api.chapters.byId(x.chapter_id) : null;
      const actors = [...new Set(list.map((y) => y.actor_id).filter(Boolean))].map((id) => api.users.byId(id)?.name || 'Someone');
      const who = actors.length === 0 ? 'Someone' : actors.length === 1 ? `<b>${esc(actors[0])}</b>` : actors.length === 2 ? `<b>${esc(actors[0])}</b> and <b>${esc(actors[1])}</b>` : `<b>${esc(actors[0])}</b> and ${actors.length - 1} others`;
      const title = n ? `<b>${esc(n.title)}</b>` : 'your series';
      const chNo = n && c ? api.novels.published(n.id).indexOf(c) + 1 : 0;
      const chName = chNo ? `Chapter ${chNo}` : 'a chapter';
      const base = { tab: WRITING_KINDS.has(x.kind) ? 'writing' : 'reading', at, unread, n };
      switch (x.kind) {
        case 'comment': items.push({ ...base, icon: 'comment', href: n && c ? chapterLink(n, c) + '?to=comments' : null, html: `${who} commented on ${chName} of ${title}`, quote: x.body }); break;
        case 'like': items.push({ ...base, icon: 'like', href: n && c ? chapterLink(n, c) : null, html: `${who} liked ${chName} of ${title}` }); break;
        case 'follow': items.push({ ...base, icon: 'follow', href: n ? `#/novel/${n.slug}` : null, html: `${who} started following ${title}` }); break;
        case 'review': items.push({ ...base, icon: 'review', href: n ? `#/novel/${n.slug}?go=reviews` : null, html: `${who} rated ${title} ${stars(x.value || 0, { small: true })}`, quote: x.body }); break;
        case 'milestone': items.push({ ...base, icon: 'milestone', href: n ? `#/novel/${n.slug}` : null, html: `${title} reached <b>${Number(x.value).toLocaleString()} followers</b>. Nice work.` }); break;
        case 'released': items.push({ ...base, icon: 'released', href: n && c ? chapterLink(n, c) : null, html: `Your scheduled chapter <b>${esc(x.body || 'Untitled')}</b> is now live on ${title}` }); break;
        case 'removed': items.push({ ...base, icon: 'flag', href: n ? `#/studio/novel/${n.id}` : null, html: `A moderator took down your ${esc(REPORT_WHAT[x.ref_id] || 'post')}${n ? ` on ${title}` : ''} for breaking the community rules.`, quote: x.body ? `Reason: ${x.body}` : '' }); break;
        case 'report_closed': items.push({ ...base, icon: 'flag', href: null, html: `Thanks for your report about a ${esc(REPORT_WHAT[x.ref_id] || 'post')}${n ? ` on ${title}` : ''}. ${x.body === 'action' ? 'A moderator took action.' : 'A moderator reviewed it and didn’t find a rule break.'}` }); break;
        default: break;
      }
    });
    return items.sort((a, b) => b.at - a.at);
  }
  const NOTICE_ICON = {
    comment: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    like: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    follow: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    review: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    milestone: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3a3 3 0 0 1-3 4M7 5H4a3 3 0 0 0 3 4"/>',
    released: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    flag: '<path d="M5 21V4h11l-1.5 4L16 12H5"/>',
  };

  route('/notifications', async ({ app, query }) => {
    if (!requireAuth('/notifications')) return;
    setTitle('Notifications'); const me = auth.current();
    const tab = ['writing', 'reading'].includes(query.tab) ? query.tab : 'all';
    const all = noticeItems(me);
    const list = tab === 'all' ? all : all.filter((x) => x.tab === tab);
    const unreadIn = (t) => all.filter((x) => x.unread && x.tab === t).length;
    const reqs = api.friends.incoming(me.id).map((r) => api.users.byId(r.from)).filter(Boolean);
    const writes = api.novels.byAuthor(me.id).length > 0;
    const tabBtn = (k, label, count) => `<a href="#/notifications${k === 'all' ? '' : '?tab=' + k}" aria-current="${tab === k ? 'page' : 'false'}">${label}${count ? `<span class="nt-count">${count}</span>` : ''}</a>`;
    app.innerHTML = `<div class="studio-head"><div><h1>Notifications</h1><p class="lead">${writes ? 'What readers are doing with your series, and new chapters from series you follow.' : 'Friend requests and new chapters from series you follow.'}</p></div>${features.sql ? '<a class="btn btn-ghost btn-sm" href="#/settings?s=notif">Notification settings</a>' : ''}</div>
      ${features.sql ? `<nav class="nt-tabs" aria-label="Filter notifications">${tabBtn('all', 'All')}${tabBtn('writing', 'Your writing', unreadIn('writing'))}${tabBtn('reading', 'Reading', unreadIn('reading'))}</nav>` : ''}
      ${reqs.length && tab !== 'writing' ? `<ul class="req-list" id="reqList">${reqs.map((u) => `<li class="fr fr-req">${userLink(u)}<div class="fr-main"><a class="fr-name" href="#/u/${esc(u.username)}">${esc(u.name)}</a><div class="fr-act">Wants to be friends</div><div class="row fr-btns"><button class="btn btn-primary btn-sm" data-accept="${u.id}">Accept</button><button class="btn btn-ghost btn-sm" data-decline="${u.id}">Decline</button></div></div></li>`).join('')}</ul>` : ''}
      <ul class="notif">${list.map((x) => `<li class="${x.unread ? 'unread' : ''}">${x.n ? `<a href="#/novel/${esc(x.n.slug)}" tabindex="-1" aria-hidden="true">${thumb(x.n, { sm: true, badge: false })}</a>` : '<span></span>'}
        <div>${x.icon ? `<span class="nt-ico nt-${x.icon}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NOTICE_ICON[x.icon]}</svg></span>` : ''}${x.href ? `<a class="t" href="${esc(x.href)}">${x.html}</a>` : `<span class="t">${x.html}</span>`}
          ${x.quote ? `<div class="nt-quote">${esc(x.quote)}</div>` : ''}<div class="m">${esc(timeAgo(x.at))}</div></div></li>`).join('')
        || `<li style="display:block;padding:0"><div class="empty"><h3>Nothing yet</h3><p>${tab === 'writing' ? 'When readers comment on, like, follow or review your series, it shows up here.' : 'Follow a series and you will hear about every new chapter here.'}</p>${tab === 'writing' ? '<a class="btn btn-ghost btn-sm" href="#/studio">Open Studio</a>' : '<a class="btn btn-ghost btn-sm" href="#/browse">Browse series</a>'}</div></li>`}</ul>`;
    $('#reqList')?.addEventListener('click', async (e) => {
      const acc = e.target.closest('[data-accept]'); const dec = e.target.closest('[data-decline]');
      if (acc) { await api.friends.accept(me.id, acc.dataset.accept); toast(`You and ${api.users.byId(acc.dataset.accept).name} are now friends`); render(); }
      if (dec) { await api.friends.remove(me.id, dec.dataset.decline); toast('Friend request declined'); render(); }
    });
    await api.notifications.markAllRead(me.id); renderShell();
  });

  /* 6h. Studio dashboard ---------------------------------------------------- */
  route('/studio', async ({ app }) => {
    if (!requireAuth('/studio')) return;
    setTitle('Studio'); const me = auth.current(); const list = api.novels.byAuthor(me.id);
    app.innerHTML = `<header class="studio-head"><div><h1>Studio</h1><p class="lead">Your series, drafts and chapters.</p></div><button class="btn btn-primary" id="newNovel">New series</button></header>
      ${me.official ? '' : '<div class="pub-state" role="status" style="margin-bottom:16px"><b>Publishing isn’t open to everyone yet.</b> Only the Stories From Beyond account can publish for now. You can still write and save drafts, and they’ll be ready when publishing opens.</div>'}
      ${features.sql ? '' : '<div class="pub-state" role="status" style="margin-bottom:16px"><b>Some Studio tools are switched off.</b> Run <b>supabase-update-nov-2026.sql</b> in the Supabase SQL Editor to turn on scheduling, cover uploads, maturity ratings, reviews, reports and writer notifications.</div>'}
      ${gifting.ready && me.official ? '<section class="card gift-earn" id="giftEarn" aria-labelledby="geTitle"><h2 id="geTitle">Gifts</h2><p class="muted small">Loading…</p></section>' : ''}
      <ul class="st-rows">${list.map((n) => { const all = api.novels.all(n.id); const pub = all.filter((c) => c.status === 'published'); const live = api.novels.isPublic(n); const drafts = all.length - pub.length; return `<li>${thumb(n, { sm: true, badge: false })}<div><a class="t" href="#/studio/novel/${n.id}">${esc(n.title || 'Untitled series')}</a><div class="m"><span class="badge ${live ? 'badge-live' : 'badge-draft'}">${live ? (n.status === 'completed' ? 'COMPLETED' : 'LIVE') : 'DRAFT'}</span><span>${pub.length} published${drafts ? ` · ${drafts} draft${drafts > 1 ? 's' : ''}` : ''}</span><span>${compact(api.novels.subscribers(n))} ${pl(api.novels.subscribers(n), 'follower')}</span>${gifting.ready ? `<span>${giftCountText(n.gift_count)}</span>` : ''}${features.sql && api.reviews.summary(n.id).count ? `<span>★ ${ratingText(api.reviews.summary(n.id).avg)} (${api.reviews.summary(n.id).count})</span>` : ''}<span>${n.update_day !== null ? DAYS_LONG[n.update_day] + 's' : 'no release day'}</span>${features.sql && db.upcoming[n.id] ? `<span class="sched-note">Next: ${esc(fmtWhen(db.upcoming[n.id].at))}${db.upcoming[n.id].queued > 1 ? ` · ${db.upcoming[n.id].queued} queued` : ''}</span>` : ''}</div></div><div class="a"><a class="btn btn-soft btn-sm" href="#/studio/novel/${n.id}">Manage</a>${live ? `<a class="btn btn-ghost btn-sm" href="#/novel/${esc(n.slug)}">View</a>` : ''}</div></li>`; }).join('') || `<li style="display:block"><div class="empty"><h3>Start your first series</h3><p>Create a series, add chapters, publish when ready. Drafts stay private.</p><button class="btn" id="newNovel2">New series</button></div></li>`}</ul>`;
    if (gifting.ready && me.official) paintEarnings(me, $('#giftEarn'));
    const create = async () => { const n = await api.novels.create(me.id); go(`/studio/novel/${n.id}`); };
    $('#newNovel').addEventListener('click', create); $('#newNovel2')?.addEventListener('click', create);
  });

  /* 6i. Studio: novel details + chapters ----------------------------------- */
  route('/studio/novel/:id', async ({ app, params }) => {
    if (!requireAuth()) return;
    const me = auth.current(); const n = api.novels.byId(params.id);
    if (!n || n.author_id !== me.id) return notFound(app, 'That series is not in your Studio.');
    setTitle(`${n.title || 'Untitled series'} · Studio`);
    const chs = api.novels.all(n.id); const live = api.novels.isPublic(n); const pubCount = chs.filter((c) => c.status === 'published').length;
    const pubList = api.novels.published(n.id);
    const queued = chs.filter((c) => api.chapters.state(c) === 'scheduled').sort((a, b) => a.scheduled_at - b.scheduled_at);
    const drafts = chs.filter((c) => api.chapters.state(c) === 'draft');
    const isUpload = /\/storage\/v1\/object\/public\/covers\//.test(n.cover_image || '');

    const chRow = (c, i) => {
      const stt = features.sql ? api.chapters.state(c) : (c.status === 'published' ? 'published' : 'draft');
      const readerNo = pubList.indexOf(c) + 1;
      const badge = stt === 'published' ? '<span class="badge badge-live">PUBLISHED</span>' : stt === 'scheduled' ? '<span class="badge badge-sched">SCHEDULED</span>' : '<span class="badge badge-draft">DRAFT</span>';
      const acts = stt === 'published' ? `<button class="btn btn-ghost btn-sm" data-unpub="${c.id}">Unpublish</button>`
        : stt === 'scheduled' ? `<button class="btn btn-ghost btn-sm" data-sched="${c.id}">Change time</button><button class="btn btn-ghost btn-sm" data-unsched="${c.id}">Unschedule</button><button class="btn btn-primary btn-sm" data-pub="${c.id}">Publish now</button>`
        : `${features.sql ? `<button class="btn btn-ghost btn-sm" data-sched="${c.id}">Schedule</button>` : ''}<button class="btn btn-primary btn-sm" data-pub="${c.id}">Publish</button>`;
      return `<li class="${stt === 'scheduled' ? 'is-sched' : ''}"><span class="n">${c.chapter_number}</span><div><a class="t" href="#/studio/novel/${n.id}/ch/${c.id}">${esc(c.title || 'Untitled chapter')}</a>
        <div class="m">${badge}${stt === 'scheduled' ? `<span class="sched-note">${ICON_CLOCK}Goes live ${esc(fmtWhen(c.scheduled_at))}</span>` : ''}${readerNo && readerNo !== c.chapter_number ? `<span>Readers see Ch. ${readerNo}</span>` : ''}${features.chRatings && api.chRatings.summary(c.id).count ? `<span>★ ${ratingText(api.chRatings.summary(c.id).avg)} (${api.chRatings.summary(c.id).count})</span>` : ''}<span>${wordCount(c.content).toLocaleString()} words</span>${c.author_note ? '<span>note ✓</span>' : ''}<span>${esc(timeAgo(c.updated_at))}</span></div></div>
        <div class="a"><button class="btn btn-soft btn-sm" data-move="-1" data-id="${c.id}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button class="btn btn-soft btn-sm" data-move="1" data-id="${c.id}" ${i === chs.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>${acts}<button class="btn btn-ghost btn-sm" data-del="${c.id}">Delete</button></div></li>`;
    };

    app.innerHTML = `<div class="studio-series"><div class="crumbs"><a href="#/studio">Studio</a> / ${esc(n.title || 'Untitled series')}</div>
      <div class="cols"><div>
        <form class="card" id="details"><h2>Series details</h2>
          <div class="field"><label for="f_title">Title</label><input class="input" id="f_title" value="${esc(n.title)}" placeholder="Series title" maxlength="120" required>${live && features.sql ? '<span class="hint">Renaming changes the link, but old links keep working.</span>' : ''}</div>
          <div class="field"><label for="f_syn">Synopsis</label><textarea class="textarea" id="f_syn" maxlength="600" placeholder="Two or three sentences that tell a reader what they are in for.">${esc(n.synopsis)}</textarea></div>
          <div class="field"><span class="lbl">Genres</span><div class="chip-set" id="genreSet">${GENRES.map((g) => `<button type="button" class="chip ${n.genres.includes(g) ? 'on' : ''}" data-g="${esc(g)}" aria-pressed="${n.genres.includes(g)}">${esc(g)}</button>`).join('')}</div><span class="hint">Up to two.</span></div>
          <div class="field"><label for="f_tags">Tags</label><input class="input" id="f_tags" value="${esc(n.tags.join(', '))}" placeholder="slow burn, found family"><span class="hint">Comma separated. Searchable.</span></div>
          ${features.sql ? `<fieldset class="field maturity-set"><legend class="lbl">Maturity rating</legend>${Object.entries(MATURITY).map(([k, m]) => `<label class="mat-opt"><input type="radio" name="f_mat" value="${k}" ${n.maturity === k ? 'checked' : ''}><span><b>${m.label}</b><span>${esc(m.hint)}</span></span></label>`).join('')}<span class="hint">Mature series are hidden from Home and Browse for readers who haven’t switched them on, and readers confirm their age before reading.</span></fieldset>` : ''}
          <div class="row" style="gap:16px;align-items:start">
            <div class="field" style="flex:1"><label for="f_day">Release day</label><select class="select" id="f_day"><option value="">No fixed day</option>${[1, 2, 3, 4, 5, 6, 0].map((d) => `<option value="${d}" ${n.update_day === d ? 'selected' : ''}>${DAYS_LONG[d]}</option>`).join('')}</select><span class="hint">Shown on the schedule. Scheduling suggests this day.</span></div>
            <div class="field" style="flex:1"><label for="f_status">Status</label><select class="select" id="f_status"><option value="ongoing" ${n.status !== 'completed' ? 'selected' : ''}>Ongoing</option><option value="completed" ${n.status === 'completed' ? 'selected' : ''}>Completed</option></select></div></div>
          <div class="field"><span class="lbl">Cover</span><div class="thumb-picker"><div id="thumbPreview">${thumb(n, { badge: false })}</div><div>
            ${features.sql ? `<div class="row cover-btns"><label class="btn btn-sm" for="f_file">${n.cover_image ? 'Replace image' : 'Upload image'}</label><input type="file" id="f_file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" class="sr-only">${n.cover_image ? '<button type="button" class="btn btn-ghost btn-sm" id="coverRemove">Remove image</button>' : ''}</div><div class="drop-hint" id="dropZone">or drop an image here · JPG, PNG or WebP, up to 15 MB. You can crop it next.</div>` : ''}
            <div class="lbl small" style="margin:10px 0 6px">${features.sql ? 'Background colour (shows when there’s no image)' : 'Colour'}</div>
            <div class="swatches" id="swatches">${COVERS.map((c) => `<button type="button" style="background:${c}" data-c="${c}" aria-label="Cover colour ${c}" aria-pressed="${n.cover_color === c}"></button>`).join('')}</div>
            <details class="cover-link" ${!features.sql || (n.cover_image && !isUpload) ? 'open' : ''}><summary>Use an image link instead</summary><input class="input" id="f_cover" value="${esc(n.cover_image)}" placeholder="https://…"><span class="hint">Square images, 600 × 600 or larger. Leave empty for a typographic cover.</span></details>
          </div></div></div>
          <div class="row"><button class="btn" type="submit">Save details</button></div></form>
        <div class="card"><h2>Danger zone</h2><p class="small muted">Deleting removes the series, every chapter, comments and followers. No undo.</p><button class="btn btn-danger btn-sm" id="delNovel">Delete series</button></div>
      </div><div>
        <div class="pub-state ${live ? 'live' : ''}">${live ? `<b>Live.</b> Readers can find it at <a href="#/novel/${esc(n.slug)}">/novel/${esc(n.slug)}</a>. ${pubCount} of ${plural(chs.length, 'chapter')} published · ${compact(api.novels.subscribers(n))} ${pl(api.novels.subscribers(n), 'follower')}.` : n.status !== 'draft' ? '<b>Published, but hidden.</b> No published chapters yet, so readers cannot see it. Publish a chapter to go live.' : queued.length ? `<b>Draft.</b> Goes live with the first scheduled chapter on ${esc(fmtWhen(queued[0].scheduled_at))}.` : '<b>Draft.</b> Only you can see this series. Publishing any chapter makes it live and notifies followers.'}</div>
        <div class="row" style="margin-bottom:14px">${n.status !== 'draft' ? '<button class="btn btn-ghost btn-sm" id="offline">Take offline</button>' : pubCount ? '<button class="btn btn-primary btn-sm" id="pubNovel">Publish series</button>' : ''}${live ? `<a class="btn btn-ghost btn-sm" href="#/novel/${esc(n.slug)}">View public page</a>` : ''}</div>
        ${features.sql ? `<div class="card plan-card"><div class="row between" style="margin-bottom:6px"><h2 style="margin:0">Release plan</h2>${drafts.length ? `<button class="btn btn-sm" id="planBtn">Schedule drafts</button>` : ''}</div>
          ${queued.length ? `<ol class="plan-list">${queued.map((c) => `<li><span class="pl-when">${esc(fmtWhen(c.scheduled_at))}</span><a href="#/studio/novel/${n.id}/ch/${c.id}">${esc(c.title || 'Untitled chapter')}</a><span class="muted small">${esc(fmtIn(c.scheduled_at))}</span></li>`).join('')}</ol><p class="hint">Scheduled chapters keep saving as you edit, right up until they go live. Followers are notified at release.</p>`
            : `<p class="muted small" style="margin:0">Nothing scheduled. ${drafts.length ? 'Use <b>Schedule drafts</b> to queue your drafts on a regular rhythm, or schedule one at a time below.' : 'Write a draft, then schedule it to go live on your release day.'}</p>`}</div>` : ''}
        ${features.v3 ? `<div class="card about-card"><h2>About this story</h2><p class="small ${n.status === 'completed' ? '' : 'about-off'}">${n.status === 'completed' ? `<b>On.</b> Readers who finish see it. <a href="#/novel/${esc(n.slug)}/about">View it</a>` : '<b>Off for now.</b> It opens for readers when you mark the series complete. You can write it now.'}</p>
          <p class="small muted">A page for readers who reach the end: your afterword, plus the answers and endings from ${GUIDE_NAME}. Everything is optional.</p>
          <div class="field"><label for="abAfter">Afterword</label><textarea class="textarea" id="abAfter" rows="5" maxlength="6000" placeholder="Why you wrote it, what changed, what’s next. Spoilers are fine here.">${esc(n.about?.afterword || '')}</textarea></div>
          <label class="b-check"><input type="checkbox" id="abThreads" ${n.about?.show_threads !== false ? 'checked' : ''}> Show “Questions answered” from my resolved threads</label>
          <label class="b-check"><input type="checkbox" id="abCast" ${n.about?.show_cast !== false ? 'checked' : ''}> Show the cast with “Where they ended up”</label>
          <label class="b-check"><input type="checkbox" id="abTimeline" ${n.about?.show_timeline ? 'checked' : ''}> Show the timeline in story order</label>
          <div class="row" style="margin-top:10px"><button type="button" class="btn btn-sm" id="abSave">Save</button></div></div>` : ''}
        <a class="card bible-card" href="#/studio/novel/${n.id}/bible"><span class="bible-card-ico">${ICON_BOOK}</span><span><b>${GUIDE_NAME}</b><span>Characters, places, rules and open threads. Private to you.</span></span><span class="bible-card-go" aria-hidden="true">›</span></a>
        <div class="card"><div class="row between" style="margin-bottom:8px"><h2 style="margin:0">Chapters</h2><button class="btn btn-sm" id="newCh">New chapter</button></div>
          <ol class="ep-rows">${chs.map(chRow).join('') || '<li style="display:block"><div class="empty"><h3>No chapters yet</h3><p>Add the first one and start writing.</p></div></li>'}</ol></div>
      </div></div></div>`;

    const gs = $('#genreSet');
    gs.addEventListener('click', (e) => { const b = e.target.closest('button[data-g]'); if (!b) return; const on = b.classList.contains('on'); if (!on && $$('button.on', gs).length >= 2) { toast('Pick up to two genres'); return; } b.classList.toggle('on'); b.setAttribute('aria-pressed', !on); });
    let color = n.cover_color;
    const refresh = () => { $('#thumbPreview').innerHTML = thumb({ ...n, title: $('#f_title').value, cover_color: color, cover_image: $('#f_cover').value.trim() }, { badge: false }); };
    $('#swatches').addEventListener('click', (e) => { const b = e.target.closest('button[data-c]'); if (!b) return; color = b.dataset.c; $$('button', $('#swatches')).forEach((x) => x.setAttribute('aria-pressed', x === b)); refresh(); });
    $('#f_title').addEventListener('input', refresh); $('#f_cover').addEventListener('change', refresh);
    $('#details').addEventListener('submit', async (e) => {
      e.preventDefault(); const btn = e.submitter; if (btn) btn.disabled = true;
      try {
        const status = n.status === 'draft' ? 'draft' : $('#f_status').value;
        const patch = { title: $('#f_title').value.trim(), synopsis: $('#f_syn').value.trim(), genres: $$('button.on', gs).map((b) => b.dataset.g), tags: $('#f_tags').value.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 10), update_day: $('#f_day').value === '' ? null : +$('#f_day').value, cover_color: color, cover_image: $('#f_cover').value.trim(), status };
        const mat = $('input[name="f_mat"]:checked'); if (mat) patch.maturity = mat.value;
        const oldCover = n.cover_image;
        await api.novels.update(n.id, patch);
        if (oldCover && oldCover !== patch.cover_image) api.covers.remove(oldCover);
        toast('Details saved'); render();
      } finally { if (btn) btn.disabled = false; }
    });

    // Cover upload: pick or drop a file, crop it square, upload, save right away.
    const takeFile = async (file) => {
      if (!file) return;
      if (!/^image\//.test(file.type) && !/\.(heic|heif)$/i.test(file.name)) { toast('That isn’t an image. Choose a JPG, PNG or WebP.'); return; }
      if (file.size > 15 * 1024 * 1024) { toast('That image is over 15 MB. Choose a smaller one.'); return; }
      const blob = await openCropDialog(file); if (!blob) return;
      const st = $('#dropZone'); if (st) st.textContent = 'Uploading…';
      try {
        const url = await api.covers.upload(me.id, n.id, blob);
        const old = n.cover_image; await api.novels.update(n.id, { cover_image: url }); if (old) api.covers.remove(old);
        toast('Cover updated'); render();
      } catch (err) { toast(err.message); if (st) st.textContent = 'Upload failed. Try again.'; }
    };
    $('#f_file')?.addEventListener('change', (e) => { takeFile(e.target.files[0]); e.target.value = ''; });
    const dz = $('#dropZone'); const picker = $('.thumb-picker');
    if (dz && picker) {
      ['dragenter', 'dragover'].forEach((t) => picker.addEventListener(t, (e) => { e.preventDefault(); picker.classList.add('dragging'); }));
      ['dragleave', 'drop'].forEach((t) => picker.addEventListener(t, (e) => { e.preventDefault(); picker.classList.remove('dragging'); }));
      picker.addEventListener('drop', (e) => takeFile(e.dataTransfer?.files?.[0]));
    }
    $('#coverRemove')?.addEventListener('click', async () => {
      if (!(await askConfirm('The series will use a typographic cover in its background colour.', { title: 'Remove the cover image?', ok: 'Remove' }))) return;
      const old = n.cover_image; await api.novels.update(n.id, { cover_image: '' }); api.covers.remove(old); toast('Cover image removed'); render();
    });

    $('#pubNovel')?.addEventListener('click', async () => { await api.novels.setStatus(n.id, 'ongoing'); toast('Series published', { href: `#/novel/${n.slug}`, label: 'View' }); render(); });
    $('#offline')?.addEventListener('click', async () => { if (!(await askConfirm(`Readers will not see it. Nothing is deleted.${queued.length ? ' Scheduled chapters will still go live at their time, which puts the series back online. Unschedule them first if you want it to stay offline.' : ''}`, { title: 'Take the series offline?', ok: 'Take offline' }))) return; await api.novels.setStatus(n.id, 'draft'); toast('Series is offline'); render(); });
    $('#abSave')?.addEventListener('click', async (ev) => {
      const about = { ...(n.about || {}), afterword: $('#abAfter').value.trim().slice(0, 6000), show_threads: $('#abThreads').checked, show_cast: $('#abCast').checked, show_timeline: $('#abTimeline').checked };
      ev.target.disabled = true;
      try { await api.novels.update(n.id, { about }); toast('About page saved'); } catch (err) { toast(err.message); } finally { ev.target.disabled = false; }
    });
    $('#delNovel').addEventListener('click', async () => { if (!(await askConfirm(`“${n.title || 'Untitled series'}” and all its chapters, comments and followers will be deleted. This cannot be undone.`, { title: 'Delete this series?', ok: 'Delete series', danger: true }))) return; const old = n.cover_image; await api.novels.remove(n.id); api.covers.remove(old); toast('Series deleted'); go('/studio'); });
    $('#newCh').addEventListener('click', async () => { const c = await api.chapters.create(n.id); go(`/studio/novel/${n.id}/ch/${c.id}`); });
    $('#planBtn')?.addEventListener('click', async () => { if (await openPlanDialog(n)) render(); });
    $$('[data-pub]').forEach((b) => b.addEventListener('click', () => publishChapter(b.dataset.pub)));
    $$('[data-sched]').forEach((b) => b.addEventListener('click', async () => { if (await scheduleChapter(b.dataset.sched)) render(); }));
    $$('[data-unsched]').forEach((b) => b.addEventListener('click', async () => { await api.chapters.unschedule(b.dataset.unsched); toast('Back to draft. It won’t go live on its own.'); render(); }));
    $$('[data-unpub]').forEach((b) => b.addEventListener('click', async () => { await api.chapters.unpublish(b.dataset.unpub); toast('Chapter unpublished'); render(); }));
    $$('[data-move]').forEach((b) => b.addEventListener('click', async () => { await api.chapters.move(b.dataset.id, +b.dataset.move); render(); }));
    $$('[data-del]').forEach((b) => b.addEventListener('click', async () => { const c = api.chapters.byId(b.dataset.del); if (!(await askConfirm(`“${c.title || 'Untitled chapter'}” and its comments will be deleted. This cannot be undone.`, { title: 'Delete this chapter?', ok: 'Delete chapter', danger: true }))) return; await api.chapters.remove(c.id); toast('Chapter deleted'); render(); }));
  });

  /** On-page yes/no window (browser pop-ups are blocked in some in-app browsers). Resolves true on confirm. */
  function askConfirm(message, { ok = 'Confirm', cancel = 'Cancel', danger = false, title = 'Are you sure?' } = {}) {
    return new Promise((resolve) => {
      const d = document.createElement('dialog');
      d.className = 'rules-dialog';
      d.innerHTML = `<form method="dialog" class="rd-in">
        <h2>${esc(title)}</h2>
        <p class="muted">${esc(message)}</p>
        <div class="rd-actions"><button class="btn btn-ghost" value="no" autofocus>${esc(cancel)}</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" value="yes">${esc(ok)}</button></div>
      </form>`;
      document.body.appendChild(d);
      d.addEventListener('close', () => { const yes = d.returnValue === 'yes'; d.remove(); resolve(yes); });
      d.showModal();
    });
  }

  const COMMUNITY_RULES = [
    'Only publish work you wrote yourself.',
    'Use genres and tags that honestly describe your story, and mention mature themes in the synopsis.',
    'No sexual content involving minors, no hate speech, no harassment, and nothing illegal.',
    'Be respectful to other writers and readers in the comments.',
    'Breaking these rules can get stories removed or your account suspended.',
  ];

  /** Show the community rules in an on-page window. Resolves true if the writer agrees. */
  function askRules() {
    return new Promise((resolve) => {
      const d = document.createElement('dialog');
      d.className = 'rules-dialog';
      d.setAttribute('aria-labelledby', 'rulesTitle');
      d.innerHTML = `<form method="dialog" class="rd-in">
        <h2 id="rulesTitle">Community rules</h2>
        <p class="muted">Before your first publish, please read and agree to these.</p>
        <ol>${COMMUNITY_RULES.map((r) => `<li>${esc(r)}</li>`).join('')}</ol>
        <div class="rd-actions"><button class="btn btn-ghost" value="no">Not now</button><button class="btn btn-primary" value="yes" autofocus>I agree</button></div>
      </form>`;
      document.body.appendChild(d);
      d.addEventListener('close', () => { const ok = d.returnValue === 'yes'; d.remove(); resolve(ok); });
      d.showModal();
    });
  }

  /** Ask the database whether this writer may publish (bans, rules, new-account wait). The database enforces the same check. */
  async function checkCanPublish() {
    if (!auth.current()?.official) { toast('Publishing is only open to the Stories From Beyond account for now. Your drafts are saved.'); return false; }
    let res = await must(sb.rpc('publish_check'));
    if (res && res.code === 'rules') {
      if (!(await askRules())) { toast('You need to agree to the community rules before publishing.'); return false; }
      await must(sb.rpc('accept_rules'));
      res = await must(sb.rpc('publish_check'));
    }
    if (!res || !res.ok) { toast((res && res.message) || 'You cannot publish right now.'); return false; }
    return true;
  }

  /** The checks every chapter must pass before it can go live, now or on a schedule. */
  function readyToPublish(c, n, verb = 'publishing') {
    if (!(c.title || '').trim()) { toast(`Give the chapter a title before ${verb}`); return false; }
    if (wordCount(c.content) === 0) { toast('The chapter is empty. Write something first.'); return false; }
    if (!(n.title || '').trim()) { toast(`Give the series a title before ${verb}`); return false; }
    return true;
  }

  async function publishChapter(id) {
    const c = api.chapters.byId(id); const n = api.novels.byId(c.novel_id);
    if (!readyToPublish(c, n)) return false;
    if (!(await checkCanPublish())) return false;
    const { novel, novelWentLive, notified } = await api.chapters.publish(id);
    const i = api.novels.published(novel.id).findIndex((x) => x.id === id) + 1;
    toast(novelWentLive ? 'Published. Your series is now live for everyone.' : `Chapter published${notified ? `. ${plural(notified, 'follower')} notified.` : ''}`, { href: `#/novel/${novel.slug}/ch/${i}`, label: 'Read it' });
    render(); return true;
  }

  /* Scheduling ---------------------------------------------------------------- */
  const pad2 = (x) => String(x).padStart(2, '0');
  const toLocalInput = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const fromLocalInput = (v) => { const t = new Date(v).getTime(); return Number.isFinite(t) ? t : null; };
  const releaseTime = { get() { try { return localStorage.getItem('sfb.releaseTime') || '18:00'; } catch { return '18:00'; } }, set(v) { try { localStorage.setItem('sfb.releaseTime', v); } catch {} } };
  /** The next time on `day` (0-6, or any day if null) at hh:mm that's at least 10 minutes away. */
  function nextSlot(day, hhmm = releaseTime.get(), after = now() + 10 * 60000) {
    const [h, m] = hhmm.split(':').map(Number); const d = new Date(after); d.setHours(h, m, 0, 0);
    if (d.getTime() < after) d.setDate(d.getDate() + 1);
    if (day !== null && day !== undefined) while (d.getDay() !== day) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  const TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' '); } catch { return 'your time zone'; } })();

  /** Pick a release time for one chapter. Resolves to a timestamp, or null if cancelled. */
  function openScheduleDialog({ n, c }) {
    return new Promise((resolve) => {
      const start = c.scheduled_at && c.scheduled_at > now() ? c.scheduled_at : nextSlot(n.update_day);
      const t = releaseTime.get(); const [th, tm] = t.split(':').map(Number);
      const timeLabel = new Date(2000, 0, 1, th, tm).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      const picks = [];
      if (n.update_day !== null) picks.push([`Next ${DAYS_LONG[n.update_day]}, ${timeLabel}`, nextSlot(n.update_day)]);
      picks.push([`Tomorrow, ${timeLabel}`, (() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(th, tm, 0, 0); return d.getTime(); })()]);
      picks.push(['In 1 hour', Math.ceil((now() + 3600000) / 300000) * 300000]);
      // Earlier chapters that won't be out by then: readers would get this one first.
      const earlier = (at) => api.novels.all(n.id).filter((x) => x.chapter_number < c.chapter_number && x.status !== 'published' && (!x.scheduled_at || x.scheduled_at > at));
      const d = document.createElement('dialog'); d.className = 'rules-dialog sched-dialog'; d.setAttribute('aria-labelledby', 'sdTitle');
      d.innerHTML = `<form method="dialog" class="rd-in">
        <h2 id="sdTitle">${c.scheduled_at ? 'Change release time' : 'Schedule chapter'}</h2>
        <p class="muted">“${esc(c.title || 'Untitled chapter')}” goes live by itself at this time, and followers get notified then.</p>
        <div class="sd-picks">${picks.map(([label, ts]) => `<button type="button" class="chip" data-ts="${ts}">${esc(label)}</button>`).join('')}</div>
        <div class="field"><label for="sdAt">Date and time</label><input class="input" type="datetime-local" id="sdAt" value="${toLocalInput(start)}" min="${toLocalInput(now() + 5 * 60000)}" max="${toLocalInput(now() + 365 * DAY)}" required>
          <span class="hint">In ${esc(TZ)}. Readers see it in their own time zone.</span></div>
        <p class="sd-when" id="sdWhen" role="status"></p>
        <div class="sd-warn" id="sdWarn" role="status"></div>
        ${!api.novels.isPublic(n) ? '<p class="hint">This series isn’t live yet. It goes live with this chapter.</p>' : ''}
        <div class="rd-actions"><button class="btn btn-ghost" value="no">Cancel</button><button class="btn btn-primary" value="yes" id="sdOk">Schedule</button></div>
      </form>`;
      document.body.appendChild(d);
      const input = d.querySelector('#sdAt');
      const paint = () => {
        const at = fromLocalInput(input.value); const ok = at && at > now() + 2 * 60000 && at < now() + 366 * DAY;
        d.querySelector('#sdWhen').innerHTML = ok ? `Goes live <b>${esc(fmtWhen(at))}</b>, ${esc(fmtIn(at))}.` : '<span style="color:var(--danger)">Pick a time at least a few minutes from now, and within a year.</span>';
        const e = ok ? earlier(at) : [];
        d.querySelector('#sdWarn').innerHTML = e.length ? `Heads up: ${e.map((x) => `“${esc(x.title || 'Untitled')}”`).slice(0, 2).join(', ')}${e.length > 2 ? ` and ${e.length - 2} more` : ''} come${e.length === 1 ? 's' : ''} before this chapter but won’t be out yet, so readers would get this one first.` : '';
        d.querySelector('#sdOk').disabled = !ok;
        d.querySelectorAll('[data-ts]').forEach((b) => b.classList.toggle('on', Math.abs(+b.dataset.ts - (at || 0)) < 60000));
      };
      d.addEventListener('click', (e) => { const b = e.target.closest('[data-ts]'); if (b) { input.value = toLocalInput(+b.dataset.ts); paint(); } });
      input.addEventListener('input', paint); paint();
      d.addEventListener('close', () => {
        const at = fromLocalInput(input.value); const yes = d.returnValue === 'yes' && at && at > now() + 60000; d.remove();
        if (yes) { const x = new Date(at); releaseTime.set(`${pad2(x.getHours())}:${pad2(x.getMinutes())}`); }
        resolve(yes ? at : null);
      });
      d.showModal();
    });
  }

  async function scheduleChapter(id) {
    const c = api.chapters.byId(id); const n = api.novels.byId(c.novel_id);
    if (!readyToPublish(c, n, 'scheduling')) return false;
    const at = await openScheduleDialog({ n, c }); if (!at) return false;
    if (!(await checkCanPublish())) return false;
    await api.chapters.schedule(id, at);
    toast(`Scheduled for ${fmtWhen(at)}`); return true;
  }

  /** Queue drafts on a rhythm: first one at a time you pick, then every N days, in chapter order. */
  function openPlanDialog(n) {
    return new Promise((resolve) => {
      const all = api.novels.all(n.id).filter((c) => c.status !== 'published');
      const d = document.createElement('dialog'); d.className = 'rules-dialog sched-dialog'; d.setAttribute('aria-labelledby', 'pdTitle');
      d.innerHTML = `<form method="dialog" class="rd-in">
        <h2 id="pdTitle">Schedule your drafts</h2>
        <p class="muted">Queue chapters to go live on a regular rhythm, in order. You can change any of them later.</p>
        <div class="row" style="gap:14px;align-items:start;flex-wrap:wrap">
          <div class="field" style="flex:1 1 200px"><label for="pdStart">First chapter</label><input class="input" type="datetime-local" id="pdStart" value="${toLocalInput(nextSlot(n.update_day))}" min="${toLocalInput(now() + 5 * 60000)}"></div>
          <div class="field" style="flex:1 1 160px"><label for="pdEvery">Then</label><select class="select" id="pdEvery"><option value="1">Every day</option><option value="2">Every 2 days</option><option value="3">Every 3 days</option><option value="7" selected>Every week</option><option value="14">Every 2 weeks</option></select></div>
        </div>
        <label class="b-check"><input type="checkbox" id="pdRe"> Also move chapters that are already scheduled</label>
        <ol class="plan-list pd-preview" id="pdList"></ol>
        <p class="hint">In ${esc(TZ)}. Empty or untitled drafts are skipped.</p>
        <div class="rd-actions"><button class="btn btn-ghost" value="no">Cancel</button><button class="btn btn-primary" value="yes" id="pdOk">Schedule</button></div>
      </form>`;
      document.body.appendChild(d);
      let plan = [];
      const paint = () => {
        const startAt = fromLocalInput(d.querySelector('#pdStart').value); const every = +d.querySelector('#pdEvery').value; const re = d.querySelector('#pdRe').checked;
        let k = 0;
        plan = all.map((c) => {
          if (!re && c.scheduled_at) return { c, keep: true };
          if (!(c.title || '').trim() || !wordCount(c.content)) return { c, skip: true };
          const at = startAt ? startAt + k * every * DAY : null; k++;
          return { c, at };
        });
        const valid = startAt && startAt > now() + 2 * 60000;
        d.querySelector('#pdList').innerHTML = plan.map((p) => `<li class="${p.skip ? 'skip' : ''}"><span class="pl-when">${p.keep ? esc(fmtWhen(p.c.scheduled_at)) : p.skip ? 'Skipped' : p.at ? esc(fmtWhen(p.at)) : '—'}</span><span>${esc(p.c.title || 'Untitled chapter')}</span><span class="muted small">${p.keep ? 'already scheduled' : p.skip ? 'empty or no title' : ''}</span></li>`).join('') || '<li class="muted">No drafts to schedule.</li>';
        const count = plan.filter((p) => p.at).length;
        const ok = d.querySelector('#pdOk'); ok.disabled = !valid || !count; ok.textContent = count ? `Schedule ${plural(count, 'chapter')}` : 'Schedule';
      };
      d.addEventListener('input', paint); d.addEventListener('change', paint); paint();
      d.addEventListener('close', async () => {
        const yes = d.returnValue === 'yes'; const todo = plan.filter((p) => p.at); d.remove();
        if (!yes || !todo.length) { resolve(false); return; }
        if (!(await checkCanPublish())) { resolve(false); return; }
        try { for (const p of todo) await api.chapters.schedule(p.c.id, p.at); toast(`${plural(todo.length, 'chapter')} scheduled. First one ${fmtWhen(todo[0].at)}.`); resolve(true); }
        catch (err) { toast(err.message); resolve(true); }
      });
      d.showModal();
    });
  }

  /* Cover cropper ------------------------------------------------------------ */
  /** Shows the chosen image in a square frame: drag to move, slider to zoom. Resolves to an 800×800 JPEG, or null. */
  function openCropDialog(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file); const img = new Image();
      img.onerror = () => { URL.revokeObjectURL(url); toast('Couldn’t open that image. Try a JPG or PNG.'); resolve(null); };
      img.onload = () => {
        const S = 300; const OUT = 800; const w = img.naturalWidth, h = img.naturalHeight;
        if (w < 200 || h < 200) { URL.revokeObjectURL(url); toast('That image is too small. Use one at least 600 pixels on each side.'); resolve(null); return; }
        const base = Math.max(S / w, S / h); let zoom = 1; let ox = (S - w * base) / 2, oy = (S - h * base) / 2;
        const d = document.createElement('dialog'); d.className = 'rules-dialog crop-dialog'; d.setAttribute('aria-labelledby', 'cdTitle');
        d.innerHTML = `<form method="dialog" class="rd-in"><h2 id="cdTitle">Crop your cover</h2><p class="muted small">Drag to move. Covers are square.</p>
          <div class="crop-stage"><canvas id="cdCanvas" width="${S * 2}" height="${S * 2}" style="width:${S}px;height:${S}px" aria-label="Cover preview"></canvas></div>
          <div class="field crop-zoom"><label for="cdZoom">Zoom</label><input type="range" id="cdZoom" min="1" max="3" step="0.01" value="1"></div>
          ${Math.min(w, h) < 600 ? '<p class="hint" style="color:var(--danger)">This image is small, so it may look blurry.</p>' : ''}
          <div class="rd-actions"><button class="btn btn-ghost" value="no">Cancel</button><button class="btn btn-primary" value="yes">Use this cover</button></div></form>`;
        document.body.appendChild(d);
        const cv = d.querySelector('#cdCanvas'); const ctx = cv.getContext('2d');
        const scale = () => base * zoom;
        const clamp = () => { const s = scale(); ox = Math.min(0, Math.max(S - w * s, ox)); oy = Math.min(0, Math.max(S - h * s, oy)); };
        const draw = () => { clamp(); ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, S, S); ctx.drawImage(img, ox, oy, w * scale(), h * scale()); };
        d.querySelector('#cdZoom').addEventListener('input', (e) => {
          const cx = (S / 2 - ox) / scale(), cy = (S / 2 - oy) / scale(); zoom = +e.target.value;
          ox = S / 2 - cx * scale(); oy = S / 2 - cy * scale(); draw();
        });
        let drag = null;
        cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, ox, oy }; cv.setPointerCapture(e.pointerId); });
        cv.addEventListener('pointermove', (e) => { if (!drag) return; ox = drag.ox + (e.clientX - drag.x); oy = drag.oy + (e.clientY - drag.y); draw(); });
        cv.addEventListener('pointerup', () => { drag = null; });
        cv.addEventListener('keydown', (e) => { const k = { ArrowLeft: [10, 0], ArrowRight: [-10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key]; if (k) { e.preventDefault(); ox += k[0]; oy += k[1]; draw(); } });
        cv.tabIndex = 0; draw();
        d.addEventListener('close', () => {
          const yes = d.returnValue === 'yes';
          if (!yes) { d.remove(); URL.revokeObjectURL(url); resolve(null); return; }
          const out = document.createElement('canvas'); out.width = OUT; out.height = OUT; const k = OUT / S; const o = out.getContext('2d');
          o.fillStyle = '#fff'; o.fillRect(0, 0, OUT, OUT); o.imageSmoothingQuality = 'high'; o.drawImage(img, ox * k, oy * k, w * scale() * k, h * scale() * k);
          out.toBlob((blob) => { d.remove(); URL.revokeObjectURL(url); resolve(blob); }, 'image/jpeg', 0.86);
        });
        d.showModal();
      };
      img.src = url;
    });
  }

  /* Reports -------------------------------------------------------------------- */
  const REPORT_REASONS = [
    ['spam', 'Spam or scams'], ['harassment', 'Harassment or bullying'], ['hate', 'Hate speech'],
    ['minors', 'Sexual content involving minors'], ['violence', 'Threats or promoting violence'],
    ['plagiarism', 'Stolen or plagiarized work'], ['unlabeled', 'Mature content without a Mature rating'], ['other', 'Something else'],
  ];
  function openReportDialog({ type, id, label }) {
    if (!requireAuth()) return;
    const d = document.createElement('dialog'); d.className = 'rules-dialog report-dialog'; d.setAttribute('aria-labelledby', 'rpTitle');
    d.innerHTML = `<form method="dialog" class="rd-in">
      <h2 id="rpTitle">Report ${esc(REPORT_WHAT[type] || 'this')}</h2>
      <p class="muted small">${esc(label || '')}</p>
      <fieldset class="rp-reasons"><legend class="sr-only">Reason</legend>${REPORT_REASONS.map(([k, l]) => `<label class="rp-opt"><input type="radio" name="rpReason" value="${k}"> ${esc(l)}</label>`).join('')}</fieldset>
      <div class="field"><label for="rpDetails">Anything else a moderator should know? <span class="muted" id="rpReq">(optional)</span></label><textarea class="textarea" id="rpDetails" maxlength="1000" rows="3" placeholder=""></textarea></div>
      <p class="hint">Reports are private. The person you report won’t see who sent it. If someone is in danger, contact local emergency services.</p>
      <div class="form-error" id="rpErr" role="alert"></div>
      <div class="rd-actions"><button class="btn btn-ghost" value="no" formnovalidate>Cancel</button><button class="btn btn-primary" type="button" id="rpSend" disabled>Send report</button></div>
    </form>`;
    document.body.appendChild(d);
    const reason = () => d.querySelector('input[name="rpReason"]:checked')?.value;
    d.addEventListener('change', () => {
      const r = reason(); const needs = r === 'other' || r === 'plagiarism';
      d.querySelector('#rpReq').textContent = needs ? '(required)' : '(optional)';
      d.querySelector('#rpDetails').placeholder = r === 'plagiarism' ? 'Link to the original, and who wrote it' : r === 'other' ? 'What’s wrong?' : '';
      d.querySelector('#rpSend').disabled = !r;
    });
    d.querySelector('#rpSend').addEventListener('click', async (e) => {
      const r = reason(); const details = d.querySelector('#rpDetails').value.trim();
      if ((r === 'other' || r === 'plagiarism') && !details) { d.querySelector('#rpErr').textContent = 'Add a few words so a moderator knows what to look for.'; return; }
      e.target.disabled = true;
      try { await api.reports.file({ type, id, reason: r, details }); d.close(); toast('Thanks. A moderator will review it.'); }
      catch (err) { d.querySelector('#rpErr').textContent = err.message; e.target.disabled = false; }
    });
    d.addEventListener('submit', (e) => { if (e.submitter?.value !== 'no') e.preventDefault(); });
    d.addEventListener('close', () => d.remove());
    d.showModal();
  }

  /* Reviews -------------------------------------------------------------------- */
  /** "Rate this series" row under the series buttons: tap a star and it's saved. */
  function quickRate(n, me) {
    const my = me ? api.reviews.mine(me.id, n.id) : null;
    return `<div class="quick-rate" id="qrSeries"><span class="qr-lbl">${my ? 'Your rating' : 'Rate this series'}</span>${starPick('series', my ? my.rating : null, 'Rate this series from 0 to 5 stars')}
      <span class="qr-out">${my ? `<a href="#rvSection" data-jump="write">${my.body ? 'Edit your review' : 'Add a written review'}</a>` : '<span class="muted">Tap a star. Writing a review is optional.</span>'}</span></div>`;
  }
  /** Draws the reviews block on a series page: average, star bars, your review, everyone else's. */
  function paintReviews({ n, host, me, mine, sort = 'new' }) {
    if (!host) return;
    const sum = api.reviews.summary(n.id); const my = me ? api.reviews.mine(me.id, n.id) : null;
    // Star-only ratings count toward the average; the list shows written reviews.
    const others = api.reviews.forNovel(n.id).filter((r) => r.id !== my?.id && r.body).sort((a, b) => sort === 'high' ? b.rating - a.rating || b.created_at - a.created_at : sort === 'low' ? a.rating - b.rating || b.created_at - a.created_at : b.created_at - a.created_at);
    let editing = !my || !my.body; let pick = my ? my.rating : null; const shown = new Set();
    const one = (r, own = false) => {
      const u = api.users.byId(r.user_id); const author = api.users.byId(n.author_id);
      const body = r.body ? (r.spoiler && !own && !shown.has(r.id) ? `<div class="rv-spoiler"><span>This review has spoilers.</span><button type="button" class="btn btn-ghost btn-sm" data-show="${r.id}">Show it</button></div>` : `<p class="rv-body">${esc(r.body)}</p>`) : '';
      return `<li class="rv" data-rid="${r.id}"><span class="avatar${avFrame(u)}" aria-hidden="true">${esc(initials(u?.name))}</span><div>
        <div class="rv-head">${u ? `<a href="#/u/${esc(u.username)}"><b>${nm(u)}</b></a>` : '<b>Deleted user</b>'}${stars(r.rating, { small: true })}<span class="rv-n">${r.rating}/5</span><time>${esc(timeAgo(Number(r.created_at)))}${Number(r.updated_at) - Number(r.created_at) > 60000 ? ' · edited' : ''}</time></div>
        ${body}
        ${r.author_reply ? `<div class="rv-reply"><div class="rv-head"><b>${nm(author)}</b><span class="badge badge-new">Author</span><time>${esc(timeAgo(Number(r.author_reply_at)))}</time></div><p class="rv-body">${esc(r.author_reply)}</p></div>` : ''}
        <div class="rv-acts">${own ? '<button type="button" data-edit>Edit</button><button type="button" data-delmine>Delete</button>' : ''}${mine ? `<button type="button" data-reply="${r.id}">${r.author_reply ? 'Edit reply' : 'Reply'}</button>` : ''}${!own && me && !mine ? `<button type="button" data-report="review" data-report-id="${r.id}" data-report-label="${esc(u?.name || 'Someone')}’s review">Report</button>` : ''}</div>
        <div class="rv-reply-form" id="rvr-${r.id}"></div></div></li>`;
    };
    const paint = () => {
      const s = api.reviews.summary(n.id); const max = Math.max(1, ...s.hist);
      const form = !me ? `<div class="rv-cta"><a href="#/login?next=${encodeURIComponent('/novel/' + n.slug)}">Log in</a> to rate and review this series.</div>`
        : mine ? '<p class="muted small">Readers rate your series here. You can reply once to each review.</p>'
        : editing ? `<form class="rv-form" id="rvForm"><div class="lbl" id="rvPickLbl">Your rating</div>
            <div class="star-pick" role="radiogroup" aria-labelledby="rvPickLbl">${[0, 1, 2, 3, 4, 5].map((v) => `<button type="button" role="radio" aria-checked="${pick === v}" data-v="${v}" class="${v === 0 ? 'zero' : pick !== null && v <= pick ? 'on' : ''}" aria-label="${v} out of 5">${v === 0 ? '0' : '★'}</button>`).join('')}<span class="sp-out">${pick === null ? 'Pick 0 to 5 stars' : `${pick} out of 5`}</span></div>
            <label class="sr-only" for="rvBody">Your review</label><textarea class="textarea" id="rvBody" maxlength="4000" placeholder="What worked for you? What didn’t? (optional)">${esc(my?.body || '')}</textarea>
            <div class="row between rv-form-foot"><label class="b-check"><input type="checkbox" id="rvSpoil" ${my?.spoiler ? 'checked' : ''}> Contains spoilers</label><div class="row">${my ? '<button type="button" class="btn btn-ghost btn-sm" id="rvCancel">Cancel</button>' : ''}<button class="btn btn-primary btn-sm" type="submit" ${pick === null ? 'disabled' : ''}>${my ? 'Save review' : 'Post review'}</button></div></div></form>`
        : '';
      host.innerHTML = `<div class="rv-top"><h2 id="rvTitle">Reviews</h2>${s.count > 1 ? `<select class="select rv-sort" id="rvSort" aria-label="Sort reviews"><option value="new" ${sort === 'new' ? 'selected' : ''}>Newest</option><option value="high" ${sort === 'high' ? 'selected' : ''}>Highest</option><option value="low" ${sort === 'low' ? 'selected' : ''}>Lowest</option></select>` : ''}</div>
        ${s.count ? `<div class="rv-sum"><div class="rv-big"><b>${ratingText(s.avg)}</b>${stars(s.avg)}<span>${plural(s.count, 'rating')}${(() => { const w = api.reviews.forNovel(n.id).filter((r) => r.body).length; return w ? ` · ${plural(w, 'review')}` : ''; })()}</span></div>
          <ol class="rv-bars">${[5, 4, 3, 2, 1, 0].map((v) => `<li><span>${v}</span><span class="bar"><i style="width:${(s.hist[v] / max) * 100}%"></i></span><span class="c">${s.hist[v]}</span></li>`).join('')}</ol></div>` : '<p class="muted small">No reviews yet.</p>'}
        ${form}
        <ul class="rv-list">${my && !editing ? one(my, true) : ''}${others.map((r) => one(r)).join('')}</ul>`;
    };
    paint();
    host.addEventListener('click', async (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.v !== undefined && t.closest('.star-pick')) { pick = +t.dataset.v; const body = $('#rvBody')?.value; paint(); if (body !== undefined) $('#rvBody').value = body; return; }
      if (t.dataset.show) { shown.add(+t.dataset.show); paint(); return; }
      if (t.hasAttribute('data-edit')) { editing = true; paint(); $('#rvBody')?.focus(); return; }
      if (t.id === 'rvCancel') { editing = false; pick = my?.rating ?? null; paint(); return; }
      if (t.hasAttribute('data-delmine')) {
        if (!(await askConfirm('Your rating and review will be removed.', { title: 'Delete your review?', ok: 'Delete', danger: true }))) return;
        await api.reviews.remove(my.id); toast('Review deleted'); $('#app').dataset.keepScroll = '1'; render(); return;
      }
      if (t.dataset.reply) {
        const r = db.reviews.find((x) => x.id === +t.dataset.reply); const box = $(`#rvr-${r.id}`);
        box.innerHTML = `<form class="rv-form" data-rform="${r.id}"><label class="sr-only" for="rr-${r.id}">Your reply</label><textarea class="textarea" id="rr-${r.id}" maxlength="1000" placeholder="Thank them, or answer a question. Everyone can see this.">${esc(r.author_reply || '')}</textarea><div class="row" style="justify-content:flex-end;gap:8px;margin-top:8px"><button type="button" class="btn btn-ghost btn-sm" data-rcancel="${r.id}">Cancel</button><button class="btn btn-primary btn-sm" type="submit">Post reply</button></div></form>`;
        $(`#rr-${r.id}`).focus(); return;
      }
      if (t.dataset.rcancel) { $(`#rvr-${t.dataset.rcancel}`).innerHTML = ''; }
    });
    host.addEventListener('change', (e) => { if (e.target.id === 'rvSort') go(`/novel/${n.slug}?rsort=${e.target.value}&go=reviews`); });
    host.addEventListener('submit', async (e) => {
      e.preventDefault(); const btn = e.submitter; if (btn) btn.disabled = true;
      try {
        if (e.target.id === 'rvForm') {
          if (pick === null) { toast('Pick a rating from 0 to 5 stars'); return; }
          await api.reviews.save(me.id, n.id, { rating: pick, body: $('#rvBody').value, spoiler: $('#rvSpoil').checked });
          toast(my ? 'Review updated' : 'Thanks for your review'); $('#app').dataset.keepScroll = '1'; render(); return;
        }
        if (e.target.dataset.rform) { const id = +e.target.dataset.rform; await api.reviews.reply(id, $(`#rr-${id}`).value); toast('Reply posted'); paint(); }
      } catch (err) { toast(err.message); } finally { if (btn) btn.disabled = false; }
    });
  }

  /* 6j. Chapter editor ------------------------------------------------------ */
  /* Story bible -------------------------------------------------------------- */
  /* A private notebook for each series: characters, places, groups, timeline, rules, terms, items
     and open threads, plus one style sheet per series.
     Only the writer can read it (Supabase RLS). Readers only see entries the writer marks visible,
     through the reader_bible() function, and only up to the chapter they have reached.
     Needs story-bible.sql, then story-bible-v2.sql (terms, groups, style sheet, reveal stages,
     connections), run once each in Supabase.
     Everything added in v2 lives in the entry's `details` jsonb:
       details.image          photo URL (stored in the "covers" bucket, like covers)
       details.arc            characters: backstory and arc (private)
       details.stages         extra reader stages [{ from, text }] or [{ end: true, text }]
       details.links          connections [{ to, rel, label, back, hide, from }], stored on one side only
       details.order          timeline: position in story order
       details.resolved_in    threads: chapter that paid it off
       details.hints_add / hints_remove   threads: hint chapters added or hidden by hand
       details.source, details.say        terms: where the word comes from, pronunciation
     The style sheet is an entry of kind 'style' holding details.pov, tense, tone, pov_note, rules, spell. */
  const BIBLE_KINDS = [
    { k: 'character', label: 'Characters', one: 'character', roleLabel: 'Role in the story', rolePh: 'Lead, guide, rival…' },
    { k: 'place', label: 'Places', one: 'place', roleLabel: 'What kind of place', rolePh: 'Roadside inn, capital city…' },
    { k: 'group', label: 'Groups', one: 'group', roleLabel: 'What kind of group', rolePh: 'Company, crew, family, cult…' },
    { k: 'timeline', label: 'Timeline', one: 'event', roleLabel: 'When it happens', rolePh: 'Ten years before Ch. 1…' },
    { k: 'rule', label: 'Rules & lore', one: 'rule', roleLabel: 'The rule in one line', rolePh: 'Magic always costs a memory…' },
    { k: 'term', label: 'Terms', one: 'term', roleLabel: 'Meaning in a few words', rolePh: 'The money players earn in the game' },
    { k: 'item', label: 'Items', one: 'item', roleLabel: 'What it is', rolePh: 'A letter that won’t open…' },
    { k: 'thread', label: 'Open questions', one: 'question', roleLabel: 'The question readers are waiting on', rolePh: 'Who is behind the locked door?' },
  ];
  /** What writers see this feature called. Change it here and every label follows. */
  const GUIDE_NAME = 'The Guide';
  const BIBLE_KIND = Object.fromEntries(BIBLE_KINDS.map((x) => [x.k, x]));
  /** Kinds a new series starts with. The rest appear once used, or under "+ More kinds". */
  const CORE_KINDS = new Set(['character', 'place', 'thread']);
  const BIBLE_COLORS = ['#c8102e', '#0f766e', '#7c3aed', '#c2410c', '#0369a1', '#17181c', '#4d7c0f', '#9d174d'];
  const NEW_KINDS = new Set(['term', 'group', 'style']);
  /** Connection types. `label` is how this entry relates to the other one, `back` is how the other one sees it. */
  const LINK_TYPES = [
    { k: 'partner', label: 'Partner of', back: 'Partner of' },
    { k: 'family', label: 'Family of', back: 'Family of' },
    { k: 'parent', label: 'Parent of', back: 'Child of' },
    { k: 'sibling', label: 'Sibling of', back: 'Sibling of' },
    { k: 'friend', label: 'Friend of', back: 'Friend of' },
    { k: 'rival', label: 'Rival of', back: 'Rival of' },
    { k: 'works', label: 'Works for', back: 'Employs' },
    { k: 'member', label: 'Member of', back: 'Has member' },
    { k: 'leads', label: 'Leads', back: 'Led by' },
    { k: 'lives', label: 'Lives at', back: 'Home of' },
    { k: 'based', label: 'Based at', back: 'Base of' },
    { k: 'in', label: 'Located in', back: 'Contains' },
    { k: 'owns', label: 'Owns', back: 'Owned by' },
    { k: 'made', label: 'Made by', back: 'Made' },
    { k: 'hunts', label: 'Hunts', back: 'Hunted by' },
    { k: 'knows', label: 'Knows about', back: 'Known to' },
    { k: 'custom', label: 'Something else…', back: '' },
  ];
  const LINK_TYPE = Object.fromEntries(LINK_TYPES.map((x) => [x.k, x]));
  const TERM_SOURCES = ['Invented word', 'In-world name or brand', 'Slang or jargon', 'From another language', 'Other'];
  const POV_OPTIONS = ['First person', 'Close third, one character', 'Close third, several characters', 'Omniscient', 'Second person', 'Mixed'];
  const TENSE_OPTIONS = ['Past', 'Present', 'Mixed'];
  const ICON_PEOPLE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 20a6.5 6.5 0 0 0-3-5.5"/></svg>';
  const ICON_BOOK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5V5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2v0a2 2 0 0 0 2 2h14"/></svg>';
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const plainText = (html) => new DOMParser().parseFromString(String(html || ''), 'text/html').body.textContent || '';
  const safeImg = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
  const uniqNums = (xs) => [...new Set(xs.filter((x) => Number.isFinite(x) && x > 0))].sort((a, b) => a - b);

  /** Crops an image file to a square JPEG (for entry photos). */
  async function squareJpeg(file, size = 480) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That file isn’t an image we can read.')); i.src = url; });
      const s = Math.min(img.naturalWidth, img.naturalHeight); const cv = document.createElement('canvas'); cv.width = size; cv.height = size;
      cv.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
      return await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.85));
    } finally { URL.revokeObjectURL(url); }
  }

  const bible = {
    cache: {},
    loadedAt: {},
    openSecs: new Set(),       // sections open on an entry page, kept while moving between entries
    inflight: Promise.resolve(), // saves still on their way to Supabase
    /** Loaded in the last 2 minutes? Then moving around The Guide uses what's in memory. */
    fresh: (novelId) => !!bible.cache[novelId] && now() - (bible.loadedAt[novelId] || 0) < 120000,
    async load(novelId, force = false) {
      await bible.inflight; // never read from the server while a save is still landing, or the old text comes back
      if (!force && bible.cache[novelId]) return bible.cache[novelId];
      const { data, error } = await sb.from('bible_entries').select('*').eq('novel_id', novelId).order('name');
      if (error) throw new Error(/bible_entries|does not exist|schema cache/i.test(error.message) ? `${GUIDE_NAME} isn’t set up yet. Run story-bible.sql in the Supabase SQL Editor first.` : error.message);
      bible.cache[novelId] = (data || []).map((e) => ({ ...e, aliases: e.aliases || [], details: e.details || {} }));
      bible.loadedAt[novelId] = now();
      return bible.cache[novelId];
    },
    /** Entries without the style sheet. */
    list: (all) => (all || []).filter((e) => e.kind !== 'style'),
    style: (all) => (all || []).find((e) => e.kind === 'style') || null,
    byId: (all, id) => (all || []).find((e) => e.id === id) || null,
    blank(novelId, kind) {
      const all = bible.cache[novelId] || [];
      const used = new Set(all.map((e) => e.color));
      const details = kind === 'timeline' ? { order: Math.max(0, ...all.filter((e) => e.kind === 'timeline').map((e) => +e.details?.order || 0)) + 1 } : {};
      return { id: 'b_' + uid(), novel_id: novelId, kind, name: kind === 'style' ? 'Writing rules' : `New ${BIBLE_KIND[kind].one}`, aliases: [], role: '', details, notes: '', first_chapter: null, reader_visible: false, reader_summary: '', visible_from: 1, color: kind === 'style' ? '#17181c' : BIBLE_COLORS.find((c) => !used.has(c)) || BIBLE_COLORS[0], created_at: now(), updated_at: now() };
    },
    save(e) {
      const p = bible.saveNow(e);
      bible.inflight = Promise.allSettled([bible.inflight, p]);
      return p;
    },
    async saveNow(e) {
      const row = { ...e, updated_at: now() };
      try { await must(sb.from('bible_entries').upsert(row)); } catch (err) {
        if (NEW_KINDS.has(e.kind) && /check constraint|kind/i.test(err.message)) throw new Error('Terms, groups and writing rules need story-bible-v2.sql. Run it once in the Supabase SQL Editor.');
        throw err;
      }
      const list = (bible.cache[e.novel_id] ||= []); const i = list.findIndex((x) => x.id === e.id);
      if (i >= 0) list[i] = row; else list.push(row);
      Object.assign(e, row); return row;
    },
    async remove(e) {
      await must(sb.from('bible_entries').delete().eq('id', e.id));
      const list = bible.cache[e.novel_id] || []; const i = list.findIndex((x) => x.id === e.id); if (i >= 0) list.splice(i, 1);
      // Drop connections other entries had to this one.
      for (const o of list) {
        const ls = o.details?.links; if (!Array.isArray(ls) || !ls.some((l) => l.to === e.id)) continue;
        o.details = { ...o.details, links: ls.filter((l) => l.to !== e.id) };
        bible.save(o).catch(noop);
      }
    },
    async forReader(novelId, upto) {
      const { data, error } = await sb.rpc('reader_bible', { p_novel: novelId, p_upto: upto });
      return error ? null : data;
    },
    names: (e) => [e.name, ...(e.aliases || [])].map((s) => String(s || '').trim()).filter((s) => s.length > 1),
    /** Does this text mention the entry by name or alias (whole word, any case)? */
    mentioned(e, text) { return bible.names(e).some((n) => new RegExp(`(^|[^\\p{L}\\p{N}])${escRe(n)}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(text)); },
    /** Chapter numbers (all chapters, drafts too) that mention the entry. */
    appearsIn(e, chapters) { return chapters.filter((c) => bible.mentioned(e, plainText(c.title + '\n' + c.content))).map((c) => c.chapter_number); },
    /** Every connection touching this entry: ones it stores (out) and ones stored on others pointing at it (in). */
    linksOf(e, all) {
      const out = (e.details?.links || []).map((l, i) => ({ other: bible.byId(all, l.to), label: l.label, link: l, owner: e, index: i, dir: 'out' }));
      const inc = [];
      for (const o of bible.list(all)) {
        if (o.id === e.id) continue;
        (o.details?.links || []).forEach((l, i) => { if (l.to === e.id) inc.push({ other: o, label: l.back || l.label, link: l, owner: o, index: i, dir: 'in' }); });
      }
      return [...out, ...inc].filter((x) => x.other);
    },
    /** Reader stages, base first: the base is reader_summary from visible_from. */
    stagesOf(e) {
      const extra = (Array.isArray(e.details?.stages) ? e.details.stages : []).slice().sort((a, b) => (a.end ? 1e9 : +a.from || 0) - (b.end ? 1e9 : +b.from || 0));
      return [{ from: e.visible_from || 1, text: e.reader_summary || '', base: true }, ...extra];
    },
    /** Threads: hint chapters = mentions found automatically + added by hand - hidden by hand. */
    threadHints(e, chapters) {
      const d = e.details || {}; const skip = new Set([e.first_chapter, d.resolved_in].filter(Boolean)); const off = new Set(d.hints_remove || []);
      const auto = bible.appearsIn(e, chapters).filter((x) => !skip.has(x) && !off.has(x));
      return { hints: uniqNums([...auto, ...(d.hints_add || []).filter((x) => !skip.has(x))]), hidden: uniqNums([...off]) };
    },
    isResolved: (e) => !!(e.details?.resolved || e.details?.resolved_in),
    /** Open threads not mentioned in the last 3+ chapters. */
    quiet(entries, chapters) {
      const latest = chapters.reduce((m, c) => Math.max(m, c.chapter_number), 0);
      return entries.filter((e) => e.kind === 'thread' && !bible.isResolved(e)).map((e) => {
        const { hints } = bible.threadHints(e, chapters); const last = Math.max(e.first_chapter || 0, ...hints, 0);
        return { e, last, gap: last ? latest - last : 0 };
      }).filter((x) => x.last && x.gap >= 3);
    },
    /** Timeline in story order (by details.order, then the chapter it's told in). */
    timeline: (entries, mode = 'story') => entries.filter((e) => e.kind === 'timeline').sort((a, b) => mode === 'reading'
      ? (a.first_chapter || 999) - (b.first_chapter || 999) || (+a.details.order || 999) - (+b.details.order || 999)
      : (+a.details.order || 999) - (+b.details.order || 999) || (a.first_chapter || 999) - (b.first_chapter || 999)),
    /** Style-sheet spelling slips in a piece of text: [{ wrong, right, count }]. */
    spelling(style, text) {
      const out = [];
      for (const row of style?.details?.spell || []) {
        const right = String(row.right || '').trim(); if (!right) continue;
        for (const w of row.wrong || []) {
          const wrong = String(w || '').trim(); if (wrong.length < 2 || wrong === right) continue;
          const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${escRe(wrong)})(?=$|[^\\p{L}\\p{N}])`, 'giu');
          let count = 0; for (const m of text.matchAll(re)) if (m[2] !== right) count++;
          if (count) out.push({ wrong, right, count });
        }
      }
      return out;
    },
    facts(e) {
      const d = e.details || {};
      if (e.kind === 'character') return [d.appearance, d.voice].filter(Boolean).join(' · ');
      if (e.kind === 'term') return [d.say ? `Say: ${d.say}` : '', d.facts].filter(Boolean).join(' · ');
      return d.facts || '';
    },

    /* ---- Status by chapter (characters). Stored on the entry as details.status: [{ id, from, type, text }]. ---- */
    /** What's true about a character as of a chapter: the latest "where" and "condition", plus everything they've learned. */
    statusAt(e, chapterNum) {
      const rows = (Array.isArray(e.details?.status) ? e.details.status : []).filter((r) => r.text && +r.from <= chapterNum).sort((a, b) => +a.from - +b.from);
      const last = (t) => rows.filter((r) => r.type === t).pop();
      return [last('where'), last('state'), ...rows.filter((r) => r.type === 'knows' || r.type === 'other')].filter(Boolean);
    },

    /* ---- Names that look alike ---- */
    /** Rough "sounds like" key: same key = easy to mix up when reading fast (Ana / Anna). */
    soundKey(s) {
      const w = s.replace(/ph/g, 'f').replace(/ck|c|q/g, 'k').replace(/z/g, 's').replace(/(.)\1+/g, '$1');
      return w.charAt(0) + w.slice(1).replace(/[aeiouyhw]/g, '');
    },
    /** Levenshtein distance, stopping early past 2 (we only care about 0, 1 or 2). */
    dist(a, b) {
      if (Math.abs(a.length - b.length) > 2) return 3;
      let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
      for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = cur;
      }
      return prev[b.length];
    },
    /** Why two names could be mixed up, or '' if they look fine. */
    lookAlike(x, y) {
      const a = x.toLowerCase().replace(/[^\p{L}]/gu, ''); const b = y.toLowerCase().replace(/[^\p{L}]/gu, '');
      if (a.length < 3 || b.length < 3) return '';
      if (a === b) return 'Same name';
      const d = bible.dist(a, b);
      if (d === 1 && Math.min(a.length, b.length) >= 4) return '1 letter apart';
      if (bible.soundKey(a) === bible.soundKey(b)) return 'Sounds the same';
      if (d === 2 && Math.min(a.length, b.length) >= 6 && a[0] === b[0]) return 'Very close spelling';
      return '';
    },
    /** Every pair of entries whose names or other names look alike, minus pairs the writer kept on purpose. */
    clashes(all) {
      const list = bible.list(all); const out = [];
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i]; const b = list[j];
        if ((a.details?.name_ok || []).includes(b.id) || (b.details?.name_ok || []).includes(a.id)) continue;
        let hit = null;
        for (const x of bible.names(a)) { for (const y of bible.names(b)) { const why = bible.lookAlike(x, y); if (why) { hit = { a, b, x, y, why }; break; } } if (hit) break; }
        if (hit) out.push(hit);
      }
      return out;
    },

    /* ---- Ideas drawer. Kept on the series' private notebook row (the writing-rules entry) as details.ideas. ---- */
    ideas: (all) => (Array.isArray(bible.style(all)?.details?.ideas) ? bible.style(all).details.ideas : []),
    async saveIdeas(novelId, ideas) {
      const all = bible.cache[novelId] || [];
      const nb = bible.style(all) || bible.blank(novelId, 'style');
      nb.details = { ...(nb.details || {}), ideas };
      await bible.save(nb);
    },
  };
  /** Status types for characters. "where" and "state" replace the one before; "knows" and "other" add up. */
  const STATUS_TYPES = [
    { k: 'where', label: 'Where they are', ph: 'Left for the city' },
    { k: 'state', label: 'Condition', ph: 'Broken arm, missing, dead' },
    { k: 'knows', label: 'Finds out', ph: 'Knows Mark’s secret' },
    { k: 'other', label: 'Something else', ph: 'Turns 18, quits her job' },
  ];
  const STATUS_TYPE = Object.fromEntries(STATUS_TYPES.map((x) => [x.k, x]));
  const IDEA_TYPES = [
    { k: 'chapter', label: 'Upcoming chapter', many: 'Upcoming chapters' },
    { k: 'scene', label: 'Cut scene', many: 'Cut scenes' },
    { k: 'line', label: 'Line', many: 'Lines' },
    { k: 'later', label: 'Maybe later', many: 'Maybe later' },
  ];
  const IDEA_TYPE = Object.fromEntries(IDEA_TYPES.map((x) => [x.k, x]));
  /** Starter kits: a few empty entries that stories like this usually need. Nothing is written for the writer. */
  const GUIDE_KITS = [
    { k: 'horror', name: 'Horror', blurb: 'For dread that builds chapter by chapter.', entries: [['rule', 'What the monster can and can’t do'], ['place', 'Where it’s safe'], ['thread', 'What really happened here'], ['timeline', 'The first sign'], ['character', 'Who knows the truth']] },
    { k: 'romance', name: 'Romance', blurb: 'For two people and everything in the way.', entries: [['character', 'Lead one'], ['character', 'Lead two'], ['timeline', 'First meeting'], ['thread', 'What keeps them apart'], ['timeline', 'The turning point']] },
    { k: 'fantasy', name: 'Fantasy', blurb: 'For worlds with their own rules.', entries: [['rule', 'How the magic works'], ['place', 'Home town'], ['group', 'Who’s in charge'], ['term', 'A made-up word'], ['item', 'The thing everyone wants']] },
    { k: 'mystery', name: 'Mystery', blurb: 'For clues readers can follow.', entries: [['thread', 'Who did it'], ['character', 'The detective'], ['character', 'First suspect'], ['item', 'The key clue'], ['timeline', 'The night it happened']] },
  ];
  /** Round avatar: the entry's photo if it has one, else initials (characters) or a kind tag. Works for reader data too. */
  const bibleAvatar = (e, size = '') => {
    const img = safeImg(e.image || e.details?.image);
    const tag = e.kind === 'character' ? initials(e.name) : (BIBLE_KIND[e.kind]?.one || 'entry').slice(0, 2).toUpperCase();
    return `<span class="b-av ${size}" style="background:${esc(e.color || '#17181c')}" aria-hidden="true">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : esc(tag)}</span>`;
  };
  const chLabel = (chapters, num) => { const c = chapters.find((x) => x.chapter_number === num); return `Ch. ${num}${c && c.title ? ' · ' + esc(c.title.slice(0, 40)) : ''}`; };
  const chOptions = (chapters, val, none) => `${none ? `<option value="">${esc(none)}</option>` : ''}${chapters.map((c) => `<option value="${c.chapter_number}" ${+val === c.chapter_number ? 'selected' : ''}>${chLabel(chapters, c.chapter_number)}</option>`).join('')}`;

  route('/studio/novel/:id/bible', async ({ app, params, query }) => {
    if (!requireAuth()) return;
    const me = auth.current(); const n = api.novels.byId(params.id);
    if (!n || n.author_id !== me.id) return notFound(app, 'That series is not in your Studio.');
    const guideHome = `#/studio/novel/${n.id}/bible`;
    const crumbTop = `<a href="#/studio">Studio</a> / <a href="#/studio/novel/${n.id}">${esc(n.title || 'Untitled series')}</a> / `;
    setTitle(`${GUIDE_NAME} · ${n.title || 'Untitled series'}`);
    // Use what's already loaded when moving around inside The Guide, so pages open instantly.
    // bible.load waits for any save still on its way first, so nothing typed is ever lost.
    if (!bible.fresh(n.id)) app.innerHTML = `<div class="bible"><p class="muted" style="padding:40px 0">Opening ${GUIDE_NAME}…</p></div>`;
    let all;
    try { all = await bible.load(n.id, !bible.fresh(n.id)); } catch (err) {
      app.innerHTML = `<div class="bible"><div class="crumbs">${crumbTop}${GUIDE_NAME}</div><div class="card"><h2>${GUIDE_NAME}</h2><p>${esc(err.message)}</p></div></div>`;
      return;
    }
    const items = () => bible.list(all);
    const chapters = api.novels.all(n.id);
    const st = { kind: BIBLE_KIND[query.kind] ? query.kind : 'character', sel: query.e || null, q: '', tlMode: 'story', allKinds: (() => { try { return localStorage.getItem('sfb.bibleKinds') === 'all'; } catch { return false; } })() };
    if (st.sel) { const e = items().find((x) => x.id === st.sel); if (e) st.kind = e.kind; else st.sel = null; }
    const entryOpen = !!st.sel;
    const view = !entryOpen && ['ideas', 'map'].includes(query.view) ? query.view : null; // Ideas drawer or connection map
    const VIEW_LABEL = { ideas: 'Ideas', map: 'Map' };
    if (view) setTitle(`${VIEW_LABEL[view]} · ${GUIDE_NAME}`);
    const listHash = (kind = st.kind) => `${guideHome}?kind=${kind}`;
    const openSecs = bible.openSecs; // which sections the writer has open, kept while they move between entries

    app.innerHTML = `<div class="bible guide ${entryOpen ? 'is-entry' : view ? 'is-' + view : 'is-list'}">
      <div class="crumbs">${crumbTop}${entryOpen ? `<a href="${listHash()}">${GUIDE_NAME}</a> / ${esc(BIBLE_KIND[st.kind].label)}` : view ? `<a href="${listHash()}">${GUIDE_NAME}</a> / ${VIEW_LABEL[view]}` : GUIDE_NAME}</div>
      <header class="bible-head"><div><h1>${GUIDE_NAME}</h1>${entryOpen || view ? '' : `<p class="lead">Private notes on your characters, places and rules. Only you can see ${GUIDE_NAME}, unless you add an entry to the readers’ spoiler-safe “Who’s who”.</p>`}</div>
        <div class="bible-head-actions"><button type="button" class="btn btn-ghost" id="bPreview">Preview as a reader</button><a class="btn btn-ghost" href="#/studio/novel/${n.id}/style">Writing rules</a><button class="btn btn-primary" id="bNew"></button></div></header>
      <nav class="guide-tabs" id="bNav" aria-label="${GUIDE_NAME} sections"></nav>
      ${entryOpen
        ? `<a class="guide-back" href="${listHash()}"><span aria-hidden="true">←</span> All ${esc(BIBLE_KIND[st.kind].label.toLowerCase())}</a><section class="guide-entry" id="bEdit" aria-label="Entry"></section>`
        : view === 'ideas' ? '<section class="guide-ideas" id="bIdeas" aria-label="Ideas"></section>'
        : view === 'map' ? '<section class="guide-map" id="bMap" aria-label="Connection map"></section>'
        : `<section class="guide-list" aria-label="Entries"><div class="guide-search"><label class="sr-only" for="bSearch">Search ${GUIDE_NAME}</label><input class="input" id="bSearch" type="search" placeholder="Search names, nicknames, notes"><p class="guide-hint" id="bHint"></p></div><div id="bClashList"></div><div id="bTools"></div><div class="bible-grid is-rows" id="bGrid"></div></section>`}
    </div>`;
    const setSearch = (v) => { st.q = v; const s = $('#bSearch'); if (s) s.value = v; };

    const visible = () => {
      const q = st.q.trim().toLowerCase();
      if (q) return items().filter((e) => [e.name, e.role, e.notes, ...(e.aliases || []), ...Object.values(e.details || {}).filter((v) => typeof v === 'string')].join(' ').toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
      if (st.kind === 'timeline') return bible.timeline(items(), st.tlMode);
      return items().filter((e) => e.kind === st.kind).sort((a, b) => (a.first_chapter || 999) - (b.first_chapter || 999) || a.name.localeCompare(b.name));
    };
    const quiet = () => bible.quiet(items(), chapters);

    function paintNav() {
      const quietIds = new Set(quiet().map((x) => x.e.id));
      const shown = BIBLE_KINDS.filter((x) => st.allKinds || CORE_KINDS.has(x.k) || x.k === st.kind || items().some((e) => e.kind === x.k));
      const hiddenCount = BIBLE_KINDS.length - shown.length;
      $('#bNav').innerHTML = shown.map((x) => { const count = items().filter((e) => e.kind === x.k).length; const warn = x.k === 'thread' && quietIds.size; return `<button type="button" data-kind="${x.k}" aria-pressed="${!st.q && !view && st.kind === x.k}"><span>${x.label}</span><span class="c">${warn ? `<span class="b-dot" title="${quietIds.size} quiet"></span>` : ''}${count}</span></button>`; }).join('')
        + (hiddenCount ? `<button type="button" class="b-morekinds" data-allkinds="1">+ More kinds</button>` : st.allKinds ? '<button type="button" class="b-morekinds" data-allkinds="0">Fewer kinds</button>' : '')
        + `<span class="guide-sep" aria-hidden="true"></span>`
        + `<button type="button" data-view="ideas" aria-pressed="${view === 'ideas'}"><span>Ideas</span><span class="c">${bible.ideas(all).filter((x) => !x.used).length}</span></button>`
        + `<button type="button" data-view="map" aria-pressed="${view === 'map'}"><span>Map</span></button>`;
      const hint = $('#bHint');
      if (hint) hint.innerHTML = st.kind === 'thread' && !st.q
        ? '<b>Open questions</b> are mysteries you’ve set up for readers, like a locked door or a stranger’s name. You’ll be warned if one isn’t mentioned for 3 chapters.'
        : 'Everything here is optional. Readers only see entries you add to “Who’s who”.';
      const e = entryOpen ? items().find((x) => x.id === st.sel) : null;
      $('#bNew').textContent = `+ New ${BIBLE_KIND[e ? e.kind : st.kind].one}`;
    }

    const trackRow = (e, gap) => {
      const d = e.details || {}; const { hints } = bible.threadHints(e, chapters); const done = bible.isResolved(e);
      const chip = (cls, txt) => `<span class="tr-chip ${cls}">${txt}</span><span class="tr-line ${done ? 'done' : ''}" aria-hidden="true"></span>`;
      const steps = [e.first_chapter ? chip('plant', `Raised Ch. ${e.first_chapter}`) : chip('plant none', 'Not raised yet'), ...hints.map((h) => chip('hint', `Mentioned Ch. ${h}`))].join('');
      const end = done ? `<span class="tr-chip paid">${d.resolved_in ? `Answered Ch. ${d.resolved_in}` : 'Answered'}</span>` : '<span class="tr-chip open">Not answered yet</span>';
      return `<button type="button" class="b-track ${done ? 'is-done' : ''}" data-sel="${e.id}">
        <span class="tr-top"><b>${esc(e.role || e.name)}</b>${gap ? `<span class="b-flag">Not mentioned for ${gap} chapters</span>` : done ? '<span class="b-ok">✓ Answered</span>' : '<span class="muted xs">Still open</span>'}</span>
        ${e.role ? `<span class="tr-name">${esc(e.name)}</span>` : ''}
        <span class="tr-steps">${steps}${end}</span></button>`;
    };

    /* Names that look alike: one quiet line above the list, opens to show the pairs. */
    function paintClashList() {
      const box = $('#bClashList'); if (!box) return;
      const pairs = bible.clashes(all);
      box.innerHTML = pairs.length ? `<details class="g-clash"><summary><span class="g-clash-ico" aria-hidden="true">!</span>${pairs.length === 1 ? '1 pair of names looks' : pairs.length + ' pairs of names look'} alike<span class="g-clash-more">Show</span></summary>
        <ul>${pairs.map((x) => `<li><button type="button" class="b-linkbtn" data-sel="${x.a.id}">${esc(x.x)}</button> · <button type="button" class="b-linkbtn" data-sel="${x.b.id}">${esc(x.y)}</button><span>${esc(x.why)}</span></li>`).join('')}</ul>
        <p class="hint">Readers skim names, so these are easy to mix up. Open one to rename it, or keep it on purpose.</p></details>` : '';
    }
    $('#bClashList')?.addEventListener('click', (ev) => { const b = ev.target.closest('[data-sel]'); if (b) select(b.dataset.sel); });

    /* Starter kits, shown only while The Guide is empty. */
    const kitKey = `sfb.kitSkip.${n.id}`;
    const kitSkipped = () => { try { return localStorage.getItem(kitKey) === '1'; } catch { return false; } };
    let kitPick = 'horror';
    const kitPicker = () => `<div class="g-kits">
        <div class="g-kits-head"><p class="g-kits-kicker">${GUIDE_NAME} is empty</p><h2>Start with a kit, or start blank</h2><p>A kit adds a few empty entries that stories like yours usually need. Fill in what helps and delete the rest.</p></div>
        <div class="g-kit-grid" role="radiogroup" aria-label="Starter kits">${GUIDE_KITS.map((k) => `<button type="button" class="g-kit" role="radio" data-kit="${k.k}" aria-checked="${k.k === kitPick}"><span class="g-kit-top"><b>${esc(k.name)}</b><span class="g-kit-pick">${k.k === kitPick ? 'Selected' : 'Pick'}</span></span><span class="g-kit-blurb">${esc(k.blurb)}</span><ul>${k.entries.map(([kind, name]) => `<li>${esc(BIBLE_KIND[kind].one.charAt(0).toUpperCase() + BIBLE_KIND[kind].one.slice(1))}: ${esc(name)}</li>`).join('')}</ul></button>`).join('')}</div>
        <div class="g-kits-go"><button type="button" class="btn btn-primary" data-kit-add>Add the ${esc(GUIDE_KITS.find((k) => k.k === kitPick).name)} kit (${GUIDE_KITS.find((k) => k.k === kitPick).entries.length} entries)</button><button type="button" class="btn btn-ghost" data-kit-skip>Start blank</button></div>
        <p class="hint" style="text-align:center">Kits only add empty entries. Nothing is written for you.</p></div>`;
    $('#bGrid')?.addEventListener('click', async (ev) => {
      const k = ev.target.closest('[data-kit]'); if (k) { kitPick = k.dataset.kit; paintList(); return; }
      if (ev.target.closest('[data-kit-skip]')) { try { localStorage.setItem(kitKey, '1'); } catch {} paintList(); return; }
      const add = ev.target.closest('[data-kit-add]'); if (!add) return;
      add.disabled = true; add.textContent = 'Adding…';
      const kit = GUIDE_KITS.find((x) => x.k === kitPick);
      try {
        for (const [kind, name] of kit.entries) {
          const e = bible.blank(n.id, kind); e.name = name; if (kind === 'thread') e.role = name;
          await bible.save(e);
        }
      } catch (err) { toast(err.message); add.disabled = false; return; }
      toast(`${kit.name} kit added`); st.kind = kit.entries[0][0]; history.replaceState(null, '', listHash()); paintNav(); paintList();
    });

    function paintList() {
      const grid = $('#bGrid'); if (!grid) return; // an entry is open, so there's no list on this page
      paintClashList();
      if (!items().length && !st.q && !kitSkipped()) { $('#bTools').innerHTML = ''; grid.classList.remove('is-rows'); grid.innerHTML = kitPicker(); return; }
      grid.classList.add('is-rows');
      const list = visible(); const quietMap = new Map(quiet().map((x) => [x.e.id, x.gap]));
      const tools = $('#bTools');
      if (!st.q && st.kind === 'thread') {
        const open = list.filter((e) => !bible.isResolved(e)).length;
        tools.innerHTML = `${quietMap.size ? `<div class="bible-warn" role="status">${quietMap.size === 1 ? '1 question hasn’t' : quietMap.size + ' questions haven’t'} been mentioned for 3+ chapters. Readers may have forgotten, or think you did.</div>` : ''}${list.length ? `<p class="b-sum">${open} still open · ${list.length - open} answered</p>` : ''}`;
      } else if (!st.q && st.kind === 'timeline') {
        tools.innerHTML = `<div class="b-seg" role="group" aria-label="Sort the timeline"><button type="button" data-tl="story" aria-pressed="${st.tlMode === 'story'}">Story order</button><button type="button" data-tl="reading" aria-pressed="${st.tlMode === 'reading'}">Reading order</button></div><p class="b-sum">${st.tlMode === 'story' ? 'The order things really happened. Move events earlier or later on the event’s page.' : 'The order readers find out. Spot flashbacks and time jumps.'}</p>`;
      } else tools.innerHTML = '';
      if (!st.q && st.kind === 'thread') { grid.innerHTML = list.map((e) => trackRow(e, quietMap.get(e.id))).join('') || `<div class="b-empty">No open questions yet. Add the first mystery you’ve set up for readers.</div>`; return; }
      grid.innerHTML = list.map((e, i) => {
        const tl = e.kind === 'timeline';
        const sub = tl ? `${e.role ? esc(e.role) : 'When? Not set'}${e.first_chapter ? ` · Told in Ch. ${e.first_chapter}` : ''}` : `${esc(e.role || (st.q ? BIBLE_KIND[e.kind].one : 'No role yet'))}`;
        const stages = e.reader_visible ? bible.stagesOf(e).filter((s) => s.text || s.base).length : 0;
        return `<button type="button" class="b-card g-row" data-sel="${e.id}">
          ${tl && !st.q && st.tlMode === 'story' ? `<span class="b-num" aria-hidden="true">${i + 1}</span>` : bibleAvatar(e)}<span class="b-card-t"><b>${esc(e.name)}</b><span>${sub}</span>
          ${quietMap.has(e.id) ? `<span class="b-flag">Not mentioned for ${quietMap.get(e.id)} chapters</span>` : ''}${e.kind === 'thread' && bible.isResolved(e) ? '<span class="b-ok">Answered</span>' : ''}</span>
          ${!tl && e.first_chapter ? `<span class="g-ch">Ch. ${e.first_chapter}</span>` : ''}
          <span class="g-vis ${e.reader_visible ? 'on' : ''}">${e.reader_visible ? `In Who’s who${stages > 1 ? ` · ${stages} stages` : ''}` : 'Hidden'}</span>
          <span class="g-go" aria-hidden="true">›</span></button>`;
      }).join('') || `<div class="b-empty">${st.q ? 'Nothing matches that search.' : `No ${BIBLE_KIND[st.kind].label.toLowerCase()} yet. Add your first with the button above.`}</div>`;
    }

    let saveTimer = null; let pending = null;
    async function flush() {
      clearTimeout(saveTimer); if (!pending) return;
      const e = pending; pending = null; const s = $('#bState');
      if (s) s.textContent = 'Saving…';
      try { await bible.save(e); if (s && !pending) s.textContent = '✓ Saved'; } catch (err) { pending = e; if (s) s.textContent = /story-bible-v2/.test(err.message) ? err.message : 'Couldn’t save. Retrying…'; saveTimer = setTimeout(flush, 5000); }
    }
    const queueSave = (e) => { pending = e; const s = $('#bState'); if (s) s.textContent = 'Editing…'; clearTimeout(saveTimer); saveTimer = setTimeout(flush, 900); };
    /** Saves an entry other than the one open in the editor (a connection's other side, a timeline neighbour). */
    const saveOther = async (o) => { try { await bible.save(o); } catch (err) { toast(err.message); } };

    function paintEdit() {
      const box = $('#bEdit'); if (!box) return; // the list is showing, so there's no entry page
      const e = items().find((x) => x.id === st.sel);
      if (!e) { box.innerHTML = `<div class="b-empty">${ICON_BOOK}<p>That entry isn’t here any more. <a href="${listHash()}">Back to the list</a></p></div>`; return; }
      const K = BIBLE_KIND[e.kind]; const d = e.details;
      setTitle(`${e.name} · ${GUIDE_NAME}`);
      const seen = bible.appearsIn(e, chapters);
      const area = (id, label, val, ph, rows = 3, max = 600) => `<div class="field"><label for="${id}">${label}</label><textarea class="textarea" id="${id}" rows="${rows}" maxlength="${max}" placeholder="${esc(ph)}">${esc(val || '')}</textarea></div>`;
      const firstLabel = e.kind === 'thread' ? 'First brought up in' : e.kind === 'timeline' ? 'Told in chapter' : 'First appears in';
      const links = bible.linksOf(e, all);
      const stages = bible.stagesOf(e);
      const linkMeta = (x) => x.link.hide ? '<span class="b-priv">Private link</span>'
        : !(e.reader_visible && x.other.reader_visible) ? '<span class="muted">Not shown to readers</span>'
        : `<span class="muted">Readers see from Ch. ${Math.max(e.visible_from || 1, x.other.visible_from || 1, +x.link.from || 0)}</span>`;
      const otherOpts = items().filter((o) => o.id !== e.id).sort((a, b) => a.name.localeCompare(b.name)).map((o) => `<option value="${o.id}">${esc(o.name)} (${esc(BIBLE_KIND[o.kind].one)})</option>`).join('');
      const tlList = e.kind === 'timeline' ? bible.timeline(items()) : [];
      const tlPos = tlList.findIndex((x) => x.id === e.id);
      const th = e.kind === 'thread' ? bible.threadHints(e, chapters) : null;
      const firstField = `<div class="field"><label for="bFirst">${firstLabel}</label><select class="select" id="bFirst">${chOptions(chapters, e.first_chapter, 'Not yet')}</select></div>`;
      const firstBasic = e.kind === 'thread' || e.kind === 'timeline';
      const peek = (...vals) => { const t = vals.filter(Boolean).join(' · ').trim(); return t ? esc(t.length > 70 ? t.slice(0, 70) + '…' : t) : '<span class="g-empty">Empty</span>'; };
      /** One folding section. It stays open while the writer moves between entries. */
      const sec = (key, label, preview, body) => `<details class="g-sec" data-sec="${key}" ${openSecs.has(key) ? 'open' : ''}><summary><span class="g-sec-t">${label}</span><span class="g-sec-p">${preview}</span><span class="g-sec-i" aria-hidden="true"></span></summary><div class="g-sec-b">${body}</div></details>`;

      const photoSec = e.kind === 'timeline' ? '' : sec('photo', 'Photo', d.image ? 'Added' : '<span class="g-empty">None</span>',
        `<div class="b-photo" data-noread>${d.image ? `<img class="g-photo" src="${esc(safeImg(d.image))}" alt="">` : ''}<label class="btn btn-ghost btn-sm" for="bPhoto">${d.image ? 'Change photo' : 'Add photo'}</label><input type="file" id="bPhoto" accept="image/*" class="sr-only">${d.image ? '<button type="button" class="btn btn-ghost btn-sm" id="bPhotoX">Remove</button>' : ''}</div><span class="hint">Shown as its picture. Readers see it only if the entry is in “Who’s who”.</span>`);

      const linksSec = sec('links', 'Connections', links.length ? esc(links.map((x) => x.other.name).join(', ')) : '<span class="g-empty">None</span>', `<section class="b-links" data-noread aria-label="Connections">
            <ul class="b-link-list">${links.map((x, i) => `<li><span class="b-link-l">${esc(x.label)}</span>${bibleAvatar(x.other, 'sm')}<button type="button" class="b-link-go" data-go="${x.other.id}">${esc(x.other.name)}</button>${linkMeta(x)}<button type="button" class="b-link-x" data-unlink="${i}" aria-label="Remove link to ${esc(x.other.name)}">×</button></li>`).join('') || '<li class="b-link-none">Nothing linked yet. Link people, places and groups, like “works for” or “lives at”, and both pages show it.</li>'}</ul>
            ${otherOpts ? `<details class="b-link-add" id="bLinkAdd"><summary>+ Link an entry</summary>
              <div class="b-link-form">
                <div class="field"><label for="lkType">${esc(e.name)} is…</label><select class="select" id="lkType">${LINK_TYPES.map((t) => `<option value="${t.k}">${esc(t.label)}</option>`).join('')}</select></div>
                <div class="field"><label for="lkTo">…this entry</label><select class="select" id="lkTo">${otherOpts}</select></div>
                <div class="field" id="lkCustom" hidden><label for="lkLabel">Your own words</label><input class="input" id="lkLabel" maxlength="40" placeholder="Saved the life of"><label for="lkBack" class="sr-only">How the other one sees it</label><input class="input" id="lkBack" maxlength="40" placeholder="The other way round: Was saved by" style="margin-top:6px"></div>
                <div class="field"><label for="lkFrom">Readers see the link</label><select class="select" id="lkFrom"><option value="">As soon as both are in “Who’s who”</option>${chapters.map((c) => `<option value="${c.chapter_number}">From Ch. ${c.chapter_number}</option>`).join('')}</select></div>
                <label class="b-check"><input type="checkbox" id="lkHide"> Keep this link private</label>
                <button type="button" class="btn btn-sm" id="lkAdd">Add link</button>
              </div></details>` : ''}
          </section>`);

      let secs = '';
      const latest = chapters.reduce((m, c) => Math.max(m, c.chapter_number), 0);
      const statusRows = (Array.isArray(d.status) ? d.status : []).slice().sort((a, b) => +a.from - +b.from);
      const statusNow = bible.statusAt(e, latest || 1);
      const statusSec = sec('status', 'Status by chapter', statusNow.length ? esc(statusNow.map((r) => r.text).join(' · ')) : '<span class="g-empty">Not set</span>', `<div data-noread>
          ${statusNow.length ? `<div class="g-status-now"><span class="lbl">${latest ? `Now (as of Ch. ${latest})` : 'Now'}</span>${statusNow.map((r) => `<span class="g-st g-st-${r.type}">${esc(r.text)}</span>`).join('')}</div>` : ''}
          ${statusRows.length ? `<ol class="g-status-list">${statusRows.map((r) => `<li class="g-st-row"><span class="g-st-dot g-st-${r.type}" aria-hidden="true"></span><div><span class="g-st-ch">Ch. ${esc(r.from)} · ${esc(STATUS_TYPE[r.type]?.label || 'Note')}</span><p>${esc(r.text)}</p></div><button type="button" class="b-link-x" data-unstatus="${esc(r.id)}" aria-label="Remove this change">×</button></li>`).join('')}</ol>` : '<p class="hint" style="margin:0 0 12px">Track where they are, what state they’re in and what they know, chapter by chapter. The chapter editor shows it while you write.</p>'}
          <div class="g-st-add">
            <div class="field"><label for="stFrom">From chapter</label><select class="select" id="stFrom">${chapters.map((c) => `<option value="${c.chapter_number}" ${c.chapter_number === latest ? 'selected' : ''}>Ch. ${c.chapter_number}</option>`).join('')}<option value="${latest + 1}" ${latest ? '' : 'selected'}>Ch. ${latest + 1} (not written yet)</option></select></div>
            <div class="field"><label for="stType">What changes</label><select class="select" id="stType">${STATUS_TYPES.map((t) => `<option value="${t.k}">${esc(t.label)}</option>`).join('')}</select></div>
            <div class="field g-st-text"><label for="stText">Details</label><input class="input" id="stText" maxlength="120" placeholder="${esc(STATUS_TYPES[0].ph)}"></div>
            <button type="button" class="btn btn-sm" id="stAdd">Add</button>
          </div></div>`);
      if (e.kind === 'character') {
        secs = statusSec + photoSec
          + sec('look', 'Looks', peek(d.appearance), area('bLook', 'Appearance', d.appearance, 'Eye colour, scars, what they always wear'))
          + sec('wants', 'What they want', peek(d.wants), area('bWants', 'What they want', d.wants, 'The thing they’d cross the world for'))
          + sec('voice', 'Voice', peek(d.voice), area('bVoice', 'How they talk', d.voice, 'Short sentences? Never swears?'))
          + sec('knows', 'What they know', peek(d.knows), area('bKnows', 'What they know (and don’t)', d.knows, 'Secrets, and what they haven’t found out yet'))
          + sec('arc', 'Backstory', peek(d.arc), area('bArc', 'Backstory &amp; how they change', d.arc, 'Where they start, what changes them, where they end up', 5, 2000))
          + linksSec;
      } else if (e.kind === 'term') {
        secs = photoSec
          + sec('say', 'How to say it', peek(d.say, d.source), `<div class="g-two"><div class="field"><label for="bSource">Where the word comes from</label><select class="select" id="bSource"><option value="">Not set</option>${TERM_SOURCES.map((s) => `<option ${d.source === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
             <div class="field"><label for="bSay">How to say it <span class="muted">(optional)</span></label><input class="input" id="bSay" value="${esc(d.say || '')}" maxlength="60" placeholder="KAY-lor"><span class="hint">Readers see this next to the word.</span></div></div>`)
          + linksSec;
      } else if (e.kind === 'thread') {
        secs = sec('hints', 'Mentions', th.hints.length ? `Ch. ${th.hints.join(', ')}` : '<span class="g-empty">Not mentioned again yet</span>', `<div class="b-seen" data-noread>${th.hints.map((h) => `<button type="button" class="chip b-hint" data-hint-off="${h}" title="Remove">Ch. ${h} <span aria-hidden="true">×</span><span class="sr-only">remove</span></button>`).join('') || '<span class="muted small">Not mentioned again yet</span>'}
              <label class="sr-only" for="bHintAdd">Add a chapter</label><select class="select b-hint-add" id="bHintAdd"><option value="">+ Add a chapter</option>${chapters.filter((c) => !th.hints.includes(c.chapter_number)).map((c) => `<option value="${c.chapter_number}">Ch. ${c.chapter_number}</option>`).join('')}</select>
              ${th.hidden.length ? `<span class="muted small">Removed: ${th.hidden.map((h) => `<button type="button" class="b-linkbtn" data-hint-on="${h}">Ch. ${h}</button>`).join(', ')}</span>` : ''}
              <span class="hint" style="width:100%">Found automatically when a chapter uses the question’s name or other names. Keeps track of whether readers might have forgotten it.</span></div>`)
          + sec('after', 'After the series ends', d.answer ? peek(d.answer) : '<span class="g-empty">Not set</span>', `<div class="field"><label for="bAbout">On the “About this story” page</label><select class="select" id="bAbout"><option value="auto" ${!d.about || d.about === 'auto' ? 'selected' : ''}>List it under “Questions answered” once answered</option><option value="open" ${d.about === 'open' ? 'selected' : ''}>List it as “left open, on purpose”</option><option value="hide" ${d.about === 'hide' ? 'selected' : ''}>Don’t list it</option></select></div>
              <div class="field"><label for="bAnswer">The answer, in a line <span class="muted">(optional)</span></label><textarea class="textarea" id="bAnswer" rows="2" maxlength="300" placeholder="Only readers who finished see this.">${esc(d.answer || '')}</textarea></div>`)
          + linksSec;
      } else if (e.kind === 'timeline') {
        secs = linksSec + (features.v3 ? sec('after', 'After the series ends', d.about_hide ? 'Left out' : 'Shown on the About page', `<label class="b-check"><input type="checkbox" id="bAboutHide" ${d.about_hide ? 'checked' : ''}> Leave out of the timeline on the “About this story” page</label>`) : '');
      } else {
        secs = photoSec + linksSec;
      }
      if (features.v3 && !['thread', 'timeline'].includes(e.kind)) secs += sec('reveal', 'After the series ends', d.about_reveal ? 'Revealed on the About page' : '<span class="g-empty">Not set</span>', `<label class="b-check"><input type="checkbox" id="bAboutRev" ${d.about_reveal ? 'checked' : ''}> Kept secret? Reveal it on the “About this story” page after the series ends</label><p class="hint" style="margin:6px 0 0">Only matters if it isn’t in “Who’s who”.</p>`);

      box.innerHTML = `<form id="bForm" autocomplete="off">
        <div class="b-edit-head g-head">${bibleAvatar(e, 'xl')}<div class="g-head-t"><label class="sr-only" for="bName">Name</label><input class="b-name" id="bName" value="${esc(e.name)}" maxlength="80" required><div class="muted small">${esc(K.one.charAt(0).toUpperCase() + K.one.slice(1))}${e.first_chapter ? ` · first in Ch. ${e.first_chapter}` : ''}<span class="b-state" id="bState" aria-live="polite"></span></div></div>
          <label class="g-vis-toggle ${e.reader_visible ? 'on' : ''}" id="bVisWrap"><input type="checkbox" id="bVis" class="sr-only" ${e.reader_visible ? 'checked' : ''}><span class="g-dot" aria-hidden="true"></span><span id="bVisLbl">${e.reader_visible ? 'Shown in Who’s who' : 'Hidden from readers'}</span></label></div>
        <div id="bClash" data-noread></div>

        <div class="g-cols">
          <div class="g-main">
            ${e.kind === 'character' ? '' : area('bFacts', e.kind === 'term' ? 'What it means' : 'Key facts', d.facts, e.kind === 'term' ? 'Who says it, when, and what it really means' : 'The details you must keep consistent', 3)}
            ${e.kind === 'thread' ? `<div class="g-two">${firstField}
                <div class="field"><label class="b-check" style="margin:0 0 6px"><input type="checkbox" id="bResolved" ${bible.isResolved(e) ? 'checked' : ''}> Answered in the story</label>
                  <div ${bible.isResolved(e) ? '' : 'hidden'} id="bResWrap"><label for="bResIn" class="sr-only">Answered in</label><select class="select" id="bResIn">${chOptions(chapters, d.resolved_in, 'Answered in: not sure')}</select></div></div></div>` : ''}
            ${e.kind === 'timeline' ? `<div class="g-two">${firstField}<div class="field"><span class="lbl">Order it really happened</span><div class="b-order" data-noread><span class="small">Event ${tlPos + 1} of ${tlList.length}</span><button type="button" class="btn btn-ghost btn-sm" data-move="-1" ${tlPos <= 0 ? 'disabled' : ''}>↑ Earlier</button><button type="button" class="btn btn-ghost btn-sm" data-move="1" ${tlPos >= tlList.length - 1 ? 'disabled' : ''}>↓ Later</button></div></div></div>` : ''}
            ${area('bNotes', 'Private notes', e.notes, 'Plans, twists, things to remember. Never shown to readers.', 10, 4000)}
          </div>
          <div class="g-side">
            <div class="field"><label for="bRole">${K.roleLabel}</label><input class="input" id="bRole" value="${esc(e.role)}" maxlength="120" placeholder="${esc(K.rolePh)}"></div>
            <div class="field"><label for="bAlias">Other names</label><input class="input" id="bAlias" value="${esc((e.aliases || []).join(', '))}" placeholder="Nicknames, titles"><span class="hint">Separate with commas. Helps ${GUIDE_NAME} spot it in your chapters. Readers never see these.</span></div>
            ${firstBasic ? '' : firstField}
            ${th ? '' : `<div class="b-seen"><span class="lbl">Mentioned in</span>${seen.length ? seen.map((num) => { const c = chapters.find((x) => x.chapter_number === num); return `<a class="chip" href="#/studio/novel/${n.id}/ch/${c.id}">Ch. ${num}</a>`; }).join('') : '<span class="muted small">No chapters yet</span>'}</div>`}
            <div class="field"><span class="lbl">Colour</span><div class="b-swatches" id="bColors">${BIBLE_COLORS.map((c) => `<button type="button" data-c="${c}" style="background:${c}" aria-label="Colour ${c}" aria-pressed="${e.color === c}"></button>`).join('')}</div></div>
          </div>
        </div>

        <fieldset class="b-reader g-reader" id="bVisFields" ${e.reader_visible ? '' : 'hidden'}><legend>What readers see in “Who’s who”</legend>
            <ol class="b-stages">
              <li class="b-stage"><div class="field"><label for="bFrom">Readers see it from</label><select class="select" id="bFrom">${chapters.length ? chOptions(chapters, e.visible_from) : '<option value="1">Ch. 1</option>'}</select></div>
                <div class="field"><label for="bSum">What readers see</label><textarea class="textarea" id="bSum" rows="2" maxlength="300" placeholder="A short line that spoils nothing up to that chapter.">${esc(e.reader_summary)}</textarea></div></li>
              ${stages.slice(1).map((s, i) => `<li class="b-stage" data-stage="${i}"><div class="field"><label for="bStF${i}">From</label><select class="select" id="bStF${i}">${chOptions(chapters, s.end ? '' : s.from)}<option value="end" ${s.end ? 'selected' : ''}>After the last chapter</option></select></div>
                <div class="field"><label for="bStT${i}">${s.end ? 'Where they ended up' : 'Readers now see'}</label><textarea class="textarea" id="bStT${i}" rows="2" maxlength="300" placeholder="${s.end ? 'Only readers who finished a completed series see this.' : 'Replaces the line above from this chapter on.'}">${esc(s.text || '')}</textarea></div>
                <button type="button" class="b-link-x" data-unstage="${i}" aria-label="Remove this change" data-noread>×</button></li>`).join('')}
            </ol>
            <button type="button" class="btn btn-ghost btn-sm" id="bAddStage" data-noread>+ Change it from a later chapter</button>
            <span class="hint">For twists: readers only ever see the newest line for the chapter they’re on.</span>
        </fieldset>

        <div class="g-secs"><h2 class="g-secs-h">More about ${esc(e.name)}</h2><p class="hint" style="margin:0 0 10px">All optional. Open only what you need.</p>${secs}</div>

        <div class="row between g-foot"><button type="button" class="btn btn-ghost btn-sm" id="bDel">Delete</button><button type="button" class="btn btn-sm" id="bDone">Done</button></div>
      </form>`;


      const f = $('#bForm');
      /** Warns when this entry's name looks like another entry's. Repaints as the name is typed. */
      const paintClash = () => {
        const mine = bible.clashes(all).filter((x) => x.a.id === e.id || x.b.id === e.id);
        $('#bClash').innerHTML = mine.map((x) => { const other = x.a.id === e.id ? x.b : x.a; const myName = x.a.id === e.id ? x.x : x.y; const theirs = x.a.id === e.id ? x.y : x.x;
          return `<div class="g-clash-warn" role="status"><span class="g-clash-ico" aria-hidden="true">!</span><div><b>“${esc(myName)}” looks a lot like “${esc(theirs)}”</b><p>${esc(x.why)}. ${esc(theirs)} is a ${esc(BIBLE_KIND[other.kind].one)} in ${GUIDE_NAME}. Readers skim names, so these are easy to mix up.</p>
            <div class="g-clash-acts"><button type="button" class="btn btn-sm" data-rename>Pick another name</button><button type="button" class="btn btn-ghost btn-sm" data-name-ok="${other.id}">Keep it, it’s on purpose</button><button type="button" class="b-linkbtn" data-go="${other.id}">Open ${esc(other.name)}</button></div></div></div>`; }).join('');
      };
      paintClash();
      $('#bName').addEventListener('input', paintClash); $('#bAlias').addEventListener('input', paintClash);
      const read = () => {
        const name = $('#bName').value.trim();
        e.name = name || e.name; e.role = $('#bRole').value.trim();
        e.aliases = $('#bAlias').value.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 12);
        const keep = e.details || {};
        const own = e.kind === 'character'
          ? { appearance: $('#bLook').value.trim(), wants: $('#bWants').value.trim(), voice: $('#bVoice').value.trim(), knows: $('#bKnows').value.trim(), arc: $('#bArc').value.trim() }
          : e.kind === 'term'
            ? { facts: $('#bFacts').value.trim(), source: $('#bSource').value, say: $('#bSay').value.trim() }
            : { facts: $('#bFacts').value.trim() };
        if (e.kind === 'thread') { own.resolved = $('#bResolved').checked; own.resolved_in = own.resolved && $('#bResIn').value ? +$('#bResIn').value : null; own.about = $('#bAbout').value; own.answer = $('#bAnswer').value.trim(); }
        if ($('#bAboutRev')) own.about_reveal = $('#bAboutRev').checked;
        if ($('#bAboutHide')) own.about_hide = $('#bAboutHide').checked;
        const extra = $$('[data-stage]', f).map((li) => { const i = li.dataset.stage; const v = $(`#bStF${i}`).value; const text = $(`#bStT${i}`).value.trim(); return v === 'end' ? { end: true, text } : { from: +v || e.visible_from || 1, text }; });
        e.details = { ...keep, ...own, stages: extra };
        e.first_chapter = $('#bFirst').value ? +$('#bFirst').value : null;
        e.notes = $('#bNotes').value.trim();
        e.reader_visible = $('#bVis').checked; e.reader_summary = $('#bSum').value.trim(); e.visible_from = +$('#bFrom').value || 1;
        if (e.reader_visible && e.first_chapter && e.visible_from < e.first_chapter && !f.dataset.fromTouched) { e.visible_from = e.first_chapter; $('#bFrom').value = String(e.first_chapter); }
      };
      const changed = (ev) => {
        if (ev && ev.target && ev.target.closest('[data-noread]') && !ev.target.closest('.b-stage')) return;
        read(); queueSave(e); paintNav(); box.querySelector('.b-edit-head .b-av').outerHTML = bibleAvatar(e, 'xl');
      };
      /** Saves now and repaints the editor (for structural changes: stages, links, hints). Call read() first. */
      const commit = async () => { queueSave(e); await flush(); paintList(); paintNav(); paintEdit(); };
      f.addEventListener('input', changed); f.addEventListener('change', changed);
      $('#bFrom').addEventListener('change', () => { f.dataset.fromTouched = '1'; });
      $('#bVis').addEventListener('change', () => { const on = $('#bVis').checked; $('#bVisFields').hidden = !on; $('#bVisWrap').classList.toggle('on', on); $('#bVisLbl').textContent = on ? 'Shown in Who’s who' : 'Hidden from readers'; if (on) $('#bSum').focus(); });
      $$('.g-sec', box).forEach((s) => s.addEventListener('toggle', () => { if (s.open) openSecs.add(s.dataset.sec); else openSecs.delete(s.dataset.sec); }));
      if (e.kind === 'thread') $('#bResolved').addEventListener('change', () => { $('#bResWrap').hidden = !$('#bResolved').checked; });
      $('#bColors').addEventListener('click', (ev) => { const b = ev.target.closest('[data-c]'); if (!b) return; e.color = b.dataset.c; $$('button', $('#bColors')).forEach((x) => x.setAttribute('aria-pressed', x === b)); changed(); });

      // Photo
      $('#bPhoto')?.addEventListener('change', async (ev) => {
        const file = ev.target.files?.[0]; if (!file) return;
        const s = $('#bState'); if (s) s.textContent = 'Uploading photo…';
        try {
          const blob = await squareJpeg(file); const old = e.details.image;
          const url = await api.covers.upload(me.id, 'bible-' + e.id, blob);
          read(); e.details = { ...e.details, image: url }; queueSave(e); await flush();
          if (old) api.covers.remove(old);
          paintList(); paintEdit(); toast('Photo added');
        } catch (err) { toast(err.message); if (s) s.textContent = ''; }
      });
      $('#bPhotoX')?.addEventListener('click', async () => {
        const old = e.details.image; read(); const { image, ...rest } = e.details; e.details = rest; queueSave(e); await flush();
        if (old) api.covers.remove(old); paintList(); paintEdit();
      });

      // Reveal stages
      $('#bAddStage').addEventListener('click', async () => {
        read();
        const last = bible.stagesOf(e).filter((s) => !s.end).pop();
        const next = chapters.find((c) => c.chapter_number > (+last.from || 1)) || chapters[chapters.length - 1];
        e.details.stages = [...e.details.stages, { from: next ? next.chapter_number : (+last.from || 1) + 1, text: '' }];
        await commit(); $$('.b-stage textarea', box).pop()?.focus();
      });
      box.onclick = async (ev) => {
        const us = ev.target.closest('[data-unstatus]'); if (us) { read(); e.details.status = (e.details.status || []).filter((r) => r.id !== us.dataset.unstatus); await commit(); return; }
        if (ev.target.closest('[data-rename]')) { const nm = $('#bName'); nm.focus(); nm.select(); return; }
        const ok = ev.target.closest('[data-name-ok]'); if (ok) { read(); e.details.name_ok = [...new Set([...(e.details.name_ok || []), ok.dataset.nameOk])]; await commit(); toast('Kept. It won’t be flagged again.'); return; }
        const un = ev.target.closest('[data-unstage]'); if (un) { read(); e.details.stages = e.details.stages.filter((_, i) => i !== +un.dataset.unstage); await commit(); return; }
        const go = ev.target.closest('[data-go]'); if (go) { const o = items().find((x) => x.id === go.dataset.go); if (o) select(o.id); return; }
        const ul = ev.target.closest('[data-unlink]'); if (ul) {
          const x = links[+ul.dataset.unlink]; if (!x) return;
          read();
          if (x.owner.id === e.id) { e.details.links = (e.details.links || []).filter((_, i) => i !== x.index); await commit(); }
          else { x.owner.details = { ...x.owner.details, links: x.owner.details.links.filter((_, i) => i !== x.index) }; await saveOther(x.owner); await commit(); }
          toast('Link removed'); return;
        }
        const off = ev.target.closest('[data-hint-off]'); if (off) {
          const h = +off.dataset.hintOff; read(); const dd = e.details;
          dd.hints_add = (dd.hints_add || []).filter((x) => x !== h);
          if (bible.appearsIn(e, chapters).includes(h)) dd.hints_remove = uniqNums([...(dd.hints_remove || []), h]);
          await commit(); return;
        }
        const on = ev.target.closest('[data-hint-on]'); if (on) { read(); e.details.hints_remove = (e.details.hints_remove || []).filter((x) => x !== +on.dataset.hintOn); await commit(); return; }
        const mv = ev.target.closest('[data-move]'); if (mv) {
          await flush(); const list = bible.timeline(items()); const i = list.findIndex((x) => x.id === e.id); const j = i + +mv.dataset.move;
          if (i < 0 || j < 0 || j >= list.length) return;
          [list[i], list[j]] = [list[j], list[i]];
          const changedOnes = []; list.forEach((x, k) => { if (+x.details.order !== k + 1) { x.details = { ...x.details, order: k + 1 }; changedOnes.push(x); } });
          await Promise.all(changedOnes.map((x) => (x.id === e.id ? bible.save(x) : saveOther(x)))).catch((err) => toast(err.message));
          paintList(); paintEdit();
        }
      };
      const stType = $('#stType');
      stType?.addEventListener('change', () => { $('#stText').placeholder = STATUS_TYPE[stType.value].ph; });
      $('#stAdd')?.addEventListener('click', async () => {
        const text = $('#stText').value.trim(); if (!text) { toast('Write what changes first.'); $('#stText').focus(); return; }
        read();
        e.details.status = [...(e.details.status || []), { id: uid(), from: +$('#stFrom').value || 1, type: stType.value, text }].slice(0, 80);
        openSecs.add('status'); await commit(); $('#stText')?.focus();
      });
      $('#stText')?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); $('#stAdd').click(); } });
      $('#bHintAdd')?.addEventListener('change', async (ev) => {
        const h = +ev.target.value; if (!h) return; read(); const dd = e.details;
        dd.hints_remove = (dd.hints_remove || []).filter((x) => x !== h);
        if (!bible.appearsIn(e, chapters).includes(h)) dd.hints_add = uniqNums([...(dd.hints_add || []), h]);
        await commit();
      });

      // Connections
      const lkType = $('#lkType');
      lkType?.addEventListener('change', () => { $('#lkCustom').hidden = lkType.value !== 'custom'; });
      $('#lkAdd')?.addEventListener('click', async () => {
        const t = LINK_TYPE[lkType.value]; const to = $('#lkTo').value; if (!t || !to) return;
        const label = t.k === 'custom' ? $('#lkLabel').value.trim() : t.label;
        if (!label) { toast('Write how they’re connected first.'); $('#lkLabel').focus(); return; }
        const back = t.k === 'custom' ? ($('#lkBack').value.trim() || label) : t.back;
        if ((e.details.links || []).some((l) => l.to === to && l.label === label)) { toast('That link is already there.'); return; }
        read();
        e.details.links = [...(e.details.links || []), { to, rel: t.k, label, back, hide: $('#lkHide').checked, from: $('#lkFrom').value ? +$('#lkFrom').value : null }].slice(0, 40);
        await commit(); $('#bLinkAdd')?.setAttribute('open', '');
      });

      $('#bDone').addEventListener('click', async () => { await flush(); go(listHash(e.kind).slice(1)); });
      $('#bDel').addEventListener('click', async () => {
        if (!(await askConfirm(`“${e.name}” will be removed from ${GUIDE_NAME}, along with its connections.`, { title: 'Delete this entry?', ok: 'Delete', danger: true }))) return;
        clearTimeout(saveTimer); pending = null;
        const img = e.details.image;
        try { await bible.remove(e); } catch (err) { toast(err.message); return; }
        if (img) api.covers.remove(img);
        all = bible.cache[n.id]; toast('Entry deleted'); location.replace(listHash(e.kind));
      });
    }

    /* ---------------- Ideas drawer: upcoming chapter ideas, cut scenes, lines and "maybe later" ---------------- */
    const ideaSt = { filter: IDEA_TYPE[query.f] || query.f === 'used' ? query.f : 'all', editing: null, type: 'chapter' };
    const chStatus = (num) => { const c = chapters.find((x) => x.chapter_number === +num); return !c ? { k: 'later', label: 'Planned', c } : c.status === 'published' ? { k: 'done', label: 'Published', c } : { k: 'now', label: 'Writing now', c }; };
    function paintIdeas() {
      const box = $('#bIdeas'); if (!box) return;
      const ideas = bible.ideas(all);
      const latest = chapters.reduce((m, c) => Math.max(m, c.chapter_number), 0);
      const editing = ideas.find((x) => x.id === ideaSt.editing) || null;
      const type = editing ? (ideaSt.editType || editing.type) : ideaSt.type;
      const isDone = (x) => x.used || (x.type === 'chapter' && chStatus(x.ch).k === 'done');
      const count = (k) => ideas.filter((x) => (k === 'used' ? isDone(x) : !isDone(x) && (k === 'all' || x.type === k))).length;
      const shown = ideas.filter((x) => (ideaSt.filter === 'used' ? isDone(x) : !isDone(x) && (ideaSt.filter === 'all' || x.type === ideaSt.filter)));
      const chapterIdeas = shown.filter((x) => x.type === 'chapter').sort((a, b) => (+a.ch || 999) - (+b.ch || 999));
      const otherIdeas = shown.filter((x) => x.type !== 'chapter').sort((a, b) => (b.at || 0) - (a.at || 0));
      const about = (x) => { const o = x.about && items().find((y) => y.id === x.about); return o ? `<a class="g-idea-about" href="${guideHome}?e=${o.id}">${bibleAvatar(o, 'xs')}${esc(o.name)}</a>` : ''; };
      const acts = (x) => `<div class="g-idea-acts"><button type="button" class="btn btn-ghost btn-sm" data-idea-edit="${x.id}">Edit</button>${x.type === 'chapter' && chStatus(x.ch).c ? `<a class="btn btn-ghost btn-sm" href="#/studio/novel/${n.id}/ch/${chStatus(x.ch).c.id}">Open chapter</a>` : ''}<button type="button" class="btn btn-ghost btn-sm" data-idea-used="${x.id}">${x.used ? 'Move back' : 'Mark as used'}</button>${x.type === 'chapter' ? '' : `<button type="button" class="btn btn-ghost btn-sm" data-idea-copy="${x.id}">Copy</button>`}<button type="button" class="b-linkbtn g-idea-del" data-idea-del="${x.id}">Delete</button></div>`;
      const aboutOpts = items().slice().sort((a, b) => a.name.localeCompare(b.name)).map((o) => `<option value="${o.id}" ${editing && editing.about === o.id ? 'selected' : ''}>${esc(o.name)} (${esc(BIBLE_KIND[o.kind].one)})</option>`).join('');
      const nextCh = editing && editing.type === 'chapter' ? editing.ch : Math.max(latest + 1, ...ideas.filter((x) => x.type === 'chapter' && !isDone(x)).map((x) => +x.ch + 1 || 0));
      box.innerHTML = `<div class="g-view-head"><h2>Ideas</h2><p>Upcoming chapters, cut scenes, lines you love and “maybe later” plans. Only you see these.</p></div>
        <form class="g-idea-form" id="idForm" autocomplete="off">
          <div class="g-idea-types" role="radiogroup" aria-label="Kind of idea">${IDEA_TYPES.map((t) => `<button type="button" role="radio" data-idea-type="${t.k}" aria-checked="${t.k === type}">${esc(t.label)}</button>`).join('')}</div>
          ${type === 'chapter' ? `<div class="g-two"><div class="field" style="flex:0 1 160px"><label for="idCh">Chapter</label><input class="input" id="idCh" type="number" min="1" max="9999" value="${esc(nextCh)}"></div><div class="field"><label for="idTitle">Title <span class="muted">(optional)</span></label><input class="input" id="idTitle" maxlength="120" value="${esc(editing?.title || '')}" placeholder="The Second Letter"></div></div>` : ''}
          <div class="field"><label for="idText">${type === 'chapter' ? 'What happens' : type === 'line' ? 'The line' : 'Your idea'}</label><textarea class="textarea" id="idText" rows="${type === 'line' ? 2 : 3}" maxlength="2000" placeholder="${esc({ chapter: 'Lisa finds a letter in Mark’s coat from someone she’s never heard of.', scene: 'The scene you cut, so it isn’t lost', line: '“A line you love but haven’t found a place for.”', later: 'A twist, a side story, a second book…' }[type])}">${esc(editing?.text || '')}</textarea></div>
          <div class="g-idea-row">${aboutOpts ? `<div class="field" style="flex:1 1 240px;margin:0"><label for="idAbout">About <span class="muted">(optional)</span></label><select class="select" id="idAbout"><option value="">Nobody in particular</option>${aboutOpts}</select></div>` : ''}
            <div class="g-idea-btns">${editing ? '<button type="button" class="btn btn-ghost" data-idea-cancel>Cancel</button>' : ''}<button type="submit" class="btn btn-primary">${editing ? 'Save changes' : 'Save idea'}</button></div></div>
        </form>
        <div class="g-idea-filters" role="group" aria-label="Show">${[['all', 'All'], ...IDEA_TYPES.map((t) => [t.k, t.many]), ['used', 'Used']].map(([k, label]) => `<button type="button" data-idea-filter="${k}" aria-pressed="${ideaSt.filter === k}">${esc(label)} <span class="c">${count(k)}</span></button>`).join('')}</div>
        ${chapterIdeas.length ? `<section class="g-idea-sec" aria-label="Upcoming chapters">${ideaSt.filter === 'all' ? '<h3>Upcoming chapters</h3>' : ''}<ol class="g-plan">${chapterIdeas.map((x) => { const cs = chStatus(x.ch); return `<li class="g-plan-row is-${cs.k}"><span class="g-plan-ch">Ch. ${esc(x.ch || '?')}</span><div class="g-plan-t">${x.title ? `<b>${esc(x.title)}</b>` : ''}<p>${esc(x.text)}</p>${about(x)}${acts(x)}</div><span class="g-plan-st">${cs.label}</span></li>`; }).join('')}</ol></section>` : ''}
        ${otherIdeas.length ? `<section class="g-idea-sec" aria-label="Other ideas">${ideaSt.filter === 'all' && chapterIdeas.length ? '<h3>Everything else</h3>' : ''}<div class="g-idea-grid">${otherIdeas.map((x) => `<article class="g-idea"><div class="g-idea-top"><span class="g-idea-tag t-${x.type}">${esc(IDEA_TYPE[x.type]?.label || 'Idea')}</span>${about(x)}</div><p class="${x.type === 'line' ? 'g-idea-line' : ''}">${esc(x.text)}</p>${acts(x)}</article>`).join('')}</div></section>` : ''}
        ${!chapterIdeas.length && !otherIdeas.length ? `<div class="b-empty">${ideaSt.filter === 'used' ? 'Nothing used yet. Ideas you mark as used, and chapter ideas once that chapter is published, show up here.' : ideas.length ? 'Nothing here.' : 'No ideas yet. Save your first one above.'}</div>` : ''}`;
    }
    const saveIdeas = async (ideas) => { try { await bible.saveIdeas(n.id, ideas); all = bible.cache[n.id]; } catch (err) { toast(err.message); } paintIdeas(); paintNav(); };
    $('#bIdeas')?.addEventListener('click', async (ev) => {
      const ideas = bible.ideas(all).slice();
      const t = ev.target.closest('[data-idea-type]'); if (t) {
        const keep = { text: $('#idText')?.value || '' };
        if (ideaSt.editing) ideaSt.editType = t.dataset.ideaType; else ideaSt.type = t.dataset.ideaType;
        paintIdeas(); if (keep.text) $('#idText').value = keep.text; $('#idText').focus(); return;
      }
      const fl = ev.target.closest('[data-idea-filter]'); if (fl) { ideaSt.filter = fl.dataset.ideaFilter; history.replaceState(null, '', `${guideHome}?view=ideas${ideaSt.filter === 'all' ? '' : '&f=' + ideaSt.filter}`); paintIdeas(); return; }
      const ed = ev.target.closest('[data-idea-edit]'); if (ed) { ideaSt.editing = ed.dataset.ideaEdit; ideaSt.editType = null; paintIdeas(); $('#idForm').scrollIntoView({ block: 'center', behavior: 'smooth' }); $('#idText').focus(); return; }
      if (ev.target.closest('[data-idea-cancel]')) { ideaSt.editing = null; ideaSt.editType = null; paintIdeas(); return; }
      const us = ev.target.closest('[data-idea-used]'); if (us) { const x = ideas.find((y) => y.id === us.dataset.ideaUsed); if (x) { x.used = !x.used; await saveIdeas(ideas); toast(x.used ? 'Moved to Used' : 'Moved back'); } return; }
      const cp = ev.target.closest('[data-idea-copy]'); if (cp) { const x = ideas.find((y) => y.id === cp.dataset.ideaCopy); try { await navigator.clipboard.writeText(x.text); toast('Copied'); } catch { toast('Couldn’t copy. Select the text and copy it instead.'); } return; }
      const del = ev.target.closest('[data-idea-del]'); if (del) {
        if (!(await askConfirm('This idea will be deleted for good.', { title: 'Delete this idea?', ok: 'Delete', danger: true }))) return;
        if (ideaSt.editing === del.dataset.ideaDel) ideaSt.editing = null;
        await saveIdeas(ideas.filter((y) => y.id !== del.dataset.ideaDel)); return;
      }
    });
    $('#bIdeas')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const text = $('#idText').value.trim(); if (!text) { toast('Write your idea first.'); $('#idText').focus(); return; }
      const ideas = bible.ideas(all).slice();
      const type = ideaSt.editing ? (ideaSt.editType || ideas.find((y) => y.id === ideaSt.editing)?.type || 'scene') : ideaSt.type;
      const fields = { type, text, about: $('#idAbout')?.value || null };
      if (type === 'chapter') { fields.ch = Math.max(1, Math.round(+$('#idCh').value || 1)); fields.title = $('#idTitle').value.trim(); }
      if (ideaSt.editing) { const i = ideas.findIndex((y) => y.id === ideaSt.editing); if (i >= 0) ideas[i] = { ...ideas[i], ...fields }; ideaSt.editing = null; ideaSt.editType = null; }
      else ideas.push({ id: uid(), at: now(), used: false, ...fields });
      if (ideas.length > 300) { toast('That’s 300 ideas, the most one story can hold. Delete a few first.'); return; }
      await saveIdeas(ideas); toast('Idea saved');
    });

    /* ---------------- Connection map: every link between entries, drawn as a web ---------------- */
    const mapSt = { privateOn: true };
    function paintMap() {
      const box = $('#bMap'); if (!box) return;
      const edges = [];
      for (const o of items()) (o.details?.links || []).forEach((l) => { const other = bible.byId(all, l.to); if (other && other.kind !== 'style' && (mapSt.privateOn || !l.hide)) edges.push({ a: o, b: other, label: l.label, hide: !!l.hide }); });
      const ids = [...new Set(edges.flatMap((x) => [x.a.id, x.b.id]))];
      const nodes = ids.map((id) => ({ e: bible.byId(all, id) }));
      const W = 1000; const H = Math.max(520, Math.min(900, 300 + nodes.length * 22));
      // Small force layout: nodes push apart, links pull together. Same input always gives the same picture.
      nodes.forEach((p, i) => { const a = (i / Math.max(1, nodes.length)) * Math.PI * 2; p.x = W / 2 + Math.cos(a) * W * 0.3; p.y = H / 2 + Math.sin(a) * H * 0.3; });
      const idx = new Map(nodes.map((p, i) => [p.e.id, i]));
      for (let it = 0; it < 300; it++) {
        nodes.forEach((p) => { p.fx = (W / 2 - p.x) * 0.01; p.fy = (H / 2 - p.y) * 0.01; });
        for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
          const p = nodes[i]; const q = nodes[j]; let dx = p.x - q.x; let dy = p.y - q.y; const d2 = Math.max(dx * dx + dy * dy, 100); const f = 60000 / d2; const d = Math.sqrt(d2); dx /= d; dy /= d;
          p.fx += dx * f; p.fy += dy * f; q.fx -= dx * f; q.fy -= dy * f;
        }
        for (const x of edges) { const p = nodes[idx.get(x.a.id)]; const q = nodes[idx.get(x.b.id)]; const dx = q.x - p.x; const dy = q.y - p.y; const d = Math.max(1, Math.hypot(dx, dy)); const f = (d - 180) * 0.05; p.fx += (dx / d) * f; p.fy += (dy / d) * f; q.fx -= (dx / d) * f; q.fy -= (dy / d) * f; }
        const step = 1 - it / 300;
        nodes.forEach((p) => { p.x = Math.min(W - 70, Math.max(70, p.x + Math.max(-30, Math.min(30, p.fx)) * step)); p.y = Math.min(H - 60, Math.max(50, p.y + Math.max(-30, Math.min(30, p.fy)) * step)); });
      }
      const shape = (p) => { const e = p.e; const c = esc(e.color || '#17181c'); const tag = esc(e.kind === 'character' ? initials(e.name) : (BIBLE_KIND[e.kind]?.one || '').slice(0, 2).toUpperCase());
        const body = e.kind === 'thread' ? `<circle r="24" class="gm-q"/><text class="gm-qt" dy="6">?</text>` : ['place', 'group', 'item', 'rule', 'term'].includes(e.kind) ? `<rect x="-24" y="-24" width="48" height="48" rx="12" fill="${c}"/><text class="gm-in" dy="4">${tag}</text>` : `<circle r="26" fill="${c}"/><text class="gm-in" dy="5">${tag}</text>`;
        return `<a href="${guideHome}?e=${e.id}" class="gm-node" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})" aria-label="${esc(e.name)}, ${esc(BIBLE_KIND[e.kind].one)}">${body}<text class="gm-name" y="44">${esc(e.name.length > 22 ? e.name.slice(0, 21) + '…' : e.name)}</text></a>`; };
      const privCount = items().reduce((m, o) => m + (o.details?.links || []).filter((l) => l.hide).length, 0);
      box.innerHTML = `<div class="g-view-head"><h2>Connection map</h2><p>Drawn from the connections on your entries. Click a name to open it.</p></div>
        ${privCount ? `<label class="b-check g-map-opt"><input type="checkbox" id="gmPriv" ${mapSt.privateOn ? 'checked' : ''}> Show private links (${privCount})</label>` : ''}
        ${edges.length ? `<div class="g-map-wrap"><svg class="g-map" viewBox="0 0 ${W} ${H}" role="img" aria-label="Map of ${nodes.length} entries and ${edges.length} connections. The same connections are listed below.">
            <g>${edges.map((x) => { const p = nodes[idx.get(x.a.id)]; const q = nodes[idx.get(x.b.id)]; return `<line x1="${p.x.toFixed(1)}" y1="${p.y.toFixed(1)}" x2="${q.x.toFixed(1)}" y2="${q.y.toFixed(1)}" class="gm-edge ${x.hide ? 'is-private' : ''}"/>`; }).join('')}</g>
            <g>${edges.map((x) => { const p = nodes[idx.get(x.a.id)]; const q = nodes[idx.get(x.b.id)]; return `<text x="${((p.x + q.x) / 2).toFixed(1)}" y="${((p.y + q.y) / 2 - 6).toFixed(1)}" class="gm-label ${x.hide ? 'is-private' : ''}">${esc(x.label.toLowerCase())}</text>`; }).join('')}</g>
            <g>${nodes.map(shape).join('')}</g></svg>
            <div class="g-map-key"><span><i class="k-dot"></i>People</span><span><i class="k-sq"></i>Places, groups, things</span><span><i class="k-q"></i>Open questions</span>${privCount ? '<span><i class="k-priv"></i>Private link</span>' : ''}</div></div>
          <details class="g-map-list"><summary>Every connection as a list (${edges.length})</summary><ul>${edges.map((x) => `<li><a href="${guideHome}?e=${x.a.id}">${esc(x.a.name)}</a> <span>${esc(x.label.toLowerCase())}</span> <a href="${guideHome}?e=${x.b.id}">${esc(x.b.name)}</a>${x.hide ? ' <span class="b-priv">Private</span>' : ''}</li>`).join('')}</ul></details>`
        : `<div class="b-empty">${ICON_PEOPLE}<p>No connections yet. Open an entry and add one under Connections, like “Lisa is partner of Mark”, and it shows up here.</p></div>`}`;
      $('#gmPriv')?.addEventListener('change', (ev) => { mapSt.privateOn = ev.target.checked; paintMap(); });
    }

    /* Preview as a reader: pick how far a reader has got and see exactly what they get, plus what's hidden and why. */
    async function openPreview() {
      await flush();
      const pubs = api.novels.published(n.id);
      const pos = (num) => { const i = pubs.findIndex((c) => c.chapter_number === +num); return i >= 0 ? i + 1 : null; };
      const fromLabel = (num) => { const p = pos(num); return p ? `Ch. ${p}` : `Ch. ${num} (not published yet)`; };
      const dlg = document.createElement('dialog'); dlg.className = 'whos-sheet rp-sheet'; dlg.setAttribute('aria-labelledby', 'rpTitle');
      let upto = pubs.length;
      const head = () => `<div class="ww-head"><div><h2 id="rpTitle">Preview as a reader</h2><p>Exactly what a reader sees. Only you can open this.</p></div><button type="button" class="ww-x" data-close aria-label="Close">×</button></div>`;
      const paint = async () => {
        if (!pubs.length) { dlg.innerHTML = `<div class="ww-in">${head()}<p class="rp-empty">Readers can’t see anything yet, because nothing is published. Publish a chapter, then come back here.</p></div>`; return; }
        dlg.innerHTML = `<div class="ww-in">${head()}<p class="rp-empty">Loading…</p></div>`;
        const data = await bible.forReader(n.id, upto);
        if (!data) { dlg.innerHTML = `<div class="ww-in">${head()}<p class="rp-empty">Couldn’t load the preview. Try again in a moment.</p></div>`; return; }
        const ch = pubs[upto - 1]; const prev = pubs[upto - 2];
        const text = plainText(ch.title + '\n' + ch.content);
        const shown = data.entries || []; const shownIds = new Set(shown.map((e) => e.id));
        const strip = shown.filter((e) => { const full = items().find((x) => x.id === e.id); return full && bible.mentioned(full, text); });
        const hidden = items().filter((e) => !shownIds.has(e.id)).map((e) => ({ e, why: !e.reader_visible ? 'Only you can see it' : `Readers see it from ${fromLabel(e.visible_from)}` }));
        const upd = (e) => (e.updated_in === 'end' ? 'After the ending' : e.updated_in ? `Changed in Ch. ${pos(e.updated_in) || e.updated_in}` : '');
        dlg.innerHTML = `<div class="ww-in">${head()}
          <div class="field rp-pick"><label for="rpUpto">The reader has reached</label><select class="select" id="rpUpto">${pubs.map((c, i) => `<option value="${i + 1}" ${i + 1 === upto ? 'selected' : ''}>Ch. ${i + 1} · ${esc((c.title || '').slice(0, 50))}</option>`).join('')}</select></div>

          <section class="rp-sec"><h3>Top of the chapter: “Previously”</h3>
            ${!features.v3 ? '<p class="rp-why">Needs story-bible-v3.sql.</p>' : upto === 1 ? '<p class="rp-why">Not on the first chapter.</p>' : prev.recap ? `<div class="ep-prev rp-prev"><b>Previously</b><p>${esc(prev.recap)}</p></div>` : `<p class="rp-why">None, because Ch. ${upto - 1} has no recap. Add one in that chapter’s editor.</p>`}</section>

          <section class="rp-sec"><h3>End of the chapter: “In this chapter”</h3>
            ${!features.v3 ? '<p class="rp-why">Needs story-bible-v3.sql.</p>' : strip.length ? `<ul class="rp-strip">${strip.map((e) => `<li>${bibleAvatar(e)}<span>${esc(e.name)}</span></li>`).join('')}</ul>` : `<p class="rp-why">None, because this chapter doesn’t name anyone in “Who’s who”${shown.length ? '' : ' (it’s empty at this chapter)'}. It shows up once a chapter uses the name, or another name, of an entry readers can see.</p>`}</section>

          <section class="rp-sec"><h3>The “Who’s who” guide <span class="muted">${shown.length} shown${data.locked ? ` · ${data.locked} still locked` : ''}</span></h3>
            ${shown.length ? `<ul class="ww-list">${shown.map((e) => `<li>${bibleAvatar(e)}<div><b>${esc(e.name)}</b>${e.role ? `<span class="ww-role">${esc(e.role)}</span>` : ''}${e.summary ? `<p>${esc(e.summary)}</p>` : '<p class="rp-why">No line for readers yet.</p>'}${upd(e) ? `<span class="ww-upd">${upd(e)}</span>` : ''}${(e.links || []).length ? `<div class="ww-links"><span>Linked</span>${e.links.map((l) => `<span class="ww-link">${esc(l.label)} · ${esc(l.name)}</span>`).join('')}</div>` : ''}
              <button type="button" class="b-linkbtn rp-edit" data-rp-sel="${esc(e.id)}">Edit</button></div></li>`).join('')}</ul>` : '<p class="rp-why">Empty. Open an entry and switch “Hidden from readers” to “Shown in Who’s who” to show it here.</p>'}</section>

          ${hidden.length ? `<section class="rp-sec"><h3>Hidden from this reader <span class="muted">${hidden.length}</span></h3><ul class="rp-hidden">${hidden.map(({ e, why }) => `<li>${bibleAvatar(e, 'sm')}<b>${esc(e.name)}</b><span>${esc(why)}</span><button type="button" class="b-linkbtn" data-rp-sel="${e.id}">Edit</button></li>`).join('')}</ul></section>` : ''}

          ${features.v3 ? `<section class="rp-sec"><h3>After the last chapter: “About this story”</h3><p class="rp-why">${n.status === 'completed' ? `On. <a href="#/novel/${esc(n.slug)}/about">Open the About page</a>` : 'Off until you mark the series complete in Studio.'}</p></section>` : ''}
        </div>`;
      };
      dlg.addEventListener('change', (ev) => { if (ev.target.id === 'rpUpto') { upto = +ev.target.value; paint(); } });
      dlg.addEventListener('click', (ev) => {
        if (ev.target === dlg || ev.target.closest('[data-close]')) { dlg.close(); return; }
        const sel = ev.target.closest('[data-rp-sel]'); if (sel) { const o = items().find((x) => x.id === sel.dataset.rpSel); dlg.close(); if (o) select(o.id); }
      });
      dlg.addEventListener('close', () => dlg.remove());
      document.body.appendChild(dlg); dlg.showModal(); paint();
    }
    $('#bPreview').addEventListener('click', openPreview);
    /** Opens an entry on its own page. It's a real page in the browser's history, so Back returns to the list. */
    const select = async (id) => { await flush(); go(`${guideHome}?e=${id}`.slice(1)); };
    $('#bNav').addEventListener('click', async (ev) => {
      const mk = ev.target.closest('[data-allkinds]'); if (mk) { st.allKinds = mk.dataset.allkinds === '1'; try { localStorage.setItem('sfb.bibleKinds', st.allKinds ? 'all' : ''); } catch {} paintNav(); return; }
      const v = ev.target.closest('[data-view]'); if (v) { await flush(); if (v.dataset.view !== view) go(`${guideHome}?view=${v.dataset.view}`.slice(1)); return; }
      const b = ev.target.closest('[data-kind]'); if (!b) return;
      await flush();
      if (entryOpen || view) { go(listHash(b.dataset.kind).slice(1)); return; }
      st.kind = b.dataset.kind; setSearch('');
      history.replaceState(null, '', listHash());
      paintNav(); paintList();
    });
    $('#bGrid')?.addEventListener('click', (ev) => { const b = ev.target.closest('[data-sel]'); if (b) select(b.dataset.sel); });
    $('#bTools')?.addEventListener('click', (ev) => { const b = ev.target.closest('[data-tl]'); if (b) { st.tlMode = b.dataset.tl; paintList(); } });
    $('#bSearch')?.addEventListener('input', (ev) => { st.q = ev.target.value; paintNav(); paintList(); });
    $('#bNew').addEventListener('click', async () => {
      await flush();
      const cur = entryOpen ? items().find((x) => x.id === st.sel) : null;
      const e = bible.blank(n.id, cur ? cur.kind : st.kind);
      try { await bible.save(e); } catch (err) { toast(err.message); return; }
      go(`${guideHome}?e=${e.id}&fresh=1`.slice(1));
    });
    if (query.new && BIBLE_KIND[query.new]) { st.kind = query.new; history.replaceState(null, '', listHash()); paintNav(); $('#bNew').click(); return; }

    paintNav(); paintList(); paintEdit(); paintIdeas(); paintMap();
    if (entryOpen && query.fresh) { history.replaceState(null, '', `${guideHome}?e=${st.sel}`); const nm = $('#bName'); nm?.focus(); nm?.select(); }
    const onKey = (ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') { ev.preventDefault(); flush().then(() => toast('Saved')); } };
    document.addEventListener('keydown', onKey);
    window.onbeforeunload = () => (pending ? 'Unsaved changes.' : undefined);
    cleanup = () => { document.removeEventListener('keydown', onKey); window.onbeforeunload = null; flush(); };

  });

  /* Style sheet: one page of decisions for the whole series (POV, tense, tone, hard rules, spellings). Private. */
  route('/studio/novel/:id/style', async ({ app, params }) => {
    if (!requireAuth()) return;
    const me = auth.current(); const n = api.novels.byId(params.id);
    if (!n || n.author_id !== me.id) return notFound(app, 'That series is not in your Studio.');
    setTitle(`Writing rules · ${n.title || 'Untitled series'}`);
    const crumbs = `<div class="crumbs"><a href="#/studio">Studio</a> / <a href="#/studio/novel/${n.id}">${esc(n.title || 'Untitled series')}</a> / <a href="#/studio/novel/${n.id}/bible">${GUIDE_NAME}</a> / Writing rules</div>`;
    app.innerHTML = `<div class="bible">${crumbs}<p class="muted" style="padding:40px 0">Opening your writing rules…</p></div>`;
    let all;
    try { all = await bible.load(n.id, true); } catch (err) { app.innerHTML = `<div class="bible">${crumbs}<div class="card"><h2>Writing rules</h2><p>${esc(err.message)}</p></div></div>`; return; }
    const s = bible.style(all) || bible.blank(n.id, 'style'); let exists = !!bible.style(all);
    const d = () => s.details;
    if (!Array.isArray(d().rules) || !d().rules.length) s.details = { ...d(), rules: [''] };
    if (!Array.isArray(d().spell) || !d().spell.length) s.details = { ...d(), spell: [{ right: '', wrong: [] }] };

    const root = document.createElement('div'); app.replaceChildren(root);
    const paint = () => {
      root.innerHTML = `<div class="bible style-page">${crumbs}
        <header class="bible-head"><div><h1>Writing rules</h1><p class="lead">Choices you’ve made for the whole series, so every chapter stays consistent. All optional, and private to you. A summary is pinned in the chapter editor’s ${GUIDE_NAME} panel, and it flags words you’ve said not to use.</p></div><span class="b-state" id="sState" aria-live="polite"></span></header>
        <form class="card style-card" id="sForm" autocomplete="off">
          <div class="style-grid">
            <div class="field"><label for="sPov">Point of view</label><select class="select" id="sPov"><option value="">Not set</option>${POV_OPTIONS.map((o) => `<option ${d().pov === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>
            <div class="field"><label for="sTense">Tense</label><select class="select" id="sTense"><option value="">Not set</option>${TENSE_OPTIONS.map((o) => `<option ${d().tense === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>
            <div class="field"><label for="sTone">Tone in a few words</label><input class="input" id="sTone" maxlength="80" value="${esc(d().tone || '')}" placeholder="Slow dread, quiet, lonely"></div>
          </div>
          <div class="field"><label for="sPovNote">Whose eyes, and any exceptions</label><input class="input" id="sPovNote" maxlength="160" value="${esc(d().pov_note || '')}" placeholder="Only the lead. Interludes are the radio logs."></div>

          <section class="style-sec" aria-labelledby="sRulesH"><h2 id="sRulesH">Rules you never break</h2><p class="hint">Optional. Things that must stay true in every chapter, like “the monster is never described directly”.</p>
            <ol class="style-rules">${d().rules.map((r, i) => `<li><span class="style-n" aria-hidden="true">${i + 1}</span><label class="sr-only" for="sR${i}">Rule ${i + 1}</label><textarea class="textarea" id="sR${i}" data-rule="${i}" rows="1" maxlength="240">${esc(r)}</textarea><button type="button" class="b-link-x" data-unrule="${i}" aria-label="Remove rule ${i + 1}">×</button></li>`).join('') || '<li class="b-link-none">No rules yet.</li>'}</ol>
            <button type="button" class="btn btn-ghost btn-sm" id="sAddRule" ${d().rules.length >= 30 ? 'disabled' : ''}>+ Add a rule</button></section>

          <section class="style-sec" aria-labelledby="sSpellH"><h2 id="sSpellH">Spelling &amp; capitals</h2><p class="hint">The chapter editor’s ${GUIDE_NAME} panel warns you when a chapter uses a version from the “Not” column.</p>
            <div class="style-spell">${d().spell.length ? `<div class="style-spell-h" aria-hidden="true"><span>Write it</span><span>Not <span class="muted">(comma separated)</span></span></div>` : ''}
              ${d().spell.map((r, i) => `<div class="style-spell-r"><label class="sr-only" for="sW${i}">Correct form ${i + 1}</label><input class="input" id="sW${i}" data-right="${i}" maxlength="60" value="${esc(r.right || '')}" placeholder="Lookout Tower 4"><label class="sr-only" for="sX${i}">Wrong forms ${i + 1}</label><input class="input" id="sX${i}" data-wrong="${i}" maxlength="200" value="${esc((r.wrong || []).join(', '))}" placeholder="Tower Four, lookout tower 4"><button type="button" class="b-link-x" data-unspell="${i}" aria-label="Remove this word">×</button></div>`).join('') || '<p class="b-link-none">No words yet.</p>'}</div>
            <button type="button" class="btn btn-ghost btn-sm" id="sAddSpell" ${d().spell.length >= 60 ? 'disabled' : ''}>+ Add a word</button></section>
        </form></div>`;
    };

    let timer = null; let dirty = false;
    const read = () => {
      const f = $('#sForm'); if (!f) return;
      s.details = {
        ...d(), pov: $('#sPov').value, tense: $('#sTense').value, tone: $('#sTone').value.trim(), pov_note: $('#sPovNote').value.trim(),
        rules: $$('[data-rule]', f).map((x) => x.value.trim()),
        spell: $$('[data-right]', f).map((x) => ({ right: x.value.trim(), wrong: $(`[data-wrong="${x.dataset.right}"]`, f).value.split(',').map((w) => w.trim()).filter(Boolean).slice(0, 12) })),
      };
    };
    const flush = async () => {
      clearTimeout(timer); if (!dirty) return; dirty = false; const st = $('#sState'); if (st) st.textContent = 'Saving…';
      const out = { ...s, details: { ...d(), rules: d().rules.filter(Boolean), spell: d().spell.filter((r) => r.right) } };
      try { await bible.save(out); exists = true; Object.assign(s, { updated_at: out.updated_at }); if (st && !dirty) st.textContent = '✓ Saved'; }
      catch (err) { dirty = true; if (st) st.textContent = err.message; }
    };
    const queue = () => { dirty = true; const st = $('#sState'); if (st) st.textContent = 'Editing…'; clearTimeout(timer); timer = setTimeout(flush, 900); };
    const restructure = (fn, focusSel) => { read(); fn(); queue(); paint(); if (focusSel) $$(focusSel).pop()?.focus(); };
    root.addEventListener('input', (ev) => { if (ev.target.closest('#sForm')) { read(); queue(); } });
    root.addEventListener('change', (ev) => { if (ev.target.closest('#sForm')) { read(); queue(); } });
    root.addEventListener('click', (ev) => {
      if (ev.target.closest('#sAddRule')) restructure(() => { s.details.rules = [...d().rules, '']; }, '[data-rule]');
      else if (ev.target.closest('#sAddSpell')) restructure(() => { s.details.spell = [...d().spell, { right: '', wrong: [] }]; }, '[data-right]');
      else if (ev.target.closest('[data-unrule]')) { const i = +ev.target.closest('[data-unrule]').dataset.unrule; restructure(() => { s.details.rules = d().rules.filter((_, k) => k !== i); }); }
      else if (ev.target.closest('[data-unspell]')) { const i = +ev.target.closest('[data-unspell]').dataset.unspell; restructure(() => { s.details.spell = d().spell.filter((_, k) => k !== i); }); }
    });
    paint();
    if (!exists) { const st = $('#sState'); if (st) st.textContent = 'New. Saves as you type.'; }
    window.onbeforeunload = () => (dirty ? 'Unsaved changes.' : undefined);
    cleanup = () => { window.onbeforeunload = null; flush(); };
  });

  /* Bible drawer for the chapter editor: style sheet, spelling slips, and who and what this chapter mentions. */
  function mountBibleDrawer({ n, c, body, titleEl, btn }) {
    const host = document.createElement('aside');
    host.className = 'bible-drawer'; host.id = 'bibleDrawer'; host.setAttribute('aria-label', GUIDE_NAME); host.hidden = true;
    document.body.appendChild(host);
    let all = null; let error = null; let open = false; let q = ''; const expanded = new Set();
    const chapters = () => api.novels.all(n.id).map((x) => (x.id === c.id ? { ...x, title: titleEl.value, content: body.innerHTML } : x));

    const item = (e) => {
      const d = e.details || {}; const more = expanded.has(e.id);
      const facts = bible.facts(e);
      const links = bible.linksOf(e, all);
      const now = e.kind === 'character' ? bible.statusAt(e, c.chapter_number).map((r) => r.text).join(' · ') : '';
      const rows = e.kind === 'character' ? [['Right now', now], ['Appearance', d.appearance], ['Wants', d.wants], ['Voice', d.voice], ['Knows', d.knows], ['Arc', d.arc]] : e.kind === 'term' ? [['Say it', d.say], ['Meaning', d.facts]] : [['Key facts', d.facts]];
      return `<li class="bd-item ${more ? 'open' : ''}"><button type="button" data-x="${e.id}" aria-expanded="${more}">${bibleAvatar(e, 'sm')}<span class="bd-t"><b>${esc(e.name)}</b><span>${esc(e.role || BIBLE_KIND[e.kind].label)}</span>${now && !more ? `<span class="bd-now">${esc(now)}</span>` : ''}</span></button>
        ${facts && !more ? `<p class="bd-facts">${esc(facts)}</p>` : ''}
        ${more ? `<dl class="bd-more">${rows.filter((r) => r[1]).map((r) => `<dt>${r[0]}</dt><dd>${esc(r[1])}</dd>`).join('')}${links.length ? `<dt>Linked</dt><dd>${links.map((x) => `${esc(x.label)} ${esc(x.other.name)}`).join('<br>')}</dd>` : ''}${e.notes ? `<dt>Private notes</dt><dd>${esc(e.notes)}</dd>` : ''}${e.aliases?.length ? `<dt>Also called</dt><dd>${esc(e.aliases.join(', '))}</dd>` : ''}</dl><a class="bd-link" href="#/studio/novel/${n.id}/bible?e=${e.id}">Open in ${GUIDE_NAME}</a>` : ''}</li>`;
    };
    const styleBox = (text) => {
      const s = bible.style(all); const d = s?.details || {};
      const slips = s ? bible.spelling(s, text) : [];
      const head = [d.pov, d.tense, d.tone].filter(Boolean).map(esc).join(' · ');
      const rules = (d.rules || []).filter(Boolean);
      return `${slips.length ? `<div class="bd-spell" role="status"><b>Spelling</b><ul>${slips.map((x) => `<li>“${esc(x.wrong)}” ${x.count > 1 ? `×${x.count} ` : ''}→ ${esc(x.right)}</li>`).join('')}</ul></div>` : ''}
        ${head || rules.length ? `<details class="bd-style"><summary><b>Writing rules</b> <span>${head || `${rules.length} ${pl(rules.length, 'rule')}`}</span></summary>${d.pov_note ? `<p>${esc(d.pov_note)}</p>` : ''}${rules.length ? `<ol>${rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ol>` : ''}<a class="bd-link" href="#/studio/novel/${n.id}/style">Edit writing rules</a></details>`
          : `<a class="bd-link bd-style-empty" href="#/studio/novel/${n.id}/style">+ Set up writing rules</a>`}`;
    };
    function paint() {
      if (!all) { host.innerHTML = `<div class="bd-head"><h2>${GUIDE_NAME}</h2><button type="button" class="bd-x" data-close aria-label="Close ${GUIDE_NAME}">×</button></div><p class="bd-hint">${error ? esc(error) : 'Loading…'}</p>`; return; }
      const entries = bible.list(all);
      const text = plainText(titleEl.value + '\n' + body.innerHTML);
      const inCh = entries.filter((e) => bible.mentioned(e, text));
      const ql = q.trim().toLowerCase();
      const found = ql ? entries.filter((e) => [e.name, ...(e.aliases || [])].join(' ').toLowerCase().includes(ql)) : [];
      const quiet = bible.quiet(entries, chapters());
      const slips = bible.style(all) ? bible.spelling(bible.style(all), text).length : 0;
      btn.innerHTML = `${ICON_BOOK}${GUIDE_NAME}${inCh.length ? ` · ${inCh.length}` : ''}${slips ? ' <span class="b-dot" aria-label="spelling slips"></span>' : ''}`;
      const plans = bible.ideas(all).filter((x) => x.type === 'chapter' && !x.used && +x.ch === c.chapter_number);
      host.innerHTML = `<div class="bd-head"><h2>In this chapter</h2><button type="button" class="bd-x" data-close aria-label="Close ${GUIDE_NAME}">×</button></div>
        ${plans.map((x) => `<div class="bd-plan"><b>Your plan for this chapter${x.title ? `: ${esc(x.title)}` : ''}</b><p>${esc(x.text)}</p><a class="bd-link" href="#/studio/novel/${n.id}/bible?view=ideas&f=chapter">Edit in Ideas</a></div>`).join('')}
        ${styleBox(text)}
        <p class="bd-hint">Found by name and alias as you type.</p>
        <ul class="bd-list">${inCh.map(item).join('') || `<li class="bd-none">${entries.length ? `Nobody from ${GUIDE_NAME} is mentioned yet.` : `${GUIDE_NAME} is empty.`}</li>`}</ul>
        <label class="sr-only" for="bdSearch">Look up an entry</label><input class="input bd-search" id="bdSearch" type="search" placeholder="Look up anyone or anything" value="${esc(q)}">
        ${ql ? `<ul class="bd-list">${found.map(item).join('') || '<li class="bd-none">No match.</li>'}</ul>` : ''}
        ${quiet.length ? `<h2 class="bd-sub">Questions readers may have forgotten</h2><ul class="bd-list">${quiet.map(({ e, last }) => `<li class="bd-quiet"><b>${esc(e.role || e.name)}</b><span>Last mentioned in Ch. ${last}</span></li>`).join('')}</ul>` : ''}
        <div class="bd-actions"><a class="btn btn-ghost btn-sm" href="#/studio/novel/${n.id}/bible?new=character">+ New entry</a><a class="btn btn-ghost btn-sm" href="#/studio/novel/${n.id}/bible">Open ${GUIDE_NAME}</a></div>`;
      if (ql) { const s = $('#bdSearch'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
    }
    const setOpen = (v) => { open = v; host.hidden = !v; btn.setAttribute('aria-expanded', String(v)); document.body.classList.toggle('bible-open', v); try { localStorage.setItem('sfb.bibleDrawer', v ? '1' : '0'); } catch {} if (v) paint(); };
    btn.addEventListener('click', () => setOpen(!open));
    host.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-close]')) { setOpen(false); btn.focus(); return; }
      const x = ev.target.closest('[data-x]'); if (x) { expanded.has(x.dataset.x) ? expanded.delete(x.dataset.x) : expanded.add(x.dataset.x); paint(); }
    });
    host.addEventListener('input', (ev) => { if (ev.target.id === 'bdSearch') { q = ev.target.value; paint(); } });
    let t = null; const refresh = () => { clearTimeout(t); t = setTimeout(() => { if (all) paint(); }, 600); };
    body.addEventListener('input', refresh); titleEl.addEventListener('input', refresh);
    bible.load(n.id).then((list) => { all = list; paint(); }, (err) => { error = err.message; paint(); });
    try { if (localStorage.getItem('sfb.bibleDrawer') === '1') setOpen(true); } catch {}
    return () => { clearTimeout(t); host.remove(); document.body.classList.remove('bible-open'); };
  }

  /* Readers' spoiler-safe "Who's who" sheet. Entries, stages and links come pre-filtered from reader_bible(). */
  function openWhosWho({ n, upto, data, mount }) {
    const d = document.createElement('dialog'); d.className = 'whos-sheet'; d.setAttribute('aria-labelledby', 'wwTitle');
    const entries = data.entries || [];
    const pubs = api.novels.published(n.id);
    const pos = (num) => { const i = pubs.findIndex((c) => c.chapter_number === +num); return i >= 0 ? i + 1 : num; };
    const groupOf = (kind) => (['character', 'place', 'term'].includes(kind) ? kind : 'other');
    const groups = [['character', 'People'], ['place', 'Places'], ['term', 'Terms'], ['other', 'More']].map(([k, label]) => ({ k, label, list: entries.filter((e) => groupOf(e.kind) === k) })).filter((g) => g.list.length);
    let tab = groups[0]?.k; let flash = null;
    const updated = (e) => (e.updated_in === 'end' ? '<span class="ww-upd">After the ending</span>' : e.updated_in ? `<span class="ww-upd">Updated in Ch. ${esc(pos(e.updated_in))}</span>` : '');
    const paint = () => {
      const g = groups.find((x) => x.k === tab);
      d.innerHTML = `<div class="ww-in"><div class="ww-head"><div><h2 id="wwTitle">Who’s who</h2><p>${data.ended ? 'You finished the series. Endings unlocked.' : 'Only what you’ve read so far. No spoilers.'}</p></div><span class="ww-upto">Up to Ch. ${upto}</span><button type="button" class="ww-x" data-close aria-label="Close">×</button></div>
        ${groups.length > 1 ? `<div class="ww-tabs" role="group" aria-label="Sections">${groups.map((x) => `<button type="button" data-tab="${x.k}" aria-pressed="${x.k === tab}">${x.label}</button>`).join('')}</div>` : ''}
        <ul class="ww-list">${g ? g.list.map((e) => `<li id="ww-${esc(e.id)}" class="${flash === e.id ? 'flash' : ''}">${bibleAvatar(e)}<div><b>${esc(e.name)}</b>${e.say ? ` <span class="ww-say">say “${esc(e.say)}”</span>` : ''}${e.role ? `<span class="ww-role">${esc(e.role)}</span>` : ''}${e.summary ? `<p>${esc(e.summary)}</p>` : ''}${updated(e)}
            ${(e.links || []).length ? `<div class="ww-links"><span>Linked</span>${e.links.map((l) => `<button type="button" class="ww-link" data-go="${esc(l.id)}">${bibleAvatar(l, 'xs')}${esc(l.label)} · ${esc(l.name)}</button>`).join('')}</div>` : ''}</div></li>`).join('') : '<li class="ww-none">Nothing here yet.</li>'}
          ${data.locked ? `<li class="ww-locked"><span class="b-av" aria-hidden="true">?</span><div><b>${data.locked} more ${data.locked === 1 ? 'entry' : 'entries'}</b><p>Keep reading to unlock.</p></div></li>` : ''}</ul>
        <p class="ww-fine">Written by ${esc(api.users.byId(n.author_id)?.name || 'the author')}.</p></div>`;
    };
    d.addEventListener('click', (ev) => {
      if (ev.target === d || ev.target.closest('[data-close]')) { d.close(); return; }
      const b = ev.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; flash = null; paint(); return; }
      const go = ev.target.closest('[data-go]'); if (go) {
        const t = entries.find((e) => e.id === go.dataset.go); if (!t) return;
        tab = groupOf(t.kind); flash = t.id; paint();
        const li = d.querySelector(`#ww-${CSS.escape(t.id)}`); li?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    });
    d.addEventListener('close', () => d.remove());
    paint(); (mount || document.body).appendChild(d); d.showModal();
  }

  /* "About this story": for readers who finished a completed series (data from about_story()). */
  route('/novel/:slug/about', async ({ app, params }) => {
    const n = api.novels.bySlug(params.slug);
    if (!n || (!api.novels.isPublic(n) && auth.current()?.id !== n.author_id)) return notFound(app, 'That series isn’t available.');
    const a = api.users.byId(n.author_id); const me = auth.current(); const mine = me?.id === n.author_id;
    const chs = api.novels.published(n.id);
    setTitle(`About this story · ${n.title}`);
    const crumbs = `<div class="crumbs"><a href="#/novel/${esc(n.slug)}">${esc(n.title)}</a> / About this story</div>`;
    if (!features.v3) return notFound(app, 'This page isn’t set up yet.');
    if (n.status !== 'completed' && !mine) { app.innerHTML = `<div class="page about-page">${crumbs}<h1>About this story</h1><p class="muted">This page opens when ${esc(n.title)} is complete.</p></div>`; return; }
    app.innerHTML = `<div class="page about-page">${crumbs}<p class="muted" style="padding:40px 0">Opening…</p></div>`;
    const { data, error } = await sb.rpc('about_story', { p_novel: n.id });
    if (error || !data) { app.innerHTML = `<div class="page about-page">${crumbs}<h1>About this story</h1><p class="muted">${error ? 'Couldn’t load this page. Try again in a moment.' : 'This page opens when the series is complete.'}</p></div>`; return; }
    const pos = (num) => { const i = chs.findIndex((c) => c.chapter_number === +num); return i >= 0 ? i + 1 : num; };
    const lastId = chs[chs.length - 1]?.id;
    const finished = mine || (me && db.reading_progress[me.id]?.[n.id] === lastId);
    const cast = data.cast || []; const threads = data.threads || []; const tl = data.timeline || [];
    const groupOf = (kind) => (['character', 'place', 'term'].includes(kind) ? kind : 'other');
    const groups = [['character', 'People'], ['place', 'Places'], ['term', 'Terms'], ['other', 'More']].map(([k, label]) => ({ k, label, list: cast.filter((e) => groupOf(e.kind) === k) })).filter((g) => g.list.length);
    let tab = groups[0]?.k; let reveal = finished;
    const after = String(n.about?.afterword || '').trim();
    const paras = (t) => t.split(/\n\s*\n/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
    const stageLabel = (s) => (s.end ? 'End' : `Ch. ${pos(s.from)}`);
    const castCard = (e) => `<li class="ab-card ${e.revealed ? 'is-revealed' : ''}" id="ab-${esc(e.id)}">${bibleAvatar(e, 'lg')}<div><b>${esc(e.name)}</b>${e.say ? ` <span class="ww-say">say “${esc(e.say)}”</span>` : ''}${e.role ? `<span class="ww-role">${esc(e.role)}</span>` : ''}
        ${e.revealed ? '<span class="ab-rev">Revealed after the ending</span>' : ''}${e.summary ? `<p>${esc(e.summary)}</p>` : ''}
        ${(e.stages || []).length > 1 ? `<details class="ab-stages"><summary>How they changed · ${e.stages.length} stages</summary><ol>${e.stages.map((s) => `<li><b>${stageLabel(s)}</b> ${esc(s.text)}</li>`).join('')}</ol></details>` : ''}
        ${(e.links || []).length ? `<div class="ww-links"><span>Linked</span>${e.links.map((l) => `<button type="button" class="ww-link" data-go="${esc(l.id)}">${bibleAvatar(l, 'xs')}${esc(l.label)} · ${esc(l.name)}</button>`).join('')}</div>` : ''}</div></li>`;
    const paint = () => {
      const g = groups.find((x) => x.k === tab);
      app.innerHTML = `<div class="page about-page">${crumbs}
        <header class="ab-head">${thumb(n, { badge: false })}<div><div class="chip-set">${n.genres.slice(0, 2).map((x) => `<span class="chip">${esc(x)}</span>`).join('')}<span class="chip ab-done">Complete · ${plural(chs.length, 'chapter')}</span></div>
          <h1>About this story</h1><p class="by">by <a href="#/u/${esc(a?.username || '')}">${nm(a)}</a> · For readers who reached the end. Full of spoilers.</p></div></header>
        ${!reveal ? `<div class="ab-gate" role="note"><b>Spoilers ahead.</b> This page talks about the ending of ${esc(n.title)}. <div class="row" style="margin-top:12px"><button type="button" class="btn btn-sm" id="abShow">Show it anyway</button><a class="btn btn-ghost btn-sm" href="#/novel/${esc(n.slug)}">Back to the series</a></div></div>` : `
        <div class="ab-cols">
          <div class="ab-main">
            ${after ? `<article aria-labelledby="abAw"><h2 id="abAw">Afterword</h2><div class="ab-after">${paras(after)}</div></article>` : mine ? '<p class="muted small">No afterword yet. Add one in Studio, under “About this story”.</p>' : ''}
            ${threads.length ? `<section aria-labelledby="abQa"><h2 id="abQa">Questions answered</h2><p class="ab-sub">The mysteries the story set up, and where each one paid off.</p>
              <ol class="ab-qa">${threads.map((t) => `<li class="${t.left_open ? 'is-open' : ''}"><div class="ab-qa-top"><b>${esc(t.question)}</b><span>${t.left_open ? 'Left open, on purpose' : t.resolved_in ? `Answered in Ch. ${esc(pos(t.resolved_in))}` : 'Answered'}</span></div>${t.answer ? `<p>${esc(t.answer)}</p>` : ''}${t.planted ? `<div class="ab-qa-meta">Set up in Ch. ${esc(pos(t.planted))}</div>` : ''}</li>`).join('')}</ol></section>` : ''}
            ${tl.length ? `<section aria-labelledby="abTl"><h2 id="abTl">Timeline</h2><p class="ab-sub">What really happened, in order.</p><ol class="ab-tl">${tl.map((t) => `<li><span class="ab-tl-when">${esc(t.when || '')}</span><b>${esc(t.name)}</b>${t.told_in ? `<span class="ab-qa-meta">Told in Ch. ${esc(pos(t.told_in))}</span>` : ''}</li>`).join('')}</ol></section>` : ''}
          </div>
          ${groups.length ? `<aside class="ab-side" aria-labelledby="abCast"><div class="ab-side-h"><h2 id="abCast">Where they ended up</h2><span class="muted small">Full cast, unlocked</span></div>
            ${groups.length > 1 ? `<div class="ww-tabs" role="group" aria-label="Sections">${groups.map((x) => `<button type="button" data-tab="${x.k}" aria-pressed="${x.k === tab}">${x.label} ${x.list.length}</button>`).join('')}</div>` : ''}
            <ul class="ab-cast">${g ? g.list.map(castCard).join('') : ''}</ul></aside>` : ''}
        </div>`}
        <div class="ab-foot"><a class="btn btn-ghost" href="#/novel/${esc(n.slug)}">Back to ${esc(n.title)}</a>${features.sql && !mine ? `<a class="btn btn-ghost" href="#/novel/${esc(n.slug)}?go=reviews">Leave a review</a>` : ''}</div></div>`;
    };
    const onClick = (ev) => {
      if (ev.target.closest('#abShow')) { reveal = true; paint(); return; }
      const b = ev.target.closest('[data-tab]'); if (b && ev.target.closest('.about-page')) { tab = b.dataset.tab; paint(); return; }
      const go = ev.target.closest('.about-page [data-go]'); if (go) { const t = cast.find((x) => x.id === go.dataset.go); if (!t) return; tab = groupOf(t.kind); paint(); const li = document.getElementById('ab-' + t.id); li?.classList.add('flash'); li?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    };
    app.addEventListener('click', onClick);
    cleanup = () => app.removeEventListener('click', onClick);
    paint();
  });

  /* Chapter editor autosave.
     Every keystroke is backed up in this browser right away (survives a closed tab, a crash, or no internet).
     Drafts also save to the server a moment after you stop typing, plus every 30 seconds while you keep going.
     Published chapters only back up on this device: readers see changes when you press Update chapter. */
  const draftBackup = {
    key: (cid) => 'sfb.draft.' + cid,
    get(cid) { try { return JSON.parse(localStorage.getItem(draftBackup.key(cid)) || 'null'); } catch { return null; } },
    set(cid, v) { try { localStorage.setItem(draftBackup.key(cid), JSON.stringify({ ...v, at: now() })); return true; } catch { return false; } },
    clear(cid) { try { localStorage.removeItem(draftBackup.key(cid)); } catch {} },
  };

  route('/studio/novel/:id/ch/:cid', async ({ app, params }) => {
    if (!requireAuth()) return;
    const me = auth.current(); const n = api.novels.byId(params.id); const c = api.chapters.byId(params.cid);
    if (!n || !c || n.author_id !== me.id || c.novel_id !== n.id) return notFound(app, 'That chapter is not in your Studio.');
    setTitle(`${c.title || 'Untitled chapter'} · Editor`);
    const isLive = c.status === 'published';
    const isSched = !isLive && features.sql && !!c.scheduled_at;
    app.innerHTML = `<div class="editor">
      <div class="ed-top"><div class="crumbs" style="margin:0"><a href="#/studio">Studio</a> / <a href="#/studio/novel/${n.id}">${esc(n.title || 'Untitled series')}</a> / Chapter ${c.chapter_number}</div>
        <div class="row ed-actions"><span class="badge ${isLive ? 'badge-live' : isSched ? 'badge-sched' : 'badge-draft'}">${isLive ? 'PUBLISHED' : isSched ? 'SCHEDULED' : 'DRAFT'}</span><span class="save-state" id="state" aria-live="polite"></span><button class="btn btn-ghost btn-sm bible-btn" id="bibleBtn" aria-expanded="false" aria-controls="bibleDrawer">${ICON_BOOK}${GUIDE_NAME}</button>${isLive ? '' : '<button class="btn btn-ghost btn-sm" id="saveBtn">Save draft</button>'}${isLive ? '<button class="btn btn-primary btn-sm" id="pubBtn">Update chapter</button><button class="btn btn-ghost btn-sm" id="unpubBtn">Unpublish</button>' : `${features.sql ? `<button class="btn btn-ghost btn-sm" id="schedBtn">${isSched ? 'Change time' : 'Schedule'}</button>` : ''}<button class="btn btn-primary btn-sm" id="pubBtn">${isSched ? 'Publish now' : 'Publish chapter'}</button>`}</div></div>
      ${isSched ? `<div class="sched-bar" role="status">${ICON_CLOCK}<span>Goes live <b>${esc(fmtWhen(c.scheduled_at))}</b> (${esc(fmtIn(c.scheduled_at))}). Your edits keep saving until then.</span><button class="btn btn-ghost btn-sm" id="unschedBtn">Unschedule</button></div>` : ''}
      <div id="restoreBar"></div>
      <input class="ed-title" id="title" value="${esc(c.title)}" placeholder="Chapter title" maxlength="140" aria-label="Chapter title">
      <div class="toolbar" role="toolbar" aria-label="Formatting">
        <button type="button" data-cmd="bold" title="Bold"><b>B</b></button><button type="button" data-cmd="italic" title="Italic"><i>I</i></button><button type="button" data-cmd="underline" title="Underline"><u>U</u></button><span class="gap"></span>
        <button type="button" data-block="h2">Heading</button><button type="button" data-block="blockquote">Quote</button><button type="button" data-cmd="insertUnorderedList">• List</button><button type="button" data-cmd="insertOrderedList">1. List</button><button type="button" data-cmd="insertHorizontalRule">Scene break</button><span class="gap"></span><button type="button" data-block="p">Plain</button>
        <span class="words" id="words"></span></div>
      <div class="ed-body" id="body" contenteditable="true" data-placeholder="Begin the chapter…" spellcheck="true">${sanitize(c.content)}</div>
      <div class="ed-note"><div class="card"><h2>Author's note <span class="muted" style="font-weight:400;font-size:var(--t-xs)">optional</span></h2><p>Shown to readers at the end of this chapter, after the text. Thank people, tease what is next, or explain a delay.</p>
        <textarea class="textarea" id="note" maxlength="1000" placeholder="Thanks for reading. Next chapter lands Thursday.">${esc(c.author_note)}</textarea><div class="count" id="noteCount"></div></div>
        ${features.v3 ? `<div class="card"><h2>Chapter recap <span class="muted" style="font-weight:400;font-size:var(--t-xs)">optional</span></h2><p>2–3 sentences. Shown as “Previously” at the top of the next chapter, for readers coming back after a break. Say what happened, and spoil nothing that comes later.</p>
        <textarea class="textarea" id="recap" maxlength="400" rows="3" placeholder="Dana stopped answering the radio. Cole stayed in the tower all night.">${esc(c.recap || '')}</textarea><div class="count" id="recapCount"></div></div>
        <div class="card"><h2>Reader extras</h2><p class="small" id="readerExtras" style="margin:0">Checking ${GUIDE_NAME}…</p></div>` : ''}</div></div>`;

    const body = $('#body'), title = $('#title'), note = $('#note'), recap = $('#recap'), state = $('#state');
    const words = () => { $('#words').textContent = `${wordCount(body.innerHTML).toLocaleString()} words · ${readMin(wordCount(body.innerHTML))} min`; $('#noteCount').textContent = `${note.value.length} / 1000`; if (recap) $('#recapCount').textContent = `${recap.value.length} / 400`; };
    const snapshot = () => ({ title: title.value.trim(), content: body.innerHTML, author_note: note.value.trim(), ...(recap ? { recap: recap.value.trim() } : {}) });
    const same = (x) => x && x.title === (c.title || '') && x.content === (c.content || '') && x.author_note === (c.author_note || '') && (!recap || (x.recap ?? '') === (c.recap || ''));
    words();

    // Status pill: Saving… / Saved 2 min ago / Saved on this device / Offline
    let dirty = false, timer = null, maxTimer = null, savedAt = null, saving = false, failed = false;
    const paintState = () => {
      if (saving) { state.className = 'save-state saving'; state.textContent = 'Saving…'; return; }
      if (failed) { state.className = 'save-state warn'; state.textContent = 'Couldn’t reach the server. Saved on this device, retrying…'; return; }
      if (dirty && isLive) { state.className = 'save-state local'; state.textContent = 'Saved on this device. Press Update chapter to go live.'; return; }
      if (dirty) { state.className = 'save-state'; state.textContent = 'Editing…'; return; }
      state.className = 'save-state ok'; state.textContent = savedAt ? `Saved ${timeAgo(savedAt).replace(/^now$/, 'just now')}` : 'All changes saved';
    };
    const tick = setInterval(paintState, 15000);
    paintState();
    const unmountBible = mountBibleDrawer({ n, c, body, titleEl: title, btn: $('#bibleBtn') });

    async function saveServer(announce) {
      clearTimeout(timer); clearTimeout(maxTimer); maxTimer = null;
      if (saving) return;
      saving = true; paintState();
      try {
        const snap = snapshot();
        await api.chapters.update(c.id, snap);
        draftBackup.clear(c.id);
        dirty = false; failed = false; savedAt = now();
        if (announce) toast(isLive ? 'Changes saved' : 'Draft saved');
      } catch (err) {
        failed = true; timer = setTimeout(() => saveServer(false), 8000); // try again shortly
        if (announce) toast('Couldn’t save to the server. Your work is safe on this device.');
      } finally { saving = false; paintState(); }
    }
    const markDirty = () => {
      dirty = true;
      draftBackup.set(c.id, snapshot()); // instant local backup
      if (!isLive) {
        clearTimeout(timer); timer = setTimeout(() => saveServer(false), 1500);
        if (!maxTimer) maxTimer = setTimeout(() => saveServer(false), 30000); // long typing streaks still save
      }
      paintState();
    };

    // Found unsaved work from last time (closed tab, crash, lost connection)? Offer it back.
    const backup = draftBackup.get(c.id);
    if (backup && !same(backup) && backup.at > (c.updated_at || 0) - 1000) {
      $('#restoreBar').innerHTML = `<div class="restore-bar" role="status"><span><b>Unsaved changes found</b> from ${esc(timeAgo(backup.at))}. Want them back?</span><button class="btn btn-primary btn-sm" id="rsYes">Restore</button><button class="btn btn-ghost btn-sm" id="rsNo">Discard</button></div>`;
      $('#rsYes').addEventListener('click', () => { title.value = backup.title || ''; body.innerHTML = sanitize(backup.content || ''); note.value = backup.author_note || ''; if (recap) recap.value = backup.recap || ''; $('#restoreBar').innerHTML = ''; words(); markDirty(); toast('Changes restored'); });
      $('#rsNo').addEventListener('click', async () => { if (!(await askConfirm('The unsaved changes on this device will be deleted.', { title: 'Discard changes?', ok: 'Discard', danger: true }))) return; draftBackup.clear(c.id); $('#restoreBar').innerHTML = ''; });
    } else if (backup && same(backup)) draftBackup.clear(c.id);

    body.addEventListener('input', () => { words(); markDirty(); }); title.addEventListener('input', () => { setTitle(`${title.value.trim() || 'Untitled chapter'} · Editor`); markDirty(); }); note.addEventListener('input', () => { words(); markDirty(); }); recap?.addEventListener('input', () => { words(); markDirty(); });
    // Tells the writer what readers will get at the end of this chapter, and why not when there's nothing.
    const extras = $('#readerExtras');
    if (extras) {
      const paintExtras = () => {
        const all = bible.cache[n.id]; if (!all) return;
        const text = plainText(title.value + '\n' + body.innerHTML);
        const vis = bible.list(all).filter((e) => e.reader_visible && (e.visible_from || 1) <= c.chapter_number && bible.mentioned(e, text));
        extras.innerHTML = vis.length ? `Readers get an “In this chapter” strip at the end with ${vis.map((e) => `<b>${esc(e.name)}</b>`).join(', ')}.`
          : `No “In this chapter” strip yet. It appears when this chapter names someone in “Who’s who”. <a href="#/studio/novel/${n.id}/bible">Open ${GUIDE_NAME}</a>`;
      };
      bible.load(n.id).then(paintExtras, () => { extras.textContent = `Set up ${GUIDE_NAME} to give readers an “In this chapter” strip.`; });
      let xt = null; body.addEventListener('input', () => { clearTimeout(xt); xt = setTimeout(paintExtras, 800); });
    }
    // Paste keeps bold and italics from Google Docs or Word, and drops fonts, colours, links and images.
    body.addEventListener('paste', (e) => {
      e.preventDefault(); const cd = e.clipboardData || window.clipboardData;
      const html = cd.getData('text/html'); const t = cd.getData('text/plain');
      const clean = html ? cleanPaste(html) : '';
      document.execCommand('insertHTML', false, clean && stripHtml(clean).trim() ? clean : t.split(/\n{2,}/).map((p) => `<p>${esc(p.trim()).replace(/\n/g, '<br>')}</p>`).join(''));
    });
    function onKey(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (isLive) { draftBackup.set(c.id, snapshot()); toast('Saved on this device. Press Update chapter to make it live.'); } else saveServer(true);
      }
    }
    document.addEventListener('keydown', onKey);
    // Save when the tab is hidden (switching apps on a phone, closing the laptop).
    const onHide = () => { if (document.visibilityState === 'hidden' && dirty && !isLive) saveServer(false); };
    document.addEventListener('visibilitychange', onHide);
    const onOnline = () => { if (failed) saveServer(false); };
    window.addEventListener('online', onOnline);
    $$('.toolbar button').forEach((b) => b.addEventListener('mousedown', (e) => { e.preventDefault(); body.focus(); if (b.dataset.cmd) document.execCommand(b.dataset.cmd, false, null); if (b.dataset.block) document.execCommand('formatBlock', false, b.dataset.block); words(); markDirty(); }));
    $('#saveBtn')?.addEventListener('click', () => saveServer(true));
    $('#pubBtn').addEventListener('click', async () => { await saveServer(false); if (failed) return; if (isLive) { toast('Chapter updated'); go(`/studio/novel/${n.id}`); return; } if (await publishChapter(c.id)) go(`/studio/novel/${n.id}`); });
    $('#unpubBtn')?.addEventListener('click', async () => { await saveServer(false); if (failed) return; await api.chapters.unpublish(c.id); toast('Chapter unpublished'); render(); });
    $('#schedBtn')?.addEventListener('click', async () => { await saveServer(false); if (failed) return; if (await scheduleChapter(c.id)) render(); });
    $('#unschedBtn')?.addEventListener('click', async () => { await api.chapters.unschedule(c.id); toast('Unscheduled. It’s a draft again.'); render(); });
    window.onbeforeunload = () => (dirty && (isLive || failed) ? 'Unsaved changes.' : undefined);
    cleanup = () => {
      window.onbeforeunload = null; clearInterval(tick); clearTimeout(timer); clearTimeout(maxTimer); unmountBible();
      document.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onHide); window.removeEventListener('online', onOnline);
      if (dirty && !isLive) saveServer(false);
    };
  });

  /* Moderation queue (moderators only; the database checks too). Reports about the same thing are grouped. */
  const REASON_LABEL = Object.fromEntries(REPORT_REASONS.map(([k, l]) => [k, l]));
  route('/mod', async ({ app, query, stale }) => {
    if (!requireAuth('/mod')) return;
    if (!features.mod) return notFound(app, 'Only moderators can open this page.');
    setTitle('Moderation'); const view = query.view === 'closed' ? 'closed' : 'open';
    app.innerHTML = '<div class="page"><p class="muted">Loading reports…</p></div>';
    let rows; try { rows = view === 'open' ? await api.reports.open() : await api.reports.closed(); } catch (err) { if (!stale()) notFound(app, err.message); return; }
    if (stale()) return;
    const groups = new Map();
    rows.forEach((r) => { const k = `${r.target_type}:${r.target_id}`; (groups.get(k) || groups.set(k, []).get(k)).push(r); });
    const preview = (type, id) => {
      if (type === 'comment') { const cm = db.chapter_comments.find((x) => String(x.id) === id); if (!cm) return { gone: true }; const c = api.chapters.byId(cm.chapter_id); const n = c && api.novels.byId(c.novel_id); const u = api.users.byId(cm.user_id); return { who: u, title: `Comment${n ? ` on ${n.title}` : ''}`, text: cm.body, href: n && c ? chapterLink(n, c) + '?to=comments' : null }; }
      if (type === 'review') { const r = db.reviews.find((x) => String(x.id) === id); if (!r) return { gone: true }; const n = api.novels.byId(r.novel_id); return { who: api.users.byId(r.user_id), title: `${r.rating}/5 review${n ? ` of ${n.title}` : ''}`, text: r.body || '(no text)', href: n ? `#/novel/${n.slug}?go=reviews` : null }; }
      if (type === 'chapter') { const c = api.chapters.byId(id); if (!c) return { gone: true }; const n = api.novels.byId(c.novel_id); return { who: api.users.byId(n?.author_id), title: `Chapter: ${c.title}${n ? ` (${n.title})` : ''}`, text: stripHtml(c.content).slice(0, 280) + '…', href: n && c.status === 'published' ? chapterLink(n, c) : null, note: c.status !== 'published' ? 'Not public right now.' : '' }; }
      if (type === 'novel') { const n = api.novels.byId(id); if (!n) return { gone: true }; return { who: api.users.byId(n.author_id), title: `Series: ${n.title}`, text: n.synopsis, href: api.novels.isPublic(n) ? `#/novel/${n.slug}` : null, note: !api.novels.isPublic(n) ? 'Offline right now.' : `Rated ${MATURITY[n.maturity]?.label || 'Everyone'}` }; }
      if (type === 'user') { const u = api.users.byId(id); if (!u) return { gone: true }; return { who: u, title: `Profile: @${u.username}`, text: u.bio, href: `#/u/${u.username}` }; }
      return { gone: true };
    };
    const removeLabel = { comment: 'Delete comment', review: 'Delete review', chapter: 'Unpublish chapter', novel: 'Take series offline' };
    app.innerHTML = `<div class="studio-head"><div><h1>Moderation</h1><p class="lead">${view === 'open' ? `${plural(groups.size, 'thing')} reported, oldest first.` : 'Recently closed reports.'}</p></div></div>
      <nav class="nt-tabs" aria-label="Reports"><a href="#/mod" aria-current="${view === 'open' ? 'page' : 'false'}">Open</a><a href="#/mod?view=closed" aria-current="${view === 'closed' ? 'page' : 'false'}">Closed</a></nav>
      <ul class="mod-list" id="modList">${[...groups.values()].map((list) => {
        const r = list[0]; const p = preview(r.target_type, r.target_id);
        const reasons = [...new Set(list.map((x) => x.reason))].map((k) => `<span class="chip">${esc(REASON_LABEL[k] || k)}</span>`).join('');
        return `<li class="card mod-item"><div class="mod-top"><span class="badge badge-draft">${esc((REPORT_WHAT[r.target_type] || r.target_type).toUpperCase())}</span><b>${plural(list.length, 'report')}</b><span class="muted small">first ${esc(timeAgo(Number(r.created_at)))}</span></div>
          ${p.gone ? '<p class="muted">Already removed or deleted.</p>' : `<div class="mod-prev">${p.href ? `<a href="${esc(p.href)}" target="_blank" rel="noopener"><b>${esc(p.title)}</b></a>` : `<b>${esc(p.title)}</b>`}<div class="muted small">by ${p.who ? `<a href="#/u/${esc(p.who.username)}">@${esc(p.who.username)}</a>` : 'unknown'}${p.note ? ` · ${esc(p.note)}` : ''}</div>${p.text ? `<blockquote>${esc(String(p.text).slice(0, 600))}</blockquote>` : ''}</div>`}
          <div class="chip-set">${reasons}</div>
          ${list.filter((x) => x.details).map((x) => `<p class="mod-detail">“${esc(x.details)}” <span class="muted small">— ${esc(api.users.byId(x.reporter_id)?.username ? '@' + api.users.byId(x.reporter_id).username : 'a reader')}</span></p>`).join('')}
          ${view === 'open' ? `<div class="field" style="margin:12px 0 10px"><label for="mn-${r.id}">Note to the writer <span class="muted">(shown if you remove it)</span></label><input class="input" id="mn-${r.id}" maxlength="300" placeholder="Which rule it broke"></div>
          <div class="row" style="gap:8px;flex-wrap:wrap">${removeLabel[r.target_type] && !p.gone ? `<button class="btn btn-danger btn-sm" data-act="remove" data-rid="${r.id}">${removeLabel[r.target_type]}</button>` : ''}${r.target_type === 'user' ? `<button class="btn btn-sm" data-act="keep" data-rid="${r.id}">Mark handled</button>` : ''}<button class="btn btn-ghost btn-sm" data-act="dismiss" data-rid="${r.id}">Dismiss, no rule broken</button></div>`
          : `<p class="small"><b>${r.status === 'dismissed' ? 'Dismissed' : 'Action taken'}</b>${r.mod_note ? ` · ${esc(r.mod_note)}` : ''} · ${esc(timeAgo(Number(r.resolved_at)))}</p>`}</li>`;
      }).join('') || `<li class="empty"><h3>${view === 'open' ? 'All clear' : 'Nothing closed yet'}</h3><p>${view === 'open' ? 'No open reports right now.' : 'Reports you close show up here.'}</p></li>`}</ul>
      ${groups.size && [...groups.values()].some((l) => l[0].target_type === 'user') ? '<p class="hint">Suspending accounts isn’t built in yet. For a user report, handle it in Supabase, then mark it handled.</p>' : ''}`;
    $('#modList').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const rid = +b.dataset.rid; const r = rows.find((x) => x.id === rid); const act = b.dataset.act; const note = $(`#mn-${rid}`)?.value.trim() || '';
      if (act === 'remove' && !(await askConfirm(`${removeLabel[r.target_type]}? The writer is told why${note ? '' : ' (you didn’t add a note)'}.`, { title: 'Remove this?', ok: removeLabel[r.target_type], danger: true }))) return;
      b.disabled = true;
      try {
        await api.reports.resolve(rid, act, note);
        if (act === 'remove') { // keep this page's copy of the data in step with the database
          if (r.target_type === 'comment') db.chapter_comments = db.chapter_comments.filter((x) => String(x.id) !== r.target_id);
          if (r.target_type === 'review') db.reviews = db.reviews.filter((x) => String(x.id) !== r.target_id);
          if (r.target_type === 'chapter') { const c = api.chapters.byId(r.target_id); if (c) { c.status = 'draft'; c.scheduled_at = null; } }
          if (r.target_type === 'novel') { const n = api.novels.byId(r.target_id); if (n) n.status = 'draft'; }
        }
        toast(act === 'dismiss' ? 'Report dismissed' : act === 'remove' ? 'Removed. The writer has been told.' : 'Marked handled'); render();
      } catch (err) { toast(err.message); b.disabled = false; }
    });
  });

  /* 6k. Settings ------------------------------------------------------------ */
  route('/settings', async ({ app, query, stale }) => {
    if (!requireAuth('/settings')) return;
    setTitle('Settings'); const me = auth.current();
    const { data } = await sb.auth.getUser(); if (stale()) return; const email = data?.user?.email || '';
    const prefsOn = (k) => (me.notice_prefs || {})[k] !== false;
    app.innerHTML = `<div class="settings">
      <header class="studio-head"><div><h1>Settings</h1><p class="lead">Appearance, sign-in and security.</p></div></header>
      <section class="card"><h2>Appearance</h2>
        <div class="set-row"><div><div class="set-t" id="stThemeLbl">Theme</div><p class="hint">System matches your device’s light or dark setting. Saved in this browser.</p></div>${themeSeg('stThemeLbl')}</div></section>
      ${vip.ready ? `<section class="card" id="vipLook" aria-labelledby="vlTitle"><h2 id="vlTitle">VIP look${vip.isVip() ? '' : ' <span class="vip-tag">VIP</span>'}</h2>
        <p class="hint" style="margin-top:-6px">${vip.isVip() ? 'Shows on your profile, comments, reviews and gifts.' : 'Name colors, avatar frames and profile banners are part of VIP. Choose one to see how to join.'}</p>
        <div id="vlBody"></div></section>` : ''}
      <section class="card"><h2>Content</h2>
        <div class="set-row"><div><div class="set-t" id="stMatLbl">Show Mature (17+) series</div><p class="hint">When off, Mature series are hidden from Home, Browse and the schedule, and opening one asks first. Saved in this browser.</p></div><label class="switch"><input type="checkbox" id="stMature" aria-labelledby="stMatLbl" ${contentPrefs.showMature() ? 'checked' : ''}><span></span></label></div></section>
      ${features.sql ? `<section class="card" id="notifCard"><h2>Notifications</h2><p class="hint" style="margin-top:-6px">About your series. New chapters from series you follow always show up.</p>
        ${NOTICE_KINDS.map(([k, label]) => `<div class="set-row"><div class="set-t" id="np-${k}">${esc(label)}</div><label class="switch"><input type="checkbox" data-np="${k}" aria-labelledby="np-${k}" ${prefsOn(k) ? 'checked' : ''}><span></span></label></div>`).join('')}</section>` : ''}
      <section class="card"><h2>Profile</h2>
        <div class="set-row"><div><div class="set-t">${nm(me)}</div><p class="hint">@${esc(me.username)}. Your display name and bio are edited on your profile.</p></div><a class="btn btn-ghost btn-sm" href="#/u/${esc(me.username)}">Edit profile</a></div></section>
      <section class="card"><h2>Email</h2>
        <form id="emailForm" novalidate>
          <div class="field"><label for="st_email">New email</label><input class="input" id="st_email" type="email" autocomplete="email" required><span class="hint">Currently ${esc(email) || 'unknown'}. We send a link to confirm the new address before it changes.</span></div>
          <div class="form-error" id="emailErr" role="alert"></div><div class="form-note" id="emailNote" role="status"></div>
          <button class="btn btn-sm" type="submit">Change email</button></form></section>
      <section class="card"><h2>Password</h2>
        <form id="pwForm" novalidate>
          <div class="field"><label for="st_pw_cur">Current password</label><input class="input" id="st_pw_cur" type="password" autocomplete="current-password" required></div>
          <div class="field"><label for="st_pw_new">New password</label><input class="input" id="st_pw_new" type="password" autocomplete="new-password" required><span class="hint">At least 8 characters.</span></div>
          <div class="field"><label for="st_pw_again">Confirm new password</label><input class="input" id="st_pw_again" type="password" autocomplete="new-password" required></div>
          <div class="form-error" id="pwErr" role="alert"></div>
          <button class="btn btn-sm" type="submit">Change password</button></form></section>
      <section class="card"><h2>Sessions</h2>
        <div class="set-row"><div><div class="set-t">Sign out everywhere</div><p class="hint">Ends your session on every device, this one included. Use it if you signed in on a computer that isn’t yours.</p></div><button class="btn btn-ghost btn-sm" id="signOutAll">Sign out everywhere</button></div></section>
    </div>`;

    if (vip.ready) paintVipLook(me, $('#vlBody'));
    $('#stMature').addEventListener('change', (e) => { contentPrefs.setShowMature(e.target.checked); toast(e.target.checked ? 'Mature series will show' : 'Mature series are hidden'); });
    $('#notifCard')?.addEventListener('change', async (e) => {
      const k = e.target.dataset.np; if (!k) return;
      const next = { ...(me.notice_prefs || {}), [k]: e.target.checked };
      try { await api.users.update(me.id, { notice_prefs: next }); toast('Saved'); } catch (err) { e.target.checked = !e.target.checked; toast(err.message); }
    });
    if (query.s === 'notif') setTimeout(() => $('#notifCard')?.scrollIntoView({ block: 'start' }), 30);

    $('#emailForm').addEventListener('submit', async (e) => {
      e.preventDefault(); const btn = e.submitter; $('#emailErr').textContent = ''; $('#emailNote').textContent = '';
      const next = $('#st_email').value.trim();
      if (!/^\S+@\S+\.\S+$/.test(next)) { $('#emailErr').textContent = 'Enter a valid email address.'; return; }
      if (next.toLowerCase() === email.toLowerCase()) { $('#emailErr').textContent = 'That is already your email.'; return; }
      if (btn) btn.disabled = true;
      try {
        const { error } = await sb.auth.updateUser({ email: next }, { emailRedirectTo: location.origin + location.pathname });
        if (error) throw new Error(error.message);
        $('#emailNote').textContent = `Check ${next} for a confirmation link. Your email changes once you open it.`; $('#st_email').value = '';
      } catch (err) { $('#emailErr').textContent = err.message; } finally { if (btn) btn.disabled = false; }
    });

    $('#pwForm').addEventListener('submit', async (e) => {
      e.preventDefault(); const btn = e.submitter; const err = $('#pwErr'); err.textContent = '';
      const cur = $('#st_pw_cur').value, nxt = $('#st_pw_new').value, again = $('#st_pw_again').value;
      if (!cur) { err.textContent = 'Enter your current password.'; return; }
      if (nxt.length < 8) { err.textContent = 'New passwords need at least 8 characters.'; return; }
      if (nxt !== again) { err.textContent = 'The new passwords don’t match.'; return; }
      if (nxt === cur) { err.textContent = 'Choose a password you aren’t using now.'; return; }
      if (btn) btn.disabled = true;
      try {
        // Check the current password first, so someone at an unlocked screen can't change it.
        const check = await sb.auth.signInWithPassword({ email, password: cur });
        if (check.error) throw new Error('Your current password is wrong.');
        const { error } = await sb.auth.updateUser({ password: nxt });
        if (error) throw new Error(error.message);
        e.target.reset(); toast('Password changed');
      } catch (x) { err.textContent = x.message; } finally { if (btn) btn.disabled = false; }
    });

    $('#signOutAll').addEventListener('click', async () => {
      if (!(await askConfirm('You will need to log in again on every device, including this one.', { title: 'Sign out everywhere?', ok: 'Sign out everywhere' }))) return;
      await auth.logoutEverywhere(); toast('Signed out on every device'); go('/');
    });
  });

  /* 6l. Help & safety -------------------------------------------------------- */
  route('/help', async ({ app }) => {
    setTitle('Help & safety');
    app.innerHTML = `<div class="page help"><h1>Help &amp; safety</h1>
      <p class="muted">How Stories From Beyond works, and what we expect from everyone on it.</p>
      <h2>Community rules</h2>
      <ol>${COMMUNITY_RULES.map((r) => `<li>${esc(r)}</li>`).join('')}</ol>
      <h2>Your account</h2>
      <p>Change your theme, email and password in <a href="#/settings">Settings</a>. If you signed in somewhere you shouldn’t have, use <b>Sign out everywhere</b> there.</p>
      <h2>Comments</h2>
      <p>You can delete your own comments, and authors can delete any comment on their chapters.</p>
      <h2>Reviews</h2>
      <p>Once you’ve started reading a series you can rate it from 0 to 5 stars and write a review. You get one review per series and can edit or delete it any time. Mark it as containing spoilers if it gives away the plot. Writers can post one public reply to each review, but can’t delete reviews.</p>
      <h2>Reporting</h2>
      <p>Use <b>Report</b> on a series, chapter, comment, review or profile that breaks the rules. Reports are private: the person you report never sees who sent it. A moderator reviews every report, and you’ll get a notification when it’s been looked at. If someone is in danger, contact local emergency services.</p>
      <h2>Maturity ratings</h2>
      <p>Writers rate each series <b>Everyone</b>, <b>Teen 13+</b> or <b>Mature 17+</b>. Mature series are hidden from lists until you turn them on in <a href="#/settings">Settings</a>. If a series has mature content without a Mature rating, report it.</p>
      <h2>For writers: scheduling</h2>
      <p>In the Studio, choose <b>Schedule</b> on a draft to pick when it goes live, or <b>Schedule drafts</b> to queue several on a regular rhythm. Scheduled chapters keep saving as you edit, and your followers are notified the moment they go live.</p>
      ${PAYMENTS_ON ? `<h2>Gifts and Ink</h2>
      <p>Ink is what you use to send gifts to stories. For now, gifts can only be sent to Stories From Beyond’s own stories, and they support the site. Ink has no cash value and can’t be cashed out or transferred. Unspent Ink packs can be refunded within 14 days if none of the pack has been used. See <a href="#/ink">Ink</a> for the details.</p>` : ''}
      <h2>Contact</h2>
      <p>Questions or account problems: <a href="mailto:storiesfrombeyondofficial@gmail.com">storiesfrombeyondofficial@gmail.com</a>.</p></div>`;
  });

  /* 6m. Gifting UI ----------------------------------------------------------
     Gift icons, the gift sheet, the Ink page, the Supporter Wall, Studio earnings,
     and the gift animations and sounds. */
  const ICON_DROP = '<svg class="ico-drop" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z" fill="currentColor"/></svg>';
  const ICON_GIFT = '<svg class="ico-gift" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13M3 12h18M12 8c-2-4-6-4-6-1s6 1 6 1 6 2 6-1-4-3-6 1"/></svg>';
  const GIFT_TIERS = [{ t: 1, name: 'Small thanks' }, { t: 2, name: 'Cozy cheers' }, { t: 3, name: 'Story moments' }, { t: 4, name: 'Grand gestures' }];
  const GIFT_ART = {
    ribbon: '<path d="M22 8h20v48l-10-8-10 8z" fill="#CC1531"/><rect x="22" y="8" width="20" height="7" fill="#F5C542"/><path d="M28 18v26" stroke="#E8566B" stroke-width="3"/>',
    ink: '<ellipse cx="32" cy="56" rx="16" ry="3.5" fill="#D9DCF8" stroke="none"/><path d="M32 6c10 13 16 21 16 30a16 16 0 0 1-32 0c0-9 6-17 16-30z" fill="#2A2F6B"/><path d="M24 37a8 8 0 0 0 6 8" stroke="#fff" stroke-width="3"/><circle cx="38" cy="26" r="2" fill="#fff" stroke="none"/>',
    postit: '<path d="M12 12h40v30l-10 10H12z" fill="#FFE066"/><path d="M42 52V42h10z" fill="#F2C94C"/><path d="M32 38c-7-5-10-8-10-12a5 5 0 0 1 10-2 5 5 0 0 1 10 2c0 4-3 7-10 12z" fill="#CC1531"/>',
    tea: '<ellipse cx="30" cy="54" rx="21" ry="4.5" fill="#E9EAEE"/><path d="M44 30h4a6 6 0 0 1 0 12h-5"/><path d="M13 26h32v9a16 16 0 0 1-16 16h0a16 16 0 0 1-16-16z" fill="#fff"/><path d="M14 32h30" stroke="#CC1531" stroke-width="3"/><path class="gfx-steamline" d="M23 20c-3-4 3-6 0-10M31 20c-3-4 3-6 0-10M39 20c-3-4 3-6 0-10" stroke="#9AA0A6"/>',
    candle: '<ellipse cx="32" cy="55" rx="15" ry="4.5" fill="#C9A227"/><rect x="24" y="28" width="16" height="26" rx="3" fill="#FFF4D6"/><path d="M28 28v6a2 2 0 0 0 4 0v-6" fill="#FFF4D6"/><path d="M32 28v-4"/><g class="gfx-flame"><path d="M32 6c5 6 7 9 7 13a7 7 0 0 1-14 0c0-4 2-7 7-13z" fill="#F97316"/><path d="M32 13c2 3 3 4.5 3 6.5a3 3 0 0 1-6 0c0-2 1-3.5 3-6.5z" fill="#F5C542" stroke="none"/></g>',
    cat: '<g class="gfx-tail"><path d="M50 48c8 4 4 10-8 9" stroke="#22232A" stroke-width="8"/><path d="M50 48c8 4 4 10-8 9" stroke="#F4A261" stroke-width="4"/></g><ellipse cx="38" cy="44" rx="16" ry="11" fill="#F4A261"/><path d="M13 31l1-11 7 6zM24 26l7-6 1 11z" fill="#F4A261"/><circle cx="22" cy="38" r="11" fill="#F4A261"/><path d="M16 38q2.5 2.5 5 0M24 38q2.5 2.5 5 0"/><path d="M21 43h2"/><path d="M44 14h6l-6 7h6" stroke="#3445E6"/>',
    typewriter: '<rect x="19" y="8" width="26" height="22" rx="1" fill="#fff"/><path d="M24 15h16M24 20h12" stroke="#9AA0A6"/><rect x="7" y="26" width="50" height="6" rx="2" fill="#22232A"/><rect x="10" y="32" width="44" height="22" rx="5" fill="#14B8A6"/><circle cx="19" cy="40" r="2.5" fill="#fff"/><circle cx="27" cy="40" r="2.5" fill="#fff"/><circle cx="35" cy="40" r="2.5" fill="#fff"/><circle cx="43" cy="40" r="2.5" fill="#fff"/><path d="M22 47h20" stroke="#fff" stroke-width="3"/>',
    star: '<path d="M30 36L10 56M25 30L11 44M37 42L23 56" stroke="#A5B4FC" stroke-width="4"/><path d="M40 9L43.6 18.5L54 19.2L46 25.8L48.7 36L40 30.3L31.3 36L34 25.8L26 19.2L36.4 18.5Z" fill="#F5C542"/><path d="M54 40v6M51 43h6M14 14v4M12 16h4" stroke="#F5C542"/>',
    crown: '<path d="M10 22l12 11 10-17 10 17 12-11-5 30H15z" fill="#F5C542"/><rect x="15" y="44" width="34" height="8" fill="#E0A800"/><circle cx="24" cy="48" r="2.5" fill="#CC1531"/><circle cx="32" cy="48" r="2.5" fill="#3445E6"/><circle cx="40" cy="48" r="2.5" fill="#CC1531"/><circle cx="10" cy="21" r="3.5" fill="#F5C542"/><circle cx="32" cy="14" r="3.5" fill="#F5C542"/><circle cx="54" cy="21" r="3.5" fill="#F5C542"/>',
    aurora: '<rect x="5" y="5" width="54" height="54" rx="14" fill="#1E2050"/><path d="M10 28c8-10 16 6 24-4s14-6 20 2" stroke="#34D399" stroke-width="5"/><path d="M10 38c8-10 16 6 24-4s14-6 20 2" stroke="#A78BFA" stroke-width="4"/><path d="M7 54l13-11 9 7 11-12 17 16" fill="#0F1033" stroke="none"/><circle cx="18" cy="15" r="1.5" fill="#fff" stroke="none"/><circle cx="44" cy="12" r="1.5" fill="#fff" stroke="none"/><circle cx="50" cy="20" r="1" fill="#fff" stroke="none"/>',
    dragon: '<path class="gfx-wing" d="M30 32L36 8L46 28Z" fill="#F5C542"/><path d="M6 38L24 28L34 34L58 14L52 36L40 40L30 54L24 42Z" fill="#CC1531"/><path d="M24 28L34 34L24 42Z" fill="#9E0F25"/><path d="M34 34L58 14L40 40Z" fill="#E8566B"/><circle cx="13" cy="36" r="1.8" fill="#22232A" stroke="none"/>',
    vip_bookmark: '<path d="M20 5h24v52l-12-9-12 9z" fill="#E6B94A"/><path d="M25 10h14v37l-7-5-7 5z" stroke="#FFF2C4" stroke-width="2"/><circle cx="32" cy="22" r="5" fill="#5B3FA3"/><path d="M32 57v4" stroke="#7C5CD6" stroke-width="3"/>',
    vip_seal: '<circle cx="32" cy="32" r="24" fill="#5B3FA3" stroke="#4A3290" stroke-width="6" stroke-dasharray="5 4"/><circle cx="32" cy="32" r="16" fill="#6B4CC0" stroke="#4A3290"/><path d="M22 39h20l-2-13-5 5-3-9-3 9-5-5z" fill="#E6B94A"/>',
    vip_quill: '<path d="M54 5C40 8 27 19 21 35l-3 13 9-10C39 33 49 21 54 5z" fill="#E6B94A"/><path d="M54 5C43 17 31 30 19 46" stroke="#A67C1F" stroke-width="1.5"/><path d="M18 48l-4 8"/><path d="M6 59c8-5 14 2 22-2s12 1 20-2" stroke="#7C5CD6" stroke-width="3"/>',
    vip_edition: '<rect x="15" y="5" width="38" height="54" rx="3" fill="#4A2F8F"/><rect x="10" y="5" width="9" height="54" rx="2" fill="#3A2370"/><path d="M53 5v10l-10-10zM53 59V49l-10 10z" fill="#E6B94A" stroke="none"/><rect x="24" y="17" width="22" height="14" rx="1" stroke="#E6B94A" stroke-width="2"/><path d="M28 22h14M30 26h10" stroke="#E6B94A" stroke-width="2"/><circle cx="35" cy="46" r="3" fill="#E6B94A" stroke="none"/>',
    vip_library: '<path d="M8 60V27a24 20 0 0 1 48 0v33z" fill="#2A1F4D" stroke="#E6B94A"/><path d="M14 35h36M14 47h36M14 59h36" stroke="#E6B94A" stroke-width="2"/><path d="M18 35v-7M22 35v-8M26 35v-6M32 35v-8M36 35v-7M42 35v-8M46 35v-6M18 47v-8M23 47v-7M29 47v-8M34 47v-6M39 47v-8M45 47v-7M18 59v-7M24 59v-8M30 59v-6M36 59v-8M42 59v-7M46 59v-6" stroke="#C9A2FF" stroke-width="3"/><path d="M32 2l2 4 4 .5-3 3 .8 4.5-3.8-2-3.8 2 .8-4.5-3-3 4-.5z" fill="#F3D27E" stroke="none"/>',
    phoenix: '<path d="M32 30C22 14 10 16 5 9c2 13 10 21 23 25z" fill="#F97316"/><path d="M32 30C42 14 54 16 59 9c-2 13-10 21-23 25z" fill="#F97316"/><path d="M30 30C24 22 17 21 13 18c3 7 8 11 15 14zM34 30C40 22 47 21 51 18c-3 7-8 11-15 14z" fill="#F5C542" stroke="none"/><path d="M32 42c-5 7-2 13 0 16 2-3 5-9 0-16z" fill="#F97316"/><path d="M32 20c5 6 6 15 0 24-6-9-5-18 0-24z" fill="#CC1531"/><circle cx="32" cy="17" r="4.5" fill="#CC1531"/><path d="M32 12l-2-5M35 13l2-5" stroke="#F5C542"/>',
  };
  const giftSvg = (id, size = 64) => `<svg class="gift-svg" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" stroke="#22232A" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GIFT_ART[id] || GIFT_ART.ribbon}</svg>`;
  const giftCountText = (count, none = '0 gifts') => (count ? `${compact(count)} ${pl(count, 'gift')}` : none);
  /** Author avatar, with a small crown for 48 hours after someone sends an Author's Crown. */
  const crownedAvatar = (u) => `<span class="av-wrap">${gifting.crowned.has(u?.id) ? `<span class="av-crown" title="Crowned by a reader">${giftSvg('crown', 26)}</span>` : ''}<span class="avatar lg${avFrame(u)}" aria-hidden="true">${esc(initials(u?.name))}</span></span>`;

  /** Supporter Wall on the series page. Anonymous gifters never show a name. */
  async function paintSupporters(n, host, mine) {
    if (!host) return;
    try {
      const rows = await gifting.supporters(n.id);
      host.innerHTML = `<div class="sup-head"><h2 id="supTitle">Top supporters</h2></div>${rows?.length ? `<ol class="sup-list">${rows.map((r) => `<li>
        <span class="sup-rank">${r.rank}</span>
        <span class="avatar ${r.anonymous ? 'anon' : ''}" aria-hidden="true">${r.anonymous ? '?' : esc(initials(r.name))}</span>
        <span class="sup-who">${r.anonymous ? '<b>Anonymous</b>' : `<a href="#/u/${esc(r.username)}"><b>${esc(r.name)}</b></a>`}<span>${esc(r.top_gift)}${Number(r.gifts) > 1 ? ` + ${Number(r.gifts) - 1} more` : ''}</span></span>
        <span class="sup-ink">${Number(r.total_ink).toLocaleString()} Ink</span></li>`).join('')}</ol>` : `<p class="muted small">No gifts yet.${mine ? ' Readers who send gifts show up here.' : ' Be the first to send one.'}</p>`}`;
    } catch { host.remove(); }
  }

  /** Studio card: what this writer has received. */
  async function paintEarnings(me, host) {
    if (!host) return;
    try {
      const s = await gifting.summary();
      host.innerHTML = me.official
        ? `<h2 id="geTitle">Gifts</h2>
           <div class="ge-stats"><div><span>Gifts received</span><b>${Number(s.received).toLocaleString()}</b></div><div><span>Ink received</span><b>${Number(s.ink).toLocaleString()}</b></div><div><span>Site income</span><b>${money(Number(s.house_ink))}</b></div></div>
           <p class="hint">This is an official account, so gifts here are site income. There’s no 60% split and nothing to cash out.</p>`
        : `<h2 id="geTitle">Gifts</h2>
           <div class="ge-stats"><div><span>Gifts received</span><b>${Number(s.received).toLocaleString()}</b></div><div><span>Pending</span><b>${money(Number(s.pending_cents))}</b></div><div><span>Available</span><b>${money(Number(s.available_cents))}</b></div></div>
           <p class="hint">You keep 60% of every gift. New gifts stay pending for 14 days in case of refunds. Cash-outs (minimum $25, paid monthly) open soon.</p>`;
    } catch { host.remove(); }
  }

  /** The gift sheet. chapter is optional: without it, the gift goes to the whole series. */
  function openGiftSheet({ novel, chapter = null, onSent } = {}) {
    if (!requireAuth()) return;
    if (!gifting.ready) { toast('Gifting isn’t switched on yet.'); return; }
    const me = auth.current(); const author = api.users.byId(novel.author_id);
    if (me.id === novel.author_id) { toast('You can’t send gifts to your own series.'); return; }
    if (!gifting.openFor(novel)) { toast('Gifts aren’t open on this story yet.'); return; }
    const st = { target: chapter ? 'chapter' : 'series', tier: 2, pick: null, anon: false, note: '', busy: false };
    st.pick = (gifting.tier(2)[1] || gifting.tier(2)[0] || gifting.catalog[0]).id;

    const d = document.createElement('dialog');
    d.className = 'gift-sheet'; d.setAttribute('aria-labelledby', 'gsTitle');
    document.body.appendChild(d);

    const paint = () => {
      const g = gifting.byId(st.pick); const enough = g && gifting.ink >= g.cost;
      d.innerHTML = `<form method="dialog" class="gs-in">
        <div class="gs-head">
          <div><h2 id="gsTitle">Send a gift</h2><p class="muted small">to ${nm(author)}${chapter && st.target === 'chapter' ? ` for Chapter ${api.novels.published(novel.id).indexOf(chapter) + 1}` : ` for ${esc(novel.title)}`}</p></div>
          <div class="gs-bal"><span class="ink-pill">${ICON_DROP}${gifting.ink.toLocaleString()} Ink</span><a href="#/ink" class="gs-more">Get Ink</a></div>
        </div>
        ${chapter ? `<div class="gs-seg" role="group" aria-label="What the gift is for"><button type="button" data-target="chapter" aria-pressed="${st.target === 'chapter'}">This chapter</button><button type="button" data-target="series" aria-pressed="${st.target === 'series'}">Whole series</button></div>` : ''}
        <div class="gs-tabs" role="group" aria-label="Gift tiers">${GIFT_TIERS.map(({ t, name }) => { const l = gifting.tier(t); return `<button type="button" data-tier="${t}" aria-pressed="${st.tier === t}"><b>${name}</b><span>${l.length ? `${l[0].cost.toLocaleString()}–${l[l.length - 1].cost.toLocaleString()}` : ''}</span></button>`; }).join('')}</div>
        <div class="gs-grid" role="radiogroup" aria-label="Gifts">${gifting.tier(st.tier).map((x) => `<button type="button" role="radio" aria-checked="${x.id === st.pick}" class="gs-gift${x.vip_only ? ' gs-vip' : ''}" data-pick="${x.id}"><span class="gs-art tile-t${x.tier}${x.vip_only ? ' tile-vip' : ''}">${giftSvg(x.id, 56)}</span><span class="gs-name">${esc(x.name)}${x.vip_only ? '<span class="vip-tag sm">VIP</span>' : ''}</span><span class="gs-cost">${x.cost.toLocaleString()} Ink</span></button>`).join('')}</div>
        ${g?.allows_note ? `<div class="field gs-note"><label for="gsNote">Add a note <span class="muted">(optional)</span></label><input class="input" id="gsNote" maxlength="120" value="${esc(st.note)}" placeholder="Say something to the writer" autocomplete="off"></div>` : ''}
        <div class="gs-opts">
          <label class="gs-check"><input type="checkbox" id="gsAnon" ${st.anon ? 'checked' : ''}> Send anonymously</label>
          <label class="gs-check"><input type="checkbox" id="gsSound" ${sfx.on() ? 'checked' : ''}> Gift sounds</label>
        </div>
        <p class="gs-fine">${st.anon ? 'You’ll show as Anonymous on the Supporter Wall.' : 'Your name will show on the Supporter Wall.'} Gifts support Stories From Beyond.</p>
        <div class="gs-actions">
          <button class="btn btn-ghost" value="cancel" formnovalidate>Cancel</button>
          ${g?.vip_only && !vip.isVip() ? `<a class="btn btn-primary" href="#/vip?from=gift" id="gsVip">${ICON_VIP}VIP gift · Become a VIP</a>` : enough ? `<button class="btn btn-primary" type="button" id="gsSend" ${st.busy ? 'disabled' : ''}>Send ${esc(g.name)} · ${g.cost.toLocaleString()} Ink</button>` : `<a class="btn btn-primary" href="#/ink" id="gsGet">Not enough Ink · Get more</a>`}
        </div>
      </form>`;
    };
    const repaint = (focusSel) => { paint(); if (focusSel) d.querySelector(focusSel)?.focus(); };

    async function send() {
      const g = gifting.byId(st.pick); if (!g || st.busy) return;
      if (g.vip_only && !vip.isVip()) { d.close(); go('/vip?from=gift'); return; } // the server checks this too
      sfx.prime(); // must happen during the click, before any waiting, or browsers block the sound
      st.busy = true; const btn = d.querySelector('#gsSend'); if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
      try {
        const chapterId = st.target === 'chapter' && chapter ? chapter.id : null;
        await gifting.send({ giftId: g.id, novelId: novel.id, chapterId, anonymous: st.anon, note: g.allows_note ? st.note : '' });
        d.close();
        gfx.play(g.id); sfx.play(g.id);
        toast(`${g.name} sent to ${author.name}${st.anon ? ' anonymously' : ''}`);
        renderShell();
        onSent?.({ gift: g, chapterId });
      } catch (err) { st.busy = false; toast(err.message); repaint('#gsSend'); }
    }

    d.addEventListener('click', (e) => {
      const tgt = e.target.closest('[data-target]'); const tier = e.target.closest('[data-tier]'); const pick = e.target.closest('[data-pick]');
      if (tgt) { st.target = tgt.dataset.target; repaint(`[data-target="${st.target}"]`); return; }
      if (tier) { st.tier = +tier.dataset.tier; st.pick = gifting.tier(st.tier)[0]?.id || st.pick; repaint(`[data-tier="${st.tier}"]`); return; }
      if (pick) { st.pick = pick.dataset.pick; repaint(`[data-pick="${st.pick}"]`); return; }
      if (e.target.closest('#gsSend')) { send(); return; }
      if (e.target.closest('a[href="#/ink"], a[href^="#/vip"]')) d.close();
    });
    d.addEventListener('change', (e) => {
      if (e.target.id === 'gsAnon') { st.anon = e.target.checked; repaint('#gsAnon'); }
      if (e.target.id === 'gsSound') { sfx.set(e.target.checked); if (e.target.checked) { sfx.prime(); sfx.play('ink'); } }
    });
    d.addEventListener('input', (e) => { if (e.target.id === 'gsNote') st.note = e.target.value; });
    d.addEventListener('submit', (e) => { if (e.submitter?.value !== 'cancel') e.preventDefault(); }); // Enter in the note field must not close the sheet
    d.addEventListener('close', () => d.remove());
    paint(); d.showModal();
    d.querySelector(`[data-pick="${st.pick}"]`)?.focus();
  }

  /* Gift animations. The sender sees them; nothing ever stays over the text.
     With "reduce motion" switched on, the icon just shows for a moment instead. */
  const GIFT_MS = { ribbon: 1100, ink: 1200, postit: 1300, tea: 2200, candle: 2600, cat: 2600, typewriter: 3200, star: 2600, crown: 3000, aurora: 4200, dragon: 4600, phoenix: 5000,
    vip_bookmark: 1800, vip_seal: 2400, vip_quill: 3000, vip_edition: 4200, vip_library: 5000 };
  const gfx = {
    reduced: () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    bits: (cls, n, style) => Array.from({ length: n }, (_, i) => `<i class="${cls}" style="${style(i, n)}"></i>`).join(''),
    extras(id) {
      const r = (a, b) => (a + Math.random() * (b - a)).toFixed(2);
      const colors = ['#CC1531', '#F5C542', '#3445E6', '#14B8A6', '#F97316', '#A78BFA'];
      switch (id) {
        case 'ink': return '<i class="gfx-ring"></i><i class="gfx-ring r2"></i>';
        case 'tea': return gfx.bits('gfx-steam', 3, (i) => `--x:${-30 + i * 30}px;--d:${0.5 + i * 0.18}s`);
        case 'candle': return '<i class="gfx-glow"></i>';
        case 'cat': return '<i class="gfx-z">z</i><i class="gfx-z z2">z</i>';
        case 'typewriter': return '<span class="gfx-type" id="gfxType"></span>';
        case 'star': return gfx.bits('gfx-spark', 16, (i, n) => { const p = i / n; return `left:${(84 - 74 * p).toFixed(1)}vw;top:${(8 + 72 * p).toFixed(1)}vh;--d:${(0.15 + p * 1.5).toFixed(2)}s`; });
        case 'crown': return gfx.bits('gfx-burst', 12, (i, n) => `--a:${Math.round((360 / n) * i)}deg;--d:1.15s`);
        case 'aurora': return '<i class="gfx-band b1"></i><i class="gfx-band b2"></i><i class="gfx-band b3"></i>' + gfx.bits('gfx-twinkle', 14, () => `left:${r(4, 96)}vw;top:${r(4, 40)}vh;--d:${r(0, 2)}s`);
        case 'dragon': return gfx.bits('gfx-conf', 34, () => `left:${r(10, 95)}vw;--d:${r(0.8, 2.6)}s;--c:${colors[Math.floor(Math.random() * colors.length)]};--r:${r(-200, 200)}deg`);
        case 'vip_bookmark': return '<i class="gfx-vipglow"></i>' + gfx.bits('gfx-vipspark', 10, () => `left:${r(38, 62)}vw;top:${r(10, 34)}vh;--d:${r(0.6, 1.4)}s`);
        case 'vip_seal': return '<i class="gfx-vipring"></i><i class="gfx-vipring r2"></i>' + gfx.bits('gfx-burst gfx-burst-vip', 14, (i, n) => `--a:${Math.round((360 / n) * i)}deg;--d:.75s`);
        case 'vip_quill': return '<svg class="gfx-flourish" viewBox="0 0 900 200" preserveAspectRatio="none"><path d="M20 140c80-80 140 40 220-20s120-60 200 0 140 40 220-30 140 10 220 20"/></svg>' + gfx.bits('gfx-vipspark', 12, (i, n) => `left:${(8 + (84 * i) / n).toFixed(1)}vw;top:${r(26, 40)}vh;--d:${(0.2 + (1.6 * i) / n).toFixed(2)}s`);
        case 'vip_edition': return '<i class="gfx-vipglow big"></i>' + gfx.bits('gfx-page', 8, () => `left:${r(30, 70)}vw;--d:${r(1.2, 2.2)}s;--x:${r(-120, 120)}px;--r:${r(-160, 160)}deg`);
        case 'vip_library': return '<i class="gfx-shelf l"></i><i class="gfx-shelf r"></i>' + gfx.bits('gfx-twinkle gfx-twinkle-gold', 18, () => `left:${r(20, 80)}vw;top:${r(6, 60)}vh;--d:${r(1, 2.6)}s`);
        case 'phoenix': return gfx.bits('gfx-ember', 30, () => `left:${r(30, 70)}vw;--d:${r(0, 1.4)}s;--x:${r(-60, 60)}px`) + gfx.bits('gfx-feather', 18, () => `left:${r(15, 85)}vw;--d:${r(3.4, 4.2)}s;--x:${r(-80, 80)}px;--r:${r(-90, 90)}deg`);
        default: return '';
      }
    },
    play(id) {
      const g = gifting.byId(id); if (!g) return;
      $$('.gfx, .gfx-skip').forEach((x) => x.remove());
      const reduced = gfx.reduced();
      const el = document.createElement('div');
      el.className = `gfx gfx-t${g.tier} ${reduced ? 'gfx-still' : 'gfx-' + id}`;
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = `${g.tier === 4 && !reduced ? '<i class="gfx-dim"></i>' : ''}${reduced ? '' : gfx.extras(id)}<div class="gfx-art">${giftSvg(id, 200)}</div>`;
      document.body.appendChild(el);
      let skip = null, typer = null;
      const end = () => { clearTimeout(timer); clearInterval(typer); el.remove(); skip?.remove(); };
      const timer = setTimeout(end, reduced ? 1400 : GIFT_MS[id] || 2000);
      if (g.tier === 4 && !reduced) {
        skip = document.createElement('button'); skip.type = 'button'; skip.className = 'gfx-skip'; skip.textContent = 'Skip';
        skip.addEventListener('click', end); el.addEventListener('click', end); document.body.appendChild(skip);
      }
      if (id === 'typewriter' && !reduced) {
        const text = 'THANK YOU!'; let i = 0; const out = $('#gfxType');
        setTimeout(() => { typer = setInterval(() => { out.textContent = text.slice(0, ++i); if (i >= text.length) clearInterval(typer); }, 160); }, 250);
      }
    },
  };

  /* Gift sounds, made in the browser with Web Audio (no sound files to license or download).
     Off until the reader switches them on in the gift sheet. Replace with real recordings later if you like. */
  const sfx = {
    ctx: null, out: null, buf: null,
    on() { try { return localStorage.getItem('sfb.giftSound') === 'on'; } catch { return false; } },
    set(v) { try { localStorage.setItem('sfb.giftSound', v ? 'on' : 'off'); } catch {} },
    prime() {
      if (!sfx.on()) return null;
      if (!sfx.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
        sfx.ctx = new AC(); sfx.out = sfx.ctx.createGain(); sfx.out.gain.value = 0.7; sfx.out.connect(sfx.ctx.destination);
      }
      if (sfx.ctx.state === 'suspended') sfx.ctx.resume();
      return sfx.ctx;
    },
    env(g, t, dur, vol, attack) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); },
    tone(f, t, dur, { type = 'sine', vol = 0.1, to = null, attack = 0.006 } = {}) {
      const a = sfx.ctx, o = a.createOscillator(), g = a.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
      sfx.env(g, t, dur, vol, Math.min(attack, dur / 2)); o.connect(g).connect(sfx.out); o.start(t); o.stop(t + dur + 0.05);
    },
    noise(t, dur, { freq = 1500, to = null, vol = 0.1, type = 'bandpass', q = 1 } = {}) {
      const a = sfx.ctx;
      if (!sfx.buf) { sfx.buf = a.createBuffer(1, a.sampleRate, a.sampleRate); const ch = sfx.buf.getChannelData(0); for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1; }
      const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
      s.buffer = sfx.buf; s.loop = true; f.type = type; f.Q.value = q;
      f.frequency.setValueAtTime(freq, t); if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
      sfx.env(g, t, dur, vol, Math.min(0.01, dur / 3)); s.connect(f).connect(g).connect(sfx.out); s.start(t); s.stop(t + dur + 0.05);
    },
    purr(t, dur) {
      const a = sfx.ctx, o = a.createOscillator(), lp = a.createBiquadFilter(), am = a.createGain(), lfo = a.createOscillator(), depth = a.createGain(), g = a.createGain();
      o.type = 'sawtooth'; o.frequency.value = 52; lp.type = 'lowpass'; lp.frequency.value = 280;
      am.gain.value = 0.5; lfo.frequency.value = 24; depth.gain.value = 0.5; lfo.connect(depth).connect(am.gain);
      sfx.env(g, t, dur, 0.22, 0.3); o.connect(lp).connect(am).connect(g).connect(sfx.out);
      o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
    },
    play(id) { const a = sfx.prime(); if (!a) return; try { (SOUNDS[id] || noop)(a.currentTime + 0.03); } catch {} },
  };
  const SOUNDS = {
    ribbon: (t) => sfx.noise(t, 0.4, { freq: 2600, to: 1200, vol: 0.08 }),
    ink: (t) => { sfx.tone(1100, t, 0.12, { to: 380, vol: 0.18 }); sfx.tone(700, t + 0.1, 0.25, { to: 300, vol: 0.05 }); },
    postit: (t) => { sfx.noise(t, 0.2, { freq: 4000, vol: 0.06, type: 'highpass' }); sfx.noise(t + 0.22, 0.05, { freq: 900, vol: 0.2 }); },
    tea: (t) => { sfx.noise(t, 0.7, { freq: 700, to: 1500, vol: 0.07, type: 'lowpass' }); sfx.tone(2600, t + 0.8, 0.45, { type: 'triangle', vol: 0.08 }); sfx.tone(3900, t + 0.8, 0.3, { vol: 0.04 }); },
    candle: (t) => { sfx.noise(t, 0.14, { freq: 3200, vol: 0.18, type: 'highpass' }); for (let i = 0; i < 9; i++) sfx.noise(t + 0.3 + i * 0.17 + Math.random() * 0.08, 0.03, { freq: 2000, vol: 0.05 }); },
    cat: (t) => sfx.purr(t, 2),
    typewriter: (t) => { for (let i = 0; i < 10; i++) sfx.noise(t + 0.25 + i * 0.16, 0.035, { freq: 3500, vol: 0.14 }); sfx.tone(1760, t + 2.05, 0.9, { vol: 0.12 }); sfx.tone(2637, t + 2.05, 0.6, { vol: 0.04 }); },
    star: (t) => { sfx.tone(500, t, 1.3, { to: 1800, vol: 0.05, type: 'triangle' }); sfx.noise(t, 1.3, { freq: 1500, to: 6000, vol: 0.04 }); [2093, 2637, 3136].forEach((f, i) => sfx.tone(f, t + 1.35 + i * 0.07, 0.6, { vol: 0.06 })); },
    crown: (t) => { sfx.tone(523, t + 0.5, 0.35, { type: 'sawtooth', vol: 0.05 }); sfx.tone(784, t + 0.85, 0.6, { type: 'sawtooth', vol: 0.05 }); sfx.tone(3136, t + 1.5, 0.5, { vol: 0.05 }); },
    aurora: (t) => [220, 277, 330, 440].forEach((f) => sfx.tone(f, t, 3.8, { vol: 0.035, attack: 1.2 })),
    dragon: (t) => { for (let i = 0; i < 4; i++) sfx.noise(t + i * 0.12, 0.08, { freq: 2500, vol: 0.06 }); for (let i = 0; i < 5; i++) sfx.noise(t + 0.8 + i * 0.5, 0.25, { freq: 400, vol: 0.1, type: 'lowpass' }); sfx.tone(110, t + 2.3, 0.7, { type: 'sawtooth', to: 80, vol: 0.06 }); },
    vip_bookmark: (t) => { sfx.noise(t, 0.35, { freq: 2600, to: 1400, vol: 0.07 }); sfx.tone(1318, t + 0.5, 0.5, { vol: 0.08 }); sfx.tone(1760, t + 0.62, 0.8, { vol: 0.06 }); },
    vip_seal: (t) => { sfx.tone(150, t + 0.35, 0.3, { to: 60, vol: 0.25 }); sfx.noise(t + 0.35, 0.12, { freq: 500, vol: 0.18, type: 'lowpass' }); sfx.noise(t + 0.5, 0.8, { freq: 5000, vol: 0.03, type: 'highpass' }); sfx.tone(523, t + 0.65, 0.6, { type: 'triangle', vol: 0.06 }); sfx.tone(784, t + 0.75, 0.7, { type: 'triangle', vol: 0.05 }); },
    vip_quill: (t) => { for (let i = 0; i < 11; i++) sfx.noise(t + 0.1 + i * 0.14, 0.07, { freq: 3800 + (i % 3) * 500, vol: 0.09, q: 2 }); [784, 988, 1175, 1568].forEach((f, i) => sfx.tone(f, t + 1.75 + i * 0.08, 0.6, { vol: 0.06 })); },
    vip_edition: (t) => { sfx.tone(80, t + 0.4, 0.4, { to: 50, vol: 0.25 }); sfx.noise(t + 0.9, 0.5, { freq: 1800, vol: 0.06 }); [262, 330, 392, 523].forEach((f) => sfx.tone(f, t + 1.1, 2.2, { type: 'triangle', vol: 0.035, attack: 0.4 })); },
    vip_library: (t) => { [262, 330, 392, 523, 659, 784].forEach((f, i) => sfx.tone(f, t + i * 0.12, 0.5, { type: 'triangle', vol: 0.06 })); [262, 392, 523, 659].forEach((f) => sfx.tone(f, t + 0.8, 3, { vol: 0.03, attack: 0.8 })); [2093, 2637, 3136].forEach((f, i) => sfx.tone(f, t + 1.6 + i * 0.1, 0.9, { vol: 0.04 })); },
    phoenix: (t) => { sfx.noise(t, 1.7, { freq: 300, to: 2500, vol: 0.09, type: 'lowpass' }); sfx.tone(1200, t + 1.7, 0.5, { to: 1900, vol: 0.07, type: 'triangle' }); [1568, 2093, 2637, 3136, 4186].forEach((f, i) => sfx.tone(f, t + 2.4 + i * 0.09, 0.5, { vol: 0.04 })); },
  };

  /* 6o. VIP look (Settings) ------------------------------------------------------
     Everyone sees the options; choosing one without VIP opens the VIP page. The server checks again on save. */
  function paintVipLook(me, host) {
    if (!host) return;
    const f = vip.flairOf(me) || {};
    const look = { name_color: f.name_color || null, frame_id: f.frame_id || 'none', banner_id: f.banner_id || 'none' };
    const opt = (key, v, label, extra = '', locked = false) => `<button type="button" class="vl-opt" data-vl="${key}" data-v="${v}" aria-pressed="${(look[key] || '') === v || (!look[key] && v === '')}" ${locked ? 'aria-disabled="true" title="Unlocks at a higher loyalty level"' : ''}>${extra}${esc(label)}${locked ? '<svg class="vl-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" role="img" aria-label="Locked"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>' : ''}</button>`;
    const paint = () => {
      host.innerHTML = `
        <div class="vl-grp"><div class="set-t" id="vlColor">Name color</div><div class="vl-opts" role="group" aria-labelledby="vlColor">${opt('name_color', '', 'Default')}${VIP_NAME_COLORS.map(([v, l]) => opt('name_color', v, l, `<span class="vl-dot nc-bg-${v}"></span>`)).join('')}</div><p class="hint">Red is kept for the official account and moderators.</p></div>
        <div class="vl-grp"><div class="set-t" id="vlFrame">Avatar frame</div><div class="vl-opts" role="group" aria-labelledby="vlFrame">${VIP_FRAMES.map(([v, l]) => opt('frame_id', v, l, `<span class="avatar vl-av${v === 'none' ? '' : ' fr-' + v}" aria-hidden="true">${esc(initials(me.name))}</span>`, vip.isVip() && !vip.canUseFrame(v))).join('')}</div><p class="hint">Frames unlock as your VIP loyalty level grows. Only you can see your level.</p></div>
        <div class="vl-grp"><div class="set-t" id="vlBanner">Profile banner</div><div class="vl-opts" role="group" aria-labelledby="vlBanner">${VIP_BANNERS.map(([v, l]) => opt('banner_id', v, l, `<span class="vl-bn${v === 'none' ? '' : ' bn-' + v}" aria-hidden="true"></span>`)).join('')}</div></div>
        <div class="vl-grp"><div class="set-t">Reading themes</div><p class="hint">Midnight and Forest are in the text settings (Aa) when you read a chapter.</p></div>
        <div class="vl-preview" aria-label="Preview"><span class="avatar${look.frame_id !== 'none' ? ' fr-' + esc(look.frame_id) : ''}" aria-hidden="true">${esc(initials(me.name))}</span><b>${look.name_color ? `<span class="nc nc-${esc(look.name_color)}">${esc(me.name)}</span>` : esc(me.name)}${me.official ? OFFICIAL_BADGE : '<span class="vip-tag">VIP</span>'}</b></div>
        <button type="button" class="btn btn-primary btn-sm" id="vlSave">Save look</button>`;
    };
    paint();
    host.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-vl]');
      if (b) {
        if (!vip.isVip()) { go('/vip?from=look'); return; }
        if (b.getAttribute('aria-disabled') === 'true') { toast('That frame unlocks at a higher loyalty level.'); return; }
        look[b.dataset.vl] = b.dataset.v || null; paint(); host.querySelector(`[data-vl="${b.dataset.vl}"][data-v="${b.dataset.v}"]`)?.focus(); return;
      }
      const save = e.target.closest('#vlSave'); if (!save) return;
      if (!vip.isVip()) { go('/vip?from=look'); return; }
      save.disabled = true; save.textContent = 'Saving…';
      try { await vip.saveLook(look); toast('Look saved'); renderShell(); } catch (err) { toast(err.message); }
      save.disabled = false; save.textContent = 'Save look';
    });
  }

  /* 6p. VIP page -------------------------------------------------------------- */
  const VIP_FROM = {
    gift: 'That gift is for VIP members.',
    look: 'Name colors, avatar frames and banners are part of VIP.',
    theme: 'That reading theme is part of VIP.',
  };
  route('/vip', async ({ app, query, stale }) => {
    setTitle('VIP');
    const status = new URLSearchParams(location.search).get('vip'); // set by Stripe's return link
    if (status) history.replaceState(null, '', location.pathname + location.hash);
    if (!vip.ready) { app.innerHTML = '<div class="page"><h1>VIP is coming soon</h1><p class="muted">VIP memberships aren’t open yet. Nothing can be bought right now, and you haven’t been charged for anything.</p><a class="btn btn-ghost btn-sm" href="#/browse">Browse series</a></div>'; return; }
    const me = auth.current();
    const paint = () => {
      const s = vip.me || {}; const official = vip.isOfficial(); const member = vip.isVip() && !official;
      const renew = s.current_period_end ? new Date(s.current_period_end).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) : '';
      const graceDays = s.in_grace && s.grace_ends_at ? Math.max(0, Math.ceil((new Date(s.grace_ends_at) - Date.now()) / DAY)) : 0;
      const vipGifts = gifting.ready ? gifting.catalog.filter((g) => g.vip_only) : [];
      const card = official
        ? `<div class="vip-price"><b>Official account</b><p>You have full VIP access. Your profile shows the Official badge instead of VIP.</p></div>`
        : member
          ? `<div class="vip-price"><b>You’re VIP</b><p>${renew ? (s.cancel_at_period_end ? `Your VIP ends on ${esc(renew)}.` : `Renews on ${esc(renew)}.`) : 'Thanks for supporting Stories From Beyond.'}</p><button type="button" class="btn btn-ghost btn-block" id="vipManage">Manage subscription</button><a class="vip-sub-link" href="#/settings">Change your VIP look</a></div>`
          : `<div class="vip-price"><b>${VIP_PRICE}<span>/ month</span></b><p>Cancel anytime.</p><button type="button" class="btn btn-primary btn-block" id="vipJoin">${me ? (s.in_grace ? 'Rejoin VIP' : 'Become a VIP') : 'Log in to join'}</button></div>`;
      host.innerHTML = `
        ${status === 'paid' ? `<div class="pub-state live" id="vipStatus" role="status">${vip.isVip() ? 'Welcome to VIP! Your 800 Ink is on its way.' : 'Payment received. Turning on your VIP…'}</div>` : status === 'canceled' ? '<div class="pub-state" role="status">Checkout canceled. You weren’t charged.</div>' : ''}
        ${query.from && VIP_FROM[query.from] && !vip.isVip() ? `<div class="pub-state" role="status">${esc(VIP_FROM[query.from])}</div>` : ''}
        <header class="vip-hero">
          <div class="vip-hero-t"><span class="vip-kicker">${ICON_VIP}VIP membership</span><h1>Read more. Gift more. Stand out.</h1><p class="lead">A monthly Ink drop, gifts only VIP members can send, and a profile that’s all yours.</p></div>
          ${card}
        </header>
        ${s.in_grace && !vip.isVip() ? `<div class="vip-grace" role="status"><b>Your VIP ended. Your level is safe for ${graceDays} more ${graceDays === 1 ? 'day' : 'days'}.</b><span>Rejoin before then to keep your loyalty level and your look. After that, your level resets.</span></div>` : ''}
        <ul class="vip-perks">
          <li><span class="vp-ico vp-ink">${ICON_DROP}</span><b>800 Ink every month</b><span>Added each time your membership renews. Ink never expires.</span></li>
          <li><span class="vp-ico">${ICON_VIP}</span><b>VIP gifts</b><span>Five gold-and-purple gifts with their own animations and sounds, one in every tier.</span></li>
          <li><span class="vp-ico vp-plus">+10%</span><b>Bonus Ink on big packs</b><span>An extra 10% on the ${money(1999)} and ${money(4999)} packs, on top of their normal bonus.</span></li>
          <li><span class="vp-ico"><span class="avatar fr-gold" aria-hidden="true">${esc(initials(me?.name || 'You'))}</span></span><b>Your look</b><span>Name color, avatar frame, profile banner and two VIP reading themes.</span></li>
          <li><span class="vp-ico">★</span><b>Loyalty levels</b><span>Your level grows the longer you stay and unlocks new frames. Only you can see it.</span></li>
        </ul>
        ${vipGifts.length ? `<section class="vip-gifts"><div class="section-head"><h2>VIP gifts</h2><span class="muted small">Tap one to preview it</span></div>
          <div class="vip-gift-row">${vipGifts.map((g) => `<button type="button" class="vg" data-preview="${esc(g.id)}"><span class="gs-art tile-vip">${giftSvg(g.id, 56)}</span><b>${esc(g.name)}</b><span>${g.cost.toLocaleString()} Ink</span></button>`).join('')}</div></section>` : ''}
        ${member || (s.in_grace && !vip.isVip()) ? `<section class="vip-levels"><div class="section-head"><h2>Your loyalty level</h2><span class="muted small">Only you can see this</span></div>
          <ol>${VIP_LEVELS.map(([id, label, months, when]) => `<li class="${(s.loyalty_months || 0) >= months ? 'reached' : ''} ${s.level === id ? 'current' : ''}"><span class="avatar fr-${id}" aria-hidden="true">${months}</span><b>${label}</b><span>${when} · ${label} frame</span></li>`).join('')}</ol></section>` : ''}
        <section class="card ink-rules"><h2>Good to know</h2><ul>
          <li>Your 800 Ink arrives once per paid month. Ink never expires.</li>
          <li>If you cancel, you keep VIP until the end of the month you paid for. After that you have 2 weeks to rejoin and keep your level.</li>
          <li>Your look stays saved and comes back when you rejoin.</li>
          <li>VIP never boosts reviews or rankings. Every reader counts the same.</li>
          <li>Nobody else can see how long you’ve been a member.</li>
          <li>Payments are handled by Stripe. Stories From Beyond never sees your card details.</li>
        </ul></section>`;
    };
    app.innerHTML = '<div class="vip-page" id="vipPage"></div>'; const host = $('#vipPage');
    paint();

    host.addEventListener('click', async (e) => {
      const pv = e.target.closest('[data-preview]');
      if (pv) { sfx.prime(); gfx.play(pv.dataset.preview); sfx.play(pv.dataset.preview); return; }
      const join = e.target.closest('#vipJoin');
      if (join) {
        if (!requireAuth('/vip')) return;
        join.disabled = true; join.textContent = 'Opening checkout…';
        try { await vip.checkout(); } catch (err) { toast(err.message); join.disabled = false; join.textContent = 'Become a VIP'; }
        return;
      }
      const manage = e.target.closest('#vipManage');
      if (manage) { manage.disabled = true; try { await vip.portal(); } catch (err) { toast(err.message); manage.disabled = false; } }
    });

    if (status === 'paid' && !vip.isVip()) {
      let stopped = false; cleanup = () => { stopped = true; };
      for (let i = 0; i < 10 && !stopped; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        if (stopped || stale()) return;
        await vip.load().catch(noop);
        if (vip.isVip()) { await gifting.refreshWallet().catch(noop); if (stopped || stale()) return; paint(); $('#vipStatus').textContent = 'Welcome to VIP! Your 800 Ink is on its way.'; renderShell(); return; }
      }
      if (!stopped && $('#vipStatus')) $('#vipStatus').textContent = 'Your payment went through. VIP can take a minute to turn on. Refresh this page shortly.';
    }
  });

  /* 6n. Ink page --------------------------------------------------------------- */
  route('/ink', async ({ app }) => {
    setTitle('Ink');
    if (!gifting.ready) { app.innerHTML = '<div class="page"><h1>Gifts are coming soon</h1><p class="muted">Sending gifts to writers isn’t open yet. Nothing can be bought right now, and you haven’t been charged for anything.</p><a class="btn btn-ghost btn-sm" href="#/browse">Browse series</a></div>'; return; }
    if (!requireAuth('/ink')) return;
    const status = new URLSearchParams(location.search).get('ink'); // set by Stripe's return link
    if (status) history.replaceState(null, '', location.pathname + location.hash);
    if (!gifting.ready) { app.innerHTML = '<div class="page"><h1>Gifts are coming soon</h1><p class="muted">Sending gifts to writers isn’t open yet. Nothing can be bought right now, and you haven’t been charged for anything.</p><a class="btn btn-ghost btn-sm" href="#/browse">Browse series</a></div>'; return; }
    await gifting.refreshWallet();
    app.innerHTML = `<div class="ink-page">
      <header class="studio-head"><div><h1>Ink</h1><p class="lead">Ink is how you send gifts to stories on Stories From Beyond. Gifts support the site.</p></div>
        <div class="ink-balance"><span>Your balance</span><b id="inkBal">${ICON_DROP}${gifting.ink.toLocaleString()}</b></div></header>
      ${status === 'paid' ? '<div class="pub-state live" id="inkStatus" role="status">Payment received. Adding your Ink…</div>' : status === 'canceled' ? '<div class="pub-state" role="status">Checkout canceled. You weren’t charged.</div>' : ''}
      ${vip.isVip() ? `<div class="vip-note" role="status">${ICON_VIP}<span><b>VIP bonus active.</b> You get an extra 10% Ink on the ${gifting.packs.filter((p) => p.price_cents >= VIP_PACK_MIN_CENTS).map((p) => money(p.price_cents)).join(' and ')} ${gifting.packs.filter((p) => p.price_cents >= VIP_PACK_MIN_CENTS).length === 1 ? 'pack' : 'packs'}.</span></div>` : ''}
      <ul class="ink-packs">${gifting.packs.map((p) => {
        const base = Math.round(p.price_cents / 100) * 100; const bonus = vip.packBonus(p); const total = p.ink + bonus;
        const was = bonus ? p.ink : p.ink > base ? base : null;
        return `<li class="${bonus ? 'vip-pack' : ''}">
        <span class="ink-pack-art">${giftSvg('ink', 48)}</span>
        <span class="ink-amt">${was ? `<s class="ink-was">${was.toLocaleString()}</s>` : ''}${total.toLocaleString()} Ink</span>
        <span class="ink-label">${p.label ? `<span class="badge badge-up">${esc(p.label)}</span>` : ''}${bonus ? '<span class="badge badge-vip">+10% VIP</span>' : vip.ready && !vip.isVip() && p.price_cents >= VIP_PACK_MIN_CENTS ? '<a class="ink-vip-hint" href="#/vip">+10% more with VIP</a>' : ''}</span>
        <button class="btn btn-primary btn-block" data-pack="${esc(p.id)}">${money(p.price_cents)}</button></li>`;
      }).join('')}</ul>
      <section class="card ink-rules"><h2>Good to know</h2><ul>
        <li>Ink can only be spent on gifts. It has no cash value and can’t be cashed out or transferred.</li>
        <li>An Ink pack can be refunded within 14 days if none of it has been spent. Email <a href="mailto:storiesfrombeyondofficial@gmail.com">storiesfrombeyondofficial@gmail.com</a>.</li>
        <li>Spent Ink can’t be refunded. Unspent Ink is removed if you delete your account.</li>
        <li>You can buy up to $100 of Ink in 24 hours.</li>
        ${vip.ready ? '<li>VIP bonus Ink is added on its own, a moment after your pack’s Ink arrives.</li>' : ''}
        <li>Payments are handled by Stripe. Stories From Beyond never sees your card details.</li>
      </ul></section></div>`;

    $$('[data-pack]', app).forEach((b) => b.addEventListener('click', async () => {
      const label = b.textContent; $$('[data-pack]', app).forEach((x) => { x.disabled = true; }); b.textContent = 'Opening checkout…';
      try { await gifting.checkout(b.dataset.pack); } catch (err) { toast(err.message); $$('[data-pack]', app).forEach((x) => { x.disabled = false; }); b.textContent = label; }
    }));

    if (status === 'paid') {
      let stopped = false; cleanup = () => { stopped = true; };
      for (let i = 0; i < 10 && !stopped; i++) {
        const last = await gifting.lastPurchase().catch(() => null);
        if (last?.status === 'paid') {
          await gifting.refreshWallet(); if (stopped) return;
          $('#inkBal').innerHTML = `${ICON_DROP}${gifting.ink.toLocaleString()}`;
          $('#inkStatus').textContent = `${last.ink.toLocaleString()} Ink added. Your balance is ${gifting.ink.toLocaleString()} Ink.`;
          renderShell(); return;
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
      if (!stopped) $('#inkStatus').textContent = 'Your payment went through. Ink can take a minute to arrive. Refresh this page shortly.';
    }
  });

  /* Boot --------------------------------------------------------------------- */
  async function init() {
    $('#app').innerHTML = '<div class="page"><p class="muted">Loading stories…</p></div>';
    // What the email link put in the address bar: sign-up confirmation, password reset, or an error like an expired link.
    const recovery = /type=recovery/.test(BOOT_HASH);
    const authErr = /error_description=([^&]+)/.exec(BOOT_HASH);
    const fromEmail = /access_token=|error_description=|type=(signup|recovery|magiclink|email_change|invite)/.test(BOOT_HASH);
    try {
      const { data } = await sb.auth.getSession(); // also finishes an email-link login
      sessionUid = data.session?.user?.id || null;
      await sb.rpc('release_due_chapters').then(noop, noop); // publish anything whose scheduled time has passed
      await loadAll();
      if (data.session) await ensureProfile(data.session.user);
    } catch (err) {
      console.error(err);
      $('#app').innerHTML = `<div class="page"><h1>Couldn’t load stories</h1><p class="muted">Something went wrong reaching the server. Check your connection and reload the page.</p><button class="btn btn-sm" onclick="location.reload()">Reload</button></div>`;
      return;
    }
    if (fromEmail) {
      let target = '#/';
      if (recovery && sessionUid) target = '#/reset-password';
      else if (authErr) {
        const msg = decodeURIComponent(authErr[1].replace(/\+/g, ' '));
        if (/expired|invalid/i.test(msg)) target = recovery || /recovery|reset/i.test(BOOT_HASH) ? '#/forgot?expired=1' : '#/login';
        setTimeout(() => toast(/expired|invalid/i.test(msg) ? 'That email link expired or was already used.' : msg), 300);
      } else if (sessionUid) setTimeout(() => toast('Email confirmed. You are logged in.'), 300);
      history.replaceState(null, '', location.pathname + location.search + target);
    }
    sb.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY' && parseHash().path !== '/reset-password') go('/reset-password');
      if (event === 'SIGNED_OUT' && sessionUid) { sessionUid = null; loadAll().then(render, noop); }
    });
    window.addEventListener('unhandledrejection', (e) => toast(e.reason?.message || 'Something went wrong. Try again.'));
    $('#searchForm').addEventListener('submit', (e) => { e.preventDefault(); const q = $('#searchInput').value.trim(); go(q ? `/browse?q=${encodeURIComponent(q)}` : '/browse'); });
    // Any element with data-report="type" opens the report window (series, chapters, comments, reviews, profiles).
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-report]'); if (!b) return;
      e.preventDefault(); openReportDialog({ type: b.dataset.report, id: b.dataset.reportId, label: b.dataset.reportLabel });
    });
    window.addEventListener('hashchange', render);
    // Coming back from Stripe (or any other site) with the Back button can show a frozen copy of the page,
    // with buttons still stuck on "Opening checkout…". Draw the page again so everything works.
    window.addEventListener('pageshow', (e) => { if (e.persisted) render(); });
    initAccountMenu();
    theme.apply();
    window.addEventListener('storage', (e) => { if (e.key === THEME_KEY) theme.apply(); }); // theme changed in another tab
    if (!location.hash) location.hash = '#/';
    render();
  }
  init();
})();

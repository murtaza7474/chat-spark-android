// Chat Spark data layer.
//
// Two backends, one API:
//  - LOCAL (default, no keys needed): everything is stored on this phone
//    in AsyncStorage. Two accounts created on the SAME phone can message
//    each other, which is how you test immediately. It cannot reach a
//    second phone.
//  - SUPABASE (when EXPO_PUBLIC_SUPABASE_URL + ANON_KEY are set): the
//    same calls go to Supabase Postgres + Realtime, so two phones can
//    message each other. Messages are still encrypted on-device first.
//
// Passwords: demo-grade SHA-256(salt + password) stored in the profiles
// table / local DB. This is NOT production password storage (no
// bcrypt/argon2, no server-side verification). Do not reuse a password
// you use anywhere else.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { toByteArray } from 'base64-js';
import { getSupabase, SUPABASE_URL, supabaseConfigured } from './supabase';
import { hashPassword, randomSalt, encryptFor } from './crypto';
import type {
  BackendMode,
  ChatData,
  ChatMessage,
  ConversationSummary,
  PublicUser,
} from './types';

const DB_KEY = 'chat-spark-db-v1';
const SESSION_KEY = 'chat-spark-session-v1';
const SETTINGS_KEY = 'chat-spark-settings-v1';

export interface AppSettings {
  /** In-app notification banner when a message arrives. Default true. */
  inAppNotifications: boolean;
}

const DEFAULT_SETTINGS: AppSettings = { inAppNotifications: true };

export interface Session {
  username: string;
  token: string;
}

interface LocalUser {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  /** Local-mode photo: a data URL (base64 JPEG) stored on this phone. */
  avatarUrl?: string;
  publicKeyJwk: string;
  passwordHash: string;
  passwordSalt: string;
  online: boolean;
  lastSeenAt: string | null;
  createdAt: string;
}

interface LocalConversation {
  id: string;
  userA: string;
  userB: string;
  disappearingSeconds: number | null;
  mutedBy: string[];
  createdAt: string;
}

interface LocalMessage extends ChatMessage {
  senderUsername: string;
}

interface LocalDb {
  users: LocalUser[];
  conversations: LocalConversation[];
  messages: LocalMessage[];
  typing: { conversationId: string; username: string; updatedAt: string }[];
  blocks: { blocker: string; blocked: string }[];
  demoSeededFor: string[];
}

function emptyDb(): LocalDb {
  return { users: [], conversations: [], messages: [], typing: [], blocks: [], demoSeededFor: [] };
}

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function otherOf(c: LocalConversation, me: string): string {
  return c.userA === me ? c.userB : c.userA;
}

function toPublic(u: LocalUser): PublicUser {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    bio: u.bio,
    avatarUrl: u.avatarUrl ?? null,
    publicKeyJwk: u.publicKeyJwk,
    online: u.online,
    lastSeenAt: u.lastSeenAt,
  };
}

function isBlocked(db: LocalDb, a: string, b: string): boolean {
  return db.blocks.some((x) => (x.blocker === a && x.blocked === b) || (x.blocker === b && x.blocked === a));
}

export class ChatStore {
  mode: BackendMode = supabaseConfigured ? 'supabase' : 'local';
  private listeners = new Set<() => void>();
  private realtimeUnsub: (() => void) | null = null;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  notify = (): void => {
    this.listeners.forEach((fn) => fn());
  };

  startRealtime(): void {
    if (this.mode !== 'supabase' || this.realtimeUnsub) return;
    const sb = getSupabase();
    if (!sb) return;
    try {
      const channel = sb
        .channel('chat-spark')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => this.notify())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'typing' }, () => this.notify())
        .subscribe();
      this.realtimeUnsub = () => {
        void sb.removeChannel(channel);
      };
    } catch {
      // Polling in App.tsx is the fallback; realtime is a bonus.
    }
  }

  // ---------- local DB ----------

  private async loadDb(): Promise<LocalDb> {
    try {
      const raw = await AsyncStorage.getItem(DB_KEY);
      if (!raw) return emptyDb();
      const parsed = JSON.parse(raw) as LocalDb;
      return { ...emptyDb(), ...parsed };
    } catch {
      return emptyDb();
    }
  }

  private async saveDb(db: LocalDb): Promise<void> {
    await AsyncStorage.setItem(DB_KEY, JSON.stringify(db));
    this.notify();
  }

  private purgeExpired(db: LocalDb): void {
    const now = Date.now();
    db.messages = db.messages.filter((m) => !m.expiresAt || new Date(m.expiresAt).getTime() > now);
  }

  // ---------- settings (on this phone only) ----------

  async getSettings(): Promise<AppSettings> {
    try {
      const raw = await AsyncStorage.getItem(SETTINGS_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  async setSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const next = { ...(await this.getSettings()), ...patch };
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    return next;
  }

  // ---------- session ----------

  async loadSession(): Promise<Session | null> {
    try {
      const raw = await AsyncStorage.getItem(SESSION_KEY);
      return raw ? (JSON.parse(raw) as Session) : null;
    } catch {
      return null;
    }
  }

  async saveSession(session: Session | null): Promise<void> {
    if (session) await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else await AsyncStorage.removeItem(SESSION_KEY);
  }

  // ---------- auth ----------

  async register(
    username: string,
    password: string,
    displayName: string,
    publicKeyJwk: string,
  ): Promise<{ token: string; user: PublicUser }> {
    if (this.mode === 'supabase') return this.sbRegister(username, password, displayName, publicKeyJwk);
    const db = await this.loadDb();
    if (db.users.some((u) => u.username === username)) throw new Error('That username is already taken.');
    const salt = randomSalt();
    const user: LocalUser = {
      id: uid(),
      username,
      displayName: displayName || username,
      bio: '',
      publicKeyJwk,
      passwordHash: hashPassword(password, salt),
      passwordSalt: salt,
      online: true,
      lastSeenAt: nowIso(),
      createdAt: nowIso(),
    };
    db.users.push(user);
    await this.saveDb(db);
    return { token: `local-${uid()}`, user: toPublic(user) };
  }

  async login(username: string, password: string): Promise<{ token: string; user: PublicUser }> {
    if (this.mode === 'supabase') return this.sbLogin(username, password);
    const db = await this.loadDb();
    const user = db.users.find((u) => u.username === username);
    if (!user || hashPassword(password, user.passwordSalt) !== user.passwordHash) {
      throw new Error('Wrong username or password.');
    }
    user.online = true;
    user.lastSeenAt = nowIso();
    await this.saveDb(db);
    return { token: `local-${uid()}`, user: toPublic(user) };
  }

  async me(username: string): Promise<PublicUser | null> {
    if (this.mode === 'supabase') {
      const sb = getSupabase();
      if (!sb) return null;
      const { data } = await sb.from('profiles').select('*').eq('username', username).maybeSingle();
      return data ? sbUserToPublic(data) : null;
    }
    const db = await this.loadDb();
    const user = db.users.find((u) => u.username === username);
    return user ? toPublic(user) : null;
  }

  async setOnline(username: string, online: boolean): Promise<void> {
    if (this.mode === 'supabase') {
      const sb = getSupabase();
      if (sb) {
        await sb.from('profiles').update({ online, last_seen_at: nowIso() }).eq('username', username);
      }
      return;
    }
    const db = await this.loadDb();
    const user = db.users.find((u) => u.username === username);
    if (user) {
      user.online = online;
      user.lastSeenAt = nowIso();
      await this.saveDb(db);
    }
  }

  async updateProfile(
    username: string,
    patch: { displayName?: string; bio?: string; publicKeyJwk?: string; avatarUrl?: string | null },
  ): Promise<PublicUser> {
    if (this.mode === 'supabase') {
      const sb = getSupabase();
      if (!sb) throw new Error('Supabase is not configured.');
      const update: Record<string, unknown> = {};
      if (patch.displayName !== undefined) update.display_name = patch.displayName;
      if (patch.bio !== undefined) update.bio = patch.bio;
      if (patch.publicKeyJwk !== undefined) update.public_key_jwk = patch.publicKeyJwk;
      // avatar_url needs the migration in supabase/schema.sql to have
      // been run (column + avatars bucket). If it has not, Supabase
      // answers with a "column does not exist" error, which the caller
      // shows — the photo is not silently lost.
      if (patch.avatarUrl !== undefined) update.avatar_url = patch.avatarUrl;
      const { data, error } = await sb.from('profiles').update(update).eq('username', username).select().single();
      if (error || !data) throw new Error(error?.message ?? 'Could not update profile.');
      return sbUserToPublic(data);
    }
    const db = await this.loadDb();
    const user = db.users.find((u) => u.username === username);
    if (!user) throw new Error('Account not found.');
    if (patch.displayName !== undefined) user.displayName = patch.displayName;
    if (patch.bio !== undefined) user.bio = patch.bio;
    if (patch.publicKeyJwk !== undefined) user.publicKeyJwk = patch.publicKeyJwk;
    if (patch.avatarUrl !== undefined) user.avatarUrl = patch.avatarUrl ?? undefined;
    await this.saveDb(db);
    return toPublic(user);
  }

  async removeProfilePhoto(username: string): Promise<PublicUser> {
    return this.updateProfile(username, { avatarUrl: null });
  }

  /**
   * Profile photo: pick → upload → save the URL on the profile.
   * Supabase mode stores the JPEG in the public `avatars` Storage bucket
   * (see supabase/schema.sql — the bucket + avatar_url column must exist;
   * updateProfile surfaces the "column does not exist" error if the
   * migration has not been run yet). Local mode keeps the photo on this
   * phone as a data URL. The upload uses an ArrayBuffer decoded from
   * base64: Supabase's own docs say Blob/File/FormData uploads do not
   * work as intended from React Native.
   */
  async setProfilePhoto(
    username: string,
    asset: { uri: string; base64?: string | null },
  ): Promise<PublicUser> {
    if (!asset.base64) throw new Error('Could not read the photo. Try picking it again.');
    if (this.mode === 'supabase') {
      const sb = getSupabase();
      if (!sb) throw new Error('Supabase is not configured.');
      const bytes = toByteArray(asset.base64);
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const path = `${username}.jpg`;
      const { error } = await sb.storage
        .from('avatars')
        .upload(path, buf, { contentType: 'image/jpeg', upsert: true });
      if (error) throw new Error(error.message);
      // Cache-buster: the path never changes, so a fresh query defeats
      // the image cache on both phones after a photo change.
      const url = `${SUPABASE_URL}/storage/v1/object/public/avatars/${path}?v=${Date.now()}`;
      return this.updateProfile(username, { avatarUrl: url });
    }
    return this.updateProfile(username, { avatarUrl: `data:image/jpeg;base64,${asset.base64}` });
  }

  async searchUsers(query: string, excludeUsername: string): Promise<PublicUser[]> {
    const q = query.trim().replace(/^@/, '').toLowerCase();
    if (q.length < 2) return [];
    if (this.mode === 'supabase') {
      const sb = getSupabase();
      if (!sb) return [];
      const { data } = await sb.from('profiles').select('*').ilike('username', `${q}%`).limit(20);
      return (data ?? []).map(sbUserToPublic).filter((u) => u.username !== excludeUsername);
    }
    const db = await this.loadDb();
    return db.users
      .filter((u) => u.username !== excludeUsername && u.username.toLowerCase().startsWith(q))
      .map(toPublic);
  }

  // ---------- conversations ----------

  async listConversations(username: string): Promise<ConversationSummary[]> {
    if (this.mode === 'supabase') return this.sbListConversations(username);
    const db = await this.loadDb();
    this.purgeExpired(db);
    const mine = db.conversations.filter((c) => c.userA === username || c.userB === username);
    const out: ConversationSummary[] = [];
    for (const c of mine) {
      const otherName = otherOf(c, username);
      const other = db.users.find((u) => u.username === otherName);
      if (!other) continue;
      const msgs = db.messages
        .filter((m) => m.conversationId === c.id && !m.deleted)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const last = msgs[msgs.length - 1] ?? null;
      const unread = msgs.filter((m) => m.senderUsername !== username && !m.readAt).length;
      const typing = db.typing.some(
        (t) => t.conversationId === c.id && t.username === otherName && Date.now() - new Date(t.updatedAt).getTime() < 6000,
      );
      out.push({
        id: c.id,
        otherUsername: otherName,
        disappearingSeconds: c.disappearingSeconds,
        muted: c.mutedBy.includes(username),
        createdAt: c.createdAt,
        other: toPublic(other),
        lastMessage: last ? withMine(last, username) : null,
        unreadCount: unread,
        typing,
        blockedByMe: db.blocks.some((b) => b.blocker === username && b.blocked === otherName),
      });
    }
    out.sort((a, b) => (b.lastMessage?.createdAt ?? b.createdAt).localeCompare(a.lastMessage?.createdAt ?? a.createdAt));
    return out;
  }

  async getConversation(username: string, conversationId: string): Promise<ChatData> {
    if (this.mode === 'supabase') return this.sbGetConversation(username, conversationId);
    const db = await this.loadDb();
    this.purgeExpired(db);
    const conv = db.conversations.find((c) => c.id === conversationId);
    if (!conv || (conv.userA !== username && conv.userB !== username)) throw new Error('Conversation not found.');
    const otherName = otherOf(conv, username);
    const other = db.users.find((u) => u.username === otherName);
    if (!other) throw new Error('The other person no longer exists.');
    // Mark incoming messages delivered (they reached this device).
    let changed = false;
    for (const m of db.messages) {
      if (m.conversationId === conversationId && m.senderUsername !== username && !m.deliveredAt) {
        m.deliveredAt = nowIso();
        changed = true;
      }
    }
    if (changed) await this.saveDb(db);
    const msgs = db.messages
      .filter((m) => m.conversationId === conversationId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((m) => withMine(m, username));
    const typing = db.typing.some(
      (t) => t.conversationId === conversationId && t.username === otherName && Date.now() - new Date(t.updatedAt).getTime() < 6000,
    );
    return {
      conversationId,
      other: toPublic(other),
      messages: msgs,
      disappearingSeconds: conv.disappearingSeconds,
      muted: conv.mutedBy.includes(username),
      blockedByMe: db.blocks.some((b) => b.blocker === username && b.blocked === otherName),
      typing,
    };
  }

  async startConversation(username: string, otherUsername: string): Promise<string> {
    if (this.mode === 'supabase') return this.sbStartConversation(username, otherUsername);
    const db = await this.loadDb();
    const other = db.users.find((u) => u.username === otherUsername);
    if (!other) throw new Error(`No account called @${otherUsername} on this phone yet.`);
    if (isBlocked(db, username, otherUsername)) throw new Error('You cannot start a chat with a blocked account.');
    const existing = db.conversations.find(
      (c) =>
        (c.userA === username && c.userB === otherUsername) || (c.userA === otherUsername && c.userB === username),
    );
    if (existing) return existing.id;
    const conv: LocalConversation = {
      id: uid(),
      userA: username,
      userB: otherUsername,
      disappearingSeconds: null,
      mutedBy: [],
      createdAt: nowIso(),
    };
    db.conversations.push(conv);
    await this.saveDb(db);
    return conv.id;
  }

  async sendMessage(
    username: string,
    conversationId: string,
    toCopy: { ciphertext: string; iv: string; ephemeral: string },
    selfCopy: { ciphertext: string; iv: string; ephemeral: string },
  ): Promise<void> {
    if (this.mode === 'supabase') {
      await this.sbSendMessage(username, conversationId, toCopy, selfCopy);
      return;
    }
    const db = await this.loadDb();
    const conv = db.conversations.find((c) => c.id === conversationId);
    if (!conv) throw new Error('Conversation not found.');
    if (isBlocked(db, username, otherOf(conv, username))) throw new Error('This chat is blocked.');
    // Timer mode (> 0) sets an expiry. "After seen" (-1) sets none here:
    // the expiry is stamped when the other side actually sees it (markRead).
    const expiresAt =
      conv.disappearingSeconds !== null && conv.disappearingSeconds > 0
        ? new Date(Date.now() + conv.disappearingSeconds * 1000).toISOString()
        : null;
    const msg: LocalMessage = {
      id: uid(),
      conversationId,
      senderUsername: username,
      mine: false,
      ciphertextTo: toCopy.ciphertext,
      ivTo: toCopy.iv,
      ephemeralTo: toCopy.ephemeral,
      ciphertextSelf: selfCopy.ciphertext,
      ivSelf: selfCopy.iv,
      ephemeralSelf: selfCopy.ephemeral,
      createdAt: nowIso(),
      deliveredAt: nowIso(),
      readAt: null,
      deleted: false,
      expiresAt,
    };
    db.messages.push(msg);
    await this.saveDb(db);
  }

  async markRead(username: string, conversationId: string): Promise<void> {
    if (this.mode === 'supabase') {
      const sb = getSupabase();
      if (!sb) return;
      // "After seen" mode (-1): messages the reader has just seen get an
      // expiry stamped now + a short grace, so they stay readable for a
      // moment and then disappear for both phones (the normal expiry
      // filter hides them). Only messages seen in THIS call are stamped
      // (read_at >= seenAt) — older read messages are left alone.
      const { data: conv } = await sb
        .from('conversations')
        .select('disappearing_seconds')
        .eq('id', conversationId)
        .maybeSingle();
      const afterSeen = (conv?.disappearing_seconds as number | null) === -1;
      const seenAt = nowIso();
      await sb
        .from('messages')
        .update({ read_at: seenAt, delivered_at: seenAt })
        .eq('conversation_id', conversationId)
        .neq('sender_username', username)
        .is('read_at', null);
      if (afterSeen) {
        const expiresAt = new Date(Date.now() + 30_000).toISOString();
        await sb
          .from('messages')
          .update({ expires_at: expiresAt })
          .eq('conversation_id', conversationId)
          .neq('sender_username', username)
          .gte('read_at', seenAt)
          .is('expires_at', null);
      }
      return;
    }
    const db = await this.loadDb();
    const conv = db.conversations.find((c) => c.id === conversationId);
    const afterSeen = conv?.disappearingSeconds === -1;
    const seenAt = nowIso();
    let changed = false;
    for (const m of db.messages) {
      if (m.conversationId === conversationId && m.senderUsername !== username && !m.readAt) {
        m.readAt = seenAt;
        m.deliveredAt = m.deliveredAt ?? seenAt;
        // Same grace as Supabase mode: seen now, gone 30s later.
        if (afterSeen && !m.expiresAt) m.expiresAt = new Date(Date.now() + 30_000).toISOString();
        changed = true;
      }
    }
    if (changed) await this.saveDb(db);
  }

  async setTyping(username: string, conversationId: string, typing: boolean): Promise<void> {
    if (this.mode === 'supabase') {
      const sb = getSupabase();
      if (!sb) return;
      if (typing) {
        await sb.from('typing').upsert({ conversation_id: conversationId, username, updated_at: nowIso() });
      } else {
        await sb.from('typing').delete().eq('conversation_id', conversationId).eq('username', username);
      }
      return;
    }
    const db = await this.loadDb();
    db.typing = db.typing.filter((t) => !(t.conversationId === conversationId && t.username === username));
    if (typing) db.typing.push({ conversationId, username, updatedAt: nowIso() });
    await this.saveDb(db);
  }

  async setDisappearing(username: string, conversationId: string, seconds: number | null): Promise<void> {
    if (this.mode === 'supabase') {
      const sb = getSupabase();
      if (!sb) return;
      await sb.from('conversations').update({ disappearing_seconds: seconds }).eq('id', conversationId);
      this.notify();
      return;
    }
    const db = await this.loadDb();
    const conv = db.conversations.find((c) => c.id === conversationId);
    if (conv) {
      conv.disappearingSeconds = seconds;
      await this.saveDb(db);
    }
  }

  async setMuted(username: string, conversationId: string, muted: boolean): Promise<void> {
    if (this.mode === 'supabase') {
      const sb = getSupabase();
      if (!sb) return;
      const { data } = await sb.from('conversations').select('muted_by').eq('id', conversationId).single();
      const list = new Set<string>((data?.muted_by as string[] | undefined) ?? []);
      if (muted) list.add(username);
      else list.delete(username);
      await sb.from('conversations').update({ muted_by: [...list] }).eq('id', conversationId);
      this.notify();
      return;
    }
    const db = await this.loadDb();
    const conv = db.conversations.find((c) => c.id === conversationId);
    if (conv) {
      conv.mutedBy = muted
        ? [...new Set([...conv.mutedBy, username])]
        : conv.mutedBy.filter((u) => u !== username);
      await this.saveDb(db);
    }
  }

  async blockUser(username: string, otherUsername: string): Promise<void> {
    if (this.mode === 'supabase') {
      const sb = getSupabase();
      if (sb) await sb.from('blocks').upsert({ blocker: username, blocked: otherUsername });
      this.notify();
      return;
    }
    const db = await this.loadDb();
    if (!db.blocks.some((b) => b.blocker === username && b.blocked === otherUsername)) {
      db.blocks.push({ blocker: username, blocked: otherUsername });
      await this.saveDb(db);
    }
  }

  async unblockUser(username: string, otherUsername: string): Promise<void> {
    if (this.mode === 'supabase') {
      const sb = getSupabase();
      if (sb) await sb.from('blocks').delete().eq('blocker', username).eq('blocked', otherUsername);
      this.notify();
      return;
    }
    const db = await this.loadDb();
    db.blocks = db.blocks.filter((b) => !(b.blocker === username && b.blocked === otherUsername));
    await this.saveDb(db);
  }

  async listBlocked(username: string): Promise<string[]> {
    if (this.mode === 'supabase') {
      const sb = getSupabase();
      if (!sb) return [];
      const { data } = await sb.from('blocks').select('blocked').eq('blocker', username);
      return (data ?? []).map((r) => r.blocked as string);
    }
    const db = await this.loadDb();
    return db.blocks.filter((b) => b.blocker === username).map((b) => b.blocked);
  }

  async deleteMessage(username: string, messageId: string): Promise<void> {
    if (this.mode === 'supabase') {
      const sb = getSupabase();
      if (!sb) return;
      await sb.from('messages').update({ deleted: true }).eq('id', messageId).eq('sender_username', username);
      this.notify();
      return;
    }
    const db = await this.loadDb();
    const msg = db.messages.find((m) => m.id === messageId);
    if (msg && msg.senderUsername === username) {
      msg.deleted = true;
      await this.saveDb(db);
    }
  }

  async deleteConversation(username: string, conversationId: string): Promise<void> {
    if (this.mode === 'supabase') {
      // "Delete for me": hide the chat for this user only (hidden_by),
      // exactly like the local mode removes it from this phone's view.
      // The other person's copy is untouched. If they message again,
      // startConversation un-hides it for them, not for you.
      const sb = getSupabase();
      if (!sb) return;
      const { data } = await sb.from('conversations').select('hidden_by').eq('id', conversationId).single();
      const list = new Set<string>((data?.hidden_by as string[] | undefined) ?? []);
      list.add(username);
      await sb.from('conversations').update({ hidden_by: [...list] }).eq('id', conversationId);
      this.notify();
      return;
    }
    const db = await this.loadDb();
    db.conversations = db.conversations.filter((c) => c.id !== conversationId);
    db.messages = db.messages.filter((m) => m.conversationId !== conversationId);
    await this.saveDb(db);
  }

  // ---------- demo data (local mode only) ----------

  async seedDemoChat(me: string, myPublicKeyJwk: string): Promise<string | null> {
    if (this.mode !== 'local') return null;
    const db = await this.loadDb();
    if (db.demoSeededFor.includes(me)) {
      const existing = db.conversations.find(
        (c) => (c.userA === me && c.userB === 'aisha') || (c.userA === 'aisha' && c.userB === me),
      );
      return existing?.id ?? null;
    }
    let aisha = db.users.find((u) => u.username === 'aisha');
    if (!aisha) {
      // Demo peer. Her private key is generated below and stored in the
      // local DB ONLY so her demo messages can be decrypted on this
      // phone. This is demo data, not a real second person.
      const { createIdentity } = await import('./crypto');
      const ident = await createIdentity('aisha');
      const salt = randomSalt();
      aisha = {
        id: uid(),
        username: 'aisha',
        displayName: 'Aisha (demo)',
        bio: 'Demo contact — sign in as aisha / demo1234 to reply from her side.',
        publicKeyJwk: ident.publicKeyJwk,
        passwordHash: hashPassword('demo1234', salt),
        passwordSalt: salt,
        online: true,
        lastSeenAt: nowIso(),
        createdAt: nowIso(),
      };
      db.users.push(aisha);
      // Keep her demo private key in the local DB, clearly labelled.
      await AsyncStorage.setItem('chat-spark-demo-aisha-priv', ident.privateKeyHex);
    }
    const conv: LocalConversation = {
      id: uid(),
      userA: me,
      userB: 'aisha',
      disappearingSeconds: null,
      mutedBy: [],
      createdAt: nowIso(),
    };
    db.conversations.push(conv);
    const demoTexts: { from: 'aisha' | 'me'; text: string }[] = [
      { from: 'aisha', text: 'Hey! This is a demo chat. Reply to me, then sign out and sign in as aisha with password demo1234 to see it from her side.' },
      { from: 'me', text: 'Got it — this message was encrypted on this phone before it was stored.' },
      { from: 'aisha', text: 'Try the timer in the chat menu, or long-press a message to delete it for everyone.' },
    ];
    for (const item of demoTexts) {
      const sender = item.from === 'aisha' ? 'aisha' : me;
      const toJwk = item.from === 'aisha' ? myPublicKeyJwk : aisha.publicKeyJwk;
      const selfJwk = item.from === 'aisha' ? aisha.publicKeyJwk : myPublicKeyJwk;
      const toCopy = encryptFor(toJwk, item.text);
      const selfCopy = encryptFor(selfJwk, item.text);
      db.messages.push({
        id: uid(),
        conversationId: conv.id,
        senderUsername: sender,
        mine: false,
        ciphertextTo: toCopy.ciphertext,
        ivTo: toCopy.iv,
        ephemeralTo: toCopy.ephemeral,
        ciphertextSelf: selfCopy.ciphertext,
        ivSelf: selfCopy.iv,
        ephemeralSelf: selfCopy.ephemeral,
        createdAt: new Date(Date.now() - (3 - demoTexts.indexOf(item)) * 60000).toISOString(),
        deliveredAt: nowIso(),
        readAt: item.from === 'me' ? nowIso() : null,
        deleted: false,
        expiresAt: null,
      });
    }
    db.demoSeededFor.push(me);
    await this.saveDb(db);
    return conv.id;
  }

  // ---------- Supabase implementations ----------

  private async sbRegister(
    username: string,
    password: string,
    displayName: string,
    publicKeyJwk: string,
  ): Promise<{ token: string; user: PublicUser }> {
    const sb = getSupabase();
    if (!sb) throw new Error('Supabase is not configured.');
    const { data: existing } = await sb.from('profiles').select('username').eq('username', username).maybeSingle();
    if (existing) throw new Error('That username is already taken.');
    const salt = randomSalt();
    const { data, error } = await sb
      .from('profiles')
      .insert({
        username,
        display_name: displayName || username,
        bio: '',
        public_key_jwk: publicKeyJwk,
        password_hash: hashPassword(password, salt),
        password_salt: salt,
        online: true,
        last_seen_at: nowIso(),
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message ?? 'Could not create the account.');
    return { token: `sb-${uid()}`, user: sbUserToPublic(data) };
  }

  private async sbLogin(username: string, password: string): Promise<{ token: string; user: PublicUser }> {
    const sb = getSupabase();
    if (!sb) throw new Error('Supabase is not configured.');
    const { data, error } = await sb.from('profiles').select('*').eq('username', username).maybeSingle();
    if (error || !data) throw new Error('Wrong username or password.');
    if (hashPassword(password, data.password_salt as string) !== (data.password_hash as string)) {
      throw new Error('Wrong username or password.');
    }
    await sb.from('profiles').update({ online: true, last_seen_at: nowIso() }).eq('username', username);
    return { token: `sb-${uid()}`, user: sbUserToPublic(data) };
  }

  private async sbListConversations(username: string): Promise<ConversationSummary[]> {
    const sb = getSupabase();
    if (!sb) return [];
    const { data: convs } = await sb
      .from('conversations')
      .select('*')
      .or(`user_a.eq.${username},user_b.eq.${username}`);
    const out: ConversationSummary[] = [];
    for (const c of convs ?? []) {
      if (((c.hidden_by as string[] | undefined) ?? []).includes(username)) continue;
      const otherName = (c.user_a as string) === username ? (c.user_b as string) : (c.user_a as string);
      const { data: otherRow } = await sb.from('profiles').select('*').eq('username', otherName).maybeSingle();
      if (!otherRow) continue;
      const { data: msgs } = await sb
        .from('messages')
        .select('*')
        .eq('conversation_id', c.id as string)
        .eq('deleted', false)
        .order('created_at', { ascending: true });
      const filtered = (msgs ?? []).filter(
        (m) => !m.expires_at || new Date(m.expires_at as string).getTime() > Date.now(),
      );
      const last = filtered[filtered.length - 1];
      const unread = filtered.filter((m) => m.sender_username !== username && !m.read_at).length;
      const { data: typingRows } = await sb
        .from('typing')
        .select('*')
        .eq('conversation_id', c.id as string)
        .eq('username', otherName);
      const typing = (typingRows ?? []).some(
        (t) => Date.now() - new Date(t.updated_at as string).getTime() < 6000,
      );
      const { data: blockRows } = await sb.from('blocks').select('*').eq('blocker', username).eq('blocked', otherName);
      out.push({
        id: c.id as string,
        otherUsername: otherName,
        disappearingSeconds: (c.disappearing_seconds as number | null) ?? null,
        muted: ((c.muted_by as string[] | undefined) ?? []).includes(username),
        createdAt: c.created_at as string,
        other: sbUserToPublic(otherRow),
        lastMessage: last ? sbMessageToChat(last, username) : null,
        unreadCount: unread,
        typing,
        blockedByMe: (blockRows ?? []).length > 0,
      });
    }
    out.sort((a, b) => (b.lastMessage?.createdAt ?? b.createdAt).localeCompare(a.lastMessage?.createdAt ?? a.createdAt));
    return out;
  }

  private async sbGetConversation(username: string, conversationId: string): Promise<ChatData> {
    const sb = getSupabase();
    if (!sb) throw new Error('Supabase is not configured.');
    const { data: conv, error } = await sb.from('conversations').select('*').eq('id', conversationId).single();
    if (error || !conv) throw new Error('Conversation not found.');
    const otherName = (conv.user_a as string) === username ? (conv.user_b as string) : (conv.user_a as string);
    const { data: otherRow } = await sb.from('profiles').select('*').eq('username', otherName).maybeSingle();
    if (!otherRow) throw new Error('The other person no longer exists.');
    await sb
      .from('messages')
      .update({ delivered_at: nowIso() })
      .eq('conversation_id', conversationId)
      .neq('sender_username', username)
      .is('delivered_at', null);
    const { data: msgs } = await sb
      .from('messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true });
    const filtered = (msgs ?? []).filter(
      (m) => !m.expires_at || new Date(m.expires_at as string).getTime() > Date.now(),
    );
    const { data: typingRows } = await sb
      .from('typing')
      .select('*')
      .eq('conversation_id', conversationId)
      .eq('username', otherName);
    const typing = (typingRows ?? []).some(
      (t) => Date.now() - new Date(t.updated_at as string).getTime() < 6000,
    );
    const { data: blockRows } = await sb.from('blocks').select('*').eq('blocker', username).eq('blocked', otherName);
    return {
      conversationId,
      other: sbUserToPublic(otherRow),
      messages: filtered.map((m) => sbMessageToChat(m, username)),
      disappearingSeconds: (conv.disappearing_seconds as number | null) ?? null,
      muted: ((conv.muted_by as string[] | undefined) ?? []).includes(username),
      blockedByMe: (blockRows ?? []).length > 0,
      typing,
    };
  }

  private async sbStartConversation(username: string, otherUsername: string): Promise<string> {
    const sb = getSupabase();
    if (!sb) throw new Error('Supabase is not configured.');
    const { data: other } = await sb.from('profiles').select('username').eq('username', otherUsername).maybeSingle();
    if (!other) throw new Error(`No account called @${otherUsername} exists yet.`);
    const a = username < otherUsername ? username : otherUsername;
    const b = username < otherUsername ? otherUsername : username;
    const { data: existing } = await sb
      .from('conversations')
      .select('id, hidden_by')
      .eq('user_a', a)
      .eq('user_b', b)
      .maybeSingle();
    if (existing) {
      // Un-hide for the person starting the chat again.
      const hidden = new Set<string>((existing.hidden_by as string[] | undefined) ?? []);
      if (hidden.has(username)) {
        hidden.delete(username);
        await sb.from('conversations').update({ hidden_by: [...hidden] }).eq('id', existing.id as string);
      }
      return existing.id as string;
    }
    const { data, error } = await sb
      .from('conversations')
      .insert({ user_a: a, user_b: b, disappearing_seconds: null, muted_by: [] })
      .select('id')
      .single();
    if (error || !data) throw new Error(error?.message ?? 'Could not start the chat.');
    return data.id as string;
  }

  private async sbSendMessage(
    username: string,
    conversationId: string,
    toCopy: { ciphertext: string; iv: string; ephemeral: string },
    selfCopy: { ciphertext: string; iv: string; ephemeral: string },
  ): Promise<void> {
    const sb = getSupabase();
    if (!sb) throw new Error('Supabase is not configured.');
    const { data: conv } = await sb.from('conversations').select('disappearing_seconds').eq('id', conversationId).single();
    const seconds = (conv?.disappearing_seconds as number | null) ?? null;
    // Timer mode (> 0) only. "After seen" (-1) gets no expiry at send
    // time — markRead stamps it once the message has been seen.
    const expiresAt = seconds !== null && seconds > 0 ? new Date(Date.now() + seconds * 1000).toISOString() : null;
    const { error } = await sb.from('messages').insert({
      conversation_id: conversationId,
      sender_username: username,
      ciphertext_to: toCopy.ciphertext,
      iv_to: toCopy.iv,
      ephemeral_to: toCopy.ephemeral,
      ciphertext_self: selfCopy.ciphertext,
      iv_self: selfCopy.iv,
      ephemeral_self: selfCopy.ephemeral,
      delivered_at: nowIso(),
      expires_at: expiresAt,
    });
    if (error) throw new Error(error.message);
    this.notify();
  }
}

// ---------- row mappers ----------

function sbUserToPublic(row: Record<string, unknown>): PublicUser {
  return {
    id: String(row.id ?? row.username),
    username: String(row.username),
    displayName: String(row.display_name ?? row.username),
    bio: String(row.bio ?? ''),
    avatarUrl: (row.avatar_url as string | null) ?? null,
    publicKeyJwk: String(row.public_key_jwk ?? ''),
    online: Boolean(row.online),
    lastSeenAt: (row.last_seen_at as string | null) ?? null,
  };
}

function sbMessageToChat(row: Record<string, unknown>, me: string): ChatMessage {
  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    senderUsername: String(row.sender_username),
    mine: String(row.sender_username) === me,
    ciphertextTo: String(row.ciphertext_to),
    ivTo: String(row.iv_to),
    ephemeralTo: String(row.ephemeral_to),
    ciphertextSelf: String(row.ciphertext_self),
    ivSelf: String(row.iv_self),
    ephemeralSelf: String(row.ephemeral_self),
    createdAt: String(row.created_at),
    deliveredAt: (row.delivered_at as string | null) ?? null,
    readAt: (row.read_at as string | null) ?? null,
    deleted: Boolean(row.deleted),
    expiresAt: (row.expires_at as string | null) ?? null,
  };
}

function withMine(m: LocalMessage, me: string): ChatMessage {
  return { ...m, mine: m.senderUsername === me };
}

export const store = new ChatStore();

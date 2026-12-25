import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { FadeIn, PopIn, PressScale, Pulse, SlideIn, SpringIn, TypingDots, WaveBackground } from './anim';
import { COLORS, DURATIONS, FOOTER, MAX_MESSAGE_CHARS, RADII, SHADOWS, TAGLINE } from './theme';
import type { ChatData, ConversationSummary, PublicUser } from './types';
import type { Identity } from './crypto';
import { createIdentity, decryptCopy, safetyNumber } from './crypto';
import { store, type Session } from './store';
import { Avatar, Card, EmptyState, Field, PrimaryButton, SecondaryButton, UnreadBadge, disappearingLabel, displayNameOf, fmtListTime, fmtTime, lastSeenLabel } from './ui';

// ---------- shared ----------

function ErrorText({ message }: { message: string }) {
  if (!message) return null;
  return <Text style={styles.error}>{message}</Text>;
}

function Header({ title, onBack, right }: { title: string; onBack?: () => void; right?: React.ReactNode }) {
  return (
    <View style={styles.header}>
      {onBack ? (
        <TouchableOpacity onPress={onBack} style={styles.headerBack}>
          <Text style={styles.headerBackText}>‹ Back</Text>
        </TouchableOpacity>
      ) : (
        <View style={{ width: 60 }} />
      )}
      <Text style={styles.headerTitle} numberOfLines={1}>
        {title}
      </Text>
      <View style={{ width: 60, alignItems: 'flex-end' }}>{right ?? null}</View>
    </View>
  );
}

// ---------- splash / auth ----------

export function SplashScreen() {
  // Brand intro, 700–1000ms: logo pops in over 900ms, brand and tagline
  // follow, footer pulses in last. App.tsx holds this screen for 1.5s
  // so the whole entrance is actually seen.
  return (
    <View style={styles.splash}>
      <WaveBackground />
      <PopIn from={0.6} duration={DURATIONS.splash}>
        <View style={styles.logo}>
          <Text style={styles.logoText}>⚡</Text>
        </View>
      </PopIn>
      <FadeIn delay={220} y={20} duration={700}>
        <Text style={styles.brand}>CHAT SPARK</Text>
      </FadeIn>
      <FadeIn delay={480} y={14} duration={650}>
        <Text style={styles.tagline}>{TAGLINE}</Text>
      </FadeIn>
      {/* Signature footer: fades in last, then gently pulses — never distracting. */}
      <FadeIn delay={780} y={10} duration={600}>
        <Pulse>
          <Text style={styles.footer}>{FOOTER}</Text>
        </Pulse>
      </FadeIn>
    </View>
  );
}

export function AuthScreen({ onAuthed }: { onAuthed: (s: Session, user: PublicUser, identity: Identity | null, needsKeySetup: boolean) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Whole-screen fade used on a successful submit, before moving on.
  const screenOpacity = useState(() => new Animated.Value(1))[0];

  function fadeThenAuthed(s: Session, user: PublicUser, ident: Identity | null, needsKeySetup: boolean) {
    Animated.timing(screenOpacity, { toValue: 0, duration: DURATIONS.modal, useNativeDriver: true }).start(() =>
      onAuthed(s, user, ident, needsKeySetup),
    );
  }

  async function submit() {
    const clean = username.trim().toLowerCase().replace(/^@/, '');
    if (!/^[a-z0-9_.]{3,24}$/.test(clean)) {
      setError('Usernames are 3–24 characters: letters, numbers, dots and underscores.');
      return;
    }
    if (mode === 'register' && password.length < 8) {
      setError('Use a password of at least 8 characters.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      if (mode === 'register') {
        const identity = await createIdentity(clean);
        try {
          const { token, user } = await store.register(clean, password, displayName.trim(), identity.publicKeyJwk);
          await store.saveSession({ username: clean, token });
          fadeThenAuthed({ username: clean, token }, user, identity, false);
        } catch (err) {
          const { deleteIdentity } = await import('./crypto');
          await deleteIdentity(clean);
          throw err;
        }
      } else {
        const { token, user } = await store.login(clean, password);
        await store.saveSession({ username: clean, token });
        const { loadIdentity } = await import('./crypto');
        const identity = await loadIdentity(clean);
        const matches = identity !== null && identity.publicKeyJwk === user.publicKeyJwk;
        fadeThenAuthed({ username: clean, token }, user, matches ? identity : null, !matches);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  // Duet-reel login: waves flowing behind, logo in the middle, then the
  // card slides up from the bottom with a spring. Switching between
  // Sign in and Create account slides the card's contents across,
  // like the reel's "Welcome Back" <-> "Create Something New".
  return (
    <Animated.View style={{ flex: 1, opacity: screenOpacity }}>
      <View style={{ flex: 1 }}>
        <WaveBackground />
        <View style={styles.authHero}>
          <SpringIn delay={0} y={20}>
            <View style={styles.logo}>
              <Text style={styles.logoText}>⚡</Text>
            </View>
          </SpringIn>
          <SpringIn delay={140} y={16}>
            <Text style={styles.brandSmall}>CHAT SPARK</Text>
          </SpringIn>
          <SpringIn delay={260} y={12}>
            <Text style={styles.tagline}>{TAGLINE}</Text>
          </SpringIn>
          <SpringIn delay={360} y={10}>
            <Text style={styles.modeNote}>
              {store.mode === 'supabase' ? '● Supabase mode — real messaging between phones' : '● Local mode — accounts and messages stay on this phone'}
            </Text>
          </SpringIn>
        </View>

        <SpringIn delay={220} y={110} style={styles.authCardWrap}>
          <ScrollView contentContainerStyle={styles.authCard} keyboardShouldPersistTaps="handled">
            <SlideIn key={`heading-${mode}`} from={mode === 'login' ? 24 : -24} duration={340}>
              <Text style={styles.authHeading}>{mode === 'login' ? 'Welcome Back' : 'Create Something New'}</Text>
              <Text style={styles.authSub}>
                {mode === 'login' ? 'Pick up right where you left off.' : 'Your username is all you need.'}
              </Text>
            </SlideIn>

            <SpringIn key={`username-${mode}`} delay={80} y={20}>
              <Field label="Username" value={username} onChangeText={setUsername} placeholder="e.g. murtaza" />
            </SpringIn>
            {mode === 'register' ? (
              <SpringIn key="displayname" delay={160} y={20}>
                <Field label="Display name (optional)" value={displayName} onChangeText={setDisplayName} placeholder="How people see you" autoCapitalize="words" />
              </SpringIn>
            ) : null}
            <SpringIn key={`password-${mode}`} delay={mode === 'register' ? 240 : 160} y={20}>
              <Field label="Password" value={password} onChangeText={setPassword} placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'} secureTextEntry />
            </SpringIn>
            <FadeIn key={error || 'no-error'} delay={0} y={6} duration={200}>
              <ErrorText message={error} />
            </FadeIn>
            <SpringIn delay={mode === 'register' ? 320 : 240} y={16}>
              <PrimaryButton label={busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'} onPress={submit} disabled={busy} />
            </SpringIn>
            <TouchableOpacity
              onPress={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError('');
              }}
              style={styles.authSwitch}>
              <Text style={styles.authSwitchText}>
                {mode === 'login' ? 'New here? ' : 'Already have an account? '}
                <Text style={styles.authSwitchLink}>{mode === 'login' ? 'Create account' : 'Sign in'}</Text>
              </Text>
            </TouchableOpacity>
            <Text style={styles.lockNote}>
              🔒 No email or phone number needed. Messages are end-to-end encrypted on your device — the server only stores ciphertext it cannot read.
            </Text>
            <Text style={styles.footer}>{FOOTER}</Text>
          </ScrollView>
        </SpringIn>
      </View>
    </Animated.View>
  );
}

export function KeySetupScreen({ username, onDone, onSignOut }: { username: string; onDone: (identity: Identity, user: PublicUser) => void; onSignOut: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function createKey() {
    setBusy(true);
    setError('');
    try {
      const identity = await createIdentity(username);
      const user = await store.updateProfile(username, { publicKeyJwk: identity.publicKeyJwk });
      onDone(identity, user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={styles.authWrap}>
      <SpringIn delay={0} y={20}>
        <Text style={styles.title}>New device, new key</Text>
      </SpringIn>
      <SpringIn delay={90} y={16}>
        <Text style={styles.body}>
          This device doesn&apos;t have the encryption key for @{username}. Your key never leaves the device it was created on, so it can&apos;t be copied here.
        </Text>
      </SpringIn>
      <SpringIn delay={170} y={16}>
        <Text style={styles.body}>
          Creating a new key lets you send and receive messages from this device. Messages sent to your old key will stay locked here, and people you chat with will see your key has changed.
        </Text>
      </SpringIn>
      <ErrorText message={error} />
      <PrimaryButton label={busy ? 'Creating key…' : 'Create a key for this device'} onPress={createKey} disabled={busy} />
      <SecondaryButton label="Sign out instead" onPress={onSignOut} />
    </View>
  );
}

// ---------- chats list ----------

export function ChatsScreen({
  me,
  identity,
  onOpenChat,
  onNewChat,
  onSettings,
  onRefresh,
}: {
  me: PublicUser;
  identity: Identity;
  onOpenChat: (id: string) => void;
  onNewChat: () => void;
  onSettings: () => void;
  onRefresh: () => void;
}) {
  const [convs, setConvs] = useState<ConversationSummary[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  // Search focus glow (blue border overlay, opacity only).
  const [searchFocused, setSearchFocused] = useState(false);
  const searchGlow = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    Animated.timing(searchGlow, { toValue: searchFocused ? 1 : 0, duration: 220, useNativeDriver: true }).start();
  }, [searchFocused, searchGlow]);

  async function load() {
    try {
      const list = await store.listConversations(me.username);
      setConvs(list);
    } catch {
      // keep previous list; polling will retry
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // Async data load on mount (setState happens after await, not
    // synchronously) plus the 2.5s poll and the store subscription.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const t = setInterval(load, 2500);
    const unsub = store.subscribe(load);
    return () => {
      clearInterval(t);
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = convs.filter((c) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return displayNameOf(c.other).toLowerCase().includes(q) || c.other.username.includes(q);
  });

  async function loadDemo() {
    const id = await store.seedDemoChat(me.username, identity.publicKeyJwk);
    if (id) {
      await load();
      onOpenChat(id);
    }
  }

  function previewText(c: ConversationSummary): string {
    if (c.typing) return 'typing…';
    const last = c.lastMessage;
    if (!last) return 'No messages yet';
    if (last.deleted) return 'This message was deleted';
    try {
      const copy = last.mine
        ? { ciphertext: last.ciphertextSelf, iv: last.ivSelf, ephemeral: last.ephemeralSelf }
        : { ciphertext: last.ciphertextTo, iv: last.ivTo, ephemeral: last.ephemeralTo };
      return decryptCopy(identity, copy);
    } catch {
      return "Can't decrypt on this device";
    }
  }

  return (
    <View style={styles.screen}>
      <View style={styles.chatsHeader}>
        <TouchableOpacity onPress={onSettings} style={styles.chatsProfile} activeOpacity={0.8}>
          <Avatar user={me} size={44} showPresence />
          <View>
            <Text style={styles.chatsTitle}>Chat Spark</Text>
            <Text style={styles.chatsSub}>{store.mode === 'supabase' ? 'Supabase • real messaging' : 'Local demo • on this phone only'}</Text>
          </View>
        </TouchableOpacity>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity onPress={onNewChat} style={styles.iconBtn}>
            <Text style={styles.iconBtnText}>✎</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onSettings} style={styles.iconBtn}>
            <Text style={styles.iconBtnText}>⚙</Text>
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.searchWrap}>
        <Text style={styles.searchIcon}>⌕</Text>
        <TextInput
          style={styles.search}
          value={query}
          onChangeText={setQuery}
          placeholder="Search chats"
          placeholderTextColor="#94A3B8"
          autoCapitalize="none"
          autoCorrect={false}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
        />
        <Animated.View pointerEvents="none" style={[styles.searchGlow, { opacity: searchGlow }]} />
      </View>
      {loading ? (
        <Text style={styles.empty}>Loading chats…</Text>
      ) : filtered.length === 0 ? (
        <View style={styles.emptyWrap}>
          <EmptyState
            icon="💬"
            title="No chats yet."
            body="Tap ✎ to start a chat with someone by their exact username. In local mode, create a second account on this phone to test, or load the demo chat below."
            action={store.mode === 'local' ? <PrimaryButton label="Load a demo chat" onPress={loadDemo} /> : undefined}
          />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(c) => c.id}
          contentContainerStyle={{ paddingBottom: 16 }}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          renderItem={({ item, index }) => (
            <FadeIn delay={Math.min(index, 5) * DURATIONS.stagger} y={14} duration={DURATIONS.modal}>
              <PressScale style={styles.row} onPress={() => onOpenChat(item.id)}>
                <Avatar user={item.other} size={52} showPresence />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.rowTop}>
                    <Text style={styles.rowName} numberOfLines={1}>
                      {displayNameOf(item.other)}
                    </Text>
                    <Text style={[styles.rowTime, item.unreadCount > 0 && { color: COLORS.accent, fontWeight: '700' }]}>
                      {item.lastMessage ? fmtListTime(item.lastMessage.createdAt) : ''}
                    </Text>
                  </View>
                  <View style={styles.rowBottom}>
                    <Text style={[styles.rowPreview, item.typing && { color: COLORS.accent }]} numberOfLines={1}>
                      {item.lastMessage?.mine && !item.typing ? (item.lastMessage.readAt ? '✓✓ ' : item.lastMessage.deliveredAt ? '✓✓ ' : '✓ ') : ''}
                      {previewText(item)}
                    </Text>
                    <UnreadBadge count={item.unreadCount} />
                  </View>
                  <Text style={styles.rowMeta}>
                    {item.disappearingSeconds ? `⏱ ${disappearingLabel(item.disappearingSeconds)}  ` : ''}
                    {item.muted ? '🔕 Muted' : ''}
                    {item.blockedByMe ? '  🚫 Blocked' : ''}
                  </Text>
                </View>
              </PressScale>
            </FadeIn>
          )}
        />
      )}
      <FadeIn delay={360} y={6}>
        <Text style={styles.footerCenter}>{FOOTER}</Text>
      </FadeIn>
    </View>
  );
}

// ---------- chat thread ----------

const DISAPPEARING_OPTIONS: { label: string; seconds: number | null }[] = [
  { label: 'Off', seconds: null },
  { label: '1 hour', seconds: 3600 },
  { label: '24 hours', seconds: 86400 },
  { label: '7 days', seconds: 604800 },
];

function useDecrypted(chat: ChatData | null, identity: Identity) {
  // Decryption is pure and synchronous, so the plaintext map is derived
  // during render (useMemo), not set in an effect.
  return useMemo(() => {
    if (!chat) return { plain: {} as Record<string, string>, locked: new Set<string>() };
    const next: Record<string, string> = {};
    const lockedNext = new Set<string>();
    for (const m of chat.messages) {
      if (m.deleted) continue;
      try {
        const copy = m.mine
          ? { ciphertext: m.ciphertextSelf, iv: m.ivSelf, ephemeral: m.ephemeralSelf }
          : { ciphertext: m.ciphertextTo, iv: m.ivTo, ephemeral: m.ephemeralTo };
        next[m.id] = decryptCopy(identity, copy);
      } catch {
        lockedNext.add(m.id);
      }
    }
    return { plain: next, locked: lockedNext };
  }, [chat, identity]);
}

export function ChatScreen({
  me,
  identity,
  conversationId,
  onBack,
  onDeleted,
}: {
  me: PublicUser;
  identity: Identity;
  conversationId: string;
  onBack: () => void;
  onDeleted: () => void;
}) {
  const [chat, setChat] = useState<ChatData | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheet, setSheet] = useState<'profile' | 'disappearing' | 'block' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const listRef = useRef<FlatList>(null);
  const lastTypingSent = useRef(0);
  const { plain, locked } = useDecrypted(chat, identity);

  async function load() {
    try {
      const data = await store.getConversation(me.username, conversationId);
      setChat(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this chat.');
    }
  }

  useEffect(() => {
    // Async data load on mount (setState happens after await, not
    // synchronously) plus the 2.5s poll and the store subscription.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const t = setInterval(load, 2500);
    const unsub = store.subscribe(load);
    return () => {
      clearInterval(t);
      unsub();
      void store.setTyping(me.username, conversationId, false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  // Mark incoming messages as read once they are on screen.
  useEffect(() => {
    if (!chat) return;
    const hasUnread = chat.messages.some((m) => !m.mine && !m.readAt && !m.deleted);
    if (hasUnread) void store.markRead(me.username, conversationId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat?.messages.length]);

  function onDraftChange(value: string) {
    setDraft(value.slice(0, MAX_MESSAGE_CHARS));
    const now = Date.now();
    if (value.trim() && now - lastTypingSent.current > 3500) {
      lastTypingSent.current = now;
      void store.setTyping(me.username, conversationId, true);
    }
    if (!value.trim() && lastTypingSent.current !== 0) {
      lastTypingSent.current = 0;
      void store.setTyping(me.username, conversationId, false);
    }
  }

  async function send() {
    const text = draft.trim();
    if (!text || !chat || busy) return;
    setDraft('');
    lastTypingSent.current = 0;
    void store.setTyping(me.username, conversationId, false);
    setBusy(true);
    try {
      const toCopy = (await import('./crypto')).encryptFor(chat.other.publicKeyJwk, text);
      const selfCopy = (await import('./crypto')).encryptFor(identity.publicKeyJwk, text);
      await store.sendMessage(me.username, conversationId, toCopy, selfCopy);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Message could not be sent.');
      setDraft(text);
    } finally {
      setBusy(false);
    }
  }

  async function doBlock() {
    if (!chat) return;
    setBusy(true);
    try {
      if (chat.blockedByMe) await store.unblockUser(me.username, chat.other.username);
      else await store.blockUser(me.username, chat.other.username);
      setSheet(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change block.');
    } finally {
      setBusy(false);
    }
  }

  if (!chat) {
    return (
      <View style={styles.screen}>
        <Header title="Chat" onBack={onBack} />
        <Text style={styles.empty}>{error || 'Loading conversation…'}</Text>
      </View>
    );
  }

  const other = chat.other;
  const mySafety = safetyNumber(identity.publicKeyJwk);
  const theirSafety = other.publicKeyJwk ? safetyNumber(other.publicKeyJwk) : '…';

  return (
    <View style={styles.screen}>
      <View style={styles.chatHeader}>
        <TouchableOpacity onPress={onBack} style={styles.headerBack}>
          <Text style={styles.headerBackText}>‹ Chats</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.chatHeaderMain} onPress={() => setSheet('profile')}>
          <Avatar user={other} size={40} showPresence />
          <View style={{ minWidth: 0 }}>
            <Text style={styles.chatName} numberOfLines={1}>
              {displayNameOf(other)}
            </Text>
            <Text style={[styles.chatStatus, chat.typing && { color: COLORS.accent }]}>
              {chat.typing ? 'typing…' : lastSeenLabel(other)}
            </Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setMenuOpen(!menuOpen)} style={styles.iconBtn}>
          <Text style={styles.iconBtnText}>⋮</Text>
        </TouchableOpacity>
      </View>

      {menuOpen ? (
        <View style={styles.menu}>
          <TouchableOpacity style={styles.menuItem} onPress={() => { setMenuOpen(false); setSheet('profile'); }}>
            <Text style={styles.menuText}>🛡 Profile &amp; safety number</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.menuItem} onPress={() => { setMenuOpen(false); setSheet('disappearing'); }}>
            <Text style={styles.menuText}>⏱ Disappearing: {disappearingLabel(chat.disappearingSeconds)}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.menuItem}
            onPress={async () => {
              setMenuOpen(false);
              await store.setMuted(me.username, conversationId, !chat.muted);
              await load();
            }}>
            <Text style={styles.menuText}>{chat.muted ? '🔔 Unmute notifications' : '🔕 Mute notifications'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.menuItem}
            onPress={() => {
              setMenuOpen(false);
              if (chat.blockedByMe) void doBlock();
              else setSheet('block');
            }}>
            <Text style={styles.menuText}>{chat.blockedByMe ? `Unblock @${other.username}` : `🚫 Block @${other.username}`}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.menuItem}
            onPress={() => {
              setMenuOpen(false);
              setSheet('delete');
            }}>
            <Text style={[styles.menuText, { color: COLORS.danger }]}>🗑 Delete conversation</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.lockBanner}>
        <Text style={styles.lockBannerText}>
          🔒 End-to-end encrypted on your devices. The server stores only ciphertext it cannot read.
          {chat.disappearingSeconds ? ` Disappearing messages are on: new messages delete after ${disappearingLabel(chat.disappearingSeconds).toLowerCase()}.` : ''}
        </Text>
      </View>

      <FlatList
        ref={listRef}
        data={chat.messages}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8, gap: 6 }}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        renderItem={({ item: m }) => {
          const text = plain[m.id];
          return (
            <SlideIn
              from={m.mine ? 16 : -16}
              duration={DURATIONS.message}
              style={[styles.bubbleRow, m.mine ? { justifyContent: 'flex-end' } : { justifyContent: 'flex-start' }]}>
              <View style={[styles.bubble, m.mine ? styles.bubbleMine : styles.bubbleOther]}>
                {m.deleted ? (
                  <Text style={[styles.bubbleText, m.mine && styles.bubbleTextMine, { fontStyle: 'italic', opacity: 0.7 }]}>This message was deleted</Text>
                ) : locked.has(m.id) ? (
                  <Text style={[styles.bubbleText, m.mine && styles.bubbleTextMine, { fontStyle: 'italic', opacity: 0.8 }]}>🔒 Can&apos;t decrypt on this device</Text>
                ) : text === undefined ? (
                  <Text style={[styles.bubbleText, m.mine && styles.bubbleTextMine, { opacity: 0.7 }]}>Decrypting…</Text>
                ) : (
                  <Text style={[styles.bubbleText, m.mine && styles.bubbleTextMine]}>{text}</Text>
                )}
                <Text style={[styles.bubbleMeta, m.mine && styles.bubbleMetaMine]}>
                  {m.expiresAt ? '⏱ ' : ''}
                  {fmtTime(m.createdAt)}
                  {m.mine ? (m.readAt ? ' ✓✓' : m.deliveredAt ? ' ✓✓' : ' ✓') : ''}
                </Text>
                {m.mine && !m.deleted ? (
                  <TouchableOpacity
                    onPress={() =>
                      Alert.alert('Delete message?', 'Delete this message for everyone?', [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Delete',
                          style: 'destructive',
                          onPress: async () => {
                            await store.deleteMessage(me.username, m.id);
                            await load();
                          },
                        },
                      ])
                    }>
                    <Text style={[styles.bubbleDelete, m.mine && styles.bubbleDeleteMine]}>Delete for everyone</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </SlideIn>
          );
        }}
        ListEmptyComponent={
          <EmptyState icon="👋" title="No messages yet." body={`Say hello to ${displayNameOf(other)} — your first message is end-to-end encrypted.`} />
        }
        ListFooterComponent={
          chat.typing ? (
            <View style={[styles.bubbleRow, { justifyContent: 'flex-start' }]}>
              <View style={[styles.bubble, styles.bubbleOther]}>
                <TypingDots />
              </View>
            </View>
          ) : (
            <></>
          )
        }
      />

      <ErrorText message={error} />
      {chat.blockedByMe ? (
        <View style={styles.blockedBar}>
          <Text style={styles.empty}>You blocked @{other.username}.</Text>
          <PrimaryButton label="Unblock" onPress={doBlock} />
        </View>
      ) : (
        <View style={styles.composer}>
          <TextInput
            style={styles.composerInput}
            value={draft}
            onChangeText={onDraftChange}
            placeholder="Message"
            placeholderTextColor="#94A3B8"
            multiline
            maxLength={MAX_MESSAGE_CHARS}
          />
          <TouchableOpacity
            onPress={send}
            disabled={!draft.trim() || busy}
            style={[styles.sendBtn, (!draft.trim() || busy) ? styles.sendBtnIdle : styles.sendBtnReady]}>
            <Text style={[styles.sendBtnText, (!draft.trim() || busy) && { color: COLORS.dim }]}>➤</Text>
          </TouchableOpacity>
        </View>
      )}

      <Modal visible={sheet !== null} transparent animationType="slide" onRequestClose={() => setSheet(null)}>
        <View style={styles.modalWrap}>
          <View style={styles.modal}>
            {sheet === 'profile' ? (
              <>
                <Text style={styles.modalTitle}>{displayNameOf(other)}</Text>
                <Text style={styles.modalSub}>@{other.username} • {lastSeenLabel(other)}</Text>
                {other.bio ? <Text style={styles.body}>{other.bio}</Text> : null}
                <Text style={styles.modalSection}>Safety numbers — compare them in person or on a call you trust. A changed number means a new device key.</Text>
                <Text style={styles.mono}>@{other.username}{'\n'}{theirSafety}</Text>
                <Text style={styles.mono}>You{'\n'}{mySafety}</Text>
              </>
            ) : null}
            {sheet === 'disappearing' ? (
              <>
                <Text style={styles.modalTitle}>Disappearing messages</Text>
                <Text style={styles.body}>New messages delete themselves after the timer ends. This can&apos;t stop screenshots or copying text before it disappears.</Text>
                {DISAPPEARING_OPTIONS.map((opt) => (
                  <TouchableOpacity
                    key={opt.label}
                    style={styles.optionRow}
                    onPress={async () => {
                      await store.setDisappearing(me.username, conversationId, opt.seconds);
                      setSheet(null);
                      await load();
                    }}>
                    <Text style={styles.optionText}>{opt.label}</Text>
                    {chat.disappearingSeconds === opt.seconds ? <Text style={{ color: COLORS.accent }}>✓</Text> : null}
                  </TouchableOpacity>
                ))}
              </>
            ) : null}
            {sheet === 'block' ? (
              <>
                <Text style={styles.modalTitle}>Block @{other.username}?</Text>
                <Text style={styles.body}>Neither of you will be able to send messages to the other. They won&apos;t be told you blocked them. You can unblock anytime in Settings.</Text>
                <PrimaryButton label="Block" onPress={doBlock} danger />
              </>
            ) : null}
            {sheet === 'delete' ? (
              <>
                <Text style={styles.modalTitle}>Delete conversation?</Text>
                <Text style={styles.body}>This removes the chat and its history from your view. {displayNameOf(other)} keeps their copy. If they message you again, the chat will reappear with only the new messages.</Text>
                <PrimaryButton
                  label="Delete for me"
                  danger
                  onPress={async () => {
                    await store.deleteConversation(me.username, conversationId);
                    setSheet(null);
                    onDeleted();
                  }}
                />
              </>
            ) : null}
            <SecondaryButton label="Close" onPress={() => setSheet(null)} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

// ---------- new chat ----------

export function NewChatScreen({
  me,
  onClose,
  onOpenConversation,
}: {
  me: PublicUser;
  onClose: () => void;
  onOpenConversation: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicUser[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function search(q: string) {
    setQuery(q);
    if (q.trim().replace(/^@/, '').length < 2) {
      setResults([]);
      return;
    }
    try {
      setResults(await store.searchUsers(q, me.username));
    } catch {
      setResults([]);
    }
  }

  async function start(username: string) {
    setBusy(true);
    setError('');
    try {
      const id = await store.startConversation(me.username, username);
      onOpenConversation(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the chat.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.screen}>
      <Header title="New chat" onBack={onClose} />
      <View style={styles.searchWrap}>
        <Text style={styles.searchIcon}>⌕</Text>
        <TextInput
          style={styles.search}
          value={query}
          onChangeText={search}
          placeholder="Search by username"
          placeholderTextColor={COLORS.dim}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
        />
      </View>
      <ErrorText message={error} />
      {query.trim().length < 2 ? (
        <Text style={styles.empty}>Type at least 2 characters of a username. People are only findable by their exact username — there&apos;s no public directory.</Text>
      ) : results.length === 0 ? (
        <Text style={styles.empty}>No one found with a username starting “{query.trim().replace(/^@/, '')}”. Check the spelling — usernames are exact.</Text>
      ) : (
        <FlatList
          data={results}
          keyExtractor={(u) => u.username}
          renderItem={({ item }) => (
            <TouchableOpacity style={styles.row} disabled={busy} onPress={() => start(item.username)}>
              <Avatar user={item} size={46} showPresence />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowName}>{displayNameOf(item)}</Text>
                <Text style={styles.rowPreview}>@{item.username} • {lastSeenLabel(item)}</Text>
              </View>
              <Text style={{ color: COLORS.accent, fontSize: 18 }}>💬</Text>
            </TouchableOpacity>
          )}
        />
      )}
      <Text style={styles.emptySub}>
        {store.mode === 'local'
          ? 'Local mode: only accounts created on THIS phone are findable. Create a second account (sign out, then Create account) to test, or use the demo chat.'
          : 'Supabase mode: accounts on any phone using the same Supabase project are findable.'}
      </Text>
    </View>
  );
}

// ---------- settings ----------

export function SettingsScreen({
  me,
  identity,
  onClose,
  onLogout,
  onMeUpdated,
}: {
  me: PublicUser;
  identity: Identity;
  onClose: () => void;
  onLogout: () => void;
  onMeUpdated: (u: PublicUser) => void;
}) {
  const [displayName, setDisplayName] = useState(me.displayName);
  const [bio, setBio] = useState(me.bio);
  const [notifications, setNotifications] = useState(true);
  const [blocked, setBlocked] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    void store.listBlocked(me.username).then(setBlocked).catch(() => undefined);
  }, [me.username]);

  async function save() {
    setError('');
    setNotice('');
    try {
      const updated = await store.updateProfile(me.username, { displayName: displayName.trim(), bio: bio.trim() });
      onMeUpdated(updated);
      setNotice('Profile saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.settingsWrap}>
      <Header title="Settings" onBack={onClose} />
      <View style={{ alignItems: 'center', marginTop: 16 }}>
        <Avatar user={me} size={84} />
        <Text style={styles.title}>{displayNameOf(me)}</Text>
        <Text style={styles.modalSub}>@{me.username}</Text>
      </View>
      <View style={{ marginTop: 20 }}>
        <Card>
          <Field label="Display name" value={displayName} onChangeText={setDisplayName} placeholder="How people see you" autoCapitalize="words" />
          <Field label="Bio" value={bio} onChangeText={setBio} placeholder="A short bio" autoCapitalize="sentences" />
          <ErrorText message={error} />
          {notice ? <Text style={styles.notice}>{notice}</Text> : null}
          <PrimaryButton label="Save profile" onPress={save} />
        </Card>
      </View>

      <Text style={styles.sectionTitle}>Notifications</Text>
      <Card>
        <TouchableOpacity style={styles.toggleRow} onPress={() => setNotifications(!notifications)}>
          <Text style={styles.toggleLabel}>In-app notifications</Text>
          <Text style={styles.toggleValue}>{notifications ? 'On' : 'Off'}</Text>
        </TouchableOpacity>
      </Card>
      <Text style={[styles.sectionNote, { paddingHorizontal: 16 }]}>Push notifications need a push service (Expo Push / FCM) and are not included in this free build — muting a chat hides its badge in the list.</Text>

      <Text style={styles.sectionTitle}>Your safety number</Text>
      <Card>
        <Text style={styles.mono}>{safetyNumber(identity.publicKeyJwk)}</Text>
        <Text style={styles.sectionNote}>Compare this with what your contact sees for you. If it changes, your key changed — usually a new device.</Text>
      </Card>

      <Text style={styles.sectionTitle}>Blocked accounts</Text>
      <Card>
        {blocked.length === 0 ? (
          <Text style={styles.sectionNote}>Nobody blocked.</Text>
        ) : (
          blocked.map((u) => (
            <View key={u} style={styles.toggleRow}>
              <Text style={styles.toggleLabel}>@{u}</Text>
              <TouchableOpacity
                onPress={async () => {
                  await store.unblockUser(me.username, u);
                  setBlocked(await store.listBlocked(me.username));
                }}>
                <Text style={{ color: COLORS.accent }}>Unblock</Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </Card>

      <Text style={styles.sectionTitle}>About this build</Text>
      <Card>
        <Text style={styles.sectionNote}>
          Chat Spark 1.0.0 • {store.mode === 'supabase' ? 'Supabase backend' : 'Local demo backend'} • Package com.murtaza.chatspark{'\n'}
          Encryption: ECDH P-256 + AES-256-GCM, keys on this device. This is not the Signal double-ratchet.
        </Text>
      </Card>

      <SecondaryButton label="Sign out" onPress={onLogout} />
      <FadeIn delay={300} y={6}>
        <Text style={styles.footerCenter}>{FOOTER}</Text>
      </FadeIn>
    </ScrollView>
  );
}

// ---------- styles ----------

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  splash: { flex: 1, backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center', padding: 24 },
  logo: {
    width: 76,
    height: 76,
    borderRadius: 24,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
    ...SHADOWS.fab,
  },
  logoText: { fontSize: 36, color: '#fff' },
  brand: { color: COLORS.text, fontSize: 30, fontWeight: '800', letterSpacing: 6 },
  brandSmall: { color: COLORS.text, fontSize: 24, fontWeight: '800', letterSpacing: 5 },
  tagline: { color: COLORS.dim, fontSize: 15, marginTop: 10, textAlign: 'center' },
  footer: { color: COLORS.dim, fontSize: 13, marginTop: 24, textAlign: 'center' },
  footerCenter: { color: COLORS.dim, fontSize: 12, textAlign: 'center', paddingVertical: 10 },
  authWrap: { flexGrow: 1, backgroundColor: COLORS.bg, padding: 24, justifyContent: 'center' },
  // Duet-reel login: hero (waves + logo) on top, card sliding up below.
  authHero: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, paddingBottom: 12 },
  authCardWrap: { flex: 1 },
  authCard: {
    flexGrow: 1,
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADII.sheet,
    borderTopRightRadius: RADII.sheet,
    padding: 24,
    paddingTop: 28,
    ...SHADOWS.sheet,
  },
  authHeading: { color: COLORS.text, fontSize: 26, fontWeight: '800' },
  authSub: { color: COLORS.dim, fontSize: 14, marginTop: 6, marginBottom: 20 },
  authSwitch: { alignItems: 'center', marginTop: 16 },
  authSwitchText: { color: COLORS.dim, fontSize: 14 },
  authSwitchLink: { color: COLORS.accent, fontWeight: '700' },
  modeNote: { color: COLORS.accent, fontSize: 13, fontWeight: '600', marginTop: 12 },
  tabs: { flexDirection: 'row', backgroundColor: COLORS.surface2, borderRadius: 12, padding: 4, marginTop: 28, marginBottom: 18 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  tabIndicator: { position: 'absolute', left: 4, bottom: 4, height: 3, backgroundColor: COLORS.accent, borderRadius: 2 },
  tabActive: { backgroundColor: COLORS.surface },
  tabText: { color: COLORS.dim, fontSize: 15 },
  tabTextActive: { color: COLORS.text, fontWeight: '600' },
  lockNote: { color: COLORS.dim, fontSize: 13, lineHeight: 19, marginTop: 18 },
  error: { color: COLORS.danger, fontSize: 14, fontWeight: '600', marginVertical: 8 },
  notice: { color: COLORS.presence, fontSize: 14, marginVertical: 8 },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '800', marginBottom: 8 },
  body: { color: COLORS.dim, fontSize: 15, lineHeight: 22, marginBottom: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 12, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  headerTitle: { color: COLORS.text, fontSize: 17, fontWeight: '700', flex: 1, textAlign: 'center' },
  headerBack: { width: 60, paddingVertical: 6 },
  headerBackText: { color: COLORS.accent, fontSize: 15, fontWeight: '600' },
  chatsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  chatsProfile: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 },
  chatsTitle: { color: COLORS.text, fontSize: 24, fontWeight: '800' },
  chatsSub: { color: COLORS.dim, fontSize: 12, marginTop: 2 },
  iconBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: COLORS.surface2, alignItems: 'center', justifyContent: 'center' },
  iconBtnText: { color: COLORS.text, fontSize: 18 },
  search: { flex: 1, color: COLORS.text, fontSize: 15, paddingVertical: 10 },
  searchIcon: { color: COLORS.dim, fontSize: 18, marginRight: 8 },
  searchWrap: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginTop: 12, marginBottom: 8, backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.border, borderRadius: 16, paddingHorizontal: 14 },
  searchGlow: { position: 'absolute', top: -1, left: -1, right: -1, bottom: -1, borderWidth: 2, borderColor: COLORS.accent, borderRadius: 16 },
  separator: { height: 1, backgroundColor: COLORS.border, marginLeft: 84, marginRight: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13, backgroundColor: COLORS.surface },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  rowName: { color: COLORS.text, fontSize: 16, fontWeight: '700' },
  rowTime: { color: COLORS.dim, fontSize: 12 },
  rowBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 3 },
  rowPreview: { color: COLORS.dim, fontSize: 14, flex: 1 },
  rowMeta: { color: COLORS.dim, fontSize: 12, marginTop: 3 },
  empty: { color: COLORS.dim, fontSize: 15, textAlign: 'center', padding: 24 },
  emptyWrap: { padding: 16, alignItems: 'center' },
  emptySub: { color: COLORS.dim, fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 8 },
  chatHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 8, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  chatHeaderMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  chatName: { color: COLORS.text, fontSize: 16, fontWeight: '700' },
  chatStatus: { color: COLORS.dim, fontSize: 13 },
  menu: { backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border, paddingVertical: 4, ...SHADOWS.card },
  menuItem: { paddingHorizontal: 16, paddingVertical: 12 },
  menuText: { color: COLORS.text, fontSize: 15 },
  lockBanner: { backgroundColor: COLORS.surface, margin: 12, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: COLORS.border, ...SHADOWS.card },
  lockBannerText: { color: COLORS.dim, fontSize: 13, lineHeight: 18 },
  bubbleRow: { flexDirection: 'row', marginVertical: 3 },
  bubble: { maxWidth: '78%', borderRadius: RADII.bubble, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleMine: { backgroundColor: COLORS.bubbleMine, borderBottomRightRadius: RADII.bubbleTail, ...SHADOWS.fab },
  bubbleOther: { backgroundColor: COLORS.bubbleOther, borderBottomLeftRadius: RADII.bubbleTail, borderWidth: 1, borderColor: COLORS.border, ...SHADOWS.bubble },
  bubbleText: { color: COLORS.text, fontSize: 15, lineHeight: 21 },
  bubbleTextMine: { color: COLORS.textOnAccent },
  bubbleMeta: { color: COLORS.dim, fontSize: 11, textAlign: 'right', marginTop: 4 },
  bubbleMetaMine: { color: COLORS.bubbleMineMeta },
  bubbleDelete: { color: COLORS.dim, fontSize: 12, marginTop: 6, textDecorationLine: 'underline' },
  bubbleDeleteMine: { color: COLORS.bubbleMineDelete },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    // Solid background and room at the bottom, so the input and the
    // send button sit clearly ABOVE the phone's own back / home /
    // recent-apps buttons (about 48px tall) instead of mixing with them.
    paddingBottom: 56,
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  composerInput: { flex: 1, backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.border, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 11, color: COLORS.text, fontSize: 16, maxHeight: 120 },
  sendBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  // Always fully visible: bright blue when ready, light grey-blue when idle —
  // never faded to near-invisible like before.
  sendBtnReady: { backgroundColor: COLORS.accent, ...SHADOWS.fab },
  sendBtnIdle: { backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.border },
  sendBtnText: { color: '#fff', fontSize: 20 },
  blockedBar: { padding: 16, borderTopWidth: 1, borderTopColor: COLORS.border, alignItems: 'center', backgroundColor: COLORS.surface },
  modalWrap: { flex: 1, backgroundColor: COLORS.scrim, justifyContent: 'flex-end' },
  modal: { backgroundColor: COLORS.surface, borderTopLeftRadius: RADII.sheet, borderTopRightRadius: RADII.sheet, padding: 20, maxHeight: '85%', ...SHADOWS.sheet },
  modalTitle: { color: COLORS.text, fontSize: 19, fontWeight: '800', marginBottom: 6 },
  modalSub: { color: COLORS.dim, fontSize: 14, marginBottom: 10 },
  modalSection: { color: COLORS.dim, fontSize: 13, lineHeight: 19, marginTop: 12 },
  mono: { color: COLORS.text, fontFamily: 'monospace', fontSize: 14, lineHeight: 20, marginTop: 10, backgroundColor: COLORS.surface2, borderRadius: 10, padding: 12 },
  optionRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  optionText: { color: COLORS.text, fontSize: 15 },
  settingsWrap: { flexGrow: 1, backgroundColor: COLORS.bg, paddingBottom: 24 },
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: '700', marginTop: 24, marginBottom: 8, paddingHorizontal: 16 },
  sectionNote: { color: COLORS.dim, fontSize: 13, lineHeight: 19, marginTop: 6 },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
  toggleLabel: { color: COLORS.text, fontSize: 15 },
  toggleValue: { color: COLORS.dim, fontSize: 15 },
});

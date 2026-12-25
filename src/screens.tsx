import React, { useEffect, useRef, useState } from 'react';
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
import { COLORS, FOOTER, MAX_MESSAGE_CHARS, TAGLINE } from './theme';
import type { ChatData, ConversationSummary, PublicUser } from './types';
import type { Identity } from './crypto';
import { createIdentity, decryptCopy, safetyNumber } from './crypto';
import { store, type Session } from './store';
import { Avatar, Field, PrimaryButton, SecondaryButton, disappearingLabel, displayNameOf, fmtListTime, fmtTime, lastSeenLabel } from './ui';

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
  return (
    <View style={styles.splash}>
      <WaveBackground />
      <PopIn from={0.6} duration={520}>
        <View style={styles.logo}>
          <Text style={styles.logoText}>⚡</Text>
        </View>
      </PopIn>
      <FadeIn delay={220} y={18} duration={480}>
        <Text style={styles.brand}>CHAT SPARK</Text>
      </FadeIn>
      <FadeIn delay={460} y={12} duration={480}>
        <Text style={styles.tagline}>{TAGLINE}</Text>
      </FadeIn>
      {/* Signature footer: fades in last, then gently pulses — never distracting. */}
      <FadeIn delay={720} y={10} duration={480}>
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
  const screenOpacity = useRef(new Animated.Value(1)).current;
  // Sliding tab indicator: its X is half the tabs row width.
  const [tabsWidth, setTabsWidth] = useState(0);
  const tabX = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(tabX, {
      toValue: mode === 'login' ? 0 : Math.max(0, (tabsWidth - 8) / 2),
      duration: 240,
      useNativeDriver: true,
    }).start();
  }, [mode, tabsWidth, tabX]);

  function fadeThenAuthed(s: Session, user: PublicUser, ident: Identity | null, needsKeySetup: boolean) {
    Animated.timing(screenOpacity, { toValue: 0, duration: 250, useNativeDriver: true }).start(() =>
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
      <Text style={styles.title}>New device, new key</Text>
      <Text style={styles.body}>
        This device doesn&apos;t have the encryption key for @{username}. Your key never leaves the device it was created on, so it can&apos;t be copied here.
      </Text>
      <Text style={styles.body}>
        Creating a new key lets you send and receive messages from this device. Messages sent to your old key will stay locked here, and people you chat with will see your key has changed.
      </Text>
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
  const searchGlow = useRef(new Animated.Value(0)).current;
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
        <View>
          <Text style={styles.chatsTitle}>Chat Spark</Text>
          <Text style={styles.chatsSub}>{store.mode === 'supabase' ? 'Supabase • real messaging' : 'Local demo • on this phone only'}</Text>
        </View>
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
        <TextInput
          style={styles.search}
          value={query}
          onChangeText={setQuery}
          placeholder="Search chats"
          placeholderTextColor={COLORS.dim}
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
          <Text style={styles.empty}>No chats yet.</Text>
          <Text style={styles.emptySub}>
            Tap ✎ to start a chat with someone by their exact username. In local mode, create a second account on this phone to test, or load the demo chat below.
          </Text>
          {store.mode === 'local' ? <PrimaryButton label="Load a demo chat" onPress={loadDemo} /> : null}
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(c) => c.id}
          renderItem={({ item, index }) => (
            <FadeIn delay={Math.min(index, 5) * 60} y={10} duration={260}>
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
                    {item.unreadCount > 0 ? (
                      <View style={styles.badge}>
                        <Text style={styles.badgeText}>{item.unreadCount > 99 ? '99+' : String(item.unreadCount)}</Text>
                      </View>
                    ) : null}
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
  const [plain, setPlain] = useState<Record<string, string>>({});
  const [locked, setLocked] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!chat) return;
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
    setPlain(next);
    setLocked(lockedNext);
  }, [chat, identity]);
  return { plain, locked };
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
              from={m.mine ? 24 : -24}
              duration={260}
              style={[styles.bubbleRow, m.mine ? { justifyContent: 'flex-end' } : { justifyContent: 'flex-start' }]}>
              <View style={[styles.bubble, m.mine ? styles.bubbleMine : styles.bubbleOther]}>
                {m.deleted ? (
                  <Text style={[styles.bubbleText, { fontStyle: 'italic', opacity: 0.7 }]}>This message was deleted</Text>
                ) : locked.has(m.id) ? (
                  <Text style={[styles.bubbleText, { fontStyle: 'italic', opacity: 0.8 }]}>🔒 Can&apos;t decrypt on this device</Text>
                ) : text === undefined ? (
                  <Text style={[styles.bubbleText, { opacity: 0.7 }]}>Decrypting…</Text>
                ) : (
                  <Text style={styles.bubbleText}>{text}</Text>
                )}
                <Text style={styles.bubbleMeta}>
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
                    <Text style={styles.bubbleDelete}>Delete for everyone</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </SlideIn>
          );
        }}
        ListEmptyComponent={<Text style={styles.empty}>No messages yet. Say hello to {displayNameOf(other)}.</Text>}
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
            placeholderTextColor="#a7b6cc"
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
      <TextInput
        style={[styles.search, { marginTop: 12, marginHorizontal: 16 }]}
        value={query}
        onChangeText={search}
        placeholder="Search by username"
        placeholderTextColor={COLORS.dim}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
      />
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
        <Field label="Display name" value={displayName} onChangeText={setDisplayName} placeholder="How people see you" autoCapitalize="words" />
        <Field label="Bio" value={bio} onChangeText={setBio} placeholder="A short bio" autoCapitalize="sentences" />
        <ErrorText message={error} />
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}
        <PrimaryButton label="Save profile" onPress={save} />
      </View>

      <Text style={styles.sectionTitle}>Notifications</Text>
      <TouchableOpacity style={styles.toggleRow} onPress={() => setNotifications(!notifications)}>
        <Text style={styles.toggleLabel}>In-app notifications</Text>
        <Text style={styles.toggleValue}>{notifications ? 'On' : 'Off'}</Text>
      </TouchableOpacity>
      <Text style={styles.sectionNote}>Push notifications need a push service (Expo Push / FCM) and are not included in this free build — muting a chat hides its badge in the list.</Text>

      <Text style={styles.sectionTitle}>Your safety number</Text>
      <Text style={styles.mono}>{safetyNumber(identity.publicKeyJwk)}</Text>
      <Text style={styles.sectionNote}>Compare this with what your contact sees for you. If it changes, your key changed — usually a new device.</Text>

      <Text style={styles.sectionTitle}>Blocked accounts</Text>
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

      <Text style={styles.sectionTitle}>About this build</Text>
      <Text style={styles.sectionNote}>
        Chat Spark 1.0.0 • {store.mode === 'supabase' ? 'Supabase backend' : 'Local demo backend'} • Package com.murtaza.chatspark{'\n'}
        Encryption: ECDH P-256 + AES-256-GCM, keys on this device. This is not the Signal double-ratchet.
      </Text>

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
  logo: { width: 64, height: 64, borderRadius: 20, backgroundColor: COLORS.accent, alignItems: 'center', justifyContent: 'center', marginBottom: 20 },
  logoText: { fontSize: 32, color: '#fff' },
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
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 24,
    paddingTop: 28,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -6 },
    elevation: 8,
  },
  authHeading: { color: COLORS.text, fontSize: 26, fontWeight: '800' },
  authSub: { color: COLORS.dim, fontSize: 14, marginTop: 6, marginBottom: 20 },
  authSwitch: { alignItems: 'center', marginTop: 16 },
  authSwitchText: { color: COLORS.dim, fontSize: 14 },
  authSwitchLink: { color: COLORS.accent, fontWeight: '700' },
  modeNote: { color: COLORS.accent, fontSize: 13, marginTop: 12 },
  tabs: { flexDirection: 'row', backgroundColor: COLORS.surface, borderRadius: 12, padding: 4, marginTop: 28, marginBottom: 18 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  tabIndicator: { position: 'absolute', left: 4, bottom: 4, height: 3, backgroundColor: COLORS.accent, borderRadius: 2 },
  tabActive: { backgroundColor: COLORS.surface2 },
  tabText: { color: COLORS.dim, fontSize: 15 },
  tabTextActive: { color: COLORS.text, fontWeight: '600' },
  lockNote: { color: COLORS.dim, fontSize: 13, lineHeight: 19, marginTop: 18 },
  error: { color: COLORS.danger, fontSize: 14, marginVertical: 8 },
  notice: { color: COLORS.presence, fontSize: 14, marginVertical: 8 },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '700', marginBottom: 8 },
  body: { color: COLORS.dim, fontSize: 15, lineHeight: 22, marginBottom: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  headerTitle: { color: COLORS.text, fontSize: 17, fontWeight: '700', flex: 1, textAlign: 'center' },
  headerBack: { width: 60, paddingVertical: 6 },
  headerBackText: { color: COLORS.accent, fontSize: 15 },
  chatsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8 },
  chatsTitle: { color: COLORS.text, fontSize: 26, fontWeight: '800' },
  chatsSub: { color: COLORS.dim, fontSize: 12, marginTop: 2 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center' },
  iconBtnText: { color: COLORS.text, fontSize: 18 },
  search: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, color: COLORS.text, fontSize: 15 },
  searchWrap: { marginHorizontal: 16, marginBottom: 8 },
  searchGlow: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: 1.5, borderColor: COLORS.accent, borderRadius: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  rowName: { color: COLORS.text, fontSize: 16, fontWeight: '600' },
  rowTime: { color: COLORS.dim, fontSize: 12 },
  rowBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 2 },
  rowPreview: { color: COLORS.dim, fontSize: 14, flex: 1 },
  rowMeta: { color: COLORS.dim, fontSize: 12, marginTop: 2 },
  badge: { backgroundColor: COLORS.accent, borderRadius: 999, minWidth: 20, height: 20, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  empty: { color: COLORS.dim, fontSize: 15, textAlign: 'center', padding: 24 },
  emptyWrap: { padding: 16, alignItems: 'center' },
  emptySub: { color: COLORS.dim, fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 8 },
  chatHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  chatHeaderMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  chatName: { color: COLORS.text, fontSize: 16, fontWeight: '700' },
  chatStatus: { color: COLORS.dim, fontSize: 13 },
  menu: { backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border, paddingVertical: 4 },
  menuItem: { paddingHorizontal: 16, paddingVertical: 12 },
  menuText: { color: COLORS.text, fontSize: 15 },
  lockBanner: { backgroundColor: COLORS.surface, margin: 12, borderRadius: 12, padding: 12 },
  lockBannerText: { color: COLORS.dim, fontSize: 13, lineHeight: 18 },
  bubbleRow: { flexDirection: 'row', marginVertical: 2 },
  bubble: { maxWidth: '78%', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleMine: { backgroundColor: COLORS.bubbleMine, borderBottomRightRadius: 6 },
  bubbleOther: { backgroundColor: COLORS.bubbleOther, borderBottomLeftRadius: 6 },
  bubbleText: { color: COLORS.text, fontSize: 15, lineHeight: 20 },
  bubbleMeta: { color: 'rgba(255,255,255,0.75)', fontSize: 11, textAlign: 'right', marginTop: 4 },
  bubbleDelete: { color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: 6, textDecorationLine: 'underline' },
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
    backgroundColor: COLORS.bg,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  composerInput: { flex: 1, backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: '#3a4a6b', borderRadius: 22, paddingHorizontal: 16, paddingVertical: 11, color: COLORS.text, fontSize: 16, maxHeight: 120 },
  sendBtn: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  // Always fully visible: bright blue when ready, dark grey-blue when idle —
  // never faded to near-invisible like before.
  sendBtnReady: { backgroundColor: COLORS.accent },
  sendBtnIdle: { backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: '#3a4a6b' },
  sendBtnText: { color: '#fff', fontSize: 20 },
  blockedBar: { padding: 16, borderTopWidth: 1, borderTopColor: COLORS.border, alignItems: 'center' },
  modalWrap: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modal: { backgroundColor: COLORS.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '85%' },
  modalTitle: { color: COLORS.text, fontSize: 19, fontWeight: '700', marginBottom: 6 },
  modalSub: { color: COLORS.dim, fontSize: 14, marginBottom: 10 },
  modalSection: { color: COLORS.dim, fontSize: 13, lineHeight: 19, marginTop: 12 },
  mono: { color: COLORS.text, fontFamily: 'monospace', fontSize: 14, lineHeight: 20, marginTop: 10, backgroundColor: COLORS.surface2, borderRadius: 10, padding: 12 },
  optionRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  optionText: { color: COLORS.text, fontSize: 15 },
  settingsWrap: { flexGrow: 1, backgroundColor: COLORS.bg, paddingBottom: 24 },
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: '700', marginTop: 24, paddingHorizontal: 16 },
  sectionNote: { color: COLORS.dim, fontSize: 13, lineHeight: 19, paddingHorizontal: 16, marginTop: 6 },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  toggleLabel: { color: COLORS.text, fontSize: 15 },
  toggleValue: { color: COLORS.dim, fontSize: 15 },
});

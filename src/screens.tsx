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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { FadeIn, PressScale, Pulse, SlideIn, SpringIn, TypingDots } from './anim';
import { COLORS, DURATIONS, FONTS, FOOTER, MAX_MESSAGE_CHARS, RADII, SHADOWS, STUDIO, TAGLINE } from './theme';
import { OnboardingFlow } from './wabi';
import type { ChatData, ConversationSummary, PublicUser } from './types';
import type { Identity } from './crypto';
import { createIdentity, decryptCopy, safetyNumber } from './crypto';
import { store, type Session } from './store';
import { CallScreen } from './CallScreen';
import type { CallKind } from './calls';
import { Avatar, Card, DISAPPEAR_AFTER_SEEN, EmptyState, Field, PrimaryButton, SecondaryButton, UnreadBadge, disappearingLabel, displayNameOf, fmtListTime, fmtTime, lastSeenLabel } from './ui';

// ---------- shared ----------

function ErrorText({ message }: { message: string }) {
  if (!message) return null;
  return <Text style={styles.error}>{message}</Text>;
}

function Header({ title, onBack, right }: { title: string; onBack?: () => void; right?: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  // The header sits below the status bar / notch: without the top
  // inset it renders underneath them (the phone in the photos has a
  // waterdrop notch at the top centre, exactly where the title sits).
  return (
    <View style={[styles.header, { paddingTop: insets.top + 10, paddingBottom: 10 }]}>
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
// The splash + login experience is the Wabi-inspired onboarding scene
// (src/wabi.tsx): peach canvas, liquid-glass bubble, swipe-up into the
// login card. These two exports stay so existing imports keep working;
// App.tsx renders <OnboardingFlow> directly so the canvas survives the
// splash -> auth switch without remounting (the bubbles keep drifting
// and the card simply springs up).

export function SplashScreen({
  onEnter,
  onAuthed,
  ready,
}: {
  onEnter: () => void;
  onAuthed: (s: Session, user: PublicUser, identity: Identity | null, needsKeySetup: boolean) => void;
  ready: boolean;
}) {
  return <OnboardingFlow phase="splash" ready={ready} onEnter={onEnter} onAuthed={onAuthed} />;
}

export function AuthScreen({ onAuthed }: { onAuthed: (s: Session, user: PublicUser, identity: Identity | null, needsKeySetup: boolean) => void }) {
  return <OnboardingFlow phase="auth" ready onEnter={() => undefined} onAuthed={onAuthed} />;
}


export function KeySetupScreen({ username, onDone, onSignOut }: { username: string; onDone: (identity: Identity, user: PublicUser) => void; onSignOut: () => void }) {
  const insets = useSafeAreaInsets();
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
    <View style={[styles.authWrap, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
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

/** Soft placeholder rows shown while the chat list loads, instead of a
 *  bare "Loading chats…" line. Same card shape as a real chat row, gently
 *  pulsing — cheap (one opacity loop for the whole block, no glass). */
function ChatListSkeleton() {
  return (
    <Pulse>
      <View style={{ paddingTop: 4 }}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={styles.skeletonRow}>
            <View style={styles.skeletonAvatar} />
            <View style={{ flex: 1 }}>
              <View style={[styles.skeletonBar, { width: '45%' }]} />
              <View style={[styles.skeletonBar, { width: '80%', marginBottom: 0 }]} />
            </View>
          </View>
        ))}
      </View>
    </Pulse>
  );
}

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
  const insets = useSafeAreaInsets();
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
      <View style={[styles.chatsHeader, { paddingTop: insets.top + 14 }]}>
        <TouchableOpacity onPress={onSettings} style={styles.chatsProfile} activeOpacity={0.8}>
          <Avatar user={me} size={44} showPresence />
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
      <Text style={styles.chatsHeading}>Chats</Text>
      <View style={styles.searchWrap}>
        <Text style={styles.searchIcon}>⌕</Text>
        <TextInput
          style={styles.search}
          value={query}
          onChangeText={setQuery}
          placeholder="Search chats"
          placeholderTextColor={COLORS.placeholder}
          autoCapitalize="none"
          autoCorrect={false}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
        />
        <Animated.View pointerEvents="none" style={[styles.searchGlow, { opacity: searchGlow }]} />
      </View>
      {loading ? (
        <ChatListSkeleton />
      ) : filtered.length === 0 ? (
        <View style={styles.emptyWrap}>
          <EmptyState
            icon="💬"
            title="No chats yet."
            body="Say hello to someone — tap ✎ and type their exact username to start a private, encrypted chat. Nobody can find you unless they know your username."
            action={store.mode === 'local' ? <PrimaryButton label="Load a demo chat" onPress={loadDemo} /> : undefined}
          />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(c) => c.id}
          contentContainerStyle={{ paddingBottom: 16, paddingTop: 4 }}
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
        <Text style={[styles.footerCenter, { paddingBottom: insets.bottom + 10 }]}>{FOOTER}</Text>
      </FadeIn>
    </View>
  );
}

// ---------- chat thread ----------

const DISAPPEARING_OPTIONS: { label: string; seconds: number | null }[] = [
  { label: 'Off', seconds: null },
  { label: 'After seen', seconds: DISAPPEAR_AFTER_SEEN },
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
  // A call started from this chat ('voice' | 'video'), or null when not calling.
  const [outgoingCall, setOutgoingCall] = useState<CallKind | null>(null);
  const insets = useSafeAreaInsets();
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

  // Scroll to the bottom only when a NEW message arrives — never while
  // the user is reading older messages. The 2.5s poll reloads the list
  // constantly, and the old onContentSizeChange scroll yanked the view
  // on every reload, which felt like lag while scrolling.
  const msgCountRef = useRef(0);
  useEffect(() => {
    const n = chat?.messages.length ?? 0;
    if (n > msgCountRef.current) listRef.current?.scrollToEnd({ animated: true });
    msgCountRef.current = n;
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

  // Calls need the Supabase-connected build: in local mode the other
  // phone cannot be reached from this phone alone, so there is nobody
  // on the other end to ring.
  function startCall(kind: CallKind) {
    if (store.mode === 'local') {
      Alert.alert(
        'Calls need Supabase mode',
        'Calling another phone needs the Supabase-connected build — in local mode the other phone cannot be reached from this phone alone. Set up Supabase (see README, Step 4) and install that build on both phones.',
      );
      return;
    }
    setOutgoingCall(kind);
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
      <View style={[styles.chatHeader, { paddingTop: insets.top + 8 }]}>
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
        <TouchableOpacity onPress={() => startCall('voice')} style={styles.iconBtn} accessibilityLabel="Voice call">
          <Text style={styles.iconBtnText}>📞</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => startCall('video')} style={styles.iconBtn} accessibilityLabel="Video call">
          <Text style={styles.iconBtnText}>📹</Text>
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
          🔒 End-to-end encrypted
          {chat.disappearingSeconds ? ` • Disappearing: ${disappearingLabel(chat.disappearingSeconds).toLowerCase()}` : ''}
        </Text>
      </View>

      <FlatList
        ref={listRef}
        data={chat.messages}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8, gap: 6 }}
        windowSize={10}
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
            placeholderTextColor={COLORS.placeholder}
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
          {/* Bottom inset: the sheet's Close button used to hide behind
              the phone's own home / back buttons. The sheet now ends
              above the navigation bar. */}
          <View style={[styles.modal, { paddingBottom: insets.bottom + 20 }]}>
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
                <Text style={styles.body}>After seen: a new message disappears shortly after the other person has seen it. With a timer, new messages delete themselves when the timer ends. This can&apos;t stop screenshots or copying text before it disappears.</Text>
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

      {outgoingCall ? (
        <CallScreen
          me={me}
          other={other}
          conversationId={conversationId}
          isCaller
          incomingOffer={null}
          kind={outgoingCall}
          onEnd={() => setOutgoingCall(null)}
        />
      ) : null}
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
          placeholderTextColor={COLORS.placeholder}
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
          ? 'Only accounts created on this phone are findable. Create a second account (sign out, then Create account) to test, or use the demo chat.'
          : 'Accounts on any phone using Sidel are findable.'}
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
  onOpenDetail,
}: {
  me: PublicUser;
  identity: Identity;
  onClose: () => void;
  onLogout: () => void;
  onMeUpdated: (u: PublicUser) => void;
  onOpenDetail: (page: 'about' | 'security') => void;
}) {
  const [displayName, setDisplayName] = useState(me.displayName);
  const [bio, setBio] = useState(me.bio);
  const [notifications, setNotifications] = useState(true);
  const [blocked, setBlocked] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    void store.listBlocked(me.username).then(setBlocked).catch(() => undefined);
    // The toggle used to be local state only (always "On", wired to
    // nothing). It is now the saved setting the banner watcher reads.
    void store
      .getSettings()
      .then((s) => setNotifications(s.inAppNotifications))
      .catch(() => undefined);
  }, [me.username]);

  async function toggleNotifications() {
    const next = !notifications;
    setNotifications(next);
    await store.setSettings({ inAppNotifications: next });
  }

  async function pickPhoto() {
    setError('');
    setNotice('');
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError('Photo access was not allowed. Allow photos for Sidel in the phone settings, then try again.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
      base64: true,
    });
    if (result.canceled || !result.assets?.[0]) return;
    setPhotoBusy(true);
    try {
      const updated = await store.setProfilePhoto(me.username, result.assets[0]);
      onMeUpdated(updated);
      setNotice('Profile photo updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the photo.');
    } finally {
      setPhotoBusy(false);
    }
  }

  async function removePhoto() {
    setError('');
    setNotice('');
    setPhotoBusy(true);
    try {
      const updated = await store.removeProfilePhoto(me.username);
      onMeUpdated(updated);
      setNotice('Profile photo removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove the photo.');
    } finally {
      setPhotoBusy(false);
    }
  }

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

  function confirmSignOut() {
    Alert.alert('Sign out?', 'You will need your username and password to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: onLogout },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={[styles.settingsWrap, { paddingBottom: insets.bottom + 24 }]}>
      <Header title="Settings" onBack={onClose} />
      <View style={{ alignItems: 'center', marginTop: 16 }}>
        {/* The avatar is a button now: tapping it used to do nothing,
            which is why the photo could never be changed. */}
        <TouchableOpacity onPress={pickPhoto} disabled={photoBusy} activeOpacity={0.8}>
          <Avatar user={me} size={84} />
        </TouchableOpacity>
        <Text style={styles.title}>{displayNameOf(me)}</Text>
        <Text style={styles.modalSub}>@{me.username}</Text>
        <TouchableOpacity onPress={pickPhoto} disabled={photoBusy}>
          <Text style={{ color: COLORS.accent, fontSize: 14, fontWeight: '600', marginTop: 4 }}>
            {photoBusy ? 'Saving photo…' : me.avatarUrl ? 'Change photo' : 'Add a profile photo'}
          </Text>
        </TouchableOpacity>
        {me.avatarUrl ? (
          <TouchableOpacity onPress={removePhoto} disabled={photoBusy}>
            <Text style={{ color: COLORS.danger, fontSize: 13, marginTop: 6 }}>Remove photo</Text>
          </TouchableOpacity>
        ) : null}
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
        <TouchableOpacity style={styles.toggleRow} onPress={toggleNotifications}>
          <Text style={styles.toggleLabel}>In-app notifications</Text>
          <Text style={styles.toggleValue}>{notifications ? 'On' : 'Off'}</Text>
        </TouchableOpacity>
        <Text style={styles.sectionNote}>When this is on, a new message shows a banner at the top while you are in the app. Push notifications (when the app is closed) need a push service and are not included in this free build. Muting a chat hides its badge in the list.</Text>
      </Card>

      <Text style={styles.sectionTitle}>Security</Text>
      <Card>
        <Text style={styles.cardLabel}>Your safety number</Text>
        <Text style={styles.mono}>{safetyNumber(identity.publicKeyJwk)}</Text>
        <Text style={styles.sectionNote}>Compare this with what your contact sees for you. If it changes, your key changed — usually a new device.</Text>
        <TouchableOpacity style={styles.detailRow} onPress={() => onOpenDetail('security')}>
          <Text style={styles.detailRowText}>How encryption works</Text>
          <Text style={styles.detailChevron}>›</Text>
        </TouchableOpacity>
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

      <Text style={styles.sectionTitle}>About</Text>
      <Card>
        <TouchableOpacity style={styles.detailRow} onPress={() => onOpenDetail('about')}>
          <View style={{ flex: 1 }}>
            <Text style={styles.detailRowText}>About this build</Text>
            <Text style={styles.sectionNote}>Sidel 1.0.0 — by {STUDIO}</Text>
          </View>
          <Text style={styles.detailChevron}>›</Text>
        </TouchableOpacity>
      </Card>

      <View style={{ marginTop: 24 }}>
        <TouchableOpacity style={styles.signOutBtn} onPress={confirmSignOut}>
          <Text style={styles.signOutText}>Sign out</Text>
        </TouchableOpacity>
      </View>
      <FadeIn delay={300} y={6}>
        <Text style={[styles.footerCenter, { paddingBottom: insets.bottom + 10 }]}>{FOOTER}</Text>
      </FadeIn>
    </ScrollView>
  );
}

/** Detail pages for the long technical text that used to sit on the
 *  Settings screen itself. About holds the build / backend details;
 *  Security explains how the encryption works, in plain words. */
export function SettingsDetailScreen({
  page,
  onBack,
}: {
  page: 'about' | 'security';
  onBack: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView contentContainerStyle={[styles.settingsWrap, { paddingBottom: insets.bottom + 24 }]}>
      <Header title={page === 'about' ? 'About this build' : 'Security'} onBack={onBack} />
      <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
        {page === 'about' ? (
          <Card>
            <Text style={styles.body}>Sidel 1.0.0 — by {STUDIO}</Text>
            <Text style={styles.body}>Package com.murtaza.chatspark</Text>
            <Text style={styles.body}>
              Backend: Supabase (Postgres + Realtime). With no Supabase configured, the app runs in local demo mode
              on this phone only.
            </Text>
            <Text style={styles.body}>
              Encryption: ECDH P-256 + AES-256-GCM, with the keys kept on this device. This is not the Signal
              double-ratchet.
            </Text>
            <Text style={styles.body}>{TAGLINE}</Text>
            <Text style={[styles.body, { marginBottom: 0 }]}>{FOOTER}</Text>
          </Card>
        ) : (
          <Card>
            <Text style={styles.body}>
              Every message is encrypted on your device before it is sent. The server only ever stores ciphertext, the
              IV and an ephemeral public key — never your words.
            </Text>
            <Text style={styles.body}>
              Each account has its own long-term key, made on the device where the account first signs in. A new
              device makes a new key, so messages sent to the old key stay locked there — that is why old messages can
              show as undecryptable after reinstalling.
            </Text>
            <Text style={styles.body}>
              Your safety number is a fingerprint of your key. Compare it with what a contact sees for you, in person
              or on a call you trust: if it changed, the key changed — usually a new device.
            </Text>
            <Text style={[styles.body, { marginBottom: 0 }]}>
              This is not the Signal double-ratchet, and the server can still see who messaged whom and when.
            </Text>
          </Card>
        )}
      </View>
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
  title: { color: COLORS.text, fontSize: 24, fontWeight: '800', fontFamily: FONTS.serif, marginBottom: 8 },
  body: { color: COLORS.dim, fontSize: 15, lineHeight: 22, marginBottom: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 12, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  headerTitle: { color: COLORS.text, fontSize: 17, fontWeight: '700', fontFamily: FONTS.serif, flex: 1, textAlign: 'center' },
  headerBack: { width: 60, paddingVertical: 6 },
  headerBackText: { color: COLORS.accent, fontSize: 15, fontWeight: '600' },
  chatsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  chatsProfile: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 },
  chatsHeading: { color: COLORS.text, fontSize: 30, fontWeight: '700', fontFamily: FONTS.serif, paddingHorizontal: 16, paddingTop: 2, paddingBottom: 4 },
  iconBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  iconBtnText: { color: COLORS.text, fontSize: 18 },
  search: { flex: 1, color: COLORS.text, fontSize: 15, paddingVertical: 10 },
  searchIcon: { color: COLORS.dim, fontSize: 18, marginRight: 8 },
  searchWrap: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginTop: 12, marginBottom: 8, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 24, paddingHorizontal: 14 },
  searchGlow: { position: 'absolute', top: -1, left: -1, right: -1, bottom: -1, borderWidth: 2, borderColor: COLORS.accent, borderRadius: 24 },
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginBottom: 8, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADII.card, padding: 14 },
  skeletonAvatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: COLORS.surface2 },
  skeletonBar: { height: 12, borderRadius: 6, backgroundColor: COLORS.surface2, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 13, marginHorizontal: 16, marginBottom: 8, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADII.card, ...SHADOWS.card },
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
  lockBanner: { backgroundColor: COLORS.accentSoft, marginHorizontal: 12, marginTop: 10, marginBottom: 4, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12 },
  lockBannerText: { color: COLORS.accentDark, fontSize: 12, lineHeight: 17, textAlign: 'center' },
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
  modalTitle: { color: COLORS.text, fontSize: 19, fontWeight: '800', fontFamily: FONTS.serif, marginBottom: 6 },
  modalSub: { color: COLORS.dim, fontSize: 14, marginBottom: 10 },
  modalSection: { color: COLORS.dim, fontSize: 13, lineHeight: 19, marginTop: 12 },
  mono: { color: COLORS.text, fontFamily: 'monospace', fontSize: 14, lineHeight: 20, marginTop: 10, backgroundColor: COLORS.surface2, borderRadius: 10, padding: 12 },
  optionRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  optionText: { color: COLORS.text, fontSize: 15 },
  settingsWrap: { flexGrow: 1, backgroundColor: COLORS.bg, paddingBottom: 24 },
  sectionTitle: { color: COLORS.text, fontSize: 17, fontWeight: '700', fontFamily: FONTS.serif, marginTop: 24, marginBottom: 8, paddingHorizontal: 16 },
  sectionNote: { color: COLORS.dim, fontSize: 13, lineHeight: 19, marginTop: 6 },
  cardLabel: { color: COLORS.dim, fontSize: 13, fontWeight: '600', marginBottom: 8 },
  detailRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 12, marginTop: 10, borderTopWidth: 1, borderTopColor: COLORS.border },
  detailRowText: { color: COLORS.text, fontSize: 15, fontWeight: '600' },
  detailChevron: { color: COLORS.accent, fontSize: 22, fontWeight: '700' },
  signOutBtn: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.danger, borderRadius: RADII.button, paddingVertical: 14, alignItems: 'center' },
  signOutText: { color: COLORS.danger, fontSize: 15, fontWeight: '700' },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
  toggleLabel: { color: COLORS.text, fontSize: 15 },
  toggleValue: { color: COLORS.dim, fontSize: 15 },
});

import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import * as Updates from 'expo-updates';
import { COLORS } from './src/theme';
import { ScreenFade } from './src/anim';
import { OnboardingFlow } from './src/wabi';
import type { PublicUser } from './src/types';
import type { Identity } from './src/crypto';
import { decryptCopy, loadIdentity } from './src/crypto';
import { store, type Session } from './src/store';
import { displayNameOf, Avatar } from './src/ui';
import { CallScreen } from './src/CallScreen';
import {
  OFFER_MAX_AGE_MS,
  deleteSignal,
  pollSignalsForUser,
  sdpFromPayload,
  sendSignal,
  type CallKind,
  type SdpDescription,
} from './src/calls';
import {
  ChatScreen,
  ChatsScreen,
  KeySetupScreen,
  NewChatScreen,
  SettingsDetailScreen,
  SettingsScreen,
} from './src/screens';

type Screen =
  | { name: 'splash' }
  | { name: 'auth' }
  | { name: 'key-setup' }
  | { name: 'chats' }
  | { name: 'chat'; conversationId: string }
  | { name: 'new-chat' }
  | { name: 'settings' }
  | { name: 'settings-detail'; page: 'about' | 'security' };

type Banner = { conversationId: string; name: string; preview: string };

/** A call ringing on this phone, waiting for Accept / Decline. */
type IncomingCall = {
  conversationId: string;
  fromUser: PublicUser;
  kind: CallKind;
  offer: SdpDescription;
  signalId: string;
};

/** A call on screen right now (outgoing from a chat, or accepted here). */
type ActiveCall = {
  conversationId: string;
  other: PublicUser;
  kind: CallKind;
  isCaller: boolean;
  incomingOffer: SdpDescription | null;
};

function AppInner() {
  const insets = useSafeAreaInsets();
  const [screen, setScreen] = useState<Screen>({ name: 'splash' });
  // The splash animation takes ~1.2s to play (logo pop, brand, tagline,
  // footer). Hold it for at least 1.5s so it is actually seen, instead
  // of jumping straight to login the moment the session check finishes.
  const [splashReady, setSplashReady] = useState(false);
  const [pendingScreen, setPendingScreen] = useState<Screen | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSplashReady(true), 1500);
    return () => clearTimeout(t);
  }, []);

  // NOTE: the screen is NEVER flipped to pendingScreen on its own. The
  // splash stays put until the user deliberately swipes up (see
  // OnboardingFlow); only then does onEnter move to pendingScreen.
  // An earlier version auto-advanced here after 1.5s, which made the
  // login card rise by itself — exactly the bug Murtaza reported.

  // Over-the-air updates (Expo Updates): when a small update is published
  // (screens, colours, animations, text), download it silently on launch
  // and restart the app once so it takes effect — no APK reinstall.
  // Fully guarded: in development, in Expo Go, or before the app is linked
  // to an Expo project (no update URL yet), Updates.isEnabled is false and
  // this does nothing. Any failure is swallowed on purpose — the app must
  // never block, crash or show an error just because an update check failed.
  useEffect(() => {
    (async () => {
      try {
        if (__DEV__ || !Updates.isEnabled) return;
        const check = await Updates.checkForUpdateAsync();
        if (!check.isAvailable) return;
        await Updates.fetchUpdateAsync();
        await Updates.reloadAsync();
      } catch {
        // Silent on purpose: keep using the installed version.
      }
    })();
  }, []);
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<PublicUser | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);

  useEffect(() => {
    // Restore the saved session, if any.
    (async () => {
      const saved = await store.loadSession();
      if (!saved) {
        setPendingScreen({ name: 'auth' });
        return;
      }
      const user = await store.me(saved.username);
      if (!user) {
        await store.saveSession(null);
        setPendingScreen({ name: 'auth' });
        return;
      }
      const ident = await loadIdentity(saved.username);
      setSession(saved);
      setMe(user);
      if (ident && ident.publicKeyJwk === user.publicKeyJwk) {
        setIdentity(ident);
        setPendingScreen({ name: 'chats' });
      } else {
        setIdentity(null);
        setPendingScreen({ name: 'key-setup' });
      }
    })();
  }, []);

  useEffect(() => {
    store.startRealtime();
    if (session) void store.setOnline(session.username, true);
    // Polling in the screens is the delivery mechanism; this keeps
    // presence fresh while the app is open.
    const t = setInterval(() => {
      if (session) void store.setOnline(session.username, true);
    }, 60000);
    return () => clearInterval(t);
  }, [session]);

  // ---------- in-app notifications (problem 12) ----------
  // What happened before: the Settings toggle was local state wired to
  // nothing, and there was NO banner at all — the only sign of a new
  // message was the small unread badge on the chat row. So a message
  // from another account arrived silently unless the user happened to
  // be staring at the list. This watcher polls the conversation list
  // (the same call the list screen already makes) and shows a banner
  // whenever a new incoming message lands in a chat the user is not
  // already looking at. It respects the saved toggle and muted chats.
  // It is IN-APP only: with the app closed nothing runs, so no banner
  // can appear — real push notifications still need a push service
  // (see the note in Settings), which this build does not have.
  const [banner, setBanner] = useState<Banner | null>(null);
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const bannerRef = useRef<Banner | null>(null);
  bannerRef.current = banner;
  const seenRef = useRef(new Map<string, { lastId: string | null; unread: number }>());

  useEffect(() => {
    if (!session || !me || !identity) return;
    const username = me.username;
    const ident = identity;
    async function check() {
      try {
        const [list, settings] = await Promise.all([
          store.listConversations(username),
          store.getSettings(),
        ]);
        for (const c of list) {
          const lastId = c.lastMessage?.id ?? null;
          const prev = seenRef.current.get(c.id);
          // First sight of a conversation: learn the baseline silently,
          // so old unread messages never raise a banner on launch.
          if (!prev) {
            seenRef.current.set(c.id, { lastId, unread: c.unreadCount });
            continue;
          }
          const isNew =
            lastId !== null && lastId !== prev.lastId && c.unreadCount > prev.unread;
          seenRef.current.set(c.id, { lastId, unread: c.unreadCount });
          if (!isNew || !c.lastMessage || c.lastMessage.mine) continue;
          if (c.muted || !settings.inAppNotifications) continue;
          const cur = screenRef.current;
          if (cur.name === 'chat' && cur.conversationId === c.id) continue;
          let preview = 'New message';
          try {
            preview = decryptCopy(ident, {
              ciphertext: c.lastMessage.ciphertextTo,
              iv: c.lastMessage.ivTo,
              ephemeral: c.lastMessage.ephemeralTo,
            });
          } catch {
            preview = 'New message';
          }
          setBanner({ conversationId: c.id, name: displayNameOf(c.other), preview });
        }
        // The banner's chat is now open some other way — drop the banner.
        const b = bannerRef.current;
        if (b) {
          const cur = screenRef.current;
          if (cur.name === 'chat' && cur.conversationId === b.conversationId) setBanner(null);
        }
      } catch {
        // Next poll retries; a missed poll must never break the app.
      }
    }
    void check();
    const t = setInterval(check, 3000);
    return () => clearInterval(t);
  }, [session, me, identity]);

  // The banner dismisses itself after a few seconds.
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 5000);
    return () => clearTimeout(t);
  }, [banner]);

  // ---------- incoming calls ----------
  // Same idea as the message banner, but for calls: while a session
  // exists, poll `call_signals` every ~3s for an 'offer' addressed to
  // this user. The caller's phone keeps ringing until this phone
  // answers or the offer goes stale (2 minutes). This is IN-APP only:
  // with the app closed nothing runs, so no call can ring in — real
  // push notifications still need a push service, which this build
  // does not have. Own signals are never shown as incoming.
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCall | null>(null);
  const incomingCallRef = useRef<IncomingCall | null>(null);
  incomingCallRef.current = incomingCall;
  const activeCallRef = useRef<ActiveCall | null>(null);
  activeCallRef.current = activeCall;

  useEffect(() => {
    if (!session || !me) return;
    const username = me.username;
    async function check() {
      try {
        // Already in a call, or already showing one ringing: leave it.
        if (activeCallRef.current || incomingCallRef.current) return;
        const signals = await pollSignalsForUser(username);
        const now = Date.now();
        for (const s of signals) {
          if (s.kind !== 'offer') continue;
          if (s.fromUsername === username) continue;
          if (now - new Date(s.createdAt).getTime() > OFFER_MAX_AGE_MS) {
            // Stale offer nobody answered — clear it so it never rings later.
            await deleteSignal(s.id);
            continue;
          }
          const offer = sdpFromPayload(s.payload);
          if (!offer) {
            await deleteSignal(s.id);
            continue;
          }
          const fromUser = await store.me(s.fromUsername);
          if (!fromUser) {
            await deleteSignal(s.id);
            continue;
          }
          // The offer's media lines say what kind of call it is: a
          // video offer carries an m=video line, a voice offer does not.
          const kind: CallKind = /^m=video/m.test(offer.sdp) ? 'video' : 'voice';
          setIncomingCall({ conversationId: s.conversationId, fromUser, kind, offer, signalId: s.id });
          return;
        }
      } catch {
        // Next poll retries; a missed poll must never break the app.
      }
    }
    void check();
    const t = setInterval(check, 3000);
    return () => clearInterval(t);
  }, [session, me]);

  async function acceptIncoming() {
    const call = incomingCall;
    if (!call) return;
    setIncomingCall(null);
    await deleteSignal(call.signalId);
    setActiveCall({
      conversationId: call.conversationId,
      other: call.fromUser,
      kind: call.kind,
      isCaller: false,
      incomingOffer: call.offer,
    });
  }

  async function declineIncoming() {
    const call = incomingCall;
    if (!call || !me) return;
    setIncomingCall(null);
    try {
      await sendSignal(call.conversationId, me.username, call.fromUser.username, 'decline', {});
    } catch {
      // Declining locally matters more than the signal arriving.
    }
    await deleteSignal(call.signalId);
  }

  function handleAuthed(s: Session, user: PublicUser, ident: Identity | null, needsKeySetup: boolean) {
    setSession(s);
    setMe(user);
    setIdentity(ident);
    setScreen(needsKeySetup ? { name: 'key-setup' } : { name: 'chats' });
  }

  async function handleLogout() {
    if (session) await store.setOnline(session.username, false);
    await store.saveSession(null);
    setSession(null);
    setMe(null);
    setIdentity(null);
    setBanner(null);
    setIncomingCall(null);
    setActiveCall(null);
    seenRef.current.clear();
    setScreen({ name: 'auth' });
  }

  // The key changes on every screen switch, so the new screen mounts fresh
  // and fades + slides in instead of cutting in instantly.
  const screenKey = screen.name === 'chat' ? `chat-${screen.conversationId}` : screen.name;
  // Splash + login share ONE persistent <OnboardingFlow> so the Skia
  // canvas (bubbles, glass, headline) never remounts between them: the
  // swipe-up simply springs the login card up over the same live scene.
  const showOnboarding = screen.name === 'splash' || screen.name === 'auth';

  return (
    // NOTE: plain View, not SafeAreaView. react-native's SafeAreaView
    // only insets on iOS — on Android it does nothing, which is why
    // every inner screen used to render underneath the status bar and
    // the notch. Each screen now takes its own top inset with
    // useSafeAreaInsets (see src/screens.tsx), so this wrapper must
    // not add one of its own or iOS would get it twice.
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <StatusBar style="dark" />
      {showOnboarding ? (
        <OnboardingFlow
          phase={screen.name as 'splash' | 'auth'}
          ready={pendingScreen !== null && splashReady}
          onEnter={() => setScreen(pendingScreen ?? { name: 'auth' })}
          onAuthed={handleAuthed}
        />
      ) : (
      <ScreenFade key={screenKey}>
      {screen.name === 'key-setup' && session && me ? (
        <KeySetupScreen
          username={session.username}
          onDone={(ident, user) => {
            setIdentity(ident);
            setMe(user);
            setScreen({ name: 'chats' });
          }}
          onSignOut={handleLogout}
        />
      ) : null}
      {screen.name === 'chats' && me && identity ? (
        <ChatsScreen
          me={me}
          identity={identity}
          onOpenChat={(id) => setScreen({ name: 'chat', conversationId: id })}
          onNewChat={() => setScreen({ name: 'new-chat' })}
          onSettings={() => setScreen({ name: 'settings' })}
          onRefresh={() => undefined}
        />
      ) : null}
      {screen.name === 'chat' && me && identity ? (
        <ChatScreen
          me={me}
          identity={identity}
          conversationId={screen.conversationId}
          onBack={() => setScreen({ name: 'chats' })}
          onDeleted={() => setScreen({ name: 'chats' })}
        />
      ) : null}
      {screen.name === 'new-chat' && me ? (
        <NewChatScreen
          me={me}
          onClose={() => setScreen({ name: 'chats' })}
          onOpenConversation={(id) => setScreen({ name: 'chat', conversationId: id })}
        />
      ) : null}
      {screen.name === 'settings' && me && identity ? (
        <SettingsScreen
          me={me}
          identity={identity}
          onClose={() => setScreen({ name: 'chats' })}
          onLogout={handleLogout}
          onMeUpdated={setMe}
          onOpenDetail={(page) => setScreen({ name: 'settings-detail', page })}
        />
      ) : null}
      {screen.name === 'settings-detail' ? (
        <SettingsDetailScreen page={screen.page} onBack={() => setScreen({ name: 'settings' })} />
      ) : null}
      </ScreenFade>
      )}
      {banner && !showOnboarding ? (
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => {
            const id = banner.conversationId;
            setBanner(null);
            setScreen({ name: 'chat', conversationId: id });
          }}
          style={[styles.banner, { top: insets.top + 8 }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.bannerName} numberOfLines={1}>
              {banner.name}
            </Text>
            <Text style={styles.bannerPreview} numberOfLines={1}>
              {banner.preview}
            </Text>
          </View>
          <TouchableOpacity onPress={() => setBanner(null)} hitSlop={12} style={styles.bannerClose}>
            <Text style={styles.bannerCloseText}>✕</Text>
          </TouchableOpacity>
        </TouchableOpacity>
      ) : null}
      {incomingCall && !showOnboarding ? (
        <View style={[styles.callCard, { top: insets.top + 8 }]}>
          <Avatar user={incomingCall.fromUser} size={48} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.callCardName} numberOfLines={1}>
              {displayNameOf(incomingCall.fromUser)}
            </Text>
            <Text style={styles.callCardSub}>Incoming {incomingCall.kind} call…</Text>
          </View>
          <TouchableOpacity
            onPress={() => void declineIncoming()}
            hitSlop={8}
            style={[styles.callCardBtn, styles.callCardDecline]}>
            <Text style={[styles.callCardBtnText, styles.callCardDeclineText]}>Decline</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => void acceptIncoming()}
            hitSlop={8}
            style={[styles.callCardBtn, styles.callCardAccept]}>
            <Text style={styles.callCardBtnText}>Accept</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {activeCall && me ? (
        <CallScreen
          me={me}
          other={activeCall.other}
          conversationId={activeCall.conversationId}
          isCaller={activeCall.isCaller}
          incomingOffer={activeCall.incomingOffer}
          kind={activeCall.kind}
          onEnd={() => setActiveCall(null)}
        />
      ) : null}
    </View>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AppInner />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowColor: '#3A2A20',
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  bannerName: { color: COLORS.text, fontSize: 15, fontWeight: '700' },
  bannerPreview: { color: COLORS.dim, fontSize: 14, marginTop: 1 },
  bannerClose: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  bannerCloseText: { color: COLORS.dim, fontSize: 15 },
  callCard: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowColor: '#3A2A20',
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  callCardName: { color: COLORS.text, fontSize: 15, fontWeight: '700' },
  callCardSub: { color: COLORS.dim, fontSize: 14, marginTop: 1 },
  callCardBtn: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
  callCardDecline: { backgroundColor: COLORS.surface2 },
  callCardAccept: { backgroundColor: COLORS.presence },
  callCardBtnText: { color: COLORS.textOnAccent, fontSize: 14, fontWeight: '700' },
  callCardDeclineText: { color: COLORS.text },
});

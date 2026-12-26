import React, { useEffect, useState } from 'react';
import { SafeAreaView } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import * as Updates from 'expo-updates';
import { COLORS } from './src/theme';
import { ScreenFade } from './src/anim';
import { OnboardingFlow } from './src/wabi';
import type { PublicUser } from './src/types';
import type { Identity } from './src/crypto';
import { loadIdentity } from './src/crypto';
import { store, type Session } from './src/store';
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

export default function App() {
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
    <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider>
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.bg }}>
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
    </SafeAreaView>
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

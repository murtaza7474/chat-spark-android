import React, { useEffect, useRef, useState } from 'react';
import { Animated, Keyboard, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import {
  PlayfairDisplay_400Regular,
  PlayfairDisplay_400Regular_Italic,
  PlayfairDisplay_700Bold,
} from '@expo-google-fonts/playfair-display';
import { FadeIn, SpringIn } from './anim';
import { COLORS, DURATIONS, FONTS, FOOTER, RADII, SHADOWS, WABI } from './theme';
import type { PublicUser } from './types';
import type { Identity } from './crypto';
import { createIdentity } from './crypto';
import { store, type Session } from './store';
import { Field, PrimaryButton } from './ui';

// Small error line for the form (the shared ErrorText lives in screens.tsx,
// which this file must not import — screens.tsx imports this file).

function FormError({ message }: { message: string }) {
  if (!message) return null;
  return <Text style={styles.error}>{message}</Text>;
}

/**
 * The sign-in / create-account form — the exact same behaviour as the old
 * AuthScreen: same validation, same store.ts calls, same Supabase /
 * local-mode logic, same session handling. Only the presentation changed:
 * warm paper card, Playfair editorial headings.
 *
 * Rendered by the Wabi onboarding scene (src/wabi.tsx), which slides this
 * card up over the peach canvas. `fontsLoaded` is supplied by the parent;
 * when false the headings fall back to the system serif.
 */
export function AuthForm({
  onAuthed,
  fontsLoaded,
}: {
  onAuthed: (s: Session, user: PublicUser, identity: Identity | null, needsKeySetup: boolean) => void;
  fontsLoaded: boolean;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Whole-form fade used on a successful submit, before moving on.
  const formOpacity = useState(() => new Animated.Value(1))[0];
  const insets = useSafeAreaInsets();

  // Keyboard handling: when the keyboard opens, the focused field is
  // scrolled into view above it, and extra bottom padding is added so
  // the button can be scrolled fully above the keyboard too. Before
  // this, the password field and the button hid under the keyboard and
  // the card could not be moved up.
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  // Field Y positions, kept in a stable object (same pattern as
  // formOpacity above) — written from onLayout handlers, read from
  // onFocus handlers, never during render.
  const [fieldTops] = useState<Record<string, number>>({});
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => setKeyboardHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  function scrollToField(key: string) {
    const y = fieldTops[key];
    if (y === undefined) return;
    scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
  }
  function onFieldLayout(key: string) {
    return (e: { nativeEvent: { layout: { y: number } } }) => {
      fieldTops[key] = e.nativeEvent.layout.y;
    };
  }

  function fadeThenAuthed(s: Session, user: PublicUser, ident: Identity | null, needsKeySetup: boolean) {
    Animated.timing(formOpacity, { toValue: 0, duration: DURATIONS.modal, useNativeDriver: true }).start(() =>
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

  const headingFont = fontsLoaded ? FONTS.serif : 'serif';
  const bodyFont = fontsLoaded ? FONTS.serifRegular : 'serif';
  const italicFont = fontsLoaded ? FONTS.serifItalic : 'serif';

  return (
    <Animated.View style={[styles.card, { opacity: formOpacity }]}>
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={[styles.cardScroll, { paddingBottom: 28 + keyboardHeight }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        {/* Little grabber — a hint that this card arrived from below. */}
        <View style={styles.grabber} />
        <SpringIn delay={0} y={18}>
          <Text style={[styles.heading, { fontFamily: headingFont }]}>
            {mode === 'login' ? 'Welcome Back' : 'Create Something New'}
          </Text>
          <Text style={[styles.sub, { fontFamily: italicFont }]}>
            {mode === 'login' ? 'Pick up right where you left off.' : 'Your username is all you need.'}
          </Text>
        </SpringIn>

        <SpringIn delay={90} y={18}>
          <View onLayout={onFieldLayout('username')}>
            <Field
              label="Username"
              value={username}
              onChangeText={setUsername}
              placeholder="e.g. murtaza"
              onFocus={() => scrollToField('username')}
            />
          </View>
        </SpringIn>
        {mode === 'register' ? (
          <SpringIn delay={170} y={18}>
            <View onLayout={onFieldLayout('displayName')}>
              <Field
                label="Display name (optional)"
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="How people see you"
                autoCapitalize="words"
                onFocus={() => scrollToField('displayName')}
              />
            </View>
          </SpringIn>
        ) : null}
        <SpringIn delay={mode === 'register' ? 250 : 170} y={18}>
          <View onLayout={onFieldLayout('password')}>
            <Field
              label="Password"
              value={password}
              onChangeText={setPassword}
              placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'}
              secureTextEntry
              onFocus={() => scrollToField('password')}
            />
          </View>
        </SpringIn>
        <FadeIn key={error || 'no-error'} delay={0} y={6} duration={200}>
          <FormError message={error} />
        </FadeIn>
        <SpringIn delay={mode === 'register' ? 330 : 250} y={16}>
          <PrimaryButton
            label={busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
            onPress={submit}
            disabled={busy}
          />
        </SpringIn>
        <TouchableOpacity
          onPress={() => {
            setMode(mode === 'login' ? 'register' : 'login');
            setError('');
          }}
          style={styles.switch}>
          <Text style={[styles.switchText, { fontFamily: bodyFont }]}>
            {mode === 'login' ? 'New here? ' : 'Already have an account? '}
            <Text style={styles.switchLink}>{mode === 'login' ? 'Create account' : 'Sign in'}</Text>
          </Text>
        </TouchableOpacity>
        <Text style={styles.modeNote}>
          {store.mode === 'supabase'
            ? '● Supabase mode — real messaging between phones'
            : '● Local mode — accounts and messages stay on this phone'}
        </Text>
        <Text style={styles.lockNote}>
          🔒 No email or phone number needed. Messages are end-to-end encrypted on your device — the server only
          stores ciphertext it cannot read.
        </Text>
      </ScrollView>
      {/* Fixed signature footer: always visible at the bottom of the
          card, lifted above the Android navigation bar by the safe-area
          inset. It used to sit at the end of the scrollable content,
          below the fold — and under the nav bar — so it could not be
          seen on the login screen. */}
      <View style={[styles.fixedFooter, { paddingBottom: insets.bottom + 10 }]}>
        <Text style={styles.footer}>{FOOTER}</Text>
      </View>
    </Animated.View>
  );
}

/** Loads the Playfair fonts for the onboarding. Safe to call in several
 *  places — expo-font caches the load. Returns true once ready. */
export function usePlayfairFonts(): boolean {
  const [loaded] = useFonts({
    PlayfairDisplay_400Regular,
    PlayfairDisplay_400Regular_Italic,
    PlayfairDisplay_700Bold,
  });
  return loaded;
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: WABI.card,
    borderTopLeftRadius: RADII.sheet,
    borderTopRightRadius: RADII.sheet,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: WABI.cardBorder,
    ...SHADOWS.sheet,
  },
  cardScroll: {
    paddingHorizontal: 24,
    paddingTop: 10,
    paddingBottom: 28,
  },
  grabber: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#EAD9C8',
    alignSelf: 'center',
    marginBottom: 18,
  },
  heading: {
    fontSize: 30,
    lineHeight: 36,
    color: WABI.ink,
    marginBottom: 6,
  },
  sub: {
    fontSize: 17,
    lineHeight: 23,
    color: WABI.inkSoft,
    marginBottom: 20,
  },
  switch: { alignSelf: 'center', marginTop: 18, paddingVertical: 6 },
  switchText: { fontSize: 15, color: WABI.inkSoft },
  switchLink: { color: COLORS.accent, fontWeight: '700' },
  modeNote: {
    textAlign: 'center',
    fontSize: 12,
    color: COLORS.dim,
    marginTop: 16,
  },
  lockNote: {
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.dim,
    marginTop: 10,
  },
  footer: {
    textAlign: 'center',
    fontSize: 12,
    letterSpacing: 2,
    color: WABI.inkFaint,
  },
  // Fixed footer row at the bottom of the card (outside the ScrollView).
  fixedFooter: {
    borderTopWidth: 1,
    borderTopColor: WABI.cardBorder,
    paddingTop: 10,
    backgroundColor: WABI.card,
  },
  error: {
    color: COLORS.danger,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 10,
    textAlign: 'center',
  },
});

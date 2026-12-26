import React, { useEffect, useState } from 'react';
import { Animated, Image, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { COLORS, DURATIONS, FONTS, RADII, SHADOWS } from './theme';
import { PopIn } from './anim';
import type { PublicUser } from './types';

export function displayNameOf(user: PublicUser): string {
  return user.displayName.trim() || `@${user.username}`;
}

export function initialsOf(user: PublicUser): string {
  const name = user.displayName.trim() || user.username;
  const parts = name.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts[1]?.[0] ?? '') : '')).toUpperCase();
}

/** Warm Wabi hues for avatars — terracotta, amber, rose, lilac, mint —
 *  so the coloured initials match the peach/cream app instead of the
 *  old cold blue-violet range. */
const AVATAR_HUES = [12, 36, 348, 268, 158];
export function avatarHue(username: string): number {
  let hash = 0;
  for (let i = 0; i < username.length; i++) hash = (hash * 31 + username.charCodeAt(i)) % 360;
  return AVATAR_HUES[Math.abs(hash) % AVATAR_HUES.length];
}

export function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function fmtListTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return fmtTime(iso);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export function lastSeenLabel(user: PublicUser): string {
  if (user.online) return 'online';
  if (!user.lastSeenAt) return 'offline';
  const diffMs = Date.now() - new Date(user.lastSeenAt).getTime();
  if (diffMs < 60_000) return 'last seen just now';
  if (diffMs < 60 * 60_000) return `last seen ${Math.floor(diffMs / 60_000)}m ago`;
  return `last seen ${fmtListTime(user.lastSeenAt)}`;
}

export function disappearingLabel(seconds: number | null): string {
  if (seconds === -1) return 'After seen';
  if (!seconds) return 'Off';
  if (seconds < 3600) return `${Math.round(seconds / 60)} minutes`;
  if (seconds <= 86400) return `${Math.round(seconds / 3600)} hours`;
  const days = Math.round(seconds / 86400);
  return days === 1 ? '1 day' : `${days} days`;
}

/**
 * Sentinel for "disappear after seen": conversations store
 * disappearingSeconds = -1 for this mode. -1 is truthy, so every place
 * that treats the value as a timer must check `> 0` first (see store).
 */
export const DISAPPEAR_AFTER_SEEN = -1;

/** How long a seen message stays readable before it disappears. */
export const AFTER_SEEN_GRACE_SECONDS = 30;

export function Avatar({ user, size = 48, showPresence = false }: { user: PublicUser; size?: number; showPresence?: boolean }) {
  const hue = avatarHue(user.username);
  // If the photo fails to load (bad URL, deleted file), fall back to
  // the coloured initials instead of showing a broken image.
  const [photoFailed, setPhotoFailed] = useState(false);
  const showPhoto = !!user.avatarUrl && !photoFailed;
  return (
    <View style={{ width: size, height: size }}>
      {showPhoto ? (
        <Image
          source={{ uri: user.avatarUrl as string }}
          style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: `hsl(${hue}, 65%, 52%)` }}
          onError={() => setPhotoFailed(true)}
        />
      ) : (
        <View
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: `hsl(${hue}, 65%, 52%)`,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: Math.max(12, size * 0.36) }}>{initialsOf(user)}</Text>
        </View>
      )}
      {showPresence && user.online ? (
        <View
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: Math.max(11, size * 0.26),
            height: Math.max(11, size * 0.26),
            borderRadius: 999,
            backgroundColor: COLORS.presence,
            borderWidth: 2,
            borderColor: COLORS.surface,
          }}
        />
      ) : null}
    </View>
  );
}

/** Press feedback: the button scales down slightly while pressed.
 *  150ms in, 180ms out — quick, but felt. */
function usePressScale() {
  const scale = useState(() => new Animated.Value(1))[0];
  const press = (to: number, duration: number) =>
    Animated.timing(scale, { toValue: to, duration, useNativeDriver: true }).start();
  return {
    scale,
    onPressIn: () => press(0.96, DURATIONS.press),
    onPressOut: () => press(1, DURATIONS.pressOut),
  };
}

export function PrimaryButton({
  label,
  onPress,
  disabled = false,
  danger = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  const { scale, onPressIn, onPressOut } = usePressScale();
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <TouchableOpacity
        onPress={onPress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        disabled={disabled}
        style={[styles.primary, danger && { backgroundColor: COLORS.danger }, disabled && { opacity: 0.55 }]}>
        <Text style={styles.primaryText}>{label}</Text>
      </TouchableOpacity>
    </Animated.View>
  );
}

export function SecondaryButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { scale, onPressIn, onPressOut } = usePressScale();
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <TouchableOpacity onPress={onPress} onPressIn={onPressIn} onPressOut={onPressOut} style={styles.secondary}>
        <Text style={styles.secondaryText}>{label}</Text>
      </TouchableOpacity>
    </Animated.View>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  secureTextEntry = false,
  autoCapitalize = 'none',
  onFocus,
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  secureTextEntry?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  /** Called when the field gains focus (in addition to the glow) — the
      caller uses it to scroll the field into view above the keyboard. */
  onFocus?: () => void;
}) {
  // Focus transition: an accent border overlay fades in over 220ms
  // when the field is focused, and fades out on blur.
  const [focused, setFocused] = useState(false);
  const glow = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    Animated.timing(glow, { toValue: focused ? 1 : 0, duration: DURATIONS.icon, useNativeDriver: true }).start();
  }, [focused, glow]);
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={styles.label}>{label}</Text>
      <View>
        <TextInput
          style={[styles.input, focused && { borderColor: COLORS.accent, backgroundColor: COLORS.surface }]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={COLORS.placeholder}
          secureTextEntry={secureTextEntry}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          onFocus={() => {
            setFocused(true);
            onFocus?.();
          }}
          onBlur={() => setFocused(false)}
        />
        <Animated.View pointerEvents="none" style={[styles.inputGlow, { opacity: glow }]} />
      </View>
    </View>
  );
}

/** White card with a soft ambient shadow — the one card style for
 *  settings groups, modals and info panels. */
export function Card({ children, style }: { children: React.ReactNode; style?: object }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** Unread count badge. Pops in (300ms) so a new unread count is seen. */
export function UnreadBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <PopIn from={0.5} duration={DURATIONS.message} style={styles.badge}>
      <Text style={styles.badgeText}>{count > 99 ? '99+' : String(count)}</Text>
    </PopIn>
  );
}

/** Beautiful empty state: soft accent icon, title, body, optional action. */
export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: string;
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <View style={styles.emptyState}>
      <View style={styles.emptyIcon}>
        <Text style={styles.emptyIconText}>{icon}</Text>
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
      {action ?? null}
    </View>
  );
}

const styles = StyleSheet.create({
  primary: {
    backgroundColor: COLORS.accent,
    borderRadius: RADII.button,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 8,
    ...SHADOWS.fab,
  },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  secondary: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.button,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  secondaryText: { color: COLORS.text, fontSize: 15, fontWeight: '600' },
  label: { color: COLORS.text, fontSize: 13, fontWeight: '600', marginBottom: 7 },
  input: {
    backgroundColor: COLORS.surface2,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.input,
    paddingHorizontal: 16,
    paddingVertical: 13,
    color: COLORS.text,
    fontSize: 15,
  },
  inputGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 2,
    borderColor: COLORS.accent,
    borderRadius: RADII.input,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.card,
    padding: 16,
    ...SHADOWS.card,
  },
  badge: {
    backgroundColor: COLORS.accent,
    borderRadius: RADII.pill,
    minWidth: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 7,
  },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  emptyState: { alignItems: 'center', paddingHorizontal: 32, paddingVertical: 40 },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyIconText: { fontSize: 30 },
  emptyTitle: { color: COLORS.text, fontSize: 18, fontWeight: '700', fontFamily: FONTS.serif, textAlign: 'center' },
  emptyBody: { color: COLORS.dim, fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 8 },
});

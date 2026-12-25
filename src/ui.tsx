import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { COLORS } from './theme';
import type { PublicUser } from './types';

export function displayNameOf(user: PublicUser): string {
  return user.displayName.trim() || `@${user.username}`;
}

export function initialsOf(user: PublicUser): string {
  const name = user.displayName.trim() || user.username;
  const parts = name.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts[1]?.[0] ?? '') : '')).toUpperCase();
}

export function avatarHue(username: string): number {
  let hash = 0;
  for (let i = 0; i < username.length; i++) hash = (hash * 31 + username.charCodeAt(i)) % 360;
  return 200 + (hash % 70);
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
  if (!seconds) return 'Off';
  if (seconds < 3600) return `${Math.round(seconds / 60)} minutes`;
  if (seconds <= 86400) return `${Math.round(seconds / 3600)} hours`;
  const days = Math.round(seconds / 86400);
  return days === 1 ? '1 day' : `${days} days`;
}

export function Avatar({ user, size = 48, showPresence = false }: { user: PublicUser; size?: number; showPresence?: boolean }) {
  const hue = avatarHue(user.username);
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: `hsl(${hue}, 75%, 45%)`,
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        <Text style={{ color: '#fff', fontWeight: '700', fontSize: Math.max(12, size * 0.36) }}>{initialsOf(user)}</Text>
      </View>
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
            borderColor: COLORS.bg,
          }}
        />
      ) : null}
    </View>
  );
}

/** Press feedback: the button scales down slightly while pressed. */
function usePressScale() {
  const scale = useRef(new Animated.Value(1)).current;
  const press = (to: number, duration: number) =>
    Animated.timing(scale, { toValue: to, duration, useNativeDriver: true }).start();
  return {
    scale,
    onPressIn: () => press(0.96, 120),
    onPressOut: () => press(1, 180),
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
        style={[styles.primary, danger && { backgroundColor: COLORS.danger }, disabled && { opacity: 0.5 }]}>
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
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  secureTextEntry?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
}) {
  // Focus glow: a blue border overlay fades in (opacity only, native driver)
  // when the field is focused, and fades out on blur.
  const [focused, setFocused] = useState(false);
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(glow, { toValue: focused ? 1 : 0, duration: 220, useNativeDriver: true }).start();
  }, [focused, glow]);
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={styles.label}>{label}</Text>
      <View>
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={COLORS.dim}
          secureTextEntry={secureTextEntry}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        <Animated.View pointerEvents="none" style={[styles.inputGlow, { opacity: glow }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  primary: {
    backgroundColor: COLORS.accent,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  secondary: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  secondaryText: { color: COLORS.text, fontSize: 15, fontWeight: '600' },
  label: { color: COLORS.dim, fontSize: 13, marginBottom: 6 },
  input: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: COLORS.text,
    fontSize: 15,
  },
  inputGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 1.5,
    borderColor: COLORS.accent,
    borderRadius: 12,
  },
});

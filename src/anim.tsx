import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS } from './theme';

// Shared animation helpers for Chat Spark.
// Built ONLY on React Native's built-in Animated API — no new dependency.
// Opacity and transform only, so useNativeDriver: true everywhere here.

const EASE_OUT = 220;

function useMountAnim(delay = 0, duration = 280) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return progress;
}

/** Fade + slide up on mount. `y` is the starting offset in points. */
export function FadeIn({
  children,
  delay = 0,
  y = 12,
  duration = 280,
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  y?: number;
  duration?: number;
  style?: object;
}) {
  const progress = useMountAnim(delay, duration);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [y, 0] }) }],
        },
      ]}>
      {children}
    </Animated.View>
  );
}

/** Fade + slide in from the side on mount. `from` is the starting X offset. */
export function SlideIn({
  children,
  delay = 0,
  from = 24,
  duration = 280,
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  from?: number;
  duration?: number;
  style?: object;
}) {
  const progress = useMountAnim(delay, duration);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) }],
        },
      ]}>
      {children}
    </Animated.View>
  );
}

/** Scale from `from` to 1 and fade in on mount — used for the splash logo. */
export function PopIn({
  children,
  delay = 0,
  from = 0.8,
  duration = 320,
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  from?: number;
  duration?: number;
  style?: object;
}) {
  const progress = useMountAnim(delay, duration);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [from, 1] }) }],
        },
      ]}>
      {children}
    </Animated.View>
  );
}

/** Gentle, slow opacity pulse in a loop — the "Made by Murtaza" signature
 *  on the splash screen. Subtle by design: 0.6 to 1, about 1.6s per breath. */
export function Pulse({ children, style }: { children: React.ReactNode; style?: object }) {
  const opacity = useRef(new Animated.Value(0.85)).current;
  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.6, duration: 800, useNativeDriver: true }),
      ]),
    );
    anim.start();
    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Animated.View style={[style, { opacity }]}>{children}</Animated.View>;
}

/** Pressable that scales down slightly while pressed.
 *  `style` goes on the touchable itself (e.g. a list row); the scale
 *  transform lives on the wrapping Animated.View. */
export function PressScale({
  children,
  onPress,
  disabled = false,
  style,
}: {
  children: React.ReactNode;
  onPress: () => void;
  disabled?: boolean;
  style?: object;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const press = (to: number, duration: number) =>
    Animated.timing(scale, { toValue: to, duration, useNativeDriver: true }).start();
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <TouchableOpacity
        activeOpacity={0.85}
        disabled={disabled}
        onPress={onPress}
        onPressIn={() => press(0.97, 120)}
        onPressOut={() => press(1, 160)}
        style={style}>
        {children}
      </TouchableOpacity>
    </Animated.View>
  );
}

/** Three dots that bounce in a loop, staggered — the typing indicator. */
export function TypingDots() {
  return (
    <View style={styles.typingDots}>
      {[0, 1, 2].map((i) => (
        <TypingDot key={i} index={i} />
      ))}
    </View>
  );
}

function TypingDot({ index }: { index: number }) {
  const y = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.delay(index * 150),
        Animated.timing(y, { toValue: -4, duration: 220, useNativeDriver: true }),
        Animated.timing(y, { toValue: 0, duration: 220, useNativeDriver: true }),
      ]),
    );
    anim.start();
    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.View style={[styles.typingDot, { transform: [{ translateY: y }] }]}>
      <Text style={styles.typingDotText}>●</Text>
    </Animated.View>
  );
}

/** Fade + slight slide for a whole screen when it first mounts. */
export function ScreenFade({ children, style }: { children: React.ReactNode; style?: object }) {
  const progress = useMountAnim(0, 260);
  return (
    <Animated.View
      style={[
        style,
        { flex: 1, opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] },
      ]}>
      {children}
    </Animated.View>
  );
}

/** Spring entrance: the Duet-reel feel — overshoots slightly, then settles.
 *  Used for the login card and its fields, so they arrive with a bounce
 *  instead of a flat fade. */
export function SpringIn({
  children,
  delay = 0,
  y = 28,
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  y?: number;
  style?: object;
}) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const anim = Animated.spring(progress, {
      toValue: 1,
      delay,
      friction: 7,
      tension: 55,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [y, 0] }) }],
        },
      ]}>
      {children}
    </Animated.View>
  );
}

/** The Duet-reel wave background: deep blue base with three large,
 *  soft colour blobs (blue, violet, indigo) drifting slowly in a loop,
 *  like waves flowing behind the login card. Pure Animated API —
 *  no new dependency, opacity and transform only. */
export function WaveBackground() {
  const drift1 = useRef(new Animated.Value(0)).current;
  const drift2 = useRef(new Animated.Value(0)).current;
  const drift3 = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = (v: Animated.Value, to: number, duration: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(v, { toValue: to, duration, useNativeDriver: true }),
          Animated.timing(v, { toValue: 0, duration, useNativeDriver: true }),
        ]),
      );
    const a = loop(drift1, 1, 5200);
    const b = loop(drift2, 1, 6800);
    const c = loop(drift3, 1, 8400);
    a.start();
    b.start();
    c.start();
    return () => {
      a.stop();
      b.stop();
      c.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const move = (v: Animated.Value, x: number, y: number) => ({
    transform: [
      { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, x] }) },
      { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, y] }) },
    ],
  });
  return (
    <View pointerEvents="none" style={waveStyles.backdrop}>
      <Animated.View style={[waveStyles.blob, waveStyles.blobBlue, move(drift1, 36, 22)]} />
      <Animated.View style={[waveStyles.blob, waveStyles.blobViolet, move(drift2, -30, 28)]} />
      <Animated.View style={[waveStyles.blob, waveStyles.blobIndigo, move(drift3, 24, -20)]} />
    </View>
  );
}

const waveStyles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#0b1220',
    overflow: 'hidden',
  },
  blob: { position: 'absolute', borderRadius: 999, opacity: 0.55 },
  blobBlue: { width: 420, height: 420, top: -120, left: -110, backgroundColor: '#2b6fd6' },
  blobViolet: { width: 380, height: 380, top: 60, right: -140, backgroundColor: '#6d4bd8' },
  blobIndigo: { width: 460, height: 460, bottom: -160, left: '18%', backgroundColor: '#1e4fd8' },
});

const styles = StyleSheet.create({
  typingDots: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  typingDot: { width: 10, height: 10, alignItems: 'center', justifyContent: 'center' },
  typingDotText: { color: COLORS.text, fontSize: 10, lineHeight: 12 },
});

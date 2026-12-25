import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS, DURATIONS } from './theme';

// Shared animation system for Chat Spark.
// Built ONLY on React Native's built-in Animated API — no new dependency.
// Opacity and transform only, so useNativeDriver: true everywhere here.
//
// Durations are deliberately VISIBLE (see DURATIONS in theme.ts): the
// previous 280ms fades were practically invisible on a real phone.
// Screen transitions run 400ms, message entrances 300ms, splash 900ms.
// Nothing loops except the typing dots and the slow wave drift, and
// nothing here blocks typing or scrolling.

/** True when the user asked the OS for reduced motion. Animations then
 *  render in their finished state instead of playing. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) setReduced(v);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return reduced;
}

function useMountAnim(delay = 0, duration: number = DURATIONS.message) {
  const reduced = useReducedMotion();
  const progress = useState(() => new Animated.Value(reduced ? 1 : 0))[0];
  useEffect(() => {
    if (reduced) {
      progress.setValue(1);
      return;
    }
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);
  return progress;
}

/** Fade + slide up on mount. `y` is the starting offset in points. */
export function FadeIn({
  children,
  delay = 0,
  y = 16,
  duration = DURATIONS.message,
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
  from = 20,
  duration = DURATIONS.message,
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

/** Scale from `from` to 1 and fade in on mount — used for the splash logo
 *  and the unread badge. Default 900ms: the splash entrance is meant
 *  to be seen, not flashed past. */
export function PopIn({
  children,
  delay = 0,
  from = 0.7,
  duration = DURATIONS.splash,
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
  const opacity = useState(() => new Animated.Value(0.85))[0];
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
 *  Press feedback runs 150–180ms: quick, but felt.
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
  const scale = useState(() => new Animated.Value(1))[0];
  const press = (to: number, duration: number) =>
    Animated.timing(scale, { toValue: to, duration, useNativeDriver: true }).start();
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <TouchableOpacity
        activeOpacity={0.85}
        disabled={disabled}
        onPress={onPress}
        onPressIn={() => press(0.96, DURATIONS.press)}
        onPressOut={() => press(1, DURATIONS.pressOut)}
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
  const y = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.delay(index * 150),
        Animated.timing(y, { toValue: -4, duration: 240, useNativeDriver: true }),
        Animated.timing(y, { toValue: 0, duration: 240, useNativeDriver: true }),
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

/** Fade + slight slide for a whole screen when it first mounts.
 *  400ms: a real transition, not a flash. */
export function ScreenFade({ children, style }: { children: React.ReactNode; style?: object }) {
  const progress = useMountAnim(0, DURATIONS.screen);
  return (
    <Animated.View
      style={[
        style,
        { flex: 1, opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] },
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
  const reduced = useReducedMotion();
  const progress = useState(() => new Animated.Value(reduced ? 1 : 0))[0];
  useEffect(() => {
    if (reduced) {
      progress.setValue(1);
      return;
    }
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
  }, [reduced]);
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

/** The Duet-reel wave background, restyled light: a soft white base
 *  with three large, pale colour blobs (indigo, cyan, violet) drifting
 *  slowly in a loop, like light waves flowing behind the login card.
 *  Pure Animated API — no new dependency, opacity and transform only. */
export function WaveBackground() {
  const drift1 = useState(() => new Animated.Value(0))[0];
  const drift2 = useState(() => new Animated.Value(0))[0];
  const drift3 = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    const loop = (v: Animated.Value, to: number, duration: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(v, { toValue: to, duration, useNativeDriver: true }),
          Animated.timing(v, { toValue: 0, duration, useNativeDriver: true }),
        ]),
      );
    const a = loop(drift1, 1, 6000);
    const b = loop(drift2, 1, 7800);
    const c = loop(drift3, 1, 9400);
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
      <Animated.View style={[waveStyles.blob, waveStyles.blobIndigo, move(drift1, 36, 22)]} />
      <Animated.View style={[waveStyles.blob, waveStyles.blobCyan, move(drift2, -30, 28)]} />
      <Animated.View style={[waveStyles.blob, waveStyles.blobViolet, move(drift3, 24, -20)]} />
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
    backgroundColor: COLORS.bg,
    overflow: 'hidden',
  },
  blob: { position: 'absolute', borderRadius: 999, opacity: 0.75 },
  blobIndigo: { width: 420, height: 420, top: -120, left: -110, backgroundColor: '#DCE4FF' },
  blobCyan: { width: 380, height: 380, top: 60, right: -140, backgroundColor: '#C9F2F9' },
  blobViolet: { width: 460, height: 460, bottom: -160, left: '18%', backgroundColor: '#E7E0FF' },
});

const styles = StyleSheet.create({
  typingDots: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  typingDot: { width: 10, height: 10, alignItems: 'center', justifyContent: 'center' },
  typingDotText: { color: COLORS.accent, fontSize: 10, lineHeight: 12 },
});

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  makeMutable,
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import {
  BackdropFilter,
  Canvas,
  Circle,
  Group,
  LinearGradient,
  RadialGradient,
  Rect,
  RuntimeShader,
  Text as SkiaText,
  Skia,
  useFont,
  vec,
} from '@shopify/react-native-skia';
import { useReducedMotion } from './anim';
import { AuthForm, usePlayfairFonts } from './auth-form';
import { FOOTER, STUDIO, WABI } from './theme';
import type { PublicUser } from './types';
import type { Identity } from './crypto';
import type { Session } from './store';

// ---------------------------------------------------------------------------
// Wabi-inspired splash + onboarding for Sidel.
// Peach/cream canvas, Playfair editorial headline, a genuine liquid-glass
// bubble (Skia RuntimeEffect fragment shader that refracts the backdrop),
// floating glossy bubbles, finger drag physics and a swipe-up into login.
//
// How the glass works: the whole scene — gradient, headline, bubbles — is
// drawn inside ONE Skia Canvas. The hero bubble is a <BackdropFilter>
// whose RuntimeShader samples the backdrop image itself (uniform shader
// image) and bends the sample coordinates like a spherical lens, with
// separate red/blue sampling for chromatic aberration. That is real
// refraction of what is behind the bubble, not a blur. Outside the bubble
// the shader passes the backdrop through unchanged (no clip is used,
// because the clip path cannot follow the bubble as it is dragged).
//
// Performance: everything animated lives in Reanimated shared values and
// Skia props, so motion runs on the UI thread with no JS re-renders.
// The scene is one Canvas + 5 small bubbles + 1 hero bubble; the shader
// is 3 texture samples per pixel. Nothing loops except the slow bubble
// drift and the swipe hint.
// ---------------------------------------------------------------------------

// The liquid-glass lens. SkSL — keep it minimal and conventional so it
// compiles on every Skia backend (Android GPU / CanvasKit).
const GLASS_SHADER = `
uniform shader image;
uniform float cx;
uniform float cy;
uniform float radius;

half4 main(float2 xy) {
  float2 center = float2(cx, cy);
  float2 rel = xy - center;
  float d = length(rel);
  float n = clamp(d / radius, 0.0, 1.0);
  float2 dir = d > 0.001 ? rel / d : float2(0.0, 0.0);
  // Spherical-lens compression: inside the bubble each pixel samples a
  // point closer to the centre, which magnifies what is behind the glass.
  float compress = 1.0 - 0.34 * (1.0 - n * n);
  float2 base = center + rel * compress;
  // Chromatic aberration: red and blue sample slightly apart, the spread
  // growing toward the rim where the glass is thickest.
  float spread = 5.0 * n * n;
  half4 col;
  col.r = image.eval(base + dir * spread).r;
  col.g = image.eval(base).g;
  col.b = image.eval(base - dir * spread).b;
  col.a = 1.0;
  // Rim light: brighten near the edge, stronger on the upper-left.
  float rim = smoothstep(0.82, 1.0, n);
  float upLeft = clamp(dot(dir, normalize(float2(-0.55, -0.83))) * 0.5 + 0.5, 0.0, 1.0);
  col.rgb = mix(col.rgb, float3(1.0, 1.0, 1.0), rim * 0.35 * (0.35 + 0.65 * upLeft));
  // Faint warm tint so the glass reads as glass, not plain magnification.
  col.rgb = col.rgb * 0.985 + float3(0.012, 0.006, 0.0);
  // Outside the bubble, pass the backdrop through pixel-for-pixel.
  half4 orig = image.eval(xy);
  return mix(orig, col, 1.0 - smoothstep(0.985, 1.0, n));
}
`;

const HERO_RADIUS = 104;
const SWIPE_DISTANCE = 260;

type BubbleDef = {
  key: string;
  baseX: number; // fraction of width
  baseY: number; // fraction of height
  r: number;
  color: string;
  light: string;
  ampX: number;
  ampY: number;
  off: number;
  duration: number;
};

const BUBBLE_DEFS: BubbleDef[] = [
  { key: 'rose', baseX: 0.16, baseY: 0.1, r: 30, color: WABI.bubbleRose, light: '#FDE3E8', ampX: 16, ampY: 12, off: 0.0, duration: 11000 },
  { key: 'sky', baseX: 0.82, baseY: 0.12, r: 22, color: WABI.bubbleSky, light: '#E3F3FA', ampX: 14, ampY: 18, off: 1.3, duration: 13000 },
  { key: 'lilac', baseX: 0.88, baseY: 0.3, r: 38, color: WABI.bubbleLilac, light: '#EDE8FC', ampX: 18, ampY: 10, off: 2.6, duration: 15000 },
  { key: 'mint', baseX: 0.1, baseY: 0.33, r: 26, color: WABI.bubbleMint, light: '#E2F5E9', ampX: 12, ampY: 16, off: 3.9, duration: 12000 },
  { key: 'amber', baseX: 0.68, baseY: 0.07, r: 18, color: WABI.bubbleAmber, light: '#FDEED3', ampX: 15, ampY: 11, off: 5.1, duration: 10000 },
];

type BubbleState = BubbleDef & {
  phase: SharedValue<number>;
  dragX: SharedValue<number>;
  dragY: SharedValue<number>;
  intro: SharedValue<number>;
};

function bubbleDriftX(def: BubbleDef, phase: number): number {
  'worklet';
  return Math.sin(phase * Math.PI * 2 + def.off) * def.ampX;
}

function bubbleDriftY(def: BubbleDef, phase: number): number {
  'worklet';
  return Math.cos(phase * Math.PI * 2 + def.off * 1.31) * def.ampY;
}

function clamp01(v: number): number {
  'worklet';
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** One floating glossy bubble. Owns its drift + drag shared values. */
function FloatingBubble({ def, w, h }: { def: BubbleState; w: number; h: number }) {
  const baseX = def.baseX * w;
  const baseY = def.baseY * h;
  const driftX = useDerivedValue(() => bubbleDriftX(def, def.phase.value));
  const driftY = useDerivedValue(() => bubbleDriftY(def, def.phase.value));
  const tx = useDerivedValue(() => baseX + driftX.value + def.dragX.value);
  const ty = useDerivedValue(() => baseY + driftY.value + def.dragY.value);
  const r = useDerivedValue(() => def.r * (0.55 + 0.45 * def.intro.value));
  // The whole transform is one derived value — Skia only accepts shared
  // values as top-level props, not inside a transform array literal.
  const transform = useDerivedValue(() => [{ translateX: tx.value, translateY: ty.value }]);
  const hlX = useDerivedValue(() => -r.value * 0.34);
  const hlY = useDerivedValue(() => -r.value * 0.4);
  const hlR = useDerivedValue(() => r.value * 0.22);
  const gradC = useDerivedValue(() => vec(-r.value * 0.35, -r.value * 0.4));
  const gradR = useDerivedValue(() => r.value * 1.25);

  // Drift + entrance are started by the parent (OnboardingFlow owns these
  // shared values); this component only reads them.

  return (
    <Group transform={transform} opacity={def.intro}>
      {/* Glossy body: bright at the top-left, colour at the rim. */}
      <Circle cx={0} cy={0} r={r}>
        <RadialGradient c={gradC} r={gradR} colors={[def.light, def.color]} />
      </Circle>
      {/* Thin glass rim. */}
      <Circle cx={0} cy={0} r={r} color="rgba(255,255,255,0.65)" style="stroke" strokeWidth={1} />
      {/* Specular dot, top-left. */}
      <Circle cx={hlX} cy={hlY} r={hlR} color="rgba(255,255,255,0.85)" />
    </Group>
  );
}

export function OnboardingFlow({
  phase,
  ready,
  onEnter,
  onAuthed,
}: {
  /** 'splash' waits for a swipe-up; 'auth' shows the login card. */
  phase: 'splash' | 'auth';
  /** Session restore finished AND the intro has played — swiping is only enabled once true. */
  ready: boolean;
  /** Called ONLY when a deliberate upward swipe completes. There is no
      timer and no tap-to-enter: the card must never rise by itself. */
  onEnter: () => void;
  onAuthed: (s: Session, user: PublicUser, identity: Identity | null, needsKeySetup: boolean) => void;
}) {
  const { width: w, height: h } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const fontsLoaded = usePlayfairFonts();

  // The glass shader, compiled once. If Skia cannot compile it on a
  // device, Make returns null and the hero renders as plain frosted
  // glass instead — see the fallback below (and the report: that is NOT
  // liquid glass, and must be fixed, not shipped as-is).
  const glassEffect = useMemo(() => Skia.RuntimeEffect.Make(GLASS_SHADER), []);
  const [shaderFailed] = useState(() => glassEffect === null);
  useEffect(() => {
    if (glassEffect === null) {
      console.warn('[wabi] liquid-glass shader failed to compile — rendering frosted fallback');
    }
  }, [glassEffect]);

  // Playfair for the canvas headline (Skia needs its own font objects).
  const capsFont = useFont(require('@expo-google-fonts/playfair-display/700Bold/PlayfairDisplay_700Bold.ttf'), 13);
  const headlineFont = useFont(
    require('@expo-google-fonts/playfair-display/700Bold/PlayfairDisplay_700Bold.ttf'),
    46,
  );
  const subFont = useFont(
    require('@expo-google-fonts/playfair-display/400Regular_Italic/PlayfairDisplay_400Regular_Italic.ttf'),
    19,
  );

  // ---- shared animation state (UI thread only, no JS re-renders) ----
  // progress 0 = splash (card below the fold), 1 = login card fully up.
  const progress = useSharedValue(phase === 'auth' ? 1 : 0);
  const intro = useSharedValue(0);
  const timePhase = useSharedValue(0);
  const heroX = useSharedValue(w / 2);
  const heroY = useSharedValue(h * 0.47);
  const phaseSV = useSharedValue<'splash' | 'auth'>(phase);
  const readySV = useSharedValue(ready);
  const enteredSV = useSharedValue(false);
  const hintY = useSharedValue(0);
  const modeSV = useSharedValue(0); // 0 undecided, 1 hero, 2 bubble, 3 swipe
  const grabbedSV = useSharedValue(-1);
  const grabDX = useSharedValue(0);
  const grabDY = useSharedValue(0);
  const startY = useSharedValue(0);
  const startProgress = useSharedValue(0);

  // Floating bubbles: mutable state created once (makeMutable, not hooks,
  // so the gesture worklet can read them directly).
  const bubbles = useMemo<BubbleState[]>(
    () =>
      BUBBLE_DEFS.map((d) => ({
        ...d,
        phase: makeMutable(0),
        dragX: makeMutable(0),
        dragY: makeMutable(0),
        intro: makeMutable(0),
      })),
    [],
  );

  // Hero centre, with a slow idle bob so the glass never sits dead still.
  const heroCx = useDerivedValue(() => heroX.value + Math.sin(timePhase.value * Math.PI * 2) * 5);
  const heroCy = useDerivedValue(() => heroY.value + Math.cos(timePhase.value * Math.PI * 2 * 0.83) * 4);

  const onEnterRef = useRef(onEnter);
  useEffect(() => {
    onEnterRef.current = onEnter;
  }, [onEnter]);
  const callEnter = useCallback(() => {
    onEnterRef.current();
  }, []);

  // Entrance: headline + bubbles fade/scale in over ~1s. The bubbles'
  // drift is started here too — this component owns their shared values.
  useEffect(() => {
    if (reduced) {
      intro.value = 1;
      timePhase.value = 0;
      bubbles.forEach((b) => {
        b.phase.value = 0;
        b.intro.value = 1;
      });
      return;
    }
    intro.value = withDelay(100, withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }));
    timePhase.value = withRepeat(withTiming(1, { duration: 14000 }), -1, false);
    hintY.value = withRepeat(withTiming(-8, { duration: 700, easing: Easing.inOut(Easing.sin) }), -1, true);
    bubbles.forEach((b, i) => {
      b.phase.value = withRepeat(
        withTiming(1, { duration: b.duration, easing: Easing.inOut(Easing.sin) }),
        -1,
        true,
      );
      b.intro.value = withDelay(350 + i * 90, withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) }));
    });
    return () => {
      cancelAnimation(intro);
      cancelAnimation(timePhase);
      cancelAnimation(hintY);
      bubbles.forEach((b) => {
        cancelAnimation(b.phase);
        cancelAnimation(b.intro);
      });
    };
    // The bubble list is created once (useMemo []) and never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  // Phase changes: splash -> auth springs the card up; auth mounts with
  // the card already up (progress starts at 1, see the initial value).
  useEffect(() => {
    phaseSV.value = phase;
    if (phase === 'auth') {
      progress.value = withSpring(1, { damping: 22, stiffness: 170 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  useEffect(() => {
    readySV.value = ready;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // Keyboard: when it opens, the login card grows to fill almost the
  // whole visible area (the window itself shrinks under resize mode, so
  // 0.96 of the shrunken window sits just above the keyboard), and
  // shrinks back to 0.68 when the keyboard closes. Without this the
  // password field and the button hid under the keyboard and the card
  // could not be moved up.
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const cardHeightFrac = useSharedValue(0.68);
  useEffect(() => {
    cardHeightFrac.value = withTiming(keyboardOpen ? 0.96 : 0.68, { duration: 260 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyboardOpen]);

  // ---- the single pan gesture: hero drag / bubble drag / swipe-up ----
  // Created inline (not in useMemo): the worklet callbacks write Reanimated
  // shared values, which is that library's intended API.
  /* eslint-disable react-hooks/immutability, react-hooks/refs -- The callbacks
     below are Reanimated worklets: they run on the UI thread, not during
     render, and reading/writing shared `.value`s there is how Reanimated
     animations are driven. The lint rules cannot tell worklets apart from
     render-time code. */
  const pan = Gesture.Pan()
        .onBegin((e) => {
          'worklet';
          modeSV.value = 0;
          grabbedSV.value = -1;
          startY.value = e.y;
          startProgress.value = progress.value;
          // Hit-test the floating bubbles first (touch slop included).
          for (let i = 0; i < bubbles.length; i++) {
            const b = bubbles[i];
            const bx = b.baseX * w + bubbleDriftX(b, b.phase.value) + b.dragX.value;
            const by = b.baseY * h + bubbleDriftY(b, b.phase.value) + b.dragY.value;
            const dx = e.x - bx;
            const dy = e.y - by;
            if (dx * dx + dy * dy < (b.r + 26) * (b.r + 26)) {
              grabbedSV.value = i;
              grabDX.value = bx - e.x;
              grabDY.value = by - e.y;
              break;
            }
          }
        })
        .onUpdate((e) => {
          'worklet';
          if (!readySV.value) return;
          const dx = e.translationX;
          const dy = e.translationY;
          if (modeSV.value === 0) {
            // Lock the mode once the finger has clearly moved.
            if (Math.abs(dy) > 14 || Math.abs(dx) > 14) {
              if (grabbedSV.value >= 0) {
                modeSV.value = 2;
              } else if (
                phaseSV.value === 'splash' &&
                dy < -Math.abs(dx) * 1.2 &&
                startY.value > h * 0.45
              ) {
                modeSV.value = 3;
              } else {
                modeSV.value = 1;
              }
            } else {
              return;
            }
          }
          if (modeSV.value === 1) {
            // Hero glass bubble chases the finger with a soft spring lag.
            heroX.value = withSpring(e.x, { damping: 20, stiffness: 220 });
            heroY.value = withSpring(e.y, { damping: 20, stiffness: 220 });
          } else if (modeSV.value === 2) {
            // Dragged bubble follows the finger exactly, springs home later.
            const b = bubbles[grabbedSV.value];
            const driftX = bubbleDriftX(b, b.phase.value);
            const driftY = bubbleDriftY(b, b.phase.value);
            b.dragX.value = e.x + grabDX.value - b.baseX * w - driftX;
            b.dragY.value = e.y + grabDY.value - b.baseY * h - driftY;
          } else if (modeSV.value === 3) {
            // Swipe-up: the login card rises with the finger, 1:1.
            progress.value = clamp01(startProgress.value + -e.translationY / SWIPE_DISTANCE);
          }
        })
        .onEnd((e) => {
          'worklet';
          if (modeSV.value === 1) {
            // Hero floats home with a gentle bounce.
            heroX.value = withSpring(w / 2, { damping: 15, stiffness: 110 });
            heroY.value = withSpring(h * 0.47, { damping: 15, stiffness: 110 });
          } else if (modeSV.value === 2) {
            const b = bubbles[grabbedSV.value];
            b.dragX.value = withSpring(0, { damping: 14, stiffness: 110 });
            b.dragY.value = withSpring(0, { damping: 14, stiffness: 110 });
          } else if (modeSV.value === 3) {
            // Fast flick up, or past 40% — finish the enter; else settle back.
            if (progress.value > 0.4 || e.velocityY < -600) {
              progress.value = withSpring(1, { damping: 21, stiffness: 160 });
              if (!enteredSV.value) {
                enteredSV.value = true;
                runOnJS(callEnter)();
              }
            } else {
              progress.value = withSpring(0, { damping: 20, stiffness: 150 });
            }
          }
          // NOTE: a bare tap does NOT enter. Only a deliberate upward
          // swipe (mode 3) can call onEnter — a tap that barely moved
          // used to enter here, which is one of the ways the card rose
          // by itself. Taps on empty canvas now do nothing.
          modeSV.value = 0;
          grabbedSV.value = -1;
        })
        .onFinalize(() => {
          'worklet';
          modeSV.value = 0;
          grabbedSV.value = -1;
        });
  /* eslint-enable react-hooks/immutability, react-hooks/refs */

  // ---- derived styles ----
  // The card's height is animated too: it grows when the keyboard opens
  // (see the keyboard effect above) so the form stays usable.
  const cardStyle = useAnimatedStyle(() => ({
    height: cardHeightFrac.value * h,
    transform: [{ translateY: (1 - progress.value) * h }],
  }));
  const hintStyle = useAnimatedStyle(() => ({
    opacity: phaseSV.value === 'splash' ? 1 - progress.value : 0,
    transform: [{ translateY: hintY.value - progress.value * 30 }],
  }));
  const footerStyle = useAnimatedStyle(() => ({
    opacity: phaseSV.value === 'splash' ? (1 - progress.value) * 0.9 : 0,
  }));
  const headlineOpacity = useDerivedValue(() => 1 - progress.value * 0.3);
  const sceneShift = useDerivedValue(() => -progress.value * 26);
  const headlineShift = useDerivedValue(() => (1 - intro.value) * 22);
  // Whole-object derived values for props whose nested fields Skia types
  // as plain numbers (transform arrays, shader uniforms).
  const sceneTransform = useDerivedValue(() => [{ translateY: sceneShift.value }]);
  const headlineTransform = useDerivedValue(() => [{ translateY: headlineShift.value }]);
  const shadowTransform = useDerivedValue(() => [{ translateX: heroCx.value }, { translateY: heroCy.value }]);
  const rimTransform = useDerivedValue(() => [{ translateX: heroCx.value }, { translateY: heroCy.value }]);
  const glassUniforms = useDerivedValue(() => ({ cx: heroCx.value, cy: heroCy.value, radius: HERO_RADIUS }));

  // ---- canvas headline layout ----
  const headline = ['A new era of', 'private chat', 'is here.'];
  const caps = 'S I D E L';
  const sub = 'Private conversations. No unnecessary noise.';
  const textX = (font: { measureText: (t: string) => { width: number } } | null, t: string): number =>
    font ? (w - font.measureText(t).width) / 2 : w * 0.1;
  const capsY = h * 0.135;
  const headY0 = h * 0.2;
  const headLH = 56;
  const subY = headY0 + headLH * 3 + 36;

  return (
    <View style={styles.root}>
      <GestureDetector gesture={pan}>
        <View style={StyleSheet.absoluteFill}>
          <Canvas style={StyleSheet.absoluteFill}>
            <Group transform={sceneTransform}>
              {/* Peach -> cream background. */}
              <Rect x={0} y={0} width={w} height={h}>
                <LinearGradient
                  start={vec(0, 0)}
                  end={vec(0, h)}
                  colors={[WABI.bgTop, WABI.bgMid, WABI.bgBottom]}
                  positions={[0, 0.55, 1]}
                />
              </Rect>
              {/* Soft warm washes behind the headline. */}
              <Circle cx={w * 0.2} cy={h * 0.22} r={w * 0.42} color={WABI.washRose} opacity={0.55} />
              <Circle cx={w * 0.85} cy={h * 0.38} r={w * 0.36} color={WABI.washApricot} opacity={0.5} />

              {/* Editorial headline — drawn in-canvas so the glass can
                  distort it, exactly like the reference video. */}
              <Group opacity={headlineOpacity}>
                <Group opacity={intro} transform={headlineTransform}>
                  <SkiaText
                    x={textX(capsFont, caps)}
                    y={capsY}
                    text={caps}
                    font={capsFont ?? null}
                    color={WABI.inkSoft}
                  />
                  {headline.map((line, i) => (
                    <SkiaText
                      key={line}
                      x={textX(headlineFont, line)}
                      y={headY0 + i * headLH}
                      text={line}
                      font={headlineFont ?? null}
                      color={WABI.ink}
                    />
                  ))}
                  <SkiaText
                    x={textX(subFont, sub)}
                    y={subY}
                    text={sub}
                    font={subFont ?? null}
                    color={WABI.inkSoft}
                  />
                </Group>
              </Group>

              {/* Floating glossy bubbles. */}
              {bubbles.map((b) => (
                <FloatingBubble key={b.key} def={b} w={w} h={h} />
              ))}

              {/* Soft shadow under the hero bubble. */}
              <Group transform={shadowTransform}>
                <Circle cx={0} cy={HERO_RADIUS + 14} r={HERO_RADIUS * 0.62} color="rgba(90,50,20,0.10)" />
              </Group>

              {/* The liquid-glass hero bubble. */}
              {glassEffect !== null && !shaderFailed ? (
                <BackdropFilter
                  filter={
                    <RuntimeShader source={glassEffect} uniforms={glassUniforms} />
                  }
                />
              ) : (
                // Safety net only: plain frosted glass if the shader could
                // not compile on this device. This is NOT liquid glass.
                <Group transform={rimTransform}>
                  <Circle cx={0} cy={0} r={HERO_RADIUS} color="rgba(255,255,255,0.28)" />
                </Group>
              )}

              {/* Glass rim + specular highlights, drawn on top of the lens. */}
              <Group transform={rimTransform}>
                <Circle cx={0} cy={0} r={HERO_RADIUS} color="rgba(255,255,255,0.55)" style="stroke" strokeWidth={1.5} />
                <Circle cx={-HERO_RADIUS * 0.36} cy={-HERO_RADIUS * 0.42} r={HERO_RADIUS * 0.2} color="rgba(255,255,255,0.75)" />
                <Circle cx={HERO_RADIUS * 0.3} cy={HERO_RADIUS * 0.5} r={HERO_RADIUS * 0.1} color="rgba(255,255,255,0.35)" />
              </Group>
            </Group>
          </Canvas>
        </View>
      </GestureDetector>

      {/* Swipe-up hint (splash only). Lifted above the Android nav bar. */}
      <Animated.View pointerEvents="none" style={[styles.hint, { bottom: 72 + insets.bottom }, hintStyle]}>
        <Text style={styles.chevron}>⌃</Text>
        <Text style={styles.hintText}>Swipe up to begin</Text>
      </Animated.View>

      {/* Signature footer on the splash — lifted above the Android nav
          bar. The login card has its own fixed footer (see auth-form),
          so the signature stays visible on the login screen too. */}
      <Animated.View pointerEvents="none" style={[styles.footerWrap, { bottom: 26 + insets.bottom }, footerStyle]}>
        <Text style={styles.footer}>
          {FOOTER} • {STUDIO}
        </Text>
      </Animated.View>

      {/* The login card, rising with the swipe. Rendered above the canvas
          but outside the gesture detector, so its fields scroll and type
          normally once it is up. Its height is animated (see cardStyle):
          68% of the screen normally, ~96% while the keyboard is open. */}
      <Animated.View style={[styles.cardWrap, cardStyle]}>
        <AuthForm onAuthed={onAuthed} fontsLoaded={fontsLoaded} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: WABI.bgMid },
  hint: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 72,
    alignItems: 'center',
  },
  chevron: {
    fontSize: 22,
    lineHeight: 22,
    color: WABI.inkSoft,
  },
  hintText: {
    fontSize: 14,
    letterSpacing: 1.5,
    color: WABI.inkSoft,
    marginTop: 2,
    fontFamily: Platform.OS === 'android' ? 'serif' : undefined,
  },
  footerWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 26,
    alignItems: 'center',
  },
  footer: {
    fontSize: 12,
    letterSpacing: 2,
    color: WABI.inkFaint,
  },
  cardWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
});

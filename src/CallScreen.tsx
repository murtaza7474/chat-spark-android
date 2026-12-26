// Full-screen voice / video call screen.
//
// Caller: creates the offer, sends it as an 'offer' signal, and waits
// for the callee's 'answer'. Callee: answers the offer passed in as
// `incomingOffer`. Both sides swap ICE candidates as 'ice' signals and
// watch for 'end' / 'decline'. The chat's own 2.5s poll keeps running
// underneath — this screen is an overlay, so messaging is never
// interrupted by a call.
//
// If the microphone/camera permission is denied, or the connection
// fails, the screen shows a plain error message instead of crashing.
// The call is NOT end-to-end encrypted the way chat messages are —
// see the honesty note at the top of src/calls.ts.

import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RTCView } from 'react-native-webrtc';
import type { MediaStream, RTCPeerConnection } from 'react-native-webrtc';
import { COLORS } from './theme';
import { Avatar, displayNameOf } from './ui';
import type { PublicUser } from './types';
import {
  NO_ANSWER_TIMEOUT_MS,
  OFFER_MAX_AGE_MS,
  SIGNAL_POLL_MS,
  createPeerConnection,
  deleteSignal,
  getLocalMedia,
  iceFromPayload,
  pollSignalsForUser,
  requestCallPermissions,
  sdpFromPayload,
  sendSignal,
  type CallKind,
  type SdpDescription,
} from './calls';

type CallStatus = 'starting' | 'ringing' | 'connecting' | 'connected';

function fmtElapsed(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function callErrorMessage(err: Error): string {
  const msg = err.message ?? '';
  if (/denied|permission|NotAllowed/i.test(msg)) {
    return 'Microphone/camera access was denied. Allow it in Android Settings → Apps → Sidel → Permissions, then try again.';
  }
  if (/not found|NotFound|no device/i.test(msg)) return 'No microphone or camera was found on this phone.';
  return 'Could not start the call. Check the microphone/camera permission and try again.';
}

export function CallScreen({
  me,
  other,
  conversationId,
  isCaller,
  incomingOffer,
  kind,
  onEnd,
}: {
  me: PublicUser;
  other: PublicUser;
  conversationId: string;
  isCaller: boolean;
  /** The offer to answer (callee only). Null for the caller. */
  incomingOffer: SdpDescription | null;
  kind: CallKind;
  onEnd: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState<CallStatus>('starting');
  const [error, setError] = useState('');
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [seconds, setSeconds] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(false);
  const finishedRef = useRef(false);

  function teardown() {
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // Already closed.
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Already stopped.
        }
      });
      localStreamRef.current = null;
    }
  }

  // Close everything once and hand control back to the parent. Safe to
  // call twice — the second call does nothing.
  function finish() {
    if (finishedRef.current) return;
    finishedRef.current = true;
    teardown();
    onEnd();
  }

  useEffect(() => {
    mountedRef.current = true;
    let signalTimer: ReturnType<typeof setInterval> | null = null;
    let noAnswerTimer: ReturnType<typeof setTimeout> | null = null;
    const secondTimer = setInterval(() => {
      if (mountedRef.current) setSeconds((s) => s + 1);
    }, 1000);

    async function checkSignals() {
      if (!mountedRef.current || finishedRef.current) return;
      const pc = pcRef.current;
      if (!pc) return;
      let signals;
      try {
        signals = await pollSignalsForUser(me.username);
      } catch {
        return; // Next poll retries; a missed poll must never break the call.
      }
      const now = Date.now();
      for (const s of signals) {
        if (s.conversationId !== conversationId) continue;
        if (s.fromUsername !== other.username) continue;
        // A stale row (for example from a call that ended while this
        // phone was closed) must never steer a live call.
        if (now - new Date(s.createdAt).getTime() > OFFER_MAX_AGE_MS) {
          void deleteSignal(s.id);
          continue;
        }
        try {
          if (s.kind === 'answer') {
            const desc = sdpFromPayload(s.payload);
            if (desc) await pc.setRemoteDescription(desc);
            if (mountedRef.current) setStatus('connecting');
          } else if (s.kind === 'ice') {
            const cand = iceFromPayload(s.payload);
            if (cand) await pc.addIceCandidate(cand);
          } else if (s.kind === 'end' || s.kind === 'decline') {
            finish();
            return;
          }
        } catch {
          // One bad signal must not kill the call.
        } finally {
          void deleteSignal(s.id);
        }
        if (finishedRef.current) return;
      }
    }

    async function setup() {
      try {
        const granted = await requestCallPermissions(kind === 'video');
        if (!mountedRef.current) return;
        if (!granted) {
          setError(
            'Microphone' +
              (kind === 'video' ? ' and camera' : '') +
              ' permission was denied. Allow it in Android Settings → Apps → Sidel → Permissions, then try again.',
          );
          return;
        }
        const stream = await getLocalMedia(kind);
        if (!mountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        setLocalStream(stream);

        const pc = createPeerConnection();
        pcRef.current = pc;
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        pc.addEventListener('icecandidate', (e) => {
          if (e.candidate) {
            void sendSignal(conversationId, me.username, other.username, 'ice', e.candidate.toJSON()).catch(
              () => undefined,
            );
          }
        });
        pc.addEventListener('track', (e) => {
          const remote = e.streams[0];
          if (remote && mountedRef.current) setRemoteStream(remote);
        });
        pc.addEventListener('connectionstatechange', () => {
          if (!mountedRef.current) return;
          const state = pc.connectionState;
          if (state === 'connected') {
            setStatus('connected');
            if (noAnswerTimer) {
              clearTimeout(noAnswerTimer);
              noAnswerTimer = null;
            }
          } else if (state === 'failed') {
            setError(
              'The connection failed. This can happen on networks that block direct phone-to-phone calls — try again on a different network.',
            );
          }
        });

        if (isCaller) {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await sendSignal(conversationId, me.username, other.username, 'offer', offer.toJSON());
          if (!mountedRef.current) return;
          setStatus('ringing');
          // Ring for a minute, then give up — the callee never answered.
          noAnswerTimer = setTimeout(() => {
            void sendSignal(conversationId, me.username, other.username, 'end', {}).catch(() => undefined);
            finish();
          }, NO_ANSWER_TIMEOUT_MS);
        } else if (incomingOffer) {
          await pc.setRemoteDescription(incomingOffer);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await sendSignal(conversationId, me.username, other.username, 'answer', answer.toJSON());
          if (!mountedRef.current) return;
          setStatus('connecting');
        } else {
          setError('There was no call offer to answer.');
          return;
        }

        signalTimer = setInterval(() => void checkSignals(), SIGNAL_POLL_MS);
      } catch (err) {
        if (!mountedRef.current) return;
        setError(err instanceof Error ? callErrorMessage(err) : 'Could not start the call.');
      }
    }

    void setup();

    return () => {
      mountedRef.current = false;
      clearInterval(secondTimer);
      if (signalTimer) clearInterval(signalTimer);
      if (noAnswerTimer) clearTimeout(noAnswerTimer);
      teardown();
    };
    // Mount-once setup: the call is tied to the props this screen was
    // opened with, and must not restart if the parent re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function hangUp() {
    // Tell the other phone the call is over (best effort — the call
    // ends even if this row never arrives).
    try {
      await sendSignal(conversationId, me.username, other.username, 'end', {});
    } catch {
      // Ignore: hanging up locally matters more than the signal.
    }
    finish();
  }

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  }

  function toggleCamera() {
    const next = !cameraOff;
    setCameraOff(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
  }

  const statusLabel =
    status === 'connected'
      ? fmtElapsed(seconds)
      : status === 'ringing'
        ? 'Ringing…'
        : status === 'connecting'
          ? 'Connecting…'
          : 'Starting…';

  if (error) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
        <Text style={styles.errorTitle}>Call couldn&apos;t start</Text>
        <Text style={styles.errorBody}>{error}</Text>
        <TouchableOpacity onPress={() => void hangUp()} style={styles.closeBtn}>
          <Text style={styles.closeBtnText}>Close</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {kind === 'video' && remoteStream ? (
        <RTCView streamURL={remoteStream.toURL()} objectFit="cover" style={StyleSheet.absoluteFill} />
      ) : (
        <View style={styles.voiceBody}>
          <Avatar user={other} size={120} />
          <Text style={styles.name}>{displayNameOf(other)}</Text>
          <Text style={styles.status}>{statusLabel}</Text>
        </View>
      )}

      {kind === 'video' ? (
        <>
          <View style={[styles.videoTop, { paddingTop: insets.top + 12 }]}>
            <Text style={styles.videoName}>{displayNameOf(other)}</Text>
            <Text style={styles.videoStatus}>{statusLabel}</Text>
          </View>
          {localStream && !cameraOff ? (
            <RTCView
              streamURL={localStream.toURL()}
              mirror
              objectFit="cover"
              zOrder={1}
              style={[styles.localPreview, { top: insets.top + 64 }]}
            />
          ) : null}
        </>
      ) : null}

      <View style={[styles.controls, { paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.control}>
          <TouchableOpacity
            onPress={toggleMute}
            style={[styles.controlBtn, muted && styles.controlBtnOff]}
            accessibilityLabel={muted ? 'Unmute' : 'Mute'}>
            <Text style={styles.controlBtnText}>{muted ? '🔇' : '🎙️'}</Text>
          </TouchableOpacity>
          <Text style={styles.controlLabel}>{muted ? 'Muted' : 'Mute'}</Text>
        </View>
        {kind === 'video' ? (
          <View style={styles.control}>
            <TouchableOpacity
              onPress={toggleCamera}
              style={[styles.controlBtn, cameraOff && styles.controlBtnOff]}
              accessibilityLabel={cameraOff ? 'Turn camera on' : 'Turn camera off'}>
              <Text style={styles.controlBtnText}>{cameraOff ? '🚫' : '📹'}</Text>
            </TouchableOpacity>
            <Text style={styles.controlLabel}>{cameraOff ? 'Camera off' : 'Camera'}</Text>
          </View>
        ) : null}
        <View style={styles.control}>
          <TouchableOpacity
            onPress={() => void hangUp()}
            style={[styles.controlBtn, styles.endBtn]}
            accessibilityLabel="End call">
            <Text style={styles.controlBtnText}>✕</Text>
          </TouchableOpacity>
          <Text style={styles.controlLabel}>End</Text>
        </View>
      </View>
    </View>
  );
}

// A dark espresso screen (the app's ink colour) so a call feels
// separate from the cream chat — the remote video fills it, and the
// voice view is just the avatar, the name and the timer.
const styles = StyleSheet.create({
  screen: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: COLORS.text,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  voiceBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 24 },
  name: { color: COLORS.bg, fontSize: 24, fontWeight: '700', textAlign: 'center' },
  status: { color: 'rgba(253,246,238,0.75)', fontSize: 16 },
  videoTop: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 2 },
  videoName: {
    color: COLORS.bg,
    fontSize: 20,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowRadius: 6,
  },
  videoStatus: {
    color: 'rgba(253,246,238,0.85)',
    fontSize: 15,
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowRadius: 6,
  },
  localPreview: {
    position: 'absolute',
    right: 16,
    width: 110,
    height: 150,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 28,
    paddingHorizontal: 24,
  },
  control: { alignItems: 'center', gap: 6 },
  controlBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(253,246,238,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlBtnOff: { backgroundColor: COLORS.bg },
  controlBtnText: { fontSize: 26 },
  controlLabel: { color: 'rgba(253,246,238,0.8)', fontSize: 12 },
  endBtn: { backgroundColor: COLORS.danger },
  errorTitle: { color: COLORS.bg, fontSize: 22, fontWeight: '700', textAlign: 'center', paddingHorizontal: 24 },
  errorBody: {
    color: 'rgba(253,246,238,0.8)',
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
    paddingHorizontal: 32,
    marginTop: 12,
  },
  closeBtn: {
    marginTop: 28,
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    paddingHorizontal: 28,
    paddingVertical: 12,
  },
  closeBtnText: { color: COLORS.text, fontSize: 16, fontWeight: '700' },
});

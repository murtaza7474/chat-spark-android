// Voice + video calling — signalling over Supabase, media over WebRTC.
//
// ENCRYPTION HONESTY — read before describing calls as "encrypted":
// The audio/video itself travels directly phone to phone over WebRTC
// and is encrypted in transit with DTLS-SRTP. That is NOT the same as
// this app's chat encryption: the media is NOT double-encrypted with
// the app's ECDH P-256 keys, and the SDP offer/answer + ICE candidates
// (the signalling) pass through the `call_signals` table on Supabase,
// so the server sees call metadata — who called whom, when, and the
// network addresses inside the ICE candidates. Do not describe calls
// as end-to-end encrypted the way chat messages are.
//
// How it works: the caller writes an 'offer' row, the callee answers
// with an 'answer' row, and both sides swap 'ice' rows until the peer
// connection is up. Either side ends the call with an 'end' row (or
// the callee refuses with a 'decline' row). Each side deletes the
// signals addressed to it once read, and offers older than 2 minutes
// are ignored, so a stale row can never ring a phone later.
//
// The media itself never touches Supabase. It needs only a STUN server
// (the free Google one below) to learn each phone's public address.
// There is NO TURN server: on networks with symmetric NATs (some
// mobile carriers, strict corporate Wi-Fi) the two phones may not be
// able to reach each other directly and the call will fail. That is a
// known limit, not a bug in the app.
//
// This file is UI-free: it only talks to Supabase, the OS permissions,
// and WebRTC. The screen lives in CallScreen.tsx.

import { PermissionsAndroid, Platform } from 'react-native';
import type { Permission } from 'react-native';
import { RTCPeerConnection, mediaDevices } from 'react-native-webrtc';
import type { MediaStream } from 'react-native-webrtc';
import { getSupabase } from './supabase';

export type CallKind = 'voice' | 'video';

export type CallSignalKind = 'offer' | 'answer' | 'ice' | 'end' | 'decline';

/** An SDP offer/answer as plain JSON — exactly what travels in a `call_signals` payload. */
export interface SdpDescription {
  sdp: string;
  type: string | null;
}

/** One row of the `call_signals` table (see supabase/schema.sql). */
export interface CallSignal {
  id: string;
  conversationId: string;
  fromUsername: string;
  toUsername: string;
  kind: CallSignalKind;
  payload: Record<string, unknown>;
  createdAt: string;
}

/** Free Google STUN server — only used to learn each phone's public address. */
export const STUN_URL = 'stun:stun.l.google.com:19302';

/** Offers older than this are stale (the other phone never answered) and ignored. */
export const OFFER_MAX_AGE_MS = 2 * 60 * 1000;

/** How long the caller rings before giving up with "No answer". */
export const NO_ANSWER_TIMEOUT_MS = 60 * 1000;

/** How often each side polls `call_signals` while a call is going on. */
export const SIGNAL_POLL_MS = 1500;

function requireSupabase() {
  const sb = getSupabase();
  if (!sb) throw new Error('Supabase is not configured.');
  return sb;
}

function toSignal(row: Record<string, unknown>): CallSignal {
  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    fromUsername: String(row.from_username),
    toUsername: String(row.to_username),
    kind: String(row.kind) as CallSignalKind,
    payload: (row.payload as Record<string, unknown>) ?? {},
    createdAt: String(row.created_at),
  };
}

/** Write one signalling row for the other phone to pick up. */
export async function sendSignal(
  conversationId: string,
  fromUsername: string,
  toUsername: string,
  kind: CallSignalKind,
  payload: Record<string, unknown>,
): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('call_signals').insert({
    conversation_id: conversationId,
    from_username: fromUsername,
    to_username: toUsername,
    kind,
    payload,
  });
  if (error) throw new Error(error.message);
}

/** All signals addressed to one user, oldest first. The caller deletes what it reads. */
export async function pollSignalsForUser(username: string): Promise<CallSignal[]> {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb
    .from('call_signals')
    .select('*')
    .eq('to_username', username)
    .order('created_at', { ascending: true });
  if (error || !data) return [];
  return (data as Record<string, unknown>[]).map(toSignal);
}

/** Delete a signal once it has been read and acted on. */
export async function deleteSignal(id: string): Promise<void> {
  const sb = getSupabase();
  if (!sb) return;
  await sb.from('call_signals').delete().eq('id', id);
}

/** A peer connection that talks directly phone to phone (STUN only, no TURN — see the note at the top). */
export function createPeerConnection(): RTCPeerConnection {
  return new RTCPeerConnection({ iceServers: [{ urls: STUN_URL }] });
}

/** Open the microphone (and the camera for video). Returns the local media stream. */
export async function getLocalMedia(kind: CallKind): Promise<MediaStream> {
  return mediaDevices.getUserMedia({
    audio: true,
    video: kind === 'video' ? { facingMode: 'user' } : false,
  });
}

/**
 * Ask the OS for the microphone (and camera for video) before a call.
 * Android needs this as a runtime permission; iOS and web ask inside
 * getUserMedia instead, so there is nothing to do there. Returns true
 * only when every permission needed was granted.
 */
export async function requestCallPermissions(video: boolean): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    const wanted: Permission[] = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
    if (video) wanted.push(PermissionsAndroid.PERMISSIONS.CAMERA);
    const results = await PermissionsAndroid.requestMultiple(wanted);
    return wanted.every((p) => results[p] === PermissionsAndroid.RESULTS.GRANTED);
  } catch {
    return false;
  }
}

/** Read an SDP offer/answer back out of a signal payload. Null when the payload is not an SDP. */
export function sdpFromPayload(payload: Record<string, unknown>): SdpDescription | null {
  if (typeof payload.sdp !== 'string' || typeof payload.type !== 'string') return null;
  return { sdp: payload.sdp, type: payload.type };
}

/** Read an ICE candidate back out of a signal payload. Null when the payload is not a candidate. */
export function iceFromPayload(payload: Record<string, unknown>): {
  candidate: string;
  sdpMLineIndex: number | null;
  sdpMid: string | null;
} | null {
  if (typeof payload.candidate !== 'string' || !payload.candidate) return null;
  return {
    candidate: payload.candidate,
    sdpMLineIndex: typeof payload.sdpMLineIndex === 'number' ? payload.sdpMLineIndex : null,
    sdpMid: typeof payload.sdpMid === 'string' ? payload.sdpMid : null,
  };
}

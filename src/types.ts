export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  /** Public URL (or local data URL) of the profile photo, if one is set. */
  avatarUrl: string | null;
  publicKeyJwk: string;
  online: boolean;
  lastSeenAt: string | null;
}

export interface EncryptedCopy {
  ciphertext: string;
  iv: string;
  ephemeral: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderUsername: string;
  mine: boolean;
  ciphertextTo: string;
  ivTo: string;
  ephemeralTo: string;
  ciphertextSelf: string;
  ivSelf: string;
  ephemeralSelf: string;
  createdAt: string;
  deliveredAt: string | null;
  readAt: string | null;
  deleted: boolean;
  expiresAt: string | null;
}

export interface Conversation {
  id: string;
  otherUsername: string;
  disappearingSeconds: number | null;
  muted: boolean;
  createdAt: string;
}

export interface ConversationSummary extends Conversation {
  other: PublicUser;
  lastMessage: ChatMessage | null;
  unreadCount: number;
  typing: boolean;
  blockedByMe: boolean;
}

export interface ChatData {
  conversationId: string;
  other: PublicUser;
  messages: ChatMessage[];
  disappearingSeconds: number | null;
  muted: boolean;
  blockedByMe: boolean;
  typing: boolean;
}

export type BackendMode = 'local' | 'supabase';

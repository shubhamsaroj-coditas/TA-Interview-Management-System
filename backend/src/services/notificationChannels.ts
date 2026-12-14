import type { Db } from '../db/database.js';

export interface NotificationPayload {
  recipientUserId: number;
  type: string;
  title: string;
  message: string;
  /** App route the notification opens, for example /entry-exit. */
  link?: string | null;
  /** When set, the same key is delivered to the same person only once. */
  dedupeKey?: string | null;
}

/**
 * A way of delivering a notification. Event code never talks to a channel directly: it calls notifyUsers(), which hands
 * the payload to every registered channel. To add email, write a channel that sends the payload and register it; no event code changes.
 */
export interface NotificationChannel {
  readonly name: string;
  deliver(db: Db, payload: NotificationPayload): void;
}

/** Stores the notification so it appears in the user's bell. */
export const inAppChannel: NotificationChannel = {
  name: 'in-app',
  deliver(db, p) {
    db.prepare(`INSERT OR IGNORE INTO notifications (recipient_user_id, type, title, message, link, dedupe_key) VALUES (?,?,?,?,?,?)`)
      .run(p.recipientUserId, p.type, p.title, p.message, p.link ?? null, p.dedupeKey ?? null);
  },
};

const channels: NotificationChannel[] = [inAppChannel];

export const registerChannel = (c: NotificationChannel): void => {
  if (!channels.includes(c)) channels.push(c);
};
export const unregisterChannel = (c: NotificationChannel): void => {
  if (c !== inAppChannel) { const i = channels.indexOf(c); if (i >= 0) channels.splice(i, 1); }
};
export const activeChannels = (): readonly NotificationChannel[] => channels;

const SEEN_ANNOUNCEMENTS_KEY = 'ucao_seen_announcements_at';
const SEEN_REPLIES_KEY = 'ucao_seen_replies_at';

export function getLastSeenAnnouncementsAt(userId?: string): number {
  try {
    const raw = localStorage.getItem(`${SEEN_ANNOUNCEMENTS_KEY}:${userId ?? 'anon'}`);
    return raw ? Number(raw) || 0 : 0;
  } catch {
    return 0;
  }
}

export function markAnnouncementsSeen(userId?: string): void {
  try {
    localStorage.setItem(`${SEEN_ANNOUNCEMENTS_KEY}:${userId ?? 'anon'}`, String(Date.now()));
    window.dispatchEvent(new Event('notifications-seen'));
  } catch {
    // ignore storage errors
  }
}

export function getLastSeenRepliesAt(userId?: string): number {
  if (!userId) return 0;
  try {
    const raw = localStorage.getItem(`${SEEN_REPLIES_KEY}:${userId}`);
    return raw ? Number(raw) || 0 : 0;
  } catch {
    return 0;
  }
}

export function markRepliesSeen(userId?: string): void {
  if (!userId) return;
  try {
    localStorage.setItem(`${SEEN_REPLIES_KEY}:${userId}`, String(Date.now()));
    window.dispatchEvent(new Event('notifications-seen'));
  } catch {
    // ignore storage errors
  }
}

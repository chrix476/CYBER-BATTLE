import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { sanitizeFileName } from '@/lib/validators';
import type {
  AdminDashboardStats,
  AdminPlayerRow,
  AdminSupportMessageRow,
  AdminWriteupRow,
  Announcement,
  AnnouncementLevel,
  AppRole,
  Category,
  Challenge,
  ChallengeAuthor,
  ChallengeFile,
  ChallengeHint,
  ChallengeWriteup,
  Competition,
  FlagStatusRow,
  FlagSubmitResult,
  LeaderboardEntry,
  PublicPlayerProfile,
  PublicStats,
  ScoreTimelineSeries,
  SolveRecord,
  SubmissionRecord,
  SupportMessage,
  SupportStatus,
  WriteupStatus,
} from '@/types/database';

const DEFAULT_PUBLIC_STATS: PublicStats = {
  competition_name: 'UCAO Cyber Battle',
  flag_format: 'UCAO{...}',
  target_challenges: 23,
  target_categories: 4,
  published_challenges: 0,
  categories_count: 0,
  registered_players: 0,
  total_solves: 0,
};

// ----------------------------------------------------------------------------
// PUBLIC QUERIES
// ----------------------------------------------------------------------------
export async function fetchPublicStats(): Promise<PublicStats> {
  if (!isSupabaseConfigured) return DEFAULT_PUBLIC_STATS;
  const { data, error } = await supabase.rpc('get_public_stats');
  if (error || !data) return DEFAULT_PUBLIC_STATS;
  return data as PublicStats;
}

export async function fetchCategories(): Promise<Category[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Category[];
}

export async function fetchAuthors(): Promise<ChallengeAuthor[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('challenge_authors')
    .select('*')
    .order('name', { ascending: true });
  if (error) throw error;
  return (data ?? []) as ChallengeAuthor[];
}

export async function fetchCompetitions(): Promise<Competition[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('competitions')
    .select('*')
    .order('is_active', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as Competition[];
}

export async function fetchChallenges(options?: {
  userId?: string;
  includeUnpublished?: boolean;
}): Promise<Challenge[]> {
  if (!isSupabaseConfigured) return [];

  let query = supabase
    .from('challenges')
    .select(
      `
      *,
      category:categories(id, name, slug, color, icon),
      author:challenge_authors(id, name, handle),
      competition:competitions(id, name, slug, flag_format)
    `
    )
    .order('points', { ascending: true })
    .order('title', { ascending: true });

  if (!options?.includeUnpublished) {
    query = query.eq('status', 'published');
  }

  const [{ data: challengesData, error }, { data: solveCounts }, userSolvesRes, userWriteupsRes] =
    await Promise.all([
      query,
      supabase.rpc('get_challenge_solve_counts'),
      options?.userId
        ? supabase.from('solves').select('challenge_id').eq('user_id', options.userId)
        : Promise.resolve({ data: [] as Array<{ challenge_id: string }> }),
      options?.userId
        ? supabase
            .from('challenge_writeups')
            .select('challenge_id, status')
            .eq('user_id', options.userId)
        : Promise.resolve({ data: [] as Array<{ challenge_id: string; status: WriteupStatus }> }),
    ]);

  if (error) throw error;

  const countsMap = new Map<string, number>();
  for (const row of (solveCounts ?? []) as Array<{ challenge_id: string; solves_count: number }>) {
    countsMap.set(row.challenge_id, Number(row.solves_count));
  }

  const solvedSet = new Set((userSolvesRes.data ?? []).map((s) => s.challenge_id));
  const writeupStatusMap = new Map<string, WriteupStatus>();
  for (const row of (userWriteupsRes.data ?? []) as Array<{
    challenge_id: string;
    status: WriteupStatus;
  }>) {
    writeupStatusMap.set(row.challenge_id, row.status);
  }

  return ((challengesData ?? []) as Challenge[]).map((ch) => ({
    ...ch,
    solves_count: countsMap.get(ch.id) ?? 0,
    is_solved: solvedSet.has(ch.id),
    writeup_status: writeupStatusMap.get(ch.id) ?? null,
  }));
}

export async function fetchChallengeById(
  id: string,
  userId?: string
): Promise<Challenge | null> {
  if (!isSupabaseConfigured) return null;

  const { data, error } = await supabase
    .from('challenges')
    .select(
      `
      *,
      category:categories(id, name, slug, color, icon),
      author:challenge_authors(id, name, handle),
      competition:competitions(id, name, slug, flag_format),
      files:challenge_files(*),
      hints:challenge_hints(*)
    `
    )
    .eq('id', id)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const [{ data: solveCounts }, userSolveRes, hintsRpcRes] = await Promise.all([
    supabase.rpc('get_challenge_solve_counts'),
    userId
      ? supabase
          .from('solves')
          .select('id')
          .eq('user_id', userId)
          .eq('challenge_id', id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.rpc('get_challenge_hints', { p_challenge_id: id }),
  ]);

  const countRow = ((solveCounts ?? []) as Array<{ challenge_id: string; solves_count: number }>).find(
    (r) => r.challenge_id === id
  );

  const challenge = data as Challenge;
  const resolvedHints =
    !hintsRpcRes.error && Array.isArray(hintsRpcRes.data)
      ? (hintsRpcRes.data as Challenge['hints'])
      : [...(challenge.hints ?? [])]
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((h) => ({ ...h, is_unlocked: h.point_cost === 0 }));

  return {
    ...challenge,
    hints: resolvedHints,
    solves_count: countRow ? Number(countRow.solves_count) : 0,
    is_solved: Boolean(userSolveRes.data),
  };
}

export async function unlockHint(hintId: string): Promise<{
  ok: boolean;
  already_unlocked: boolean;
  cost: number;
  content: string;
}> {
  const { data, error } = await supabase.rpc('unlock_hint', { p_hint_id: hintId });
  if (error) throw error;
  return data as { ok: boolean; already_unlocked: boolean; cost: number; content: string };
}

export async function fetchAdminPendingCounts(): Promise<{
  pendingWriteups: number;
  openMessages: number;
}> {
  if (!isSupabaseConfigured) return { pendingWriteups: 0, openMessages: 0 };
  const [wuRes, msgRes] = await Promise.all([
    supabase
      .from('challenge_writeups')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending'),
    supabase
      .from('support_messages')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'open'),
  ]);
  return {
    pendingWriteups: wuRes.count ?? 0,
    openMessages: msgRes.count ?? 0,
  };
}

export async function fetchLeaderboard(competitionId?: string): Promise<LeaderboardEntry[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase.rpc('get_leaderboard', {
    p_competition_id: competitionId ?? null,
  });
  if (error) throw error;
  return ((data ?? []) as LeaderboardEntry[]).map((row) => ({
    ...row,
    rank: Number(row.rank),
    total_points: Number(row.total_points),
    solves_count: Number(row.solves_count),
  }));
}

export async function fetchPublicPlayers(): Promise<string[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase.rpc('get_public_players');
  if (error) throw error;
  return ((data ?? []) as Array<{ username: string }>).map((row) => row.username);
}

export async function fetchPublicPlayerProfile(
  username: string
): Promise<PublicPlayerProfile | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.rpc('get_public_player_profile', {
    p_username: username.trim(),
  });
  if (error) throw error;
  const rows = (data ?? []) as Array<{
    username: string;
    total_points: number;
    solves_count: number;
    rank: number | null;
  }>;
  if (rows.length === 0) return null;
  const row = rows[0];
  return {
    username: row.username,
    total_points: Number(row.total_points),
    solves_count: Number(row.solves_count),
    rank: row.rank === null || row.rank === undefined ? null : Number(row.rank),
  };
}

export async function fetchScoreTimeline(
  leaderboard: LeaderboardEntry[],
  competitionId?: string,
  topN = 10
): Promise<ScoreTimelineSeries[]> {
  if (!isSupabaseConfigured || leaderboard.length === 0) return [];

  const topPlayers = leaderboard.slice(0, topN);
  const topIds = topPlayers.map((p) => p.user_id);
  const orderMap = new Map(topPlayers.map((p, idx) => [p.user_id, idx]));

  // Try server-side RPC first if migration 003_score_timeline.sql has been applied
  const rpcRes = await supabase.rpc('get_score_timeline', {
    p_competition_id: competitionId ?? null,
    p_top_n: topN,
  });

  if (!rpcRes.error && Array.isArray(rpcRes.data)) {
    const seriesMap = new Map<string, ScoreTimelineSeries>();
    for (const row of rpcRes.data as Array<{
      user_id: string;
      username: string;
      solved_at: string;
      cumulative_points: number;
    }>) {
      let s = seriesMap.get(row.user_id);
      if (!s) {
        s = { user_id: row.user_id, username: row.username, points: [], final_points: 0 };
        seriesMap.set(row.user_id, s);
      }
      const pts = Number(row.cumulative_points);
      s.points.push({
        time: row.solved_at,
        timestamp: new Date(row.solved_at).getTime(),
        points: pts,
      });
      s.final_points = pts;
    }
    return [...seriesMap.values()].sort(
      (a, b) => (orderMap.get(a.user_id) ?? 999) - (orderMap.get(b.user_id) ?? 999)
    );
  }

  // Seamless fallback: build timeline directly from solves + approved write-ups (if readable)
  let solvesQuery = supabase
    .from('solves')
    .select('user_id, points_awarded, solved_at')
    .in('user_id', topIds)
    .order('solved_at', { ascending: true });

  let wuQuery = supabase
    .from('challenge_writeups')
    .select('user_id, points_awarded, reviewed_at, updated_at')
    .eq('status', 'approved')
    .in('user_id', topIds);

  if (competitionId) {
    solvesQuery = solvesQuery.eq('competition_id', competitionId);
    wuQuery = wuQuery.eq('competition_id', competitionId);
  }

  const [{ data: solvesData, error }, { data: wuData }] = await Promise.all([solvesQuery, wuQuery]);
  if (error || !solvesData) return [];

  const events: Array<{ user_id: string; pts: number; at: string }> = [];
  for (const row of solvesData as Array<{ user_id: string; points_awarded: number; solved_at: string }>) {
    events.push({ user_id: row.user_id, pts: Number(row.points_awarded), at: row.solved_at });
  }
  for (const row of (wuData ?? []) as Array<{
    user_id: string;
    points_awarded: number;
    reviewed_at: string | null;
    updated_at: string;
  }>) {
    const pts = Number(row.points_awarded);
    if (pts > 0) {
      events.push({ user_id: row.user_id, pts, at: row.reviewed_at ?? row.updated_at });
    }
  }
  events.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  const nameMap = new Map(topPlayers.map((p) => [p.user_id, p.username]));
  const runningMap = new Map<string, number>();
  const seriesMap = new Map<string, ScoreTimelineSeries>();

  for (const ev of events) {
    const nextTotal = (runningMap.get(ev.user_id) ?? 0) + ev.pts;
    runningMap.set(ev.user_id, nextTotal);

    let s = seriesMap.get(ev.user_id);
    if (!s) {
      s = {
        user_id: ev.user_id,
        username: nameMap.get(ev.user_id) ?? 'Operator',
        points: [],
        final_points: 0,
      };
      seriesMap.set(ev.user_id, s);
    }
    s.points.push({
      time: ev.at,
      timestamp: new Date(ev.at).getTime(),
      points: nextTotal,
    });
    s.final_points = nextTotal;
  }

  return [...seriesMap.values()].sort(
    (a, b) => (orderMap.get(a.user_id) ?? 999) - (orderMap.get(b.user_id) ?? 999)
  );
}

export async function fetchUserSolves(userId: string): Promise<SolveRecord[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('solves')
    .select(
      `
      *,
      challenge:challenges(id, title, difficulty, category:categories(name, color))
    `
    )
    .eq('user_id', userId)
    .order('solved_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SolveRecord[];
}

// ----------------------------------------------------------------------------
// FLAG SUBMISSION (Server-side Edge Function -> Atomic SQL RPC fallback)
// ----------------------------------------------------------------------------
export async function submitFlag(challengeId: string, flag: string): Promise<FlagSubmitResult> {
  if (!isSupabaseConfigured) {
    return {
      status: 'error',
      points: 0,
      message: 'Supabase backend is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.',
    };
  }

  // Prefer the dedicated Edge Function when deployed
  try {
    const { data, error } = await supabase.functions.invoke<FlagSubmitResult>('submit-flag', {
      body: { challenge_id: challengeId, flag },
    });
    if (!error && data?.status) {
      return data;
    }
  } catch {
    // Edge Function may not be deployed yet — fall through to authenticated atomic SQL RPC
  }

  const { data, error } = await supabase.rpc('submit_flag', {
    p_challenge_id: challengeId,
    p_flag: flag,
  });

  if (error) {
    return {
      status: 'error',
      points: 0,
      message: error.message || 'Unable to validate flag.',
    };
  }

  return data as FlagSubmitResult;
}

// ----------------------------------------------------------------------------
// FILE DOWNLOAD (Signed URL via Edge Function -> Storage RLS signed URL fallback)
// ----------------------------------------------------------------------------
export async function getChallengeFileDownloadUrl(file: ChallengeFile): Promise<string> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase Storage is not configured.');
  }

  // Try Edge Function first (enforces short-lived signed URLs via server)
  try {
    const { data, error } = await supabase.functions.invoke<{ url: string }>(
      'download-challenge-file',
      { body: { file_id: file.id } }
    );
    if (!error && data?.url) {
      return data.url;
    }
  } catch {
    // Fall back to direct RLS-guarded signed URL creation
  }

  const { data, error } = await supabase.storage
    .from('challenge-files')
    .createSignedUrl(file.storage_path, 60, { download: file.file_name });

  if (error || !data?.signedUrl) {
    throw new Error(error?.message || 'Unable to generate signed download link.');
  }
  return data.signedUrl;
}

// ----------------------------------------------------------------------------
// PROFILE UPDATE & AVATAR UPLOAD
// ----------------------------------------------------------------------------
export async function updateOwnProfile(
  userId: string,
  payload: { username: string; full_name: string; avatar_url: string; biography: string }
): Promise<void> {
  const { error } = await supabase.from('profiles').update(payload).eq('id', userId);
  if (error) throw error;
}

export async function uploadAvatar(userId: string, file: File): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
  const path = `${userId}/avatar-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from('avatars').upload(path, file, {
    upsert: true,
    contentType: file.type,
  });
  if (error) throw error;
  const { data } = supabase.storage.from('avatars').getPublicUrl(path);
  return data.publicUrl;
}

// ----------------------------------------------------------------------------
// ADMIN OPERATIONS (Protected by RLS + SECURITY DEFINER is_admin())
// ----------------------------------------------------------------------------
export async function fetchAdminStats(): Promise<AdminDashboardStats> {
  const { data, error } = await supabase.rpc('admin_get_dashboard_stats');
  if (error) throw error;
  return data as AdminDashboardStats;
}

export async function fetchAdminFlagStatus(): Promise<Map<string, FlagStatusRow>> {
  const { data, error } = await supabase.rpc('admin_get_flag_status');
  if (error) throw error;
  const map = new Map<string, FlagStatusRow>();
  for (const row of (data ?? []) as FlagStatusRow[]) {
    map.set(row.challenge_id, row);
  }
  return map;
}

export async function adminSetChallengeFlag(
  challengeId: string,
  flag: string,
  caseSensitive: boolean
): Promise<void> {
  const { error } = await supabase.rpc('admin_set_challenge_flag', {
    p_challenge_id: challengeId,
    p_flag: flag,
    p_case_sensitive: caseSensitive,
  });
  if (error) throw error;
}

export async function fetchAdminPlayers(): Promise<AdminPlayerRow[]> {
  const { data, error } = await supabase.rpc('admin_get_players');
  if (error) throw error;
  return ((data ?? []) as AdminPlayerRow[]).map((p) => ({
    ...p,
    total_points: Number(p.total_points),
    solves_count: Number(p.solves_count),
    submissions_count: Number(p.submissions_count),
  }));
}

export async function fetchAdminSubmissions(limit = 100): Promise<SubmissionRecord[]> {
  const { data, error } = await supabase
    .from('submissions')
    .select(
      `
      *,
      challenge:challenges(id, title)
    `
    )
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;

  const { data: profiles } = await supabase.from('profiles').select('id, username');
  const nameMap = new Map((profiles ?? []).map((p) => [p.id, p.username]));

  return ((data ?? []) as SubmissionRecord[]).map((sub) => ({
    ...sub,
    profile: { username: nameMap.get(sub.user_id) ?? 'unknown' },
  }));
}

export async function adminSetUserRole(userId: string, role: AppRole): Promise<void> {
  // Replace role cleanly
  const { error: delError } = await supabase.from('user_roles').delete().eq('user_id', userId);
  if (delError) throw delError;
  const { error: insError } = await supabase
    .from('user_roles')
    .insert({ user_id: userId, role });
  if (insError) throw insError;
}

export async function adminSetOwnLeaderboardVisibility(show: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc('admin_set_own_leaderboard_visibility', {
    p_show: show,
  });
  if (error) throw error;
  return Boolean((data as { show_on_leaderboard?: boolean } | null)?.show_on_leaderboard);
}

export async function adminUploadChallengeFile(
  challengeId: string,
  file: File,
  uploadedBy: string
): Promise<ChallengeFile> {
  const safeName = sanitizeFileName(file.name);
  const storagePath = `${challengeId}/${Date.now()}-${safeName}`;

  const { error: uploadError } = await supabase.storage
    .from('challenge-files')
    .upload(storagePath, file, {
      contentType: file.type || 'application/octet-stream',
      upsert: false,
    });
  if (uploadError) throw uploadError;

  // Compute SHA-256 checksum client-side for file integrity display
  let sha256 = '';
  try {
    const buffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    sha256 = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    sha256 = '';
  }

  const { data, error } = await supabase
    .from('challenge_files')
    .insert({
      challenge_id: challengeId,
      file_name: file.name,
      storage_path: storagePath,
      mime_type: file.type || 'application/octet-stream',
      size_bytes: file.size,
      sha256,
      uploaded_by: uploadedBy,
    })
    .select('*')
    .single();

  if (error) {
    // Cleanup orphan object if DB insert fails
    await supabase.storage.from('challenge-files').remove([storagePath]);
    throw error;
  }

  return data as ChallengeFile;
}

export async function adminDeleteChallengeFile(file: ChallengeFile): Promise<void> {
  await supabase.storage.from('challenge-files').remove([file.storage_path]);
  const { error } = await supabase.from('challenge_files').delete().eq('id', file.id);
  if (error) throw error;
}

export async function adminReplaceChallengeFile(
  existing: ChallengeFile,
  nextFile: File,
  uploadedBy: string
): Promise<ChallengeFile> {
  const created = await adminUploadChallengeFile(existing.challenge_id, nextFile, uploadedBy);
  await adminDeleteChallengeFile(existing);
  return created;
}

export async function adminCreateHint(payload: {
  challenge_id: string;
  title: string;
  content: string;
  point_cost: number;
  sort_order: number;
}): Promise<ChallengeHint> {
  const { data, error } = await supabase
    .from('challenge_hints')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw error;
  return data as ChallengeHint;
}

export async function adminDeleteHint(hintId: string): Promise<void> {
  const { error } = await supabase.from('challenge_hints').delete().eq('id', hintId);
  if (error) throw error;
}

// ----------------------------------------------------------------------------
// WRITE-UPS (50% Flag + 50% Approved Write-up)
// ----------------------------------------------------------------------------
export async function fetchOwnWriteup(
  userId: string,
  challengeId: string
): Promise<ChallengeWriteup | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase
    .from('challenge_writeups')
    .select('*')
    .eq('user_id', userId)
    .eq('challenge_id', challengeId)
    .maybeSingle();
  if (error) return null;
  return (data as ChallengeWriteup | null) ?? null;
}

export async function fetchUserWriteups(userId: string): Promise<ChallengeWriteup[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('challenge_writeups')
    .select('*')
    .eq('user_id', userId)
    .order('submitted_at', { ascending: false });
  if (error) return [];
  return (data ?? []) as ChallengeWriteup[];
}

export async function submitWriteup(payload: {
  challengeId: string;
  writeupUrl: string;
  notes: string;
}): Promise<{ status: string; message: string }> {
  const { data, error } = await supabase.rpc('submit_writeup', {
    p_challenge_id: payload.challengeId,
    p_writeup_url: payload.writeupUrl.trim(),
    p_notes: payload.notes.trim(),
  });

  if (error) throw error;
  return data as { status: string; message: string };
}

export async function fetchAdminWriteups(): Promise<AdminWriteupRow[]> {
  const { data, error } = await supabase.rpc('admin_get_writeups');
  if (error) throw error;
  return ((data ?? []) as AdminWriteupRow[]).map((w) => ({
    ...w,
    challenge_points: Number(w.challenge_points),
    flag_points_awarded: Number(w.flag_points_awarded),
    writeup_points_possible: Number(w.writeup_points_possible),
    points_awarded: Number(w.points_awarded),
  }));
}

export async function adminReviewWriteup(
  writeupId: string,
  decision: 'approved' | 'rejected',
  comment: string
): Promise<{ status: string; points_awarded: number; message: string }> {
  const { data, error } = await supabase.rpc('admin_review_writeup', {
    p_writeup_id: writeupId,
    p_decision: decision,
    p_comment: comment,
  });
  if (error) throw error;
  return data as { status: string; points_awarded: number; message: string };
}

// ----------------------------------------------------------------------------
// ANNOUNCEMENTS (Admin -> Players Notifications)
// ----------------------------------------------------------------------------
export async function fetchAnnouncements(): Promise<Announcement[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('announcements')
    .select('*')
    .order('is_pinned', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as Announcement[];
}

export async function adminCreateAnnouncement(payload: {
  title: string;
  message: string;
  level: AnnouncementLevel;
  is_pinned: boolean;
  created_by: string;
}): Promise<Announcement> {
  const { data, error } = await supabase
    .from('announcements')
    .insert({
      title: payload.title.trim(),
      message: payload.message.trim(),
      level: payload.level,
      is_pinned: payload.is_pinned,
      created_by: payload.created_by,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as Announcement;
}

export async function adminTogglePinAnnouncement(id: string, isPinned: boolean): Promise<void> {
  const { error } = await supabase
    .from('announcements')
    .update({ is_pinned: isPinned })
    .eq('id', id);
  if (error) throw error;
}

export async function adminDeleteAnnouncement(id: string): Promise<void> {
  const { error } = await supabase.from('announcements').delete().eq('id', id);
  if (error) throw error;
}

// ----------------------------------------------------------------------------
// SUPPORT MESSAGES (Players -> Admins)
// ----------------------------------------------------------------------------
export async function fetchOwnSupportMessages(userId: string): Promise<SupportMessage[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('support_messages')
    .select(
      `
      *,
      challenge:challenges(id, title)
    `
    )
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SupportMessage[];
}

export async function createSupportMessage(payload: {
  userId: string;
  challengeId?: string | null;
  subject: string;
  message: string;
}): Promise<SupportMessage> {
  const { data, error } = await supabase
    .from('support_messages')
    .insert({
      user_id: payload.userId,
      challenge_id: payload.challengeId || null,
      subject: payload.subject.trim(),
      message: payload.message.trim(),
    })
    .select(
      `
      *,
      challenge:challenges(id, title)
    `
    )
    .single();
  if (error) throw error;
  return data as SupportMessage;
}

export async function fetchAdminSupportMessages(): Promise<AdminSupportMessageRow[]> {
  const { data, error } = await supabase.rpc('admin_get_support_messages');
  if (error) throw error;
  return (data ?? []) as AdminSupportMessageRow[];
}

export async function adminReplySupportMessage(
  messageId: string,
  reply: string,
  status: SupportStatus
): Promise<void> {
  const { error } = await supabase.rpc('admin_reply_support_message', {
    p_message_id: messageId,
    p_reply: reply.trim(),
    p_status: status,
  });
  if (error) throw error;
}

export async function adminDeleteSupportMessage(id: string): Promise<void> {
  const { error } = await supabase.from('support_messages').delete().eq('id', id);
  if (error) throw error;
}

export type AppRole = 'player' | 'admin';
export type ChallengeDifficulty = 'Easy' | 'Medium' | 'Hard' | 'Insane';
export type ChallengeStatus = 'draft' | 'published' | 'archived';
export type ScoringMode = 'fixed' | 'dynamic';

export interface Profile {
  id: string;
  username: string;
  full_name: string;
  email: string | null;
  avatar_url: string;
  biography: string;
  show_on_leaderboard?: boolean;
  created_at: string;
  updated_at: string;
}

export interface Competition {
  id: string;
  name: string;
  slug: string;
  description: string;
  flag_format: string;
  target_challenges: number;
  target_categories: number;
  is_active: boolean;
  is_visible: boolean;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon: string;
  color: string;
  sort_order: number;
  created_at: string;
}

export interface ChallengeAuthor {
  id: string;
  name: string;
  handle: string;
  bio: string;
  avatar_url: string;
  user_id: string | null;
  created_at: string;
}

export interface ChallengeFile {
  id: string;
  challenge_id: string;
  file_name: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  uploaded_by: string | null;
  created_at: string;
}

export interface ChallengeHint {
  id: string;
  challenge_id: string;
  title: string;
  content: string | null;
  point_cost: number;
  sort_order: number;
  is_unlocked?: boolean;
  created_at: string;
}

export interface Challenge {
  id: string;
  competition_id: string;
  category_id: string | null;
  author_id: string | null;
  title: string;
  slug: string;
  summary: string;
  description_md: string;
  difficulty: ChallengeDifficulty;
  points: number;
  min_points: number;
  decay: number;
  scoring_mode: ScoringMode;
  status: ChallengeStatus;
  is_featured: boolean;
  flag_format_override: string | null;
  connection_info: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  // Joined fields
  category?: Pick<Category, 'id' | 'name' | 'slug' | 'color' | 'icon'> | null;
  author?: Pick<ChallengeAuthor, 'id' | 'name' | 'handle'> | null;
  competition?: Pick<Competition, 'id' | 'name' | 'slug' | 'flag_format'> | null;
  files?: ChallengeFile[];
  hints?: ChallengeHint[];
  solves_count?: number;
  is_solved?: boolean;
  writeup_status?: WriteupStatus | null;
}

export interface SolveRecord {
  id: string;
  user_id: string;
  challenge_id: string;
  competition_id: string;
  points_awarded: number;
  solved_at: string;
  challenge?: {
    id: string;
    title: string;
    difficulty: ChallengeDifficulty;
    category?: { name: string; color: string } | null;
  } | null;
}

export interface SubmissionRecord {
  id: string;
  user_id: string;
  challenge_id: string;
  submitted_flag: string;
  is_correct: boolean;
  created_at: string;
  challenge?: { id: string; title: string } | null;
  profile?: { username: string } | null;
}

export interface LeaderboardEntry {
  rank: number;
  user_id: string;
  username: string;
  avatar_url: string;
  total_points: number;
  solves_count: number;
  last_solve_at: string | null;
}

export interface PublicPlayerProfile {
  username: string;
  total_points: number;
  solves_count: number;
  rank: number | null;
}

export interface ScoreTimelinePoint {
  time: string;
  timestamp: number;
  points: number;
}

export interface ScoreTimelineSeries {
  user_id: string;
  username: string;
  points: ScoreTimelinePoint[];
  final_points: number;
}

export interface PublicStats {
  competition_name: string;
  flag_format: string;
  target_challenges: number;
  target_categories: number;
  published_challenges: number;
  categories_count: number;
  registered_players: number;
  total_solves: number;
}

export interface FlagSubmitResult {
  status: 'correct' | 'incorrect' | 'already_solved' | 'rate_limited' | 'unauthorized' | 'invalid' | 'not_found' | 'error';
  points: number;
  message: string;
}

export interface FlagStatusRow {
  challenge_id: string;
  has_flag: boolean;
  case_sensitive: boolean;
  updated_at: string;
}

export interface AdminDashboardStats {
  total_players: number;
  total_challenges: number;
  published_challenges: number;
  draft_challenges: number;
  archived_challenges: number;
  total_solves: number;
  total_submissions: number;
  correct_submissions: number;
  most_solved: Array<{
    id: string;
    title: string;
    points: number;
    difficulty: ChallengeDifficulty;
    solves_count: number;
  }>;
  most_difficult: Array<{
    id: string;
    title: string;
    points: number;
    difficulty: ChallengeDifficulty;
    solves_count: number;
    attempts_count: number;
  }>;
}

export interface AdminPlayerRow {
  id: string;
  username: string;
  full_name: string;
  email: string | null;
  avatar_url: string;
  role: AppRole;
  total_points: number;
  solves_count: number;
  submissions_count: number;
  created_at: string;
}

export type WriteupStatus = 'pending' | 'approved' | 'rejected';

export interface ChallengeWriteup {
  id: string;
  user_id: string;
  challenge_id: string;
  competition_id: string;
  writeup_url: string;
  notes: string;
  status: WriteupStatus;
  points_awarded: number;
  reviewer_comment: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  submitted_at: string;
  updated_at: string;
}

export interface AdminWriteupRow {
  id: string;
  user_id: string;
  username: string;
  email: string | null;
  challenge_id: string;
  challenge_title: string;
  challenge_points: number;
  flag_points_awarded: number;
  writeup_points_possible: number;
  writeup_url: string;
  notes: string;
  status: WriteupStatus;
  points_awarded: number;
  reviewer_comment: string;
  submitted_at: string;
  reviewed_at: string | null;
}

export type AnnouncementLevel = 'info' | 'challenge' | 'warning' | 'success';

export interface Announcement {
  id: string;
  title: string;
  message: string;
  level: AnnouncementLevel;
  is_pinned: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type SupportStatus = 'open' | 'answered' | 'resolved';

export interface SupportMessage {
  id: string;
  user_id: string;
  challenge_id: string | null;
  subject: string;
  message: string;
  status: SupportStatus;
  admin_reply: string;
  replied_by: string | null;
  replied_at: string | null;
  created_at: string;
  updated_at: string;
  challenge?: { id: string; title: string } | null;
}

export interface AdminSupportMessageRow {
  id: string;
  user_id: string;
  username: string;
  email: string | null;
  challenge_id: string | null;
  challenge_title: string | null;
  subject: string;
  message: string;
  status: SupportStatus;
  admin_reply: string;
  replied_at: string | null;
  created_at: string;
}

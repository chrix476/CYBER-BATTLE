import { z } from 'zod';

export const profileSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2, 'Username must be at least 2 characters.')
    .max(40, 'Username must be at most 40 characters.')
    .regex(/^[a-zA-Z0-9_.-]+$/, 'Username may only contain letters, numbers, _, ., and -.'),
  full_name: z.string().trim().max(100, 'Full name must be at most 100 characters.'),
  avatar_url: z
    .string()
    .trim()
    .max(1000, 'Avatar URL is too long.')
    .refine(
      (val) => val === '' || val.startsWith('https://') || val.startsWith('http://'),
      'Avatar URL must start with https:// or http://.'
    ),
  biography: z.string().trim().max(1000, 'Biography must be at most 1000 characters.'),
});

export const flagSchema = z.object({
  flag: z
    .string()
    .trim()
    .min(1, 'Please enter a flag.')
    .max(256, 'Flag cannot exceed 256 characters.'),
});

export const challengeSchema = z.object({
  competition_id: z.string().uuid('Select a valid competition.'),
  category_id: z.string().uuid('Select a category.').or(z.literal('')).nullable(),
  author_id: z.string().uuid('Select an author.').or(z.literal('')).nullable(),
  title: z.string().trim().min(2, 'Title is required (min 2 chars).').max(140),
  slug: z
    .string()
    .trim()
    .min(2, 'Slug is required.')
    .max(120)
    .regex(/^[a-z0-9-]+$/, 'Slug must contain only lowercase letters, numbers, and hyphens.'),
  summary: z.string().trim().max(280),
  description_md: z.string(),
  difficulty: z.enum(['Easy', 'Medium', 'Hard', 'Insane']),
  points: z.coerce.number().int().min(1, 'Points must be positive.').max(10000),
  scoring_mode: z.enum(['fixed', 'dynamic']).default('fixed'),
  status: z.enum(['draft', 'published', 'archived']),
  is_featured: z.boolean().default(false),
  flag_format_override: z.string().trim().max(64).optional().nullable(),
  connection_info: z.string().trim().max(300).optional(),
});

export const categorySchema = z.object({
  name: z.string().trim().min(2, 'Category name required.').max(60),
  slug: z.string().trim().min(2).max(60).regex(/^[a-z0-9-]+$/, 'Use lowercase, numbers, hyphens.'),
  description: z.string().trim().max(240),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Use a valid hex color like #3de5cf.'),
  sort_order: z.coerce.number().int().min(0).max(999).default(0),
});

export const competitionSchema = z.object({
  name: z.string().trim().min(2, 'Competition name required.').max(120),
  slug: z.string().trim().min(2).max(100).regex(/^[a-z0-9-]+$/, 'Use lowercase, numbers, hyphens.'),
  description: z.string().trim().max(1500),
  flag_format: z.string().trim().min(3).max(64),
  target_challenges: z.coerce.number().int().min(0).max(500),
  target_categories: z.coerce.number().int().min(0).max(50),
  is_active: z.boolean().default(false),
  is_visible: z.boolean().default(true),
});

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

export function validateChallengeFile(file: File): string | null {
  if (!file.name || file.name.trim().length === 0) return 'Invalid file name.';
  if (file.name.length > 255) return `${file.name}: file name exceeds 255 characters.`;
  if (file.name.includes('\0') || file.name.includes('/') || file.name.includes('\\')) {
    return `${file.name}: file name contains invalid path characters.`;
  }
  if (file.size === 0) return `${file.name}: file is empty.`;
  if (file.size > MAX_UPLOAD_BYTES) return `${file.name}: exceeds the 50 MB upload limit.`;
  return null;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function difficultyBadgeClass(difficulty: string): string {
  switch (difficulty) {
    case 'Easy':
      return 'badge badge-easy';
    case 'Medium':
      return 'badge badge-medium';
    case 'Hard':
      return 'badge badge-hard';
    case 'Insane':
      return 'badge badge-insane';
    default:
      return 'badge';
  }
}

export function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
}

const NOTION_HOST_RE = /(^|\.)notion\.(so|site|com|app|new|page|io|me|dev|org|net)$/i;

export function normalizeNotionUrl(url: string): string {
  const clean = url.trim();
  if (!clean) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(clean)) return clean;
  return `https://${clean}`;
}

export function validateNotionUrl(url: string): string | null {
  const clean = normalizeNotionUrl(url);
  if (!clean) return 'Please paste your Notion write-up link.';
  if (clean.length > 1000) return 'Notion URL is too long (max 1000 characters).';
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    return 'Please enter a valid Notion URL.';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return 'Please enter a valid http(s) Notion link.';
  }
  if (!NOTION_HOST_RE.test(parsed.hostname)) {
    return 'Please enter a valid Notion link (notion.so, *.notion.site, notion.com, etc.).';
  }
  return null;
}

export function splitChallengePoints(totalPoints: number): {
  flagPoints: number;
  writeupPoints: number;
} {
  const flagPoints = Math.ceil(totalPoints / 2);
  return {
    flagPoints,
    writeupPoints: Math.max(0, totalPoints - flagPoints),
  };
}

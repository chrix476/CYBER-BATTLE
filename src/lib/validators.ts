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

export const ALLOWED_FILE_EXTENSIONS = new Set([
  'zip', 'tar', 'gz', '7z', 'rar',
  'pdf', 'txt', 'md', 'csv', 'json', 'xml', 'log', 'yaml', 'yml',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg',
  'pcap', 'pcapng', 'cap',
  'c', 'cpp', 'h', 'py', 'js', 'ts', 'go', 'rs', 'java', 'php', 'rb', 'sh', 'sql', 'html', 'css', 'asm',
  'bin', 'elf', 'exe', 'apk', 'so', 'o', 'out', 'img', 'iso', 'raw', 'mem', 'db', 'sqlite',
]);

export function validateChallengeFile(file: File): string | null {
  if (file.size === 0) return `${file.name}: file is empty.`;
  if (file.size > MAX_UPLOAD_BYTES) return `${file.name}: exceeds the 50 MB upload limit.`;
  const parts = file.name.toLowerCase().split('.');
  const ext = parts.length > 1 ? parts[parts.length - 1] : '';
  if (ext && !ALLOWED_FILE_EXTENSIONS.has(ext)) {
    return `${file.name}: extension .${ext} is not in the allowed CTF resource list.`;
  }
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

export const MAX_WRITEUP_BYTES = 20 * 1024 * 1024; // 20 MB

export const ALLOWED_WRITEUP_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'odt', 'rtf', 'txt', 'md', 'zip', 'png', 'jpg', 'jpeg', 'webp',
]);

export function validateWriteupFile(file: File): string | null {
  if (file.size === 0) return `${file.name}: file is empty.`;
  if (file.size > MAX_WRITEUP_BYTES) return `${file.name}: exceeds the 20 MB write-up limit.`;
  const parts = file.name.toLowerCase().split('.');
  const ext = parts.length > 1 ? parts[parts.length - 1] : '';
  if (!ext || !ALLOWED_WRITEUP_EXTENSIONS.has(ext)) {
    return `Unsupported file type (.${ext || 'unknown'}). Allowed: PDF, DOCX, DOC, ODT, MD, TXT, ZIP, PNG, JPG.`;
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

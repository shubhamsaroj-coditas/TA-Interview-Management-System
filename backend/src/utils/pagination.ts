import { z } from 'zod';

/** Query parameters shared by every list endpoint. `page` is 1-based; `sort` is "field,asc|desc". */
export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  size: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.string().max(60).optional(),
});

export interface Page<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export function buildPage<T>(content: T[], total: number, page: number, size: number): Page<T> {
  return { content, page, size, totalElements: total, totalPages: Math.max(1, Math.ceil(total / size)) };
}

/**
 * Turns "?sort=name,desc" into a safe ORDER BY fragment. Only whitelisted API field names are accepted,
 * mapped to real column names, so user input never reaches the SQL text.
 */
export function orderBy(
  sort: string | undefined,
  allowed: Record<string, string>,
  fallback: { field: string; dir: 'ASC' | 'DESC' },
): string {
  const [rawField, rawDir] = (sort ?? '').split(',');
  const field = rawField && Object.hasOwn(allowed, rawField) ? rawField : fallback.field;
  const dir = rawField && Object.hasOwn(allowed, rawField) ? (rawDir?.toLowerCase() === 'desc' ? 'DESC' : 'ASC') : fallback.dir;
  return `${allowed[field]} ${dir}, ${allowed[Object.keys(allowed)[0]]} ASC`;
}

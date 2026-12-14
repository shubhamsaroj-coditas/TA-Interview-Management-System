/** Base path of the REST API. In development, proxy.conf.json forwards it to the Node.js backend. */
export const API_BASE = '/api';

/** Paged list response used by every list endpoint (page is 1-based). */
export interface Page<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

/** Error body returned by the backend. */
export interface ApiError {
  timestamp: string;
  status: number;
  code: string;
  message: string;
  details?: Array<{ field: string; message: string }>;
  path: string;
}

/** Query parameters shared by list endpoints. */
export interface PageQuery {
  page?: number;
  size?: number;
  sort?: string;
}

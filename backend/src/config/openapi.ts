import { moduleOpenApiPaths } from './openapiModules.js';

/** OpenAPI document served at /api/docs. Each module adds its paths here as it is built. */
export const openApiDocument = {
  openapi: '3.0.3',
  info: {
    title: 'TA Interview Management System API',
    version: '1.0.0',
    description:
      'REST API. Timestamps are ISO-8601 UTC. Lists are paginated with ?page=1&size=20&sort=field,asc. Errors use a common JSON shape.',
  },
  servers: [{ url: '/api' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          timestamp: { type: 'string', format: 'date-time' },
          status: { type: 'integer' },
          code: { type: 'string', example: 'VALIDATION_ERROR' },
          message: { type: 'string' },
          details: {
            type: 'array',
            items: { type: 'object', properties: { field: { type: 'string' }, message: { type: 'string' } } },
          },
          path: { type: 'string' },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: { tags: ['System'], summary: 'Service and database health', responses: { '200': { description: 'OK' } } },
    },
    '/auth/login': {
      post: {
        tags: ['Authentication'],
        summary: 'Sign in with email and password',
        description: 'Returns an access token (short-lived) and a refresh token. Repeated failures lock the account/IP pair (429).',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string' }, password: { type: 'string' } } } } } },
        responses: { '200': { description: 'Tokens and user' }, '401': { description: 'Invalid email or password' }, '403': { description: 'Account deactivated' }, '429': { description: 'Too many attempts' } },
      },
    },
    '/auth/refresh': {
      post: { tags: ['Authentication'], summary: 'Exchange a refresh token for new tokens (rotation)', responses: { '200': { description: 'New tokens' }, '401': { description: 'Invalid or used refresh token' } } },
    },
    '/auth/logout': {
      post: { tags: ['Authentication'], summary: 'End the current session', security: [{ bearerAuth: [] }], responses: { '204': { description: 'Signed out' } } },
    },
    '/auth/me': {
      get: { tags: ['Authentication'], summary: 'Current user', security: [{ bearerAuth: [] }], responses: { '200': { description: 'User with roles' } } },
    },
    '/auth/change-password': {
      post: { tags: ['Authentication'], summary: 'Change own password (ends all sessions)', security: [{ bearerAuth: [] }], responses: { '204': { description: 'Changed' }, '400': { description: 'Wrong current password or weak new password' } } },
    },
    '/users': {
      get: { tags: ['Users (Admin)'], summary: 'List users (page, size, sort, q, role, active)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'A page of users' }, '403': { description: 'Admin only' } } },
      post: { tags: ['Users (Admin)'], summary: 'Create a user with one or more roles', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' }, '409': { description: 'Email already used' } } },
    },
    '/users/{id}': {
      get: { tags: ['Users (Admin)'], summary: 'Get a user', security: [{ bearerAuth: [] }], responses: { '200': { description: 'User' }, '404': { description: 'Not found' } } },
      put: { tags: ['Users (Admin)'], summary: 'Edit name, email and roles', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Updated' }, '409': { description: 'Email used, or last administrator' } } },
    },
    '/users/{id}/status': {
      patch: { tags: ['Users (Admin)'], summary: 'Activate or deactivate (deactivation ends all sessions)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Updated' }, '409': { description: 'Self or last administrator' } } },
    },
    '/users/{id}/reset-password': {
      post: { tags: ['Users (Admin)'], summary: 'Set a new password for a user (ends their sessions)', security: [{ bearerAuth: [] }], responses: { '204': { description: 'Reset' } } },
    },
    '/roles': {
      get: { tags: ['Users (Admin)'], summary: 'List roles', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Roles' } } },
    },
    '/dashboard/summary': {
      get: { tags: ['Dashboard'], summary: 'The eight summary cards for today (role-scoped)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Counts for today in the configured timezone' } } },
    },
    '/dashboard/interviews': {
      get: {
        tags: ['Dashboard'],
        summary: "Today's schedule or upcoming interviews (scope=today|upcoming)",
        description: 'Filters: q, status, departmentId, interviewerId, mode. Interviewers only receive their own interviews and no contact numbers.',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'A page of schedule rows' } },
      },
    },
    '/dashboard/interviews/{id}': {
      get: { tags: ['Dashboard'], summary: 'Interview and candidate details (fields limited by role)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Detail' }, '404': { description: 'Not found or not visible to this user' } } },
    },
    '/interviews/{id}/cancel': {
      post: { tags: ['Interviews'], summary: 'Cancel a scheduled interview with a reason (Admin, TA)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Cancelled' }, '400': { description: 'Reason missing' }, '409': { description: 'Not in Scheduled status' } } },
    },
    '/lookups/interviewers': {
      get: { tags: ['Reference data'], summary: 'Active interviewers for filter dropdowns (Admin, TA, Reception)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'id and name' } } },
    },
    '/departments': {
      get: {
        tags: ['Reference data'],
        summary: 'List departments (paginated)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'size', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          { name: 'sort', in: 'query', schema: { type: 'string', example: 'name,asc' } },
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'active', in: 'query', schema: { type: 'boolean' } },
        ],
        responses: {
          '200': { description: 'A page of departments' },
          '401': { description: 'Not authenticated', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },
  },
};

Object.assign(openApiDocument.paths, moduleOpenApiPaths);

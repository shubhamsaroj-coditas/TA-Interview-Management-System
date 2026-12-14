/**
 * OpenAPI paths for the modules built after authentication, users and the dashboard.
 * Kept data-driven so each endpoint is one line. tests/openapi.test.ts checks that every route in the code appears here.
 */
type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
type Q = [name: string, description: string];
interface Opts {
  /** Roles allowed. Everyone signed in when omitted. */
  roles?: string;
  description?: string;
  query?: Q[];
  body?: string;
  ok?: string;
  extra?: Record<string, string>;
  file?: boolean;
}

const PAGING: Q[] = [['page', '1-based page number'], ['size', 'Page size, 1 to 100'], ['sort', 'field,asc|desc (whitelisted fields)']];
const ERRORS = {
  '400': { description: 'Validation error (see details[].field)', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
  '401': { description: 'Not signed in' },
  '403': { description: 'Your role is not allowed' },
};

function op(tag: string, summary: string, o: Opts = {}) {
  const parameters = (o.query ?? []).map(([name, description]) => ({ name, in: 'query', description, schema: { type: 'string' } }));
  const description = [o.description, o.roles ? `Roles: ${o.roles}.` : 'Any signed-in user.'].filter(Boolean).join(' ');
  return {
    tags: [tag],
    summary,
    description,
    security: [{ bearerAuth: [] }],
    parameters,
    ...(o.body ? { requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', description: o.body } } } } } : {}),
    ...(o.file ? { requestBody: { required: true, content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } } } } : {}),
    responses: { [o.ok ?? '200']: { description: 'Success' }, ...(o.extra ? Object.fromEntries(Object.entries(o.extra).map(([k, v]) => [k, { description: v }])) : {}), ...ERRORS },
  };
}

const ADMIN_TA = 'Admin, TA';
const FRONT = 'Admin, TA, Reception';

const paths: Record<string, Partial<Record<Method, ReturnType<typeof op>>>> = {
  // ---- Interviews (scheduling)
  '/interviews': {
    get: op('Interviews', 'List interviews', { query: [...PAGING, ['q', 'Candidate name or ID'], ['status', 'SCHEDULED|IN_PROGRESS|COMPLETED|CANCELLED|NO_SHOW'], ['interviewerId', ''], ['departmentId', ''], ['from', 'yyyy-mm-dd'], ['to', 'yyyy-mm-dd']], description: 'Interviewers receive only interviews they lead or sit on.' }),
    post: op('Interviews', 'Schedule an interview', { roles: ADMIN_TA, ok: '201', body: 'candidateId, round, interviewerId, panelIds[], start (ISO UTC), durationMin, mode ONLINE|OFFLINE, meetingLink or room, notes', extra: { '409': 'Interviewer, panel member or candidate is busy, or inactive' }, description: 'Notifies TA, the interviewer and the panel.' }),
  },
  '/interviews/calendar': { get: op('Interviews', 'Interviews in a date range for the calendar views', { query: [['from', 'yyyy-mm-dd'], ['to', 'yyyy-mm-dd']] }) },
  '/interviews/availability': { get: op('Interviews', 'Free and busy slots of interviewers for a day', { roles: FRONT, query: [['date', 'yyyy-mm-dd'], ['interviewerId', '']] }) },
  '/interviews/{id}': { get: op('Interviews', 'One interview with its reschedule history', { extra: { '404': 'Not found' } }) },
  '/interviews/{id}/reschedule': { post: op('Interviews', 'Reschedule (same record, history kept)', { roles: ADMIN_TA, body: 'interviewerId, panelIds[], start, durationMin, mode, meetingLink or room, reason', extra: { '409': 'Conflict or not scheduled' }, description: 'Notifies everyone involved before and after.' }) },
  '/lookups/interviewers': { get: op('Reference data', 'Active interviewers for dropdowns', { roles: FRONT }) },
  '/lookups/candidates': { get: op('Reference data', 'Search candidates by name, ID, email or mobile', { roles: ADMIN_TA, query: [['q', 'Search text']] }) },

  // ---- Candidate entry and exit
  '/tracking': { get: op('Entry and exit', "Visits for a day with status, waiting time and today's interviews", { query: [...PAGING, ['date', 'yyyy-mm-dd, default today'], ['q', ''], ['position', ''], ['status', 'Visit status']], description: 'Interviewers see only their own candidates. Opening a day brings visit statuses up to date (waiting, automatic no-show).' }) },
  '/tracking/{id}/check-in': { post: op('Entry and exit', 'Record arrival (server clock)', { roles: FRONT, extra: { '409': 'Already checked in or not allowed in this status' }, description: 'Notifies TA.' }) },
  '/tracking/{id}/check-out': { post: op('Entry and exit', 'Record departure (server clock)', { roles: FRONT, extra: { '409': 'Not checked in, or an interview is in progress' } }) },
  '/tracking/{id}/no-show': { post: op('Entry and exit', 'Mark a candidate as No Show', { roles: FRONT }) },
  '/tracking/{id}/start': { post: op('Entry and exit', 'Start an interview of this visit', { roles: 'Admin, TA, Interviewer (own interviews)', body: 'interviewId' }) },
  '/tracking/{id}/end': { post: op('Entry and exit', 'End an interview of this visit', { roles: 'Admin, TA, Interviewer (own interviews)', body: 'interviewId' }) },
  '/tracking/{id}/times': { patch: op('Entry and exit', 'Correct a recorded time with a reason (audited)', { roles: 'Admin', body: 'field, value (ISO UTC), reason' }) },
  '/tracking/{id}/history': { get: op('Entry and exit', 'Audit history of a visit', { roles: ADMIN_TA }) },

  // ---- Candidates
  '/candidates': {
    get: op('Candidates', 'List candidates', { query: [...PAGING, ['q', 'Name, ID, email or mobile'], ['position', ''], ['departmentId', ''], ['minExperience', ''], ['maxExperience', '']], description: 'Interviewers see only candidates assigned to them and only name, position, experience and resume.' }),
    post: op('Candidates', 'Add a candidate', { roles: ADMIN_TA, ok: '201', body: 'fullName, email, mobile, position, departmentId, totalExperienceYears, source', extra: { '409': 'Email or mobile already exists' } }),
  },
  '/candidates/duplicates': { get: op('Candidates', 'Possible duplicate pairs (same name or similar mobile)', { roles: ADMIN_TA }) },
  '/candidates/duplicates/dismiss': { post: op('Candidates', 'Mark a pair as not duplicates', { roles: ADMIN_TA, body: 'candidateA, candidateB' }) },
  '/candidates/{id}': {
    get: op('Candidates', 'Candidate profile (fields limited by role)', { extra: { '404': 'Not found' } }),
    put: op('Candidates', 'Edit a candidate', { roles: ADMIN_TA, body: 'Same fields as add', extra: { '409': 'Email or mobile already exists' } }),
  },
  '/candidates/{id}/interviews': { get: op('Candidates', 'Interview history of a candidate') },
  '/candidates/{id}/merge': { post: op('Candidates', 'Merge a duplicate into this candidate (interviews and visits move)', { roles: 'Admin', body: 'duplicateId' }) },
  '/candidates/{id}/resume': {
    put: op('Candidates', 'Upload a resume (raw body: PDF, DOC or DOCX; content is checked, not just the extension)', { roles: ADMIN_TA, file: true, extra: { '413': 'File too large', '415': 'Type not allowed' } }),
    get: op('Candidates', 'Download the resume'),
  },

  // ---- Walk-ins
  '/walk-ins': {
    get: op('Walk-ins', 'List walk-in visits', { roles: FRONT, query: [...PAGING, ['from', 'yyyy-mm-dd'], ['to', 'yyyy-mm-dd'], ['q', '']] }),
    post: op('Walk-ins', 'Register a walk-in (arrival recorded now, optional interview)', { ok: '201', body: 'fullName, email, mobile, position, departmentId, interviewerId, panelIds[], round, notes', roles: 'Admin, TA; Reception only while the setting allows', extra: { '403': 'Not allowed to register walk-ins', '409': 'Already checked in today' } }),
  },
  '/walk-ins/permission': { get: op('Walk-ins', 'Whether the current user may register walk-ins') },
  '/walk-ins/match': { get: op('Walk-ins', 'Find an existing candidate by email or mobile', { query: [['email', ''], ['mobile', '']] }) },

  // ---- Interviewers
  '/interviewers': {
    get: op('Interviewers', 'List interviewers', { roles: ADMIN_TA, query: [...PAGING, ['q', ''], ['status', 'ACTIVE|INACTIVE'], ['departmentId', ''], ['skill', 'Whole skill name']] }),
    post: op('Interviewers', 'Add an interviewer', { roles: ADMIN_TA, ok: '201', body: 'employeeId, name, email, contact, departmentId, designation, skills[], userId (Admin only)', extra: { '409': 'Employee ID or email exists' } }),
  },
  '/interviewers/skills': { get: op('Interviewers', 'All skills in use', { roles: ADMIN_TA }) },
  '/interviewers/linkable-users': { get: op('Interviewers', 'Interviewer-role logins not yet linked to an interviewer', { roles: 'Admin' }) },
  '/interviewers/{id}': {
    get: op('Interviewers', 'One interviewer (an interviewer may read only their own)'),
    put: op('Interviewers', 'Edit an interviewer', { roles: ADMIN_TA, body: 'Same fields as add' }),
  },
  '/interviewers/{id}/status': { patch: op('Interviewers', 'Activate or deactivate', { roles: ADMIN_TA, body: 'active, acknowledge', extra: { '409': 'Has upcoming interviews: resend with acknowledge=true' } }) },
  '/interviewers/{id}/availability': { get: op('Interviewers', 'Busy and free time on a day', { query: [['date', 'yyyy-mm-dd']] }) },
  '/interviewers/{id}/interviews': { get: op('Interviewers', 'Upcoming or completed interviews of an interviewer', { query: [...PAGING.slice(0, 2), ['type', 'upcoming|completed']] }) },

  // ---- Feedback
  '/feedback': {
    get: op('Feedback', 'List feedback', { roles: 'Admin, TA (all); Interviewer (only their own, whatever the filters)', query: [...PAGING, ['q', ''], ['recommendation', 'SELECTED|REJECTED|ON_HOLD|NEXT_ROUND'], ['candidateId', ''], ['interviewId', ''], ['from', 'yyyy-mm-dd'], ['to', 'yyyy-mm-dd']] }),
    post: op('Feedback', 'Submit feedback for a completed interview, once per person', { roles: 'Interviewer who led or sat on it', ok: '201', body: 'interviewId, technicalRating, communicationRating, problemSolvingRating, overallRating (each 1-5), comments, recommendation. The time is set by the server.', extra: { '403': 'Not on this interview', '409': 'Not completed, or already submitted' } }),
  },
  '/feedback/pending': { get: op('Feedback', 'Completed interviews still waiting for my feedback', { roles: 'Interviewer' }) },
  '/feedback/interview/{id}': { get: op('Feedback', 'Feedback on one interview (interviewers see only their own entry)', { extra: { '403': 'Not part of this interview' } }) },
  '/feedback/candidate/{id}': { get: op('Feedback', 'Feedback for a candidate grouped by round, with the average overall rating') },
  '/feedback/{id}': { get: op('Feedback', 'One piece of feedback', { extra: { '404': 'Not found, or not yours' } }) },

  // ---- Reports
  '/reports': { get: op('Reports', 'The twelve report keys', { roles: ADMIN_TA }) },
  '/reports/{key}': { get: op('Reports', 'Run a report: summary, chart and a page of rows', { roles: ADMIN_TA, description: 'Keys: daily, weekly, monthly, attendance, no-show, walk-in, interviewer-wise, department-wise, round-wise, waiting-time, interview-duration, visit-duration. Daily/weekly/monthly take date; the others take from and to (max 366 days).', query: [['date', 'yyyy-mm-dd'], ['from', 'yyyy-mm-dd'], ['to', 'yyyy-mm-dd'], ['departmentId', ''], ['interviewerId', ''], ['status', 'Interview or visit status'], ['page', ''], ['size', '']] }) },
  '/reports/{key}/export': { get: op('Reports', 'Download the report as CSV or Excel (all rows, same filters)', { roles: ADMIN_TA, query: [['format', 'csv|xlsx'], ['date', ''], ['from', ''], ['to', ''], ['departmentId', ''], ['interviewerId', ''], ['status', '']] }) },

  // ---- Notifications
  '/notifications': { get: op('Notifications', "My notifications, newest first, with the unread count", { query: [['page', ''], ['size', 'Up to 50'], ['unread', 'true to list only unread']] }) },
  '/notifications/unread-count': { get: op('Notifications', 'Number of unread notifications') },
  '/notifications/read-all': { post: op('Notifications', 'Mark all of my notifications as read') },
  '/notifications/{id}/read': { post: op('Notifications', 'Mark one as read (someone else’s is 404)', { extra: { '404': 'Not found' } }) },

  // ---- Settings
  '/settings/public': { get: op('Settings', 'Timezone, waiting threshold and the Reception walk-in flag') },
  '/settings': {
    get: op('Settings', 'All settings with labels, limits and defaults', { roles: 'Admin' }),
    put: op('Settings', 'Change settings (all-or-nothing, audited, effective immediately)', { roles: 'Admin', body: 'Any of timezone, waitingThresholdMinutes (1-240), receptionCanAddWalkIns, noShowGraceMinutes (0-480)' }),
  },

  // ---- Users (added to the existing user paths)
  '/users/{id}/unlock': { post: op('Users (Admin)', 'Lift a sign-in lock after repeated failed attempts', { roles: 'Admin' }) },
};

/** Adds the {id} (or {key}) path parameter wherever the path has one. */
export const moduleOpenApiPaths = Object.fromEntries(
  Object.entries(paths).map(([path, methods]) => {
    const names = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
    const pathParams = names.map((name) => ({ name, in: 'path', required: true, schema: { type: name === 'key' ? 'string' : 'integer' } }));
    const withParams = Object.fromEntries(
      Object.entries(methods).map(([method, operation]) => [method, { ...operation!, parameters: [...pathParams, ...operation!.parameters] }]),
    );
    return [path, withParams];
  }),
);

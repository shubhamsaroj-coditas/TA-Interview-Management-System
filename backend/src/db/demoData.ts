import crypto from 'node:crypto';
import { DateTime } from 'luxon';
import type { Db } from './database.js';
import { hashPassword } from '../security/passwords.js';

export interface DemoResult {
  users: Array<{ email: string; role: string }>;
  generatedPassword?: string;
}

/**
 * Sample people and interviews so the screens can be tried before the scheduling and candidate modules exist.
 * Off by default: enabled only with SEED_DEMO_DATA=true. The database is in memory, so this never persists.
 * Times are relative to today in the display timezone, so the dashboard always has something to show.
 */
export function seedDemoData(db: Db, timezone: string, password?: string): DemoResult {
  const generatedPassword = password ? undefined : crypto.randomBytes(9).toString('base64url') + '1a';
  const hash = hashPassword(password ?? generatedPassword!);
  const today = DateTime.now().setZone(timezone).startOf('day');
  const at = (dayOffset: number, hhmm: string): string => {
    const [h, m] = hhmm.split(':').map(Number);
    return today.plus({ days: dayOffset }).set({ hour: h, minute: m }).toUTC().toISO()!;
  };
  const dept = (name: string) => (db.prepare('SELECT id FROM departments WHERE name = ?').get(name) as { id: number }).id;
  const roleId = (name: string) => (db.prepare('SELECT id FROM roles WHERE name = ?').get(name) as { id: number }).id;

  const users: DemoResult['users'] = [];
  const addUser = (name: string, email: string, role: string): number => {
    const id = Number(db.prepare('INSERT INTO users (full_name, email, password_hash) VALUES (?, ?, ?)').run(name, email, hash).lastInsertRowid);
    db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)').run(id, roleId(role));
    users.push({ email, role });
    return id;
  };

  db.transaction(() => {
    const taId = addUser('Neha Kapoor', 'ta@ta-ims.local', 'TA');
    addUser('Priya Sharma', 'reception@ta-ims.local', 'RECEPTION');
    const anitaUser = addUser('Anita Rao', 'interviewer@ta-ims.local', 'INTERVIEWER');

    const addInterviewer = (empId: string, name: string, department: string, designation: string, skills: string, userId?: number) =>
      Number(
        db
          .prepare('INSERT INTO interviewers (employee_id, user_id, name, email, contact, department_id, designation, skills) VALUES (?,?,?,?,?,?,?,?)')
          .run(empId, userId ?? null, name, `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`, '98200' + empId.slice(-5), dept(department), designation, skills)
          .lastInsertRowid,
      );
    const anita = addInterviewer('E10001', 'Anita Rao', 'Engineering', 'Engineering Manager', 'Java,System design', anitaUser);
    const vikram = addInterviewer('E10002', 'Vikram Singh', 'Engineering', 'Senior Engineer', 'Angular,Node.js');
    const meera = addInterviewer('E10003', 'Meera Nair', 'Human Resources', 'HR Business Partner', 'Behavioural,Culture fit');
    const sanjay = addInterviewer('E10004', 'Sanjay Kulkarni', 'Finance', 'Finance Controller', 'Accounting,Audit');

    const addCandidate = (n: number, name: string, position: string, department: string, exp: number, source: string) =>
      Number(
        db
          .prepare(
            `INSERT INTO candidates (candidate_code, full_name, email, mobile, mobile_normalized, position, department_id, total_experience_years, source, created_by)
             VALUES (?,?,?,?,?,?,?,?,?,?)`,
          )
          .run(`CAN-${today.year}-${String(n).padStart(5, '0')}`, name, `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`, `98765${String(10000 + n)}`, `98765${String(10000 + n)}`, position, dept(department), exp, source, taId)
          .lastInsertRowid,
      );
    const c = [
      addCandidate(1, 'Aarav Mehta', 'Senior Angular Developer', 'Engineering', 6, 'LinkedIn'),
      addCandidate(2, 'Diya Patel', 'Backend Engineer', 'Engineering', 4, 'Referral'),
      addCandidate(3, 'Kabir Joshi', 'QA Engineer', 'Engineering', 3, 'Job portal'),
      addCandidate(4, 'Isha Reddy', 'HR Executive', 'Human Resources', 2, 'Campus'),
      addCandidate(5, 'Rohan Gupta', 'Accounts Analyst', 'Finance', 5, 'Referral'),
      addCandidate(6, 'Saanvi Iyer', 'DevOps Engineer', 'Engineering', 7, 'LinkedIn'),
      addCandidate(7, 'Arjun Nambiar', 'Product Designer', 'Design', 4, 'Job portal'),
      addCandidate(8, 'Tara Bansal', 'Sales Manager', 'Sales', 9, 'Agency'),
      addCandidate(9, 'Dev Malhotra', 'Backend Engineer', 'Engineering', 2, 'Walk-in'),
    ];

    const addInterview = (cand: number, round: string, interviewer: number, start: string, mins: number, mode: string, status: string, panel: number[] = [], extra: Record<string, unknown> = {}) => {
      const end = DateTime.fromISO(start).plus({ minutes: mins }).toUTC().toISO()!;
      const id = Number(
        db
          .prepare(
            `INSERT INTO interviews (candidate_id, round_name, interviewer_id, scheduled_start, expected_duration_min, scheduled_end, mode, meeting_link, room, status, actual_start, actual_end, cancel_reason, created_by)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          )
          .run(cand, round, interviewer, start, mins, end, mode, mode === 'ONLINE' ? 'https://meet.example.com/demo' : null, mode === 'OFFLINE' ? 'Room 3B' : null, status, extra['actualStart'] ?? null, extra['actualEnd'] ?? null, extra['cancelReason'] ?? null, taId)
          .lastInsertRowid,
      );
      for (const p of panel) db.prepare('INSERT INTO interview_panel_members (interview_id, interviewer_id) VALUES (?, ?)').run(id, p);
    };
    const visit = (cand: number, entry: string | null, status: string, exit: string | null = null) =>
      db.prepare('INSERT INTO candidate_attendance (candidate_id, visit_date, entry_time, exit_time, visit_status, added_by) VALUES (?,?,?,?,?,?)')
        .run(cand, today.toFormat('yyyy-LL-dd'), entry, exit, status, taId);

    // Today
    addInterview(c[0], 'Technical Round 1', anita, at(0, '09:30'), 60, 'OFFLINE', 'COMPLETED', [vikram], { actualStart: at(0, '09:40'), actualEnd: at(0, '10:35') });
    visit(c[0], at(0, '09:20'), 'CHECKED_OUT', at(0, '10:45'));
    addInterview(c[1], 'Technical Round 1', vikram, at(0, '10:30'), 60, 'OFFLINE', 'IN_PROGRESS', [anita, sanjay], { actualStart: at(0, '10:50') });
    visit(c[1], at(0, '10:15'), 'IN_PROGRESS');
    addInterview(c[2], 'Technical Round 1', vikram, at(0, '11:30'), 45, 'ONLINE', 'SCHEDULED', [anita]);
    visit(c[2], at(0, '11:05'), 'WAITING');
    addInterview(c[3], 'HR Round', meera, at(0, '14:00'), 30, 'OFFLINE', 'SCHEDULED');
    visit(c[3], null, 'EXPECTED');
    addInterview(c[4], 'Managerial Round', sanjay, at(0, '15:00'), 45, 'ONLINE', 'CANCELLED', [], { cancelReason: 'Candidate withdrew application' });
    addInterview(c[5], 'Technical Round 2', anita, at(0, '16:00'), 60, 'OFFLINE', 'NO_SHOW', [vikram]);
    addInterview(c[6], 'Portfolio Review', meera, at(0, '17:00'), 45, 'ONLINE', 'SCHEDULED');
    visit(c[6], null, 'EXPECTED');
    // Walk-in: arrived, interview not yet scheduled
    visit(c[8], at(0, '12:10'), 'ARRIVED');
    // Upcoming
    addInterview(c[1], 'Technical Round 2', anita, at(1, '10:00'), 60, 'ONLINE', 'SCHEDULED', [vikram]);
    addInterview(c[7], 'Managerial Round', sanjay, at(2, '11:00'), 45, 'OFFLINE', 'SCHEDULED');
    addInterview(c[2], 'HR Round', meera, at(5, '15:30'), 30, 'ONLINE', 'SCHEDULED');
    // Yesterday (must not appear on the dashboard)
    addInterview(c[4], 'Screening', meera, at(-1, '10:00'), 30, 'ONLINE', 'COMPLETED', [], { actualStart: at(-1, '10:05'), actualEnd: at(-1, '10:35') });
  })();

  return { users, generatedPassword };
}

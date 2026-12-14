import bcrypt from 'bcryptjs';

const COST = process.env.NODE_ENV === 'test' ? 4 : 10;

export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, COST);
}

export function verifyPassword(plain: string, hash: string): boolean {
  return bcrypt.compareSync(plain, hash);
}

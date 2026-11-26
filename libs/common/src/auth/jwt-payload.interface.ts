import { UserRole } from '@prisma/client';

export interface JwtPayload {
  sub: string;
  role: UserRole;
  driverId?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface AuthenticatedUser {
  userId: string;
  role: UserRole;
  driverId?: string | null;
  email?: string | null;
  phone?: string | null;
}

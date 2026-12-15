export interface Invitation {
  id: string;
  label: string;
  created: number;
  expires: number;
  redeemed: number | null;
  revoked: number | null;
  registered: number | null;
  name: string | null;
}
export interface InvitationReport {
  closed: boolean;
  now: number;
  invitations: Invitation[];
  code?: string;
}
export interface Admission {
  allowed: boolean;
  closed: boolean;
  until: number;
  account: boolean;
  guest: boolean;
}

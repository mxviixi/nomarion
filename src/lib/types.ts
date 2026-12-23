import type { AppId } from "./apps";
export type Profile = { id: string; display_name: string | null };
export type Household = {
  id: string;
  name: string;
  created_by: string;
  created_at: string;
};
export type Membership = {
  household_id: string;
  user_id: string;
  is_admin: boolean;
  joined_at: string;
  profile?: Profile | null;
};
export type Role = {
  id: string;
  household_id: string;
  name: string;
  is_default: boolean;
  apps: AppId[];
};
export type Invite = {
  id: string;
  household_id: string;
  intended_email: string | null;
  expires_at: string;
  max_uses: number;
  use_count: number;
  revoked_at: string | null;
  created_at: string;
};

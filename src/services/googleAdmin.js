import { config } from '../config/app.js';

export const isDashboardRole = role => ['admin','super_admin','staff'].includes(role);
export const googleOnly = () => Boolean(config.supabase.url || config.adminGoogleEmail || config.additionalAdminEmails.length);

export function allowSession(user, claims) {
  if (!googleOnly() || !isDashboardRole(user.role)) return true;
  return Boolean(user.auth_user_id && claims.googleId === user.auth_user_id &&
    claims.token_version === user.token_version);
}

// getUser must authenticate the exact access token before its claims are read.
// Require a Google OAuth session, not an email/password session on a linked account.
export function verifiedGoogleEmail(identity, claims) {
  const email = identity?.email?.trim().toLowerCase();
  const identities = identity?.identities || [];
  const google = identities.find(i => i.provider === 'google')?.identity_data;
  if (!email || !identity.email_confirmed_at || identity.is_anonymous ||
      claims?.sub !== identity.id || claims?.iss !== config.supabase.url + '/auth/v1' ||
      !claims.amr?.some(entry => entry.method === 'oauth') ||
      identity.app_metadata?.provider !== 'google' || identities.length !== 1 ||
      google?.email_verified !== true || google.email?.toLowerCase() !== email) return null;
  return email;
}

export async function linkStoreAdmin(db, identity, email) {
  const owner = email && email === config.adminGoogleEmail;
  if (!owner && !config.additionalAdminEmails.includes(email)) return null;
  // Only bind an existing active profile. Never grant or change a role during sign-in.
  let query = db.from('profiles').update({
    auth_user_id:identity.id, email_verified:true, password_hash:null
  }).eq('role',owner ? 'super_admin' : 'admin').eq('is_active',true)
    .eq('email',email).is('auth_user_id',null);
  if (owner) query = query.eq('username','storeadmin');
  const {data,error} = await query.select().maybeSingle();
  if (error) throw error;
  return data;
}


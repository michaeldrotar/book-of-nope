// The site's owner has `admin` among the roles that Clerk keeps for their account and signs into their pass. Every Stay Put Games site shares those roles.
export const isSiteOwner = identity => Array.isArray(identity?.roles) && identity.roles.includes('admin');

// The Convex setting OWNER_ID holds the ID that Clerk gave the site's owner. Without it, nobody is the owner.
export const isSiteOwner = identity => !!process.env.OWNER_ID && identity?.subject === process.env.OWNER_ID;

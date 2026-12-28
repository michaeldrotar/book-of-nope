export const roles = { player: 'Player', editor: 'Editor', owner: 'Owner' };
export const canEdit = role => role === 'owner' || role === 'editor';
export const canShare = role => role === 'owner';

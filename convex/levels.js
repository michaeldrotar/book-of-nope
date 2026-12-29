// Finds the maps of the main game. They are ordinary published maps of the site's owner that also have a `level` and a `place`.
export const findLevel = (ctx, level) => ctx.db.query('maps').withIndex('by_level', q => q.eq('level', level)).unique();
export const allLevels = ctx => ctx.db.query('maps').withIndex('by_place', q => q.gte('place', 0));
export const isSetUp = async ctx => !!await allLevels(ctx).first();

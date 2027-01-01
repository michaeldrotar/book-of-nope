/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as addresses from "../addresses.js";
import type * as admin from "../admin.js";
import type * as game from "../game.js";
import type * as http from "../http.js";
import type * as levels from "../levels.js";
import type * as lists from "../lists.js";
import type * as maps from "../maps.js";
import type * as progress from "../progress.js";
import type * as replayShares from "../replayShares.js";
import type * as replayUploads from "../replayUploads.js";
import type * as replays from "../replays.js";
import type * as reports from "../reports.js";
import type * as siteOwner from "../siteOwner.js";
import type * as tallies from "../tallies.js";
import type * as usage from "../usage.js";
import type * as versions from "../versions.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  addresses: typeof addresses;
  admin: typeof admin;
  game: typeof game;
  http: typeof http;
  levels: typeof levels;
  lists: typeof lists;
  maps: typeof maps;
  progress: typeof progress;
  replayShares: typeof replayShares;
  replayUploads: typeof replayUploads;
  replays: typeof replays;
  reports: typeof reports;
  siteOwner: typeof siteOwner;
  tallies: typeof tallies;
  usage: typeof usage;
  versions: typeof versions;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};

import * as meta from "@/lib/meta/client";
import { zernioRequest } from "@/lib/zernio/client";
import type { InstagramContext } from "./context";

type Comment = {
  id: string;
  message: string;
  createdTime: string;
  from?: { id: string; username?: string };
  replies?: Comment[];
};

export async function getRecentMediaComments({
  context,
  mediaId,
  sinceMs,
  max = 800,
}: {
  context: InstagramContext;
  mediaId: string;
  sinceMs: number;
  max?: number;
}): Promise<meta.InstagramComment[]> {
  if (context.provider === "META")
    return meta.getRecentMediaComments(
      context.accessToken,
      mediaId,
      sinceMs,
      max
    );
  const results: meta.InstagramComment[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const query = new URLSearchParams({
      accountId: context.accountId,
      limit: "100",
      ...(cursor ? { cursor } : {}),
    });
    const page = await zernioRequest<{
      comments: Comment[];
      pagination?: { hasMore: boolean; cursor?: string };
    }>({
      apiKey: context.apiKey,
      path: `/inbox/comments/${encodeURIComponent(mediaId)}?${query}`,
    });
    results.push(
      ...page.comments.map((c) => ({
        id: c.id,
        text: c.message,
        timestamp: c.createdTime,
        from: c.from,
        replies: { data: c.replies?.map((r) => ({ id: r.id, from: r.from })) },
      }))
    );
    cursor = page.pagination?.hasMore ? page.pagination.cursor : undefined;
    if (!cursor || seen.has(cursor)) break;
    seen.add(cursor);
  } while (results.length < max);
  return results
    .filter((c) => !c.timestamp || Date.parse(c.timestamp) >= sinceMs)
    .slice(0, max);
}

type ZernioPost = {
  id: string;
  message: string;
  createdTime: string;
  picture?: string;
  permalink?: string;
  mediaType: string;
  likeCount?: number;
  commentCount?: number;
};

function toInstagramMedia(p: ZernioPost): meta.InstagramMedia {
  return {
    id: p.id,
    caption: p.message,
    timestamp: p.createdTime,
    thumbnail_url: p.picture,
    permalink: p.permalink,
    media_type:
      p.mediaType === "video"
        ? "VIDEO"
        : p.mediaType === "carousel"
          ? "CAROUSEL_ALBUM"
          : "IMAGE",
    media_product_type:
      p.permalink &&
      /^https:\/\/(?:www\.)?instagram\.com\/reel\//.test(p.permalink)
        ? "REELS"
        : undefined,
    like_count: p.likeCount,
    comments_count: p.commentCount,
  };
}

export async function getUserMedia({
  context,
  limit = 25,
}: {
  context: InstagramContext;
  limit?: number;
}): Promise<meta.InstagramMedia[]> {
  if (context.provider === "META")
    return meta.getUserMedia(context.accessToken, limit);
  const result = await zernioRequest<{ posts: ZernioPost[] }>({
    apiKey: context.apiKey,
    path: `/accounts/${encodeURIComponent(context.accountId)}/posts`,
  });
  return result.posts.slice(0, limit).map(toInstagramMedia);
}

export async function getAllUserMedia({
  context,
  max = 500,
}: {
  context: InstagramContext;
  max?: number;
}) {
  if (context.provider === "META")
    return meta.getAllUserMedia(context.accessToken, max);
  // Zernio returns the newest 25 posts by default; page with its cursor (100 max per page).
  const posts: ZernioPost[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const query = new URLSearchParams({
      limit: "100",
      ...(cursor ? { cursor } : {}),
    });
    const page = await zernioRequest<{
      posts: ZernioPost[];
      pagination?: {
        hasMore?: boolean;
        nextCursor?: string | null;
        cursor?: string | null;
      };
    }>({
      apiKey: context.apiKey,
      path: `/accounts/${encodeURIComponent(context.accountId)}/posts?${query}`,
    });
    posts.push(...page.posts);
    cursor = page.pagination?.hasMore
      ? (page.pagination.nextCursor ?? page.pagination.cursor ?? undefined)
      : undefined;
    if (!cursor || seen.has(cursor)) break;
    seen.add(cursor);
  } while (posts.length < max);
  return posts.slice(0, max).map(toInstagramMedia);
}

export async function getUserInfo({
  context,
}: {
  context: InstagramContext;
}): Promise<meta.InstagramUser> {
  if (context.provider === "META") return meta.getUserInfo(context.accessToken);
  const result = await zernioRequest<{
    accounts: {
      _id: string;
      platformUserId: string;
      username: string;
      displayName?: string;
      profilePicture?: string;
      followersCount?: number | null;
    }[];
  }>({ apiKey: context.apiKey, path: "/accounts?platform=instagram" });
  const account = result.accounts.find((a) => a._id === context.accountId);
  if (!account)
    throw new Error("Connected Instagram account is unavailable in Zernio");
  return {
    id: account.platformUserId,
    user_id: account.platformUserId,
    username: account.username,
    name: account.displayName,
    profile_picture_url: account.profilePicture,
    ...(typeof account.followersCount === "number"
      ? { followers_count: account.followersCount }
      : {}),
  };
}

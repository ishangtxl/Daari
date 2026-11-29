import { accountRoute } from "@/lib/server/account";
import { catalogVersion } from "@/lib/server/match";
import { postings } from "@/lib/server/postings";

/**
 * A short value that changes whenever the jobs on offer do, so saved matches know to refresh: when an
 * employer posts, changes or closes a job, or the job catalog is refreshed.
 */
export const GET = accountRoute("postings-version", null, () => ({ version: `${postings().version()}|${catalogVersion()}` }), 120);

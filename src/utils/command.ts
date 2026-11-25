import { pg } from "../config/postgres.js";

/* ------------------------------------------------------------------
   ownership
------------------------------------------------------------------ */

export async function parentOwnsChild(
  parent_id: number,
  child_id: number
): Promise<boolean> {

  const result = await pg.query(
    `
      SELECT 1
      FROM children
      WHERE id = $1
        AND user_id = $2
      LIMIT 1
    `,
    [
      child_id,
      parent_id
    ]
  );

  return (result.rowCount ?? 0) > 0;
}

export async function listChildren(parent_id: number) {

  const result = await pg.query(
    `
      SELECT
        id,
        child_username,
        avatar,
        device_id,
        phone_model,
        android_version,
        last_seen,
        is_online,
        created_at
      FROM children
      WHERE user_id = $1
      ORDER BY created_at
    `,
    [
      parent_id
    ]
  );

  return result.rows;
}

export async function getFirebaseToken(
  child_id: number
): Promise<string | null> {

  const result = await pg.query(
    `
      SELECT firebase_token
      FROM children
      WHERE id = $1
    `,
    [
      child_id
    ]
  );

  return result.rows[0]?.firebase_token ?? null;
}

/* ------------------------------------------------------------------
   validation
------------------------------------------------------------------ */

export const APP_MODES = ["allow", "block", "restricted"];
export const PHONE_MODES = ["unlocked", "locked", "restricted"];

// quota jsonb : les 7 jours ISO, valeurs 0..1440
export function isValidQuota(q: any): boolean {

  if (q === null || q === undefined) {
    return true;
  }
  if (typeof q !== "object" || Array.isArray(q)) {
    return false;
  }
  if (Object.keys(q).length !== 7) {
    return false;
  }

  for (let d = 1; d <= 7; d++) {
    const v = q[String(d)];
    if (typeof v !== "number" || v < 0 || v > 1440) {
      return false;
    }
  }

  return true;
}

// windows : [{ d:[1..7], s:0..1440, e:0..1440 }]
export function isValidWindows(w: any): boolean {

  if (w === null || w === undefined) {
    return true;
  }
  if (!Array.isArray(w)) {
    return false;
  }

  return w.every((x: any) =>
    Array.isArray(x?.d) &&
    x.d.length > 0 &&
    x.d.every((n: any) => Number.isInteger(n) && n >= 1 && n <= 7) &&
    Number.isInteger(x?.s) &&
    Number.isInteger(x?.e) &&
    x.s >= 0 &&
    x.e <= 1440 &&
    x.s < x.e
  );
}

/* ------------------------------------------------------------------
   commands (writes)
------------------------------------------------------------------ */

export async function setPhoneLock(data: {
  child_id: number;
  mode: string;
  quota_time?: any;
  windows?: any;
}) {

  const result = await pg.query(
    `
      INSERT INTO phone_lock_policy
      (
        child_id,
        mode,
        quota_time,
        windows,
        updated_at
      )
      VALUES
      (
        $1,
        $2,
        $3,
        $4,
        NOW()
      )
      ON CONFLICT (child_id) DO UPDATE
      SET
        mode       = EXCLUDED.mode,
        quota_time = EXCLUDED.quota_time,
        windows    = EXCLUDED.windows,
        updated_at = NOW()
      RETURNING *
    `,
    [
      data.child_id,
      data.mode,
      data.quota_time ?? null,
      data.windows ?? null
    ]
  );

  return result.rows[0];
}

export async function setAppPolicy(data: {
  child_id: number;
  app_id: number;
  mode: string;
  quota_minutes?: any;
  windows?: any;
}) {

  const result = await pg.query(
    `
      INSERT INTO kid_apps_policy
      (
        child_id,
        app_id,
        mode,
        quota_minutes,
        windows
      )
      VALUES
      (
        $1,
        $2,
        $3,
        $4,
        $5
      )
      ON CONFLICT (child_id, app_id) DO UPDATE
      SET
        mode          = EXCLUDED.mode,
        quota_minutes = EXCLUDED.quota_minutes,
        windows       = EXCLUDED.windows
      RETURNING *
    `,
    [
      data.child_id,
      data.app_id,
      data.mode,
      data.quota_minutes ?? null,
      data.windows ?? null
    ]
  );

  return result.rows[0];
}

// une seule requête atomique : pas besoin de transaction explicite
export async function setAppPoliciesBulk(data: {
  child_id: number;
  policies: Array<{
    app_id: number;
    mode: string;
    quota_minutes?: any;
    windows?: any;
  }>;
}) {

  const result = await pg.query(
    `
      INSERT INTO kid_apps_policy
      (
        child_id,
        app_id,
        mode,
        quota_minutes,
        windows
      )
      SELECT
        $1,
        (e->>'app_id')::bigint,
        e->>'mode',
        NULLIF(e->'quota_minutes', 'null'::jsonb),
        NULLIF(e->'windows', 'null'::jsonb)
      FROM jsonb_array_elements($2::jsonb) AS e
      ON CONFLICT (child_id, app_id) DO UPDATE
      SET
        mode          = EXCLUDED.mode,
        quota_minutes = EXCLUDED.quota_minutes,
        windows       = EXCLUDED.windows
      RETURNING app_id
    `,
    [
      data.child_id,
      JSON.stringify(data.policies)
    ]
  );

  return result.rowCount ?? 0;
}

export async function deleteAppPolicy(data: {
  child_id: number;
  app_id: number;
}) {

  const result = await pg.query(
    `
      DELETE FROM kid_apps_policy
      WHERE child_id = $1
        AND app_id = $2
    `,
    [
      data.child_id,
      data.app_id
    ]
  );

  return (result.rowCount ?? 0) > 0;
}

export async function setBlockedCategories(data: {
  child_id: number;
  categorys: number[];
}) {

  const result = await pg.query(
    `
      INSERT INTO block_category_sites
      (
        child_id,
        categorys
      )
      VALUES
      (
        $1,
        $2
      )
      ON CONFLICT (child_id) DO UPDATE
      SET categorys = EXCLUDED.categorys
      RETURNING *
    `,
    [
      data.child_id,
      data.categorys
    ]
  );

  return result.rows[0];
}

/* ------------------------------------------------------------------
   data (reads)
------------------------------------------------------------------ */

export async function getKidApps(child_id: number) {

  const result = await pg.query(
    `
      SELECT
        list_apps,
        synced_at
      FROM kid_apps
      WHERE child_id = $1
    `,
    [
      child_id
    ]
  );

  return result.rows[0] ?? { list_apps: [], synced_at: null };
}

export async function getKidPolicies(child_id: number) {

  const result = await pg.query(
    `
      SELECT
        p.app_id,
        p.mode,
        p.quota_minutes,
        p.windows,
        a.app_name,
        a.package_name,
        a.url_image
      FROM kid_apps_policy p
      JOIN list_application a
        ON a.id = p.app_id
      WHERE p.child_id = $1
      ORDER BY a.app_name
    `,
    [
      child_id
    ]
  );

  return result.rows;
}

export async function getPhoneLock(child_id: number) {

  const result = await pg.query(
    `
      SELECT
        mode,
        quota_time,
        windows,
        updated_at
      FROM phone_lock_policy
      WHERE child_id = $1
    `,
    [
      child_id
    ]
  );

  return result.rows[0] ?? {
    mode: "unlocked",
    quota_time: null,
    windows: null,
    updated_at: null
  };
}

export async function getBlockedCategories(child_id: number) {

  const result = await pg.query(
    `
      SELECT
        c.categorys,
        COALESCE(
          ARRAY_AGG(t.site_type) FILTER (WHERE t.id IS NOT NULL),
          '{}'
        ) AS labels
      FROM block_category_sites c
      LEFT JOIN type_sites t
        ON t.id = ANY(c.categorys)
      WHERE c.child_id = $1
      GROUP BY c.categorys
    `,
    [
      child_id
    ]
  );

  return result.rows[0] ?? { categorys: [], labels: [] };
}

// liste blanche — ne JAMAIS interpoler un nom de table venant du client
const HISTORY_TABLES: Record<string, string> = {
  location: "kid_location_history",
  web: "kid_web_history",
  tiktok: "kid_tiktok_history",
  instagram: "kid_instagram_history",
  youtube: "kid_youtube_history"
};

export const HISTORY_KINDS = Object.keys(HISTORY_TABLES);

export async function getHistory(data: {
  child_id: number;
  kind: string;
  from: string;
  to: string;
}) {

  const table = HISTORY_TABLES[data.kind];

  if (!table) {
    throw new Error("unknown history kind");
  }

  const result = await pg.query(
    `
      SELECT
        day,
        data,
        updated_at
      FROM ${table}
      WHERE child_id = $1
        AND day BETWEEN $2 AND $3
      ORDER BY day DESC
    `,
    [
      data.child_id,
      data.from,
      data.to
    ]
  );

  return result.rows;
}


export const PLATFORMS = ["youtube", "instagram", "tiktok", "web"];
export const TARGET_TYPES = ["video", "channel", "domain"];

export function normalizeTarget(
  platform: string,
  target_type: string,
  raw: string
): string | null {

  const v = String(raw ?? "").trim();
  if (!v) return null;

  if (target_type === "domain") {
    const d = v
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0]
      .split(":")[0];
    return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) ? d : null;
  }

  if (target_type === "channel") {
    // @handle, /@handle, url complète -> handle en minuscules sans @
    const m = v.match(/(?:^|\/)@?([A-Za-z0-9._-]{2,50})\/?$/);
    return m ? m[1].toLowerCase() : null;
  }

  // video
  if (platform === "youtube") {
    const m = v.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([A-Za-z0-9_-]{11})/)
           ?? v.match(/^([A-Za-z0-9_-]{11})$/);
    return m ? m[1] : null;
  }

  if (platform === "tiktok") {
    const m = v.match(/video\/(\d{6,25})/) ?? v.match(/^(\d{6,25})$/);
    return m ? m[1] : null;
  }

  if (platform === "instagram") {
    const m = v.match(/(?:\/p\/|\/reel\/)([A-Za-z0-9_-]{5,20})/)
           ?? v.match(/^([A-Za-z0-9_-]{5,20})$/);
    return m ? m[1] : null;
  }

  return null;
}



export async function addBlockedContent(data: {
  child_id: number;
  platform: string;
  target_type: string;
  target_value: string;
  label?: string;
}) {

  const result = await pg.query(
    `
      INSERT INTO blocked_content
      (
        child_id,
        platform,
        target_type,
        target_value,
        label
      )
      VALUES
      (
        $1,
        $2,
        $3,
        $4,
        $5
      )
      ON CONFLICT (child_id, platform, target_type, target_value)
      DO UPDATE SET label = EXCLUDED.label
      RETURNING *
    `,
    [
      data.child_id,
      data.platform,
      data.target_type,
      data.target_value,
      data.label ?? null
    ]
  );

  return result.rows[0];
}

export async function addBlockedContentBulk(data: {
  child_id: number;
  items: Array<{
    platform: string;
    target_type: string;
    target_value: string;
    label?: string;
  }>;
}) {

  const result = await pg.query(
    `
      INSERT INTO blocked_content
      (
        child_id,
        platform,
        target_type,
        target_value,
        label
      )
      SELECT
        $1,
        e->>'platform',
        e->>'target_type',
        e->>'target_value',
        e->>'label'
      FROM jsonb_array_elements($2::jsonb) AS e
      ON CONFLICT (child_id, platform, target_type, target_value)
      DO UPDATE SET label = EXCLUDED.label
      RETURNING id
    `,
    [
      data.child_id,
      JSON.stringify(data.items)
    ]
  );

  return result.rowCount ?? 0;
}

export async function removeBlockedContent(data: {
  child_id: number;
  id: number;
}) {

  const result = await pg.query(
    `
      DELETE FROM blocked_content
      WHERE id = $1
        AND child_id = $2
    `,
    [
      data.id,
      data.child_id
    ]
  );

  return (result.rowCount ?? 0) > 0;
}

export async function getBlockedContent(data: {
  child_id: number;
  platform?: string;
}) {

  const result = await pg.query(
    `
      SELECT
        id,
        platform,
        target_type,
        target_value,
        label,
        created_at
      FROM blocked_content
      WHERE child_id = $1
        AND ($2::text IS NULL OR platform = $2)
      ORDER BY platform, target_type, created_at DESC
    `,
    [
      data.child_id,
      data.platform ?? null
    ]
  );

  return result.rows;
}

 
export async function getUsageByApp(data: {
  child_id: number;
  from: string;
  to: string;
}) {
 
  const result = await pg.query(
    `
      SELECT
        e->>'app_name'      AS app_name,
        e->>'package_name'  AS package_name,
        (e->>'app_id')::bigint AS app_id,
        SUM((e->>'time_usage')::int) AS seconds,
        COUNT(*) AS sessions
      FROM kid_app_usage_history h,
           LATERAL jsonb_array_elements(h.data) AS e
      WHERE h.child_id = $1
        AND h.day BETWEEN $2 AND $3
      GROUP BY 1, 2, 3
      ORDER BY seconds DESC
    `,
    [
      data.child_id,
      data.from,
      data.to
    ]
  );
 
  return result.rows;
}
 
export async function getUsageByDay(data: {
  child_id: number;
  from: string;
  to: string;
}) {
 
  const result = await pg.query(
    `
      SELECT
        h.day,
        SUM((e->>'time_usage')::int) AS seconds
      FROM kid_app_usage_history h,
           LATERAL jsonb_array_elements(h.data) AS e
      WHERE h.child_id = $1
        AND h.day BETWEEN $2 AND $3
      GROUP BY h.day
      ORDER BY h.day
    `,
    [
      data.child_id,
      data.from,
      data.to
    ]
  );
 
  return result.rows;
}

// utils/command.ts

export async function getUsageByAppDaily(data: {
  child_id: number;
  from: string;
  to: string;
}) {

  const result = await pg.query(
    `
      SELECT
        h.day,
        (e->>'app_id')::bigint AS app_id,
        e->>'app_name'         AS app_name,
        e->>'package_name'     AS package_name,
        SUM((e->>'time_usage')::int) AS seconds,
        COUNT(*) AS sessions
      FROM kid_app_usage_history h,
           LATERAL jsonb_array_elements(h.data) AS e
      WHERE h.child_id = $1
        AND h.day BETWEEN $2 AND $3
      GROUP BY h.day, 2, 3, 4
      ORDER BY h.day DESC, seconds DESC
    `,
    [
      data.child_id,
      data.from,
      data.to
    ]
  );

  return result.rows;
}
 
/* ------------------------------------------------------------------
   dernière position connue (dernier point du jour le plus récent)
------------------------------------------------------------------ */
 
export async function getLastLocation(child_id: number) {
 
  const result = await pg.query(
    `
      SELECT
        day,
        data -> (jsonb_array_length(data) - 1) AS point
      FROM kid_location_history
      WHERE child_id = $1
        AND jsonb_array_length(data) > 0
      ORDER BY day DESC
      LIMIT 1
    `,
    [
      child_id
    ]
  );
 
  return result.rows[0] ?? null;
}


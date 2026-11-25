import { FastifyInstance } from "fastify";
import * as kidUtils from "../../utils/command";
import { childGuard , parentGuard } from "../../middleware/guards";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 92;

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function resolveRange(query: any): { from: string; to: string } | null {

  const to = query?.to ?? today();
  const from = query?.from ??
    new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);

  if (!DATE_RE.test(from) || !DATE_RE.test(to)) {
    return null;
  }
  if (from > to) {
    return null;
  }

  const span = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (span > MAX_RANGE_DAYS) {
    return null;
  }

  return { from, to };
}

export default async function dataRoutes(
  fastify: FastifyInstance
) {
fastify.ready(() => {
  console.log(fastify.printRoutes());
});
  /* ---------------------------------------------------------------
     tous les enfants du parent connecté
     pas de ownsChild ici : la requête est déjà filtrée par user_id
  --------------------------------------------------------------- */
  fastify.get("/children", parentGuard, async (request: any) => {

    const children = await kidUtils.listChildren(request.user.id);

    return {
      success: true,
      data: children
    };
  });

  /* ---------------------------------------------------------------
     tout ce dont le dashboard a besoin, en un appel
  --------------------------------------------------------------- */
  fastify.get("/child/:child_id/overview", childGuard, async (request: any) => {

    const [apps, policies, phone_lock, categories] = await Promise.all([
      kidUtils.getKidApps(request.child_id),
      kidUtils.getKidPolicies(request.child_id),
      kidUtils.getPhoneLock(request.child_id),
      kidUtils.getBlockedCategories(request.child_id)
    ]);
    

    return {
      success: true,
      data: {
        apps: apps.list_apps,
        synced_at: apps.synced_at,
        policies,
        phone_lock,
        blocked_categories: categories
      }
    };
  });

  /* ---------------------------------------------------------------
     apps installées
  --------------------------------------------------------------- */
  fastify.get("/child/:child_id/apps", childGuard, async (request: any) => {

    const apps = await kidUtils.getKidApps(request.child_id);

    return {
      success: true,
      data: apps.list_apps,
      synced_at: apps.synced_at
    };
  });

  /* ---------------------------------------------------------------
     policies des apps
  --------------------------------------------------------------- */
  fastify.get("/child/:child_id/policies", childGuard, async (request: any) => {

    const policies = await kidUtils.getKidPolicies(request.child_id);

    return {
      success: true,
      data: policies
    };
  });

  /* ---------------------------------------------------------------
     verrouillage du téléphone
  --------------------------------------------------------------- */
  fastify.get("/child/:child_id/phone-lock", childGuard, async (request: any) => {

    const policy = await kidUtils.getPhoneLock(request.child_id);

    return {
      success: true,
      data: policy
    };
  });

  /* ---------------------------------------------------------------
     catégories bloquées
  --------------------------------------------------------------- */
  fastify.get("/child/:child_id/block-categories", childGuard, async (request: any) => {

    const row = await kidUtils.getBlockedCategories(request.child_id);

    return {
      success: true,
      data: row
    };
  });

 

fastify.get("/child/:child_id/blocked-content", childGuard, async (request: any) => {

  const rows = await kidUtils.getBlockedContent({
    child_id: request.child_id,
    platform: request.query?.platform
  });

  return { success: true, data: rows };
});
  


  /* ===============================================================
     ENFANT — historiques
  =============================================================== */
 
  // GET /data/child/1/history/youtube?from=2026-07-21&to=2026-07-23
  // kind = location | web | tiktok | instagram | youtube | app_usage
  fastify.get("/child/:child_id/history/:kind", childGuard, async (request: any, reply) => {
 
    const { kind } = request.params;
 
    if (!kidUtils.HISTORY_KINDS.includes(kind)) {
      return reply.code(400).send({
        success: false,
        message: `kind invalide (${kidUtils.HISTORY_KINDS.join(", ")})`
      });
    }
 
    const range = resolveRange(request.query);
 
    if (!range) {
      return reply.code(400).send({
        success: false,
        message: `Plage de dates invalide (max ${MAX_RANGE_DAYS} jours)`
      });
    }
 
    const rows = await kidUtils.getHistory({
      child_id: request.child_id,
      kind,
      from: range.from,
      to: range.to
    });
 
    return {
      success: true,
      kind,
      from: range.from,
      to: range.to,
      data: rows
    };
  });
 
  // un seul jour, tous les types
  // GET /data/child/1/history?day=2026-07-23
  fastify.get("/child/:child_id/history", childGuard, async (request: any, reply) => {
 
    const day = request.query?.day ?? today();
 
    if (!DATE_RE.test(day)) {
      return reply.code(400).send({
        success: false,
        message: "day invalide (YYYY-MM-DD)"
      });
    }
 
    const results = await Promise.all(
      kidUtils.HISTORY_KINDS.map((kind) =>
        kidUtils.getHistory({
          child_id: request.child_id,
          kind,
          from: day,
          to: day
        })
      )
    );
 
    const data: Record<string, any> = {};
 
    kidUtils.HISTORY_KINDS.forEach((kind, i) => {
      data[kind] = results[i][0]?.data ?? [];
    });
 
    return {
      success: true,
      day,
      data
    };
  });
 
  /* ===============================================================
     ENFANT — temps d'écran agrégé
  =============================================================== */
 
  // total par app sur la période
  fastify.get("/child/:child_id/usage/apps", childGuard, async (request: any, reply) => {
 
    const range = resolveRange(request.query);
 
    if (!range) {
      return reply.code(400).send({
        success: false,
        message: `Plage de dates invalide (max ${MAX_RANGE_DAYS} jours)`
      });
    }
 
    const rows = await kidUtils.getUsageByApp({
      child_id: request.child_id,
      from: range.from,
      to: range.to
    });
 
    return {
      success: true,
      from: range.from,
      to: range.to,
      data: rows.map((r: any) => ({
        ...r,
        seconds: Number(r.seconds),
        minutes: Math.round(Number(r.seconds) / 60),
        sessions: Number(r.sessions)
      }))
    };
  });
 
  // total par jour sur la période (courbe du dashboard)
  fastify.get("/child/:child_id/usage/daily", childGuard, async (request: any, reply) => {
 
    const range = resolveRange(request.query);
 
    if (!range) {
      return reply.code(400).send({
        success: false,
        message: `Plage de dates invalide (max ${MAX_RANGE_DAYS} jours)`
      });
    }
 
    const rows = await kidUtils.getUsageByDay({
      child_id: request.child_id,
      from: range.from,
      to: range.to
    });
 
    return {
      success: true,
      from: range.from,
      to: range.to,
      data: rows.map((r: any) => ({
        day: r.day,
        seconds: Number(r.seconds),
        minutes: Math.round(Number(r.seconds) / 60)
      }))
    };
  });

// détail par jour ET par app, sans cumul sur la période
fastify.get("/child/:child_id/usage/breakdown", childGuard, async (request: any, reply) => {

  const range = resolveRange(request.query);

  if (!range) {
    return reply.code(400).send({
      success: false,
      message: `Plage de dates invalide (max ${MAX_RANGE_DAYS} jours)`
    });
  }

  const rows = await kidUtils.getUsageByAppDaily({
    child_id: request.child_id,
    from: range.from,
    to: range.to
  });

  // regroupement par jour
  const byDay = new Map<string, any>();

  for (const r of rows) {

    const day = r.day instanceof Date
      ? r.day.toISOString().slice(0, 10)
      : String(r.day);

    if (!byDay.has(day)) {
      byDay.set(day, { day, total_seconds: 0, total_minutes: 0, apps: [] });
    }

    const seconds = Number(r.seconds);
    const entry = byDay.get(day);

    entry.total_seconds += seconds;
    entry.total_minutes = Math.round(entry.total_seconds / 60);

    entry.apps.push({
      app_id: r.app_id,
      app_name: r.app_name,
      package_name: r.package_name,
      seconds,
      minutes: Math.round(seconds / 60),
      sessions: Number(r.sessions)
    });
  }

  return {
    success: true,
    from: range.from,
    to: range.to,
    data: Array.from(byDay.values())
  };
});

}





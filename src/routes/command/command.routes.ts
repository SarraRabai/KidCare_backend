import { FastifyInstance } from "fastify";
import * as kidUtils from "../../utils/command";
import { childGuard } from "../../middleware/guards";

export default async function commandRoutes(
  fastify: FastifyInstance
) {

  /* ---------------------------------------------------------------
     verrouiller / déverrouiller le téléphone
     { child_id, mode: 'unlocked'|'locked'|'restricted', quota_time?, windows? }
  --------------------------------------------------------------- */
  fastify.post("/phone-lock", childGuard, async (request: any, reply) => {

    const body = request.body as {
      mode: string;
      quota_time?: any;
      windows?: any;
    };

    if (!kidUtils.PHONE_MODES.includes(body.mode)) {
      return reply.code(400).send({
        success: false,
        message: "mode invalide"
      });
    }

    if (body.mode !== "restricted" && (body.quota_time || body.windows)) {
      return reply.code(400).send({
        success: false,
        message: "quota_time et windows uniquement en mode restricted"
      });
    }

    if (!kidUtils.isValidQuota(body.quota_time)) {
      return reply.code(400).send({
        success: false,
        message: "quota_time invalide (les 7 jours sont requis)"
      });
    }

    if (!kidUtils.isValidWindows(body.windows)) {
      return reply.code(400).send({
        success: false,
        message: "windows invalide"
      });
    }

    const policy = await kidUtils.setPhoneLock({
      child_id: request.child_id,
      mode: body.mode,
      quota_time: body.mode === "restricted" ? body.quota_time : null,
      windows: body.mode === "restricted" ? body.windows : null
    });

    await pushToDevice(request.child_id, "phone_lock_changed");

    return {
      success: true,
      data: policy
    };
  });

  /* ---------------------------------------------------------------
     policy d'une app
     { child_id, app_id, mode, quota_minutes?, windows? }
  --------------------------------------------------------------- */
  fastify.post("/app-policy", childGuard, async (request: any, reply) => {

    const body = request.body as {
      app_id: number;
      mode: string;
      quota_minutes?: any;
      windows?: any;
    };

    if (!Number.isInteger(body.app_id)) {
      return reply.code(400).send({
        success: false,
        message: "app_id invalide"
      });
    }

    if (!kidUtils.APP_MODES.includes(body.mode)) {
      return reply.code(400).send({
        success: false,
        message: "mode invalide"
      });
    }

    if (body.mode !== "restricted" && (body.quota_minutes || body.windows)) {
      return reply.code(400).send({
        success: false,
        message: "quota_minutes et windows uniquement en mode restricted"
      });
    }

    if (!kidUtils.isValidQuota(body.quota_minutes)) {
      return reply.code(400).send({
        success: false,
        message: "quota_minutes invalide (les 7 jours sont requis)"
      });
    }

    if (!kidUtils.isValidWindows(body.windows)) {
      return reply.code(400).send({
        success: false,
        message: "windows invalide"
      });
    }

    try {
      const policy = await kidUtils.setAppPolicy({
        child_id: request.child_id,
        app_id: body.app_id,
        mode: body.mode,
        quota_minutes: body.mode === "restricted" ? body.quota_minutes : null,
        windows: body.mode === "restricted" ? body.windows : null
      });

      await pushToDevice(request.child_id, "app_policy_changed");

      return {
        success: true,
        data: policy
      };

    } catch (e: any) {
      // 23503 = violation de clé étrangère -> app_id inconnu
      if (e.code === "23503") {
        return reply.code(400).send({
          success: false,
          message: "Application inconnue"
        });
      }
      throw e;
    }
  });

  /* ---------------------------------------------------------------
     plusieurs policies d'un coup
     { child_id, policies: [{ app_id, mode, quota_minutes?, windows? }] }
  --------------------------------------------------------------- */
  fastify.post("/app-policy/bulk", childGuard, async (request: any, reply) => {

    const body = request.body as {
      policies: Array<{
        app_id: number;
        mode: string;
        quota_minutes?: any;
        windows?: any;
      }>;
    };

    if (!Array.isArray(body.policies) || body.policies.length === 0) {
      return reply.code(400).send({
        success: false,
        message: "policies vide"
      });
    }

    for (const p of body.policies) {

      if (!Number.isInteger(p?.app_id) || !kidUtils.APP_MODES.includes(p?.mode)) {
        return reply.code(400).send({
          success: false,
          message: `entrée invalide (app_id ${p?.app_id})`
        });
      }

      if (!kidUtils.isValidQuota(p.quota_minutes) || !kidUtils.isValidWindows(p.windows)) {
        return reply.code(400).send({
          success: false,
          message: `quota ou windows invalide (app_id ${p.app_id})`
        });
      }
    }

    try {
      const count = await kidUtils.setAppPoliciesBulk({
        child_id: request.child_id,
        policies: body.policies
      });

      await pushToDevice(request.child_id, "app_policy_changed");

      return {
        success: true,
        updated: count
      };

    } catch (e: any) {
      if (e.code === "23503") {
        return reply.code(400).send({
          success: false,
          message: "Une des applications est inconnue"
        });
      }
      throw e;
    }
  });

  /* ---------------------------------------------------------------
     supprimer une policy (retour au comportement par défaut)
  --------------------------------------------------------------- */
  fastify.delete("/app-policy", childGuard, async (request: any, reply) => {

    const body = request.body as { app_id: number };

    if (!Number.isInteger(body?.app_id)) {
      return reply.code(400).send({
        success: false,
        message: "app_id invalide"
      });
    }

    const removed = await kidUtils.deleteAppPolicy({
      child_id: request.child_id,
      app_id: body.app_id
    });

    if (removed) {
      await pushToDevice(request.child_id, "app_policy_changed");
    }

    return {
      success: true,
      removed
    };
  });

  /* ---------------------------------------------------------------
     catégories de sites bloquées
     { child_id, categorys: [1,4,5] }
  --------------------------------------------------------------- */
  fastify.post("/block-categories", childGuard, async (request: any, reply) => {

    const body = request.body as { categorys: number[] };

    if (!Array.isArray(body.categorys) ||
        !body.categorys.every((c) => Number.isInteger(c))) {
      return reply.code(400).send({
        success: false,
        message: "categorys doit être un tableau d'entiers"
      });
    }

    const row = await kidUtils.setBlockedCategories({
      child_id: request.child_id,
      categorys: body.categorys
    });

    await pushToDevice(request.child_id, "categories_changed");

    return {
      success: true,
      data: row
    };
  });


fastify.post("/blocked-content", childGuard, async (request: any, reply) => {

  const body = request.body as {
    platform: string;
    target_type: string;
    target_value: string;
    label?: string;
  };

  if (!kidUtils.PLATFORMS.includes(body.platform) ||
      !kidUtils.TARGET_TYPES.includes(body.target_type)) {
    return reply.code(400).send({
      success: false,
      message: "platform ou target_type invalide"
    });
  }

  const value = kidUtils.normalizeTarget(
    body.platform,
    body.target_type,
    body.target_value
  );

  if (!value) {
    return reply.code(400).send({
      success: false,
      message: "target_value non reconnu"
    });
  }

  try {
    const row = await kidUtils.addBlockedContent({
      child_id: request.child_id,
      platform: body.platform,
      target_type: body.target_type,
      target_value: value,
      label: body.label
    });

    await pushToDevice(request.child_id, "blocked_content_changed");

    return { success: true, data: row };

  } catch (e: any) {
    // 23514 = violation du CHECK platform/target_type
    if (e.code === "23514") {
      return reply.code(400).send({
        success: false,
        message: "Combinaison platform / target_type non autorisée"
      });
    }
    throw e;
  }
});

fastify.post("/blocked-content/bulk", childGuard, async (request: any, reply) => {

  const body = request.body as { items: any[] };

  if (!Array.isArray(body.items) || body.items.length === 0) {
    return reply.code(400).send({ success: false, message: "items vide" });
  }

  const items = [];

  for (const it of body.items) {

    if (!kidUtils.PLATFORMS.includes(it?.platform) ||
        !kidUtils.TARGET_TYPES.includes(it?.target_type)) {
      return reply.code(400).send({
        success: false,
        message: `platform ou target_type invalide (${it?.target_value})`
      });
    }

    const value = kidUtils.normalizeTarget(
      it.platform,
      it.target_type,
      it.target_value
    );

    if (!value) {
      return reply.code(400).send({
        success: false,
        message: `target_value non reconnu (${it.target_value})`
      });
    }

    items.push({
      platform: it.platform,
      target_type: it.target_type,
      target_value: value,
      label: it.label ?? null
    });
  }

  const count = await kidUtils.addBlockedContentBulk({
    child_id: request.child_id,
    items
  });

  await pushToDevice(request.child_id, "blocked_content_changed");

  return { success: true, inserted: count };
});

fastify.delete("/blocked-content", childGuard, async (request: any, reply) => {

  const body = request.body as { id: number };

  if (!Number.isInteger(body?.id)) {
    return reply.code(400).send({ success: false, message: "id invalide" });
  }

  const removed = await kidUtils.removeBlockedContent({
    child_id: request.child_id,
    id: body.id
  });

  if (removed) {
    await pushToDevice(request.child_id, "blocked_content_changed");
  }

  return { success: true, removed };
});
}


/* ------------------------------------------------------------------
   push FCM — à brancher sur ton sender.
   Un échec de push ne doit jamais annuler une commande déjà commitée.
------------------------------------------------------------------ */
async function pushToDevice(child_id: number, event: string) {
  try {
    const token = await kidUtils.getFirebaseToken(child_id);
    if (!token) {
      return;
    }
    // await fcm.send({ token, data: { event } });
  } catch (e) {
    // log uniquement
  }
}

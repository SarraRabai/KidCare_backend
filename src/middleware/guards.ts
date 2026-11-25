import * as kidUtils from "../utils/command.js";

/*
  1. parentOnly  : JWT valide + role parent
  2. ownsChild   : l'enfant visé appartient bien à ce parent
                   (lit child_id dans params ou body, puis le pose
                    sur request.child_id — les handlers ne touchent
                    jamais la valeur brute du client)
*/

export async function parentOnly(request: any, reply: any) {

  try {
    await request.jwtVerify();
  } catch {
    return reply.code(401).send({
      success: false,
      message: "Token invalide"
    });
  }

  if (request.user?.role !== "parent") {
    return reply.code(403).send({
      success: false,
      message: "Accès parent requis"
    });
  }
}

export async function ownsChild(request: any, reply: any) {

  const child_id = Number(
    request.params?.child_id ?? request.body?.child_id
  );

  if (!Number.isInteger(child_id) || child_id <= 0) {
    return reply.code(400).send({
      success: false,
      message: "child_id manquant ou invalide"
    });
  }

  const owned = await kidUtils.parentOwnsChild(
    request.user.id,
    child_id
  );

  if (!owned) {
    // même réponse que "inexistant" : sinon on peut énumérer les enfants
    return reply.code(403).send({
      success: false,
      message: "Enfant non assigné à ce parent"
    });
  }

  request.child_id = child_id;
}

export const parentGuard = { preHandler: [parentOnly] };
export const childGuard = { preHandler: [parentOnly, ownsChild] };

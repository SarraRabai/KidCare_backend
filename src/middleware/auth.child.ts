import { FastifyReply, FastifyRequest } from "fastify";

export async function verifyChild(
  request: FastifyRequest,
  reply: FastifyReply
) {
  await request.jwtVerify();

  const user = request.user as any;

  if (user.role !== "child") {
    return reply.code(403).send({
      success: false,
      message: "Access denied"
    });
  }
}
import { FastifyReply, FastifyRequest } from "fastify";

export async function verifyAdmin(
  request: FastifyRequest,
  reply: FastifyReply
) {
  await request.jwtVerify();

  const user = request.user as any;

  if (user.role !== "admin") {
    return reply.code(403).send({
      success: false,
      message: "Access denied"
    });
  }
}
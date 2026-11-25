import { join } from 'node:path'
import AutoLoad, { AutoloadPluginOptions } from '@fastify/autoload'
import { FastifyPluginAsync, FastifyServerOptions } from 'fastify'
import authRoutes from "./routes/auth/auth.routes.js";

import dataRoutes from "./routes/data/data.routes.js";
import commandRoutes from "./routes/command/command.routes.js";
import { verifyParent } from './middleware/auth.parent.js';
import path from "node:path";
import fastifyStatic from "@fastify/static";

export interface AppOptions extends FastifyServerOptions, Partial<AutoloadPluginOptions> {

}
// Pass --options via CLI arguments in command to enable these options.
const options: AppOptions = {
}

const app: FastifyPluginAsync<AppOptions> = async (
  fastify,
  opts
): Promise<void> => {
  
  // Place here your custom code!

  // Do not touch the following lines

  // This loads all plugins defined in plugins
  // those should be support plugins that are reused
  // through your application
  // eslint-disable-next-line no-void
  void fastify.register(AutoLoad, {
    dir: join(__dirname, 'plugins'),
    options: opts
  })
  await fastify.register(fastifyStatic, {
    root: path.join(process.cwd(), "assets"),
    prefix: "/assets/",
  });

  fastify.register(authRoutes, {
    prefix: "/auth"
  });

 

  fastify.register(dataRoutes, {
    prefix: "/data"
  });

  fastify.register(commandRoutes, {
    prefix: "/command",
    preHandler: verifyParent
  });




}



export default app
export { app, options }

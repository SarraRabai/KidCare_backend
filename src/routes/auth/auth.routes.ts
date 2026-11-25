import { FastifyInstance } from "fastify";
import * as userUtils from "../../utils/users";
 

export default async function authRoutes(
  fastify: FastifyInstance
) {

  fastify.post("/register", async (request, reply) => {
    const body = request.body as {
      email: string;
      password: string;
      phone_number: string;
      first_name?: string;
      last_name?: string;
    };
    if(!userUtils.isValidEmail(body.email)){
      return {
        success: false,
        message: "email au format incorrect"
      };
    }
     if(!userUtils.isValidPhoneNumber(body.phone_number)){
      return {
        success: false,
        message: "tel au format incorrect"
      };
    }
    const exists = await userUtils.userExists(
      body.email,
      body.phone_number
    );      
    if(exists){
      return {
        success: false,
        message: "Utilisateur deja existant"
      };
    }
    const result = await userUtils.createUser(
      body
    );
    const token = fastify.jwt.sign(
      {

        id: result.id,
        email: body.email,
        phone_number: body.phone_number,
        first_name: body.first_name,
        last_name: body.last_name,
        role: "parent",
        tokenVersion: 1
      },
      {
        expiresIn: "360d"
      }
    );
    return {
      success: true,
      data: result,
      token : token
    };
  });

fastify.post("/login", async (request, reply) => {

  const body = request.body as {
    email?: string;
    phone_number?: string;
    password: string;
  };

  const user = await userUtils.loginUser(body);

  if (!user) {
    return reply.code(401).send({
      success: false,
      message: "Email, téléphone ou mot de passe incorrect"
    });
  }

  const token = fastify.jwt.sign(
    {
      id: user.id,
      email: user.email,
      phone_number: user.phone_number,
      first_name: user.first_name,
      last_name: user.last_name,
      role: "parent",
      tokenVersion: 1
    },
    {
      expiresIn: "360d"
    }
  );

  return {
    success: true,
    token,
    user
  };

});


fastify.post("/auth-child", async (request: any, reply) => {

  const body = request.body;

  const result = await userUtils.authenticateChild(body);

  if (!result) {
    return reply.code(401).send({
      success: false,
      message: "Code invalide ou expiré"
    });
  }

  // Child doesn't exist yet
  if (result.type === "create") {
    return {
      success: true,
      type: "create",
      parent_id: result.parent_id,
      code_verification: result.code_verification
    };
  }

  // Existing child
  const token = fastify.jwt.sign(
    {
      id: result.child.id,
      parent_id: result.child.user_id,
      role: "child",
      tokenVersion: 1
    },
    {
      expiresIn: "360d"
    }
  );

  return {
    success: true,
    type: "login",
    token,
    child: result.child
  };

});

fastify.post("/create", async (request: any, reply) => {

  const body = request.body;

  const child = await userUtils.createChild(body);

  if (!child) {
    return reply.code(400).send({
      success: false,
      message: "Code invalide ou expiré"
    });
  }

  const token = fastify.jwt.sign(
    {
      id: child.id,
      parent_id: child.user_id,
      role: "child",
      child_username: child.child_username,
      avatar: child.avatar,
      tokenVersion: 1
    },
    {
      expiresIn: "360d"
    }
  );

  return {
    success: true,
    child,
    token
  };

});



  fastify.post("/refresh-token", async (request, reply) => {
    return {
      success: true
    };
  });

}
import { pg } from "../config/postgres.js";
import bcrypt from "bcrypt";
import { randomInt } from "crypto";


 
export async function createUser(data: {
  email: string;
  password: string;
  phone_number?: string;
  first_name?: string;
  last_name?: string;
}) {
 const passwordHash = await bcrypt.hash(
    data.password,
    10
  );
  const result = await pg.query(
    `
      INSERT INTO users
      (
        email,
        password_hash,
        phone_number,
        first_name,
        last_name
      )
      VALUES
      (
        $1,
        $2,
        $3,
        $4,
        $5
      )
      RETURNING id
    `,
    [
      data.email,
      passwordHash,
      data.phone_number ?? null,
      data.first_name ?? null,
      data.last_name ?? null
    ]
  );

  return result.rows[0].id;

}
export async function findUserByEmailOrPhone(
  email: string,
  phone_number?: string
) {
  const result = await pg.query(
    `
      SELECT id
      FROM users
      WHERE email = $1
         OR phone_number = $2
      LIMIT 1
    `,
    [
      email,
      phone_number ?? null
    ]
  );

  return result.rows[0];
}
export async function userExists(
  email: string,
  phone_number?: string
): Promise<boolean> {

  const result = await pg.query(
    `
      SELECT 1
      FROM users
      WHERE email = $1
         OR phone_number = $2
      LIMIT 1
    `,
    [
      email,
      phone_number ?? null
    ]
  );

  return result.rowCount! > 0;
}
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isValidPhoneNumber(phone: string): boolean {
    const cleaned = phone.replace(/[\s-]/g, "");

  return /^(0\d{8,14}|\+?\d{8,15})$/.test(cleaned);
}

export async function getUserById(data: {
  id: string;
}) {

  const result = await pg.query(
    `
      select * from users where id = $1
    `,
    [
      data.id
    ]
  );

  return result.rows[0];
}

export async function loginUser(data: {
  email?: string;
  phone_number?: string;
  password: string;
}) {

  const result = await pg.query(
    `
      SELECT
        id,
        email,
        phone_number,
        first_name,
        last_name,
        password_hash
      FROM users
      WHERE email = $1
         OR phone_number = $2
      LIMIT 1
    `,
    [
      data.email ?? null,
      data.phone_number ?? null
    ]
  );

  if (result.rowCount === 0) {
    return null;
  }

  const user = result.rows[0];

  const validPassword = await bcrypt.compare(
    data.password,
    user.password_hash
  );

  if (!validPassword) {
    return null;
  }

  delete user.password_hash;

  return user;
}


export async function createVerificationCode(data: {
  user_id: number;
  type_auth: "create" | "login";
  child_id?: number;
}) {

  const code = randomInt(
    10000000,
    100000000
  ).toString();

  // Un seul code actif par parent et par type
  await pg.query(
    `
      DELETE FROM code_verfication
      WHERE user_id = $1
        AND type_auth = $2
    `,
    [
      data.user_id,
      data.type_auth
    ]
  );

  const result = await pg.query(
    `
      INSERT INTO code_verfication
      (
        user_id,
        child_id,
        code_verification,
        type_auth,
        date_expiration
      )
      VALUES
      (
        $1,
        $2,
        $3,
        $4,
        NOW() + INTERVAL '45 minutes'
      )
      RETURNING
        id,
        code_verification,
        date_expiration
    `,
    [
      data.user_id,
      data.child_id ?? null,
      code,
      data.type_auth
    ]
  );

  

  return result.rows[0];
}



export async function authenticateChild(data: {
  code_verification: string;
  device_id: string;
  firebase_token?: string;
  android_version?: string;
  phone_model?: string;
}) {
  const result = await pg.query(
    `
    SELECT
      cv.id,
      cv.user_id,
      cv.child_id,
      cv.type_auth,
      cv.date_expiration,
      c.child_username,
      c.avatar
    FROM code_verfication cv
    LEFT JOIN children c
      ON c.id = cv.child_id
    WHERE cv.code_verification = $1
      AND cv.date_expiration > NOW()
    LIMIT 1
    `,
    [data.code_verification]
  );

  if (result.rowCount === 0) {
    return null;
  }

  const verification = result.rows[0];

  // Child doesn't exist yet
  if (verification.type_auth === "create") {
    return {
      type: "create",
      parent_id: verification.user_id,
      code_verification: data.code_verification
    };
  }

  // Existing child
  const update = await pg.query(
    `
    UPDATE children
    SET
      device_id = $1,
      firebase_token = $2,
      android_version = $3,
      phone_model = $4,
      last_seen = NOW(),
      is_online = TRUE
    WHERE id = $5
    RETURNING *
    `,
    [
      data.device_id,
      data.firebase_token ?? null,
      data.android_version ?? null,
      data.phone_model ?? null,
      verification.child_id
    ]
  );

  await pg.query(
    `
    DELETE FROM code_verfication
    WHERE id = $1
    `,
    [verification.id]
  );

  return {
    type: "login",
    child: update.rows[0]
  };
}

export async function createChild(data: {
  parent_id: number;
  code_verification: string;
  child_username: string;
  avatar?: string;
  device_id: string;
  firebase_token?: string;
  android_version?: string;
  phone_model?: string;
}) {

  const verification = await pg.query(
    `
    SELECT
      id,
      user_id,
      date_expiration
    FROM code_verfication
    WHERE
      user_id = $1
      AND code_verification = $2
      AND type_auth = 'create'
    LIMIT 1
    `,
    [
      data.parent_id,
      data.code_verification
    ]
  );

  if (verification.rowCount === 0) {
    return null;
  }

  const child = await pg.query(
    `
    INSERT INTO children
    (
      user_id,
      child_username,
      avatar,
      device_id,
      firebase_token,
      android_version,
      phone_model,
      last_seen,
      is_online
    )
    VALUES
    (
      $1,
      $2,
      $3,
      $4,
      $5,
      $6,
      $7,
      NOW(),
      TRUE
    )
    RETURNING *
    `,
    [
      data.parent_id,
      data.child_username,
      data.avatar ?? null,
      data.device_id,
      data.firebase_token ?? null,
      data.android_version ?? null,
      data.phone_model ?? null
    ]
  );

  await pg.query(
    `
    DELETE FROM code_verfication
    WHERE id = $1
    `,
    [
      verification.rows[0].id
    ]
  );

  return child.rows[0];
}
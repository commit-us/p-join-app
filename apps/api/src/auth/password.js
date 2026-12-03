import argon2 from "argon2";

export const PASSWORD_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

export function hashPassword(password) {
  return argon2.hash(password, PASSWORD_OPTIONS);
}

export function verifyPassword(hash, password) {
  return argon2.verify(hash, password);
}

export function passwordNeedsRehash(hash) {
  return argon2.needsRehash(hash, PASSWORD_OPTIONS);
}

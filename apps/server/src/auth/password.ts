import { hash, verify } from "@node-rs/argon2";

const ARGON2_OPTIONS = {
  // Algorithm.Argon2id = 2 (numeric literal avoids const-enum errors under isolatedModules)
  algorithm: 2 as const,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

let dummyHashPromise: Promise<string> | null = null;

function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hash("neontype-dummy-timing-password", ARGON2_OPTIONS);
  }
  return dummyHashPromise;
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(storedHash: string, password: string): Promise<boolean> {
  try {
    return await verify(storedHash, password);
  } catch {
    return false;
  }
}

export async function consumeDummyVerify(password: string): Promise<void> {
  const dummy = await getDummyHash();
  await verifyPassword(dummy, password);
}

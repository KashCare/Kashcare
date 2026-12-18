/** Injection tokens. Every constructor dependency is injected by token, explicitly. */
export const API_CONFIG = Symbol("API_CONFIG");
export const DATABASE = Symbol("DATABASE");
export const TOKEN_VERIFIER = Symbol("TOKEN_VERIFIER");
export const PAYMENTS = Symbol("PAYMENTS");
export const MESSAGING = Symbol("MESSAGING");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** id de rota que não é uuid nunca existe: responde 404 em vez de deixar o Postgres dar erro 22P02 (500). */
export const ehUuid = (v: string | undefined): v is string => !!v && UUID.test(v);

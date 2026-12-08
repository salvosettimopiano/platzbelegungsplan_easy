export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

// Optionaler Vereins-PIN: Wenn die Umgebungsvariable BUCHUNGS_PIN gesetzt ist,
// muss dieser PIN zum Buchen und Löschen mitgeschickt werden.
export function checkPin(request, env) {
  const pin = env.BUCHUNGS_PIN;
  if (!pin) return null;
  if (request.headers.get("x-pin") === String(pin)) return null;
  return json({ error: "Falscher oder fehlender PIN." }, 401);
}

export function requireDb(env) {
  if (!env.DB) return json({ error: "Datenbank (D1) ist nicht verbunden." }, 500);
  return null;
}

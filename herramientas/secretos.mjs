/* Qué cuenta como una clave secreta escrita donde no debe.
   ═══════════════════════════════════════════════════════════════════════════
   El repositorio es público y GitHub Pages publica tal cual lo que hay en él:
   lo que esté escrito aquí lo puede leer cualquiera, y lo que estuvo escrito
   alguna vez sigue en el historial. La única cura de una clave filtrada es
   cambiarla; esto existe para que no haga falta.

   Lo usan `herramientas/revisar.mjs` (en cada publicación y en la revisión de
   GitHub) y su prueba, `pruebas/simuladas/secretos.mjs`.

   Lo que SÍ puede ir, porque es público por diseño y no da acceso a nada que
   las funciones de la base no permitan: la clave publicable de Supabase
   (sb_publishable_…), la publicable de Stripe (pk_…) y los identificadores de
   medición (G-…, el del píxel). */

export const PATRONES = [
  [/sb_secret_[A-Za-z0-9_-]{10,}/, 'la clave de servicio de Supabase'],
  [/service_role[^\n]{0,40}(key|clave)[^\n]{0,10}[:=][^\n]{0,10}["'][A-Za-z0-9._-]{20,}/i,
    'la clave de rol de servicio'],
  [/eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{30,}\./, 'un token JWT completo'],
  [/\b[sr]k_(?:live|test)_[A-Za-z0-9]{10,}/, 'una clave secreta de Stripe'],
  [/\bwhsec_[A-Za-z0-9]{16,}/, 'el secreto de un webhook de Stripe'],
  [/\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{8,}/, 'una clave de Resend'],
  [/\bAIza[0-9A-Za-z_-]{30,}/, 'una clave de Google'],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}/, 'una clave de Anthropic'],
  [/\bsk-(?:proj-)?[A-Za-z0-9]{30,}/, 'una clave de OpenAI'],
  [/\bgsk_[A-Za-z0-9]{30,}/, 'una clave de Groq'],
  [/\bEAA[A-Za-z0-9]{40,}/, 'un token de Meta (WhatsApp o Facebook)'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'un token de GitHub'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'una clave privada'],
  [/consumer_secret\s*[:=]\s*["'][^"'\s]{8,}/i, 'el consumer_secret del banco'],
  [/\b(extracto|notificacion)_api_key\s*[:=]\s*["'][^"'\s]{8,}/i, 'una ApiKey del banco'],
  // La contraseña que tuvieron las cuentas de prueba. Estuvo escrita aquí y
  // ya no vale; si vuelve a aparecer, alguien la está reutilizando.
  [/CemDemo20\d\d!/, 'la contraseña de las cuentas de prueba'],
];

/** Lo que parezca secreto en un texto: [{ que, linea }], sin enseñar el valor. */
export function buscarSecretos(texto) {
  const hallados = [];
  for (const [patron, que] of PATRONES) {
    const m = texto.match(patron);
    if (m) hallados.push({ que, linea: texto.slice(0, m.index).split('\n').length });
  }
  return hallados;
}

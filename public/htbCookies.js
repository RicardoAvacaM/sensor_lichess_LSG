/**
 * Borra las cookies de HTB Academy de la partición de Electron.
 *
 * Solo toca cookies de hackthebox.com. No borra localStorage: se conserva el
 * identificador de dispositivo de HTB, igual que al iniciar sesión.
 *
 * @param {Electron.Session} academySession sesión de la partición persist:htb-academy
 * @returns {Promise<{ removed: number, failed: number }>}
 */
export async function clearAcademyCookies(academySession) {
  const cookies = await academySession.cookies.get({});
  let removed = 0;
  let failed = 0;

  for (const cookie of cookies) {
    const domain = String(cookie.domain || '').replace(/^\./, '');
    const isHtb = domain === 'hackthebox.com' || domain.endsWith('.hackthebox.com');
    if (!isHtb) continue;

    const url = `https://${domain}${cookie.path || '/'}`;
    try {
      await academySession.cookies.remove(url, cookie.name);
      removed += 1;
    } catch {
      failed += 1;
    }
  }

  // Asegura que el borrado quede escrito en disco
  await academySession.cookies.flushStore();
  return { removed, failed };
}

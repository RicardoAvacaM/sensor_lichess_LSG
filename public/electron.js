import { app, BrowserWindow, Tray, Menu, ipcMain, session, net, safeStorage } from 'electron';
import { createRequire } from 'module';
import { fileURLToPath, pathToFileURL } from 'url';
import { dirname, join } from 'path';
import fs from 'fs';
import { clearAcademyCookies } from './htbCookies.js';

const require = createRequire(import.meta.url);
if (require('electron-squirrel-startup')) {
    app.quit();
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const HTB_ACADEMY_PARTITION = 'persist:htb-academy';
const HTB_ACADEMY_URL = 'https://academy.hackthebox.com';
const HTB_LOGIN_START_URL = `${HTB_ACADEMY_URL}/sso/redirect?redirect=${encodeURIComponent('/app/dashboard')}`;

const HTB_SESSION_COOKIE_NAMES = new Set(['htb_academy_session', 'academy_session']);
const DEV_URL = 'http://localhost:6969';
const isPackaged = app.isPackaged;

/** Solo borra cookies de sesión Academy; conserva localStorage (device ID de HTB Account). */
async function clearPreviousAcademySession(academySession) {
    const cookies = await academySession.cookies.get({});
    for (const cookie of cookies) {
        if (!HTB_SESSION_COOKIE_NAMES.has(cookie.name)) continue;
        const host = (cookie.domain || '').startsWith('.')
            ? cookie.domain.slice(1)
            : cookie.domain || 'academy.hackthebox.com';
        const url = `https://${host}${cookie.path || '/'}`;
        try {
            await academySession.cookies.remove(url, cookie.name);
        } catch {
            // ignorar
        }
    }
}

async function buildAcademyCookieHeader(academySession) {
    const byUrl = await academySession.cookies.get({ url: HTB_ACADEMY_URL });
    const all = await academySession.cookies.get({});
    const merged = new Map();
    for (const cookie of [...byUrl, ...all]) {
        const domain = String(cookie.domain || '');
        if (
            domain.includes('academy.hackthebox.com') ||
            domain === '.hackthebox.com' ||
            domain === 'hackthebox.com'
        ) {
            merged.set(cookie.name, cookie);
        }
    }
    const cookies = [...merged.values()];
    const sessionCookie = cookies.find((c) => HTB_SESSION_COOKIE_NAMES.has(c.name));
    if (!sessionCookie?.value) return null;
    return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

function readCookieValue(cookieHeader, name) {
    const match = String(cookieHeader).match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
    if (!match) return null;
    try {
        return decodeURIComponent(match[1]);
    } catch {
        return match[1];
    }
}

function isModulesPayload(body) {
    return (
        Array.isArray(body) ||
        Array.isArray(body?.data) ||
        Array.isArray(body?.modules) ||
        Array.isArray(body?.data?.data) ||
        Array.isArray(body?.data?.modules)
    );
}

async function verifyAcademySessionWithNet(cookieHeader) {
    try {
        const headers = {
            Cookie: cookieHeader,
            Accept: 'application/json, text/plain, */*',
            Referer: `${HTB_ACADEMY_URL}/app/dashboard`,
            Origin: HTB_ACADEMY_URL,
            'X-Requested-With': 'XMLHttpRequest',
            'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        };
        const xsrf = readCookieValue(cookieHeader, 'XSRF-TOKEN');
        if (xsrf) headers['X-XSRF-TOKEN'] = xsrf;

        const response = await net.fetch(`${HTB_ACADEMY_URL}/api/v2/modules`, { headers });
        if (!response.ok) return false;
        const body = await response.json();
        return isModulesPayload(body);
    } catch {
        return false;
    }
}

async function verifyAcademySessionInWindow(loginWindow) {
    if (loginWindow.isDestroyed()) return false;
    const url = loginWindow.webContents.getURL() || '';
    if (!url.includes('academy.hackthebox.com')) return false;

    try {
        return await loginWindow.webContents.executeJavaScript(
            `(() => fetch('/api/v2/modules', {
                credentials: 'include',
                headers: {
                    Accept: 'application/json, text/plain, */*',
                    'X-Requested-With': 'XMLHttpRequest'
                }
            })
            .then(async (r) => {
                if (!r.ok) return false;
                const body = await r.json().catch(() => null);
                return Array.isArray(body)
                    || Array.isArray(body?.data)
                    || Array.isArray(body?.modules)
                    || Array.isArray(body?.data?.data)
                    || Array.isArray(body?.data?.modules);
            })
            .catch(() => false))()`,
            true
        );
    } catch {
        return false;
    }
}

function registerHtbLoginHandler() {
    // Al desvincular: borra las cookies de HTB del navegador embebido
    ipcMain.handle('htb:clear-session', async () => {
        const academySession = session.fromPartition(HTB_ACADEMY_PARTITION);
        return clearAcademyCookies(academySession);
    });

    ipcMain.handle('htb:open-login', async () => {
        const academySession = session.fromPartition(HTB_ACADEMY_PARTITION);

        await clearPreviousAcademySession(academySession);

        return new Promise((resolve) => {
            const loginWindow = new BrowserWindow({
                width: 960,
                height: 720,
                title: 'Iniciar sesión — HTB Academy',
                autoHideMenuBar: true,
                webPreferences: {
                    partition: HTB_ACADEMY_PARTITION,
                    contextIsolation: true,
                    nodeIntegration: false,
                },
            });

            let resolved = false;
            let finishTimer = null;
            let pollTimer = null;
            let cookieListener = null;
            let capturing = false;

            const cleanup = () => {
                if (finishTimer) clearTimeout(finishTimer);
                if (pollTimer) clearInterval(pollTimer);
                if (cookieListener) {
                    academySession.cookies.removeListener('changed', cookieListener);
                    cookieListener = null;
                }
            };

            const finishOk = (cookieHeader) => {
                if (resolved) return;
                resolved = true;
                cleanup();
                if (!loginWindow.isDestroyed()) loginWindow.close();
                resolve({ ok: true, session: cookieHeader });
            };

            const tryCaptureSession = async () => {
                if (resolved || capturing || loginWindow.isDestroyed()) return;
                capturing = true;

                try {
                    const cookieHeader = await buildAcademyCookieHeader(academySession);
                    if (!cookieHeader) return;

                    const currentUrl = loginWindow.webContents.getURL() || '';
                    const onAcademyApp =
                        currentUrl.includes('/app/') || currentUrl.includes('/dashboard');

                    let valid = await verifyAcademySessionInWindow(loginWindow);
                    if (!valid) {
                        valid = await verifyAcademySessionWithNet(cookieHeader);
                    }

                    if (!valid && onAcademyApp) {
                        await new Promise((r) => setTimeout(r, 1500));
                        if (resolved || loginWindow.isDestroyed()) return;
                        valid =
                            (await verifyAcademySessionInWindow(loginWindow)) ||
                            (await verifyAcademySessionWithNet(cookieHeader));
                    }

                    if (!valid) return;
                    finishOk(cookieHeader);
                } catch (error) {
                    console.warn('[HTB login] captura fallida:', error?.message || error);
                } finally {
                    capturing = false;
                }
            };

            const scheduleCapture = (delayMs = 800) => {
                if (finishTimer) clearTimeout(finishTimer);
                finishTimer = setTimeout(tryCaptureSession, delayMs);
            };

            cookieListener = (event, cookie, cause, removed) => {
                if (removed) return;
                if (
                    HTB_SESSION_COOKIE_NAMES.has(cookie.name) ||
                    cookie.name === 'XSRF-TOKEN'
                ) {
                    scheduleCapture(1200);
                }
            };
            academySession.cookies.on('changed', cookieListener);

            loginWindow.webContents.on('did-finish-load', () => scheduleCapture(1000));
            loginWindow.webContents.on('did-navigate', () => scheduleCapture(1000));
            loginWindow.webContents.on('did-navigate-in-page', () => scheduleCapture(1000));
            loginWindow.webContents.on('did-redirect-navigation', () => scheduleCapture(1200));

            pollTimer = setInterval(() => {
                if (!resolved && !loginWindow.isDestroyed()) {
                    tryCaptureSession();
                }
            }, 2500);

            loginWindow.on('closed', () => {
                cleanup();
                if (!resolved) {
                    resolved = true;
                    resolve({ ok: false, error: 'Ventana cerrada sin completar el inicio de sesión.' });
                }
            });

            loginWindow.loadURL(HTB_LOGIN_START_URL);
        });
    });
}

let mainWindow;
let tray;
let backendStarted = false;

async function startBackendInProcess() {
    if (backendStarted) return;
    backendStarted = true;
    const serverPath = join(__dirname, '..', 'server.js');
    if (!fs.existsSync(serverPath)) {
        console.error('No se encontró server.js en:', serverPath);
        return;
    }
    // Dar el cifrado de Electron (DPAPI en Windows) al módulo de secretos antes de
    // cargar el backend; el mismo módulo queda en caché para server.js.
    const vaultPath = join(__dirname, '..', 'src', 'Security', 'SecretVault.js');
    const vault = await import(pathToFileURL(vaultPath).href);
    vault.setSecretStorage(safeStorage);

    // Importar en el proceso principal: Electron resuelve módulos dentro del asar
    // (un fork con Node puro no puede leer app.asar ni node_modules empaquetados).
    await import(pathToFileURL(serverPath).href);
}

async function loadDevUrlWithRetry(window, url = DEV_URL, maxAttempts = 30, delayMs = 1000) {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
            await window.loadURL(url);
            return;
        } catch (error) {
            const refused = String(error?.message || error).includes('ERR_CONNECTION_REFUSED');
            if (!refused || attempt === maxAttempts) {
                console.error(`No se pudo cargar ${url}:`, error.message || error);
                throw error;
            }
            console.log(`Esperando Vite en ${url} (intento ${attempt}/${maxAttempts})…`);
            await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
    }
}

function loadPackagedFrontend() {
    // loadFile funciona con rutas dentro de app.asar (no hace falta unpack)
    const indexHtml = join(__dirname, '..', 'dist', 'index.html');
    if (!fs.existsSync(indexHtml)) {
        console.error('No se encontró dist/index.html. Ejecuta "npm run build" antes de empaquetar.');
        return;
    }
    mainWindow.loadFile(indexHtml).catch((error) => {
        console.error('Error cargando frontend:', error.message || error);
    });
}

async function createWindow() {
    Menu.setApplicationMenu(null);

    mainWindow = new BrowserWindow({
        width: 800,
        height: 600,
        title: 'Sensor LifeSync-Games',
        resizable: false,
        maximizable: false,
        icon: join(__dirname, 'icono.ico'),
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            preload: join(__dirname, 'preload.cjs'),
        },
    });

    mainWindow.on('close', (e) => {
        e.preventDefault();
        mainWindow.hide();
    });

    if (isPackaged) {
        try {
            await startBackendInProcess();
        } catch (error) {
            console.error('Error iniciando backend:', error.message || error);
        }
        loadPackagedFrontend();
        mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
            console.error('did-fail-load', code, desc, url);
        });
    } else {
        loadDevUrlWithRetry(mainWindow).catch(() => {
            console.error(
                'Inicia el frontend con "npm run dev" o usa "npm start" para levantar todo junto.'
            );
        });
    }
}

function quitApp() {
    if (tray) {
        try {
            tray.destroy();
        } catch {
            // ignore
        }
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.removeAllListeners('close');
        mainWindow.close();
    }
    app.exit(0);
}

app.on('ready', () => {
    registerHtbLoginHandler();
    createWindow();

    tray = new Tray(join(__dirname, 'icono.ico'));
    const contextMenu = Menu.buildFromTemplate([
        { label: 'Mostrar', click: () => mainWindow?.show() },
        {
            label: 'Salir',
            click: () => quitApp(),
        },
    ]);
    tray.setToolTip('Sensor LifeSync-Games');
    tray.setContextMenu(contextMenu);

    app.setLoginItemSettings({
        openAtLogin: false,
    });
});

app.on('before-quit', () => {
    // backend corre in-process; se cierra con la app
});

app.on('window-all-closed', (e) => {
    e.preventDefault();
});

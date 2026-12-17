import './src/config/loadEnv.js';
import express from 'express';
import cors from 'cors';
import bodyParser from 'body-parser';
import UserRoutes from './src/routes/UserRoutes.js';
import UserRepository from './src/Repositories/UserRepository.js';
import { originGuard, corsOptions } from './src/Middleware/originGuard.js';

const app = express();
const PORT = 8080;

// Bloquea páginas web ajenas y configura CORS (solo el frontend de Vite en navegador)
app.use(originGuard);
app.use(cors(corsOptions));

// Middleware para procesar JSON
app.use(bodyParser.json());

// Ruta de prueba
app.get('/', (req, res) => {
  res.send('Servidor funcionando correctamente.');
});

app.get('/ping', (req, res) => res.send('pong'));

// Montar las rutas de usuario
app.use('/users', UserRoutes);

// Inicia el servidor
// Solo escucha en la máquina local; no queda expuesto a la red.
app.listen(PORT, '127.0.0.1', () => {
  console.log(`Backend escuchando en http://127.0.0.1:${PORT}`);

  // Cifrar secretos que quedaron en texto plano de versiones anteriores
  UserRepository.migrateLegacySecrets()
    .then((count) => {
      if (count > 0) console.log(`[SecretVault] Usuarios migrados a cifrado: ${count}`);
    })
    .catch((error) => console.error('[SecretVault] Error en la migración:', error.message));

  // Enviar mensaje a Electron
  if (process.send) {
    process.send('backend-ready');
  }
});


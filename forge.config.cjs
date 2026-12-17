module.exports = {
  packagerConfig: {
    asar: true,
    // sqlite3 nativo lo desempaqueta el plugin auto-unpack-natives
    icon: 'public/icono',
    name: 'SensorLifeSyncGames',
    executableName: 'SensorLifeSyncGames',
    ignore: [
      /^\/(\.git|\.cursor|out|coverage)/,
      /^\/tests($|\/)/,
      /\.md$/,
      /^\/forge\.config\.cjs$/,
      // Secretos y datos locales: nunca deben viajar dentro del instalador.
      /^\/\.env/,
      /^\/sensor-steam-db\.db/,
      /^\/\.dev-secret-key/,
    ],
  },
  rebuildConfig: {},
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: {
        name: 'SensorLifeSyncGames',
        setupExe: 'SensorLifeSyncGames-Setup.exe',
      },
    },
    {
      name: '@electron-forge/maker-zip',
      platforms: ['win32'],
    },
  ],
  plugins: [
    {
      name: '@electron-forge/plugin-auto-unpack-natives',
      config: {},
    },
  ],
};

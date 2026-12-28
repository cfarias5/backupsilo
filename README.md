# BackupSilo

Gestor de contraseñas **local y para la familia**, con cifrado en el navegador (tipo KeePass), interfaz moderna de tarjetas y despliegue con Docker.

> Tus contraseñas se cifran en **tu navegador** antes de guardarse. El servidor solo almacena datos ilegibles: sin tu contraseña maestra no se puede leer nada.

**Por:** Cesar Arias

<a href="https://buymeacoffee.com/cfarias5" target="_blank">
  <img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="45" />
</a>

## Qué incluye

- 🔐 Cifrado fuerte en el cliente (AES-256-GCM + Argon2id). La contraseña maestra **no viaja** al servidor.
- 👨‍👩‍👧 Multicuenta familiar: cada persona tiene su propia base SQLite.
- 🗂️ Carpetas, favoritos, búsqueda (Ctrl+K), iconos por entrada.
- 📥 Importa desde CSV, Excel, JSON, Bitwarden y KeePass.
- 📤 Exporta backup cifrado (recomendado) o CSV en claro.
- 🌗 Tema claro/oscuro automático.
- 🛡️ Código familiar, bloqueo por intentos y auto-bloqueo por inactividad.

## Inicio rápido (Docker)

```bash
git clone https://github.com/TU-USUARIO/backupsilo.git
cd backupsilo

cp stack.env.example stack.env
# Editá stack.env y cambiá VITE_VAULT_PEPPER y FAMILY_CODE

docker compose up -d --build
```

Abrí `http://localhost:7071` y creá tu cuenta admin.

> ⚠️ En celular u otra PC, entrá por **HTTPS** (por ejemplo con tu dominio detrás de Cloudflare). Por `http://IP` el navegador bloquea el cifrado y la app mostrará un aviso.

## Configuración (`stack.env`)

Copiá `stack.env.example` a `stack.env` y revisá:

- `VITE_VAULT_PEPPER`: texto largo y aleatorio (cambiá el de ejemplo **antes** de crear cuentas).
- `FAMILY_CODE`: código para ver la lista de cuentas (se escribe una vez por navegador).
- `APP_PORT`: puerto (por defecto `7071`).
- `TRUST_PROXY=1`: dejalo en 1 si usás Cloudflare/nginx.

`stack.env` contiene secretos y **no se sube a Git**.

## Importar contraseñas (CSV / Excel)

**Importar → elegir archivo.** Se aceptan CSV, Excel (`.xlsx/.xls/.ods`), JSON y exportes de Bitwarden/KeePass.

### CSV (importante)

- El archivo debe ir separado por **comas `,`** (no `;`). Si Excel en español lo guardó con `;`, **no se importa**: guardalo como **“CSV UTF-8 (delimitado por comas)”**.
- La **primera fila** debe tener los nombres de columna.
- Columnas reconocidas (podés usar estos nombres): `title/name`, `username/login/email`, `password`, `url`, `notes`, `folder`, `totp`, `favorite`.
- Plantilla lista para usar: [`ejemplo-import.csv`](ejemplo-import.csv)

Ejemplo:

```csv
title,username,password,url,notes,folder
GitHub,ana@correo.com,MiClaveSegura123,https://github.com,Cuenta personal,Trabajo
```

## Usar la imagen en Portainer (GHCR)

Al subir a `main`, GitHub Actions publica la imagen en `ghcr.io/TU-USUARIO/backupsilo:latest`.

En Portainer: *Stacks → Add stack* → usá [`docker-compose.portainer.yml`](docker-compose.portainer.yml), reemplazá `TU-USUARIO` y definí `VITE_VAULT_PEPPER` y `FAMILY_CODE` con valores reales.

## Seguridad (resumen)

- El contenido se cifra en el navegador; el servidor guarda blobs cifrados.
- La contraseña maestra **no se puede recuperar** si la olvidás.
- Hacé backups desde la app (exportación cifrada) y guardá tu `stack.env`.
- Para usar fuera de tu red, publicalo detrás de **HTTPS** (Cloudflare con “Always Use HTTPS”).

## Licencia

MIT — ver [LICENSE](LICENSE).  
© 2026 Cesar Arias.

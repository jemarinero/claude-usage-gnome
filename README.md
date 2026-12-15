# Claude Usage (extension de GNOME Shell)

Indicador para el panel superior de GNOME que muestra el uso de los limites de tu plan de Claude:

```
[icono] 23% 5h  41% 7d
```

Al pulsarlo se abre un menu con barras de progreso, el tiempo hasta el reinicio de cada ventana, los limites semanales por modelo (Sonnet / Opus) si tu plan los tiene y el uso extra si esta activado.

Compatible con GNOME Shell 45 a 50 (Fedora 39 en adelante, Ubuntu 24.04+, Arch, etc.).

## Instalacion rapida

```bash
git clone https://github.com/jemarinero/claude-usage-gnome.git
cd claude-usage-gnome
./install.sh
# Cerrar sesion y volver a entrar (Wayland)
gnome-extensions enable claude-usage@josue.dev
```

Para actualizar: `git pull && ./install.sh` y volver a iniciar sesion.

## Como obtiene los datos

No hay API publica documentada para esto. La extension hace lo mismo que el comando `/usage` de Claude Code:

- Lee el token OAuth de `~/.claude/.credentials.json` (o de `$CLAUDE_CONFIG_DIR/.credentials.json`).
- Llama a `GET https://api.anthropic.com/api/oauth/usage` con la cabecera `anthropic-beta: oauth-2025-04-20`.

Necesita Claude Code instalado y con sesion iniciada (`claude` y luego `/login`). La extension no modifica ni renueva el token: cuando caduca, Claude Code lo renueva la siguiente vez que lo uses y la extension detecta el cambio del fichero y se actualiza sola.

El endpoint es interno y puede cambiar sin aviso. El parser acepta el formato plano (`five_hour`, `seven_day`) y tambien un objeto o array `limits`.

### Condiciones de uso

Desde febrero de 2026 la pagina legal de Claude Code dice que los tokens OAuth de cuentas Free, Pro y Max no se pueden usar en otros productos o herramientas. Esta extension solo lee el uso de tu propia cuenta, con una peticion cada pocos minutos, pero no es un uso autorizado de forma oficial. Tenlo en cuenta antes de usarla o distribuirla.

## Instalacion

```bash
./install.sh
# Cerrar sesion y volver a entrar (Wayland)
gnome-extensions enable claude-usage@josue.dev
```

O con el zip:

```bash
gnome-extensions install --force claude-usage@josue.dev.shell-extension.zip
# Cerrar sesion y volver a entrar
gnome-extensions enable claude-usage@josue.dev
```

## Publicar una version

El workflow `.github/workflows/release.yml` pasa las pruebas, comprueba la sintaxis y el esquema, empaqueta la extension y crea la release con `claude-usage@josue.dev.shell-extension.zip` y las instrucciones de instalacion. Dos formas:

- **Desde la web**: pestaña **Actions > Release > Run workflow**, escribe la version (por ejemplo `1.0.0`) y pulsa **Run workflow**. Crea la etiqueta `v1.0.0` y la release.
- **Con git**: `git tag v1.0.0 && git push origin v1.0.0`

La version aparece en la app Extensiones (`version-name` en el metadata del zip). Con la version vacia solo empaqueta y deja el zip como artefacto de la ejecucion, sin publicar nada.

## Desarrollo

Probar sin cerrar sesion, en una shell anidada (GNOME 49+):

```bash
dbus-run-session gnome-shell --devkit --wayland
```

En GNOME 45-48 el equivalente es `dbus-run-session -- gnome-shell --nested --wayland`.

Logs:

```bash
journalctl -f -o cat /usr/bin/gnome-shell | grep claude-usage
```

Pruebas del parser (sin GNOME):

```bash
node tests/usage.test.mjs
```

## Preferencias

`gnome-extensions prefs claude-usage@josue.dev`

- Boton "Comprobar" para verificar la conexion.
- Intervalo de actualizacion (por defecto 300 s; por debajo de 5 minutos la API puede devolver 429).
- Ruta del fichero de credenciales.
- Posicion en el panel, mostrar "5h"/"7d", mostrar tiempo hasta el reinicio.
- Icono personalizado (ruta a un SVG o PNG).
- Umbrales de color amarillo y rojo.

## Icono

Por defecto se usa el logo de Claude (`icons/claude.svg`). Para cambiarlo, indica la ruta de otro SVG o PNG en "Icono personalizado". Si el nombre termina en `-symbolic.svg`, GNOME lo colorea segun el tema.

Si algun dia publicas la extension en extensions.gnome.org, revisa antes las condiciones de uso de marca de Anthropic, porque el logo es una marca registrada.

## Estructura

```
claude-usage@josue.dev/
  metadata.json
  extension.js      indicador y menu
  prefs.js          ventana de preferencias (libadwaita)
  lib/usage.js      parseo y formato, sin dependencias de GNOME
  lib/bar.js        barra de progreso (Cairo)
  lib/client.js     lectura del token y peticion HTTP (Soup 3)
  stylesheet.css
  icons/claude.svg
  schemas/org.gnome.shell.extensions.claude-usage.gschema.xml
```

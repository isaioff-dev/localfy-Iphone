# Tutorial: publicar LocalFy en tu iPhone (PWA)

## 1. Crear el repositorio
1. github.com → **New repository** → nombre `localfy-iphone` → **Public** (Pages gratis; en privado exige plan de pago) → sin README → Create.
2. Descomprime el zip y, dentro de la carpeta `localfy-iphone`, abre una terminal:
```
git init
git add .
git commit -m "LocalFy PWA"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/localfy-iphone.git
git push -u origin main
```
(Sin terminal: GitHub Desktop → Add local repository → Publish. La web de GitHub limita a 100 archivos por subida.)

## 2. Worker proxy (Deezer y LRCLIB)
1. Cloudflare → Workers & Pages → Create → Hello World → nombre `localfy-proxy` → Deploy.
2. Edit code → pega `worker-proxy.js` → Deploy. Copia la URL (`https://localfy-proxy.XXX.workers.dev`).
3. Opcional: Settings → Variables → `ALLOWED_ORIGIN` = `https://TU_USUARIO.github.io`.

## 3. Variables y Pages
1. Repo → Settings → Secrets and variables → Actions → **Variables** → New: `PROXY_URL` = URL del Worker (sin `/` final).
2. Repo → Settings → Pages → Source: **GitHub Actions**.
3. Actions → «Publicar PWA (iPhone)» → Run workflow. Cuando salga en verde, tu enlace es `https://TU_USUARIO.github.io/localfy-iphone/`.
4. Claves: la build incluye las de `config/b2-config.json`. Para quitarlas, crea la variable `STRIP_KEYS` = `1` y vuelve a ejecutar el workflow; luego escríbelas en Ajustes del iPhone.

## 4. CORS en Tigris
Bucket `localfy` → CORS (panel o API S3):
```
[{"AllowedOrigins":["https://TU_USUARIO.github.io"],"AllowedMethods":["GET","HEAD"],"AllowedHeaders":["*"],"ExposeHeaders":["Content-Range","Content-Length","Accept-Ranges","ETag"],"MaxAgeSeconds":86400}]
```

## 5. Instalar en el iPhone
1. Abre el enlace en **Safari** → Compartir → **Añadir a pantalla de inicio**.
2. Abre LocalFy desde el ícono (no desde Safari).

## 6. Actualizar
Sube cambios a `main` (`git add . && git commit -m "x" && git push`). Cuando el workflow termine, cierra LocalFy del todo y ábrela dos veces.

## Probar
Música con pantalla bloqueada, paso a la siguiente canción, pausa de 1-2 min, descargas sin internet. Más en `NOTAS_PWA.txt`.

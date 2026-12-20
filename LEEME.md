# Mierdisco - novedades

## Que hay de nuevo
- Diseño nuevo, oscuro (todo en style.css). Las fuentes (Bricolage Grotesque, Instrument Sans y DM Mono) se cargan
  de Google Fonts con un @import al principio de style.css; hace falta internet y, si no cargan, se ven las del sistema.
- El botón Vista / No vista va encima del póster, arriba a la derecha.
- Debajo de los géneros hay un botón de Letterboxd con las estrellas y la nota. Si la peli no tiene enlace
  pone "Sin LBXD". Si tiene enlace pero aún no hay nota pone "Letterboxd".
- Se puede ordenar por nota de Letterboxd (mejor / peor).
- Botón "Añadir películas" en el modo admin: pegas el JSON de DeepSeek, revisas, pones póster y enlace
  de Letterboxd y se guarda en Firebase. No hace falta tocar peliculas.json.
- Los géneros solo pueden ser los que ya existen (lista cerrada).

## Meter los enlaces de Letterboxd a todas (modo admin)
1. Inicia sesión como admin. Arriba sale el botón "Enlaces rápidos (N)", con las pelis que faltan.
   Cuando todas tienen enlace, el botón desaparece solo.
2. Pulsa "1. Buscar en Letterboxd": se abre la búsqueda de esa peli en otra pestaña.
3. Abre la peli correcta, copia la dirección de la barra del navegador (letterboxd.com/film/...) y pégala
   en el campo. Se guarda sola y salta a la siguiente. También vale pulsar Enter.
   Los enlaces cortos boxd.it NO valen: hay que copiar la dirección de la página de la peli.
4. "Saltar" y "Anterior" para moverte. Al cerrar, las tarjetas se repintan.
- Para una sola peli: pulsa su botón "Sin LBXD". El lápiz que aparece junto al botón cambia o quita el enlace.
- Estos enlaces se guardan en Firebase (/enlaces_letterboxd). La Action los pasa a peliculas.json y
  baja las notas en la siguiente pasada (como mucho 6 horas, o lánzala a mano desde Actions).
- Hasta que pase la Action la peli enseña "Letterboxd" sin estrellas. Es normal.

## Como subirlo a GitHub
Todo va suelto en la misma carpeta (sin subcarpetas), menos una cosa: GitHub solo ejecuta la Action si su
archivo esta en `.github/workflows/letterboxd.yml`. Es la unica carpeta obligatoria.
1. En el repo: Add file > Upload files, y arrastra todos los archivos sueltos (index.html, script.js, style.css,
   peliculas.json, notas.json, pendientes.json, prompt_deepseek.txt, actualizar_letterboxd.py, LEEME.md).
   Sustituyen a los antiguos.
2. La carpeta `.github` es oculta en Mac y Windows y a veces no se arrastra. Si no sale en el repo: Add file >
   Create new file, escribe `.github/workflows/letterboxd.yml` como nombre (las barras crean las carpetas) y
   pega dentro el contenido del archivo que viene en el zip.
3. En GitHub: Actions > "Actualizar Letterboxd" > Run workflow. La primera pasada rellena los enlaces
   y las notas (puede tardar unos 10-15 min). Si no termina, la siguiente continua donde se quedo.
   Después se ejecuta solo cada 6 horas y cada vez que cambias peliculas.json.
4. Si Actions no puede hacer push: Settings > Actions > General > Workflow permissions > Read and write.

## Si Letterboxd bloquea a GitHub
Ejecutalo en tu ordenador (Python 3, sin instalar nada) y sube los cambios:

    python actualizar_letterboxd.py
    git add peliculas.json notas.json pendientes.json
    git commit -m "Letterboxd" && git push

## Pelis que no encuentra solas
Salen en el log de la Action (y en pendientes.json). Usa "Enlaces rápidos" o el botón "Sin LBXD"
de la tarjeta. También puedes pegar el enlace a mano en el campo `letterboxd` de peliculas.json con la
forma https://letterboxd.com/film/nombre-de-la-peli/ . Los enlaces que pongas tú nunca se tocan.

## Prompt de DeepSeek
En el panel de admin, el boton "Copiar prompt para DeepSeek" copia prompt_deepseek.txt con la lista de
géneros ya metida. Si cambias las categorías del catálogo, el prompt se actualiza solo.

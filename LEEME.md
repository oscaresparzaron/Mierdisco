# Mierdisco - novedades

## Que hay de nuevo
- Cada peli tiene un campo `letterboxd` en peliculas.json (vacio al principio).
- La web enseña estrellas + nota + enlace a Letterboxd en cada tarjeta, y se puede ordenar por nota.
- Boton "Añadir películas" en el modo admin: pegas el JSON de DeepSeek, revisas, pones póster y enlace
  de Letterboxd y se guarda en Firebase. No hace falta tocar peliculas.json.
- Los géneros solo pueden ser los que ya existen (lista cerrada).
- Si una peli sin enlace sigue sin él, la web enseña "Buscar en Letterboxd".

## Como subirlo a GitHub
1. Sustituye en el repo: index.html, script.js, style.css, peliculas.json.
2. Añade: notas.json, prompt_deepseek.txt, la carpeta tools/ y la carpeta .github/ (con el workflow).
3. En GitHub: Actions > "Actualizar Letterboxd" > Run workflow. La primera pasada rellena los enlaces
   y las notas (puede tardar unos 10-15 min). Si no termina, la siguiente continua donde se quedo.
   Después se ejecuta solo cada 6 horas y cada vez que cambias peliculas.json.
4. Si Actions no puede hacer push: Settings > Actions > General > Workflow permissions > Read and write.

## Si Letterboxd bloquea a GitHub
Ejecutalo en tu ordenador (Python 3, sin instalar nada) y sube los cambios:

    python tools/actualizar_letterboxd.py
    git add peliculas.json notas.json tools/pendientes.json
    git commit -m "Letterboxd" && git push

## Pelis que no encuentra solas
Salen en el log de la Action (y en tools/pendientes.json). Pega su enlace a mano en el campo
`letterboxd` de peliculas.json, con la forma https://letterboxd.com/film/nombre-de-la-peli/ .
Los enlaces que pegues tu nunca se tocan.

## Prompt de DeepSeek
En el panel de admin, el boton "Copiar prompt para DeepSeek" copia prompt_deepseek.txt con la lista de
géneros ya metida. Si cambias las categorías del catálogo, el prompt se actualiza solo.

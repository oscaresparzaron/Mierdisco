'use strict';

/* ==========================================================================
   Mierdisco Experience — script.js
   Catálogo personal de cine. JavaScript vanilla, sin frameworks.
   Persistencia remota con Firebase Realtime Database.
   Selección temporal (solo pestaña) + elección aleatoria.
   Notas de Letterboxd (notas.json, lo genera actualizar_letterboxd.py).
   Películas añadidas desde el panel de admin (Firebase, /peliculas_extra).
   ========================================================================== */

const FIREBASE_URL = 'https://mierdisco-default-rtdb.europe-west1.firebasedatabase.app';

let peliculas = [];
let estadosGuardados = {};
let seleccionTemporal = []; // IDs — solo vive mientras la pestaña esté abierta
let peliculasBase = [];     // películas de peliculas.json (sin procesar)
let extras = [];            // películas añadidas desde el panel de admin (Firebase)
let notasLetterboxd = {};   // { urlLetterboxd: { nota, votos, fecha } } (notas.json)
let enlacesGuardados = {};  // { idPelicula: urlLetterboxd } puestos desde la web (Firebase /enlaces_letterboxd)
let caratulasGuardadas = {}; // { idPelicula: urlPoster } editados desde la web (Firebase /caratulas)
let generosPermitidos = []; // categorías que ya existen en peliculas.json (lista cerrada)

/* --------------------------------------------------------------------------
   Referencias al DOM
   -------------------------------------------------------------------------- */

const buscador = document.getElementById('buscador');
const filtroDecada = document.getElementById('filtro-decada');
const filtroGenero = document.getElementById('filtro-genero');
const filtroEstado = document.getElementById('filtro-estado');
const filtroOrden = document.getElementById('filtro-orden');
const filtroDuracion = document.getElementById('filtro-duracion');
const btnLimpiar = document.getElementById('limpiar-filtros');
const btnRandomFiltros = document.getElementById('btn-random-filtros');
const contador = document.getElementById('contador');
const mensajeEstado = document.getElementById('mensaje-estado');
const grid = document.getElementById('catalogo-grid');

const temporalFab = document.getElementById('temporal-fab');
const temporalCount = document.getElementById('temporal-count');
const temporalModal = document.getElementById('temporal-modal');
const temporalList = document.getElementById('temporal-list');
const randomModal = document.getElementById('random-modal');
const randomContent = document.getElementById('random-content');
const temporalInput = document.getElementById('temporal-input');
const temporalAddBtn = document.getElementById('temporal-add-btn');

const btnLogin = document.getElementById('btn-login');
const btnLogout = document.getElementById('btn-logout');
const authEstado = document.getElementById('auth-estado');
const loginModal = document.getElementById('login-modal');
const loginForm = document.getElementById('login-form');
const loginUsuario = document.getElementById('login-usuario');
const loginPassword = document.getElementById('login-password');
const loginError = document.getElementById('login-error');

const btnRapido = document.getElementById('btn-rapido');
const enlaceModal = document.getElementById('enlace-modal');
const enlaceForm = document.getElementById('enlace-form');
const enlacePelicula = document.getElementById('enlace-pelicula');
const enlaceBuscar = document.getElementById('enlace-buscar');
const enlaceUrl = document.getElementById('enlace-url');
const enlaceError = document.getElementById('enlace-error');
const enlaceQuitar = document.getElementById('enlace-quitar');
const enlaceCaratula = document.getElementById('enlace-caratula');
const enlacePreview = document.getElementById('enlace-preview');
const enlacePreviewAviso = document.getElementById('enlace-preview-aviso');
const rapidoModal = document.getElementById('rapido-modal');
const rapidoProgreso = document.getElementById('rapido-progreso');
const rapidoPeli = document.getElementById('rapido-peli');
const rapidoBuscar = document.getElementById('rapido-buscar');
const rapidoUrl = document.getElementById('rapido-url');
const rapidoError = document.getElementById('rapido-error');
const rapidoAnterior = document.getElementById('rapido-anterior');
const rapidoSaltar = document.getElementById('rapido-saltar');
const rapidoFormulario = document.getElementById('rapido-formulario');
const rapidoFin = document.getElementById('rapido-fin');

const btnAdd = document.getElementById('btn-add-peliculas');
const addModal = document.getElementById('add-modal');
const addPaso1 = document.getElementById('add-paso-1');
const addPaso2 = document.getElementById('add-paso-2');
const addJson = document.getElementById('add-json');
const addError = document.getElementById('add-error');
const addEstado = document.getElementById('add-estado');
const addLista = document.getElementById('add-lista');
const addAnalizar = document.getElementById('add-analizar');
const addGuardar = document.getElementById('add-guardar');
const addVolver = document.getElementById('add-volver');
const addCopiarPrompt = document.getElementById('add-copiar-prompt');

/* --------------------------------------------------------------------------
   Autenticación (solo admin puede cambiar Vista / No vista)
   -------------------------------------------------------------------------- */

const AUTH_STORAGE_KEY = 'mierdisco_admin';
// SHA-256 de "mierdisco:<usuario>:<contraseña>" — la contraseña no aparece en claro.
const ADMIN_HASH = 'e1cbfff3251c9bb4e6fc0c54006a570abd4e463fdbd81eab7169d301faac742d';

let esAdmin = false;

function leerSesion() {
  try {
    return localStorage.getItem(AUTH_STORAGE_KEY) === ADMIN_HASH;
  } catch (e) {
    return false;
  }
}

function guardarSesion(activa) {
  try {
    if (activa) localStorage.setItem(AUTH_STORAGE_KEY, ADMIN_HASH);
    else localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch (e) {
    /* almacenamiento no disponible: la sesión dura solo mientras la pestaña esté abierta */
  }
}

async function sha256(texto) {
  const datos = new TextEncoder().encode(texto);
  const buffer = await crypto.subtle.digest('SHA-256', datos);
  return Array.from(new Uint8Array(buffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

async function credencialesValidas(usuario, password) {
  if (!window.crypto || !crypto.subtle) return false;
  const hash = await sha256(`mierdisco:${usuario.trim()}:${password}`);
  return hash === ADMIN_HASH;
}

function actualizarUIAuth() {
  btnLogin.hidden = esAdmin;
  btnLogout.hidden = !esAdmin;
  authEstado.hidden = !esAdmin;
  btnAdd.hidden = !esAdmin;
  actualizarBotonRapido();
}

function mostrarErrorLogin(mensaje) {
  loginError.textContent = mensaje;
  loginError.hidden = false;
}

function abrirLogin() {
  loginForm.reset();
  loginError.hidden = true;
  loginModal.showModal();
  loginUsuario.focus();
}

async function enviarLogin(e) {
  e.preventDefault();
  loginError.hidden = true;

  if (!window.crypto || !crypto.subtle) {
    mostrarErrorLogin('Este navegador no permite iniciar sesión en esta página (se necesita HTTPS o localhost).');
    return;
  }

  const ok = await credencialesValidas(loginUsuario.value, loginPassword.value);
  if (!ok) {
    mostrarErrorLogin('Usuario o contraseña incorrectos.');
    loginPassword.value = '';
    loginPassword.focus();
    return;
  }

  esAdmin = true;
  guardarSesion(true);
  loginModal.close();
  actualizarUIAuth();
  applyFilters();
}

function cerrarSesion() {
  esAdmin = false;
  if (addModal.open) addModal.close();
  if (enlaceModal.open) enlaceModal.close();
  if (rapidoModal.open) rapidoModal.close();
  guardarSesion(false);
  actualizarUIAuth();
  applyFilters();
}

/* --------------------------------------------------------------------------
   Utilidades
   -------------------------------------------------------------------------- */

function normalizarTexto(valor) {
  return String(valor == null ? '' : valor)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function normalizarGenero(genero) {
  const s = String(genero == null ? '' : genero).trim();
  if (!s) return '';
  if (s.toLowerCase() === 'guerra') return 'Bélico';
  return s;
}

/* Devuelve la URL canónica https://letterboxd.com/film/<slug>/ o '' si no es válida */
function normalizarUrlLetterboxd(valor) {
  const m = String(valor == null ? '' : valor).trim().match(/letterboxd\.com\/(?:[^\/\s]+\/)?film\/([a-z0-9][a-z0-9\-_]*)/i);
  return m ? `https://letterboxd.com/film/${m[1].toLowerCase()}/` : '';
}

function urlBusquedaLetterboxd(pelicula) {
  // Si el título original no está en alfabeto latino (ruso, japonés...) se busca con el título en español
  const original = String(pelicula.titulo_original || '').trim();
  const titulo = original && !/[^\u0000-\u024f]/.test(original) ? original : pelicula.titulo_es;
  const consulta = `${titulo} ${pelicula.año || ''}`.trim();
  return `https://letterboxd.com/search/films/${encodeURIComponent(consulta)}/`;
}

function leerNota(urlLetterboxd) {
  const url = normalizarUrlLetterboxd(urlLetterboxd);
  const dato = url ? notasLetterboxd[url] : null;
  const nota = dato ? Number(dato.nota) : NaN;
  return Number.isFinite(nota) && nota > 0 ? nota : null;
}

/* Nota con un solo decimal, redondeando como siempre (4.49 -> 4.5, 4.44 -> 4.4, 4.45 -> 4.5) */
function formatearNota(nota) {
  const limpia = Math.round(nota * 100) / 100; // evita errores de coma flotante (4.45 -> 4.4499999)
  return (Math.round(limpia * 10) / 10).toFixed(1);
}

function escapeAttr(str) {
  if (window.CSS && typeof CSS.escape === 'function') return CSS.escape(str);
  return String(str).replace(/["\\]/g, '\\$&');
}

function hashString(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}

function computeMovieId(pelicula) {
  const raw = `${pelicula.titulo_es}||${pelicula.año}||${pelicula.director || ''}`;
  return 'p' + hashString(raw);
}

/* --------------------------------------------------------------------------
   Persistencia en Firebase (solo para "vista" / "no vista")
   -------------------------------------------------------------------------- */

async function cargarEstadosGuardados() {
  try {
    const r = await fetch(`${FIREBASE_URL}/estado.json`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    estadosGuardados = (await r.json()) || {};
    console.info(`Estados cargados de Firebase: ${Object.keys(estadosGuardados).length}`);
  } catch (e) {
    console.warn('No se pudieron cargar los estados:', e);
    estadosGuardados = {};
  }
}

/* Películas añadidas desde el panel de admin */
function esPeliculaValida(p) {
  return p && typeof p === 'object' && typeof p.titulo_es === 'string' && p.titulo_es !== '' && Number(p.año) > 0;
}

async function cargarExtras() {
  try {
    const r = await fetch(`${FIREBASE_URL}/peliculas_extra.json`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const datos = (await r.json()) || {};
    extras = Object.entries(datos)
      .filter(([, p]) => esPeliculaValida(p))
      .map(([clave, p]) => ({ ...p, _firebaseKey: clave, _extra: true }))
      .sort((a, b) => (Number(a.añadida) || 0) - (Number(b.añadida) || 0));
    console.info(`Películas del panel de admin: ${extras.length}`);
  } catch (e) {
    console.warn('No se pudieron cargar las películas del panel de admin:', e);
    extras = [];
  }
}

/* Enlaces de Letterboxd puestos desde la web (modo admin) */
async function cargarEnlaces() {
  try {
    const r = await fetch(`${FIREBASE_URL}/enlaces_letterboxd.json`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    enlacesGuardados = (await r.json()) || {};
  } catch (e) {
    console.warn('No se pudieron cargar los enlaces de Letterboxd:', e);
    enlacesGuardados = {};
  }
}

/* Pósters editados desde la web (modo admin): mandan sobre el caratula del JSON */
async function cargarCaratulas() {
  try {
    const r = await fetch(`${FIREBASE_URL}/caratulas.json`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    caratulasGuardadas = (await r.json()) || {};
  } catch (e) {
    console.warn('No se pudieron cargar los pósters editados:', e);
    caratulasGuardadas = {};
  }
}

/* Notas de Letterboxd: las genera actualizar_letterboxd.py (GitHub Actions) */
async function cargarNotas() {
  try {
    const r = await fetch('notas.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    notasLetterboxd = (await r.json()) || {};
  } catch (e) {
    console.info('Sin notas de Letterboxd todavía (notas.json):', e.message);
    notasLetterboxd = {};
  }
}

function migrarEstadosAntiguos(datos) {
  let cambios = 0;
  datos.forEach(pelicula => {
    const oldKey = `${pelicula.titulo_es}||${pelicula.año}||${pelicula.director || ''}`;
    const newKey = computeMovieId(pelicula);
    if (oldKey !== newKey && Object.prototype.hasOwnProperty.call(estadosGuardados, oldKey)) {
      estadosGuardados[newKey] = estadosGuardados[oldKey];
      delete estadosGuardados[oldKey];
      cambios++;
    }
  });
  if (cambios > 0) console.info(`Migrados ${cambios} estados al nuevo formato de ID.`);
  return cambios > 0;
}

let guardadoEnCurso = null;
let guardadoPendiente = false;

async function guardarEstados() {
  if (guardadoEnCurso) {
    guardadoPendiente = true;
    return guardadoEnCurso;
  }
  guardadoEnCurso = (async () => {
    try {
      const r = await fetch(`${FIREBASE_URL}/estado.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(estadosGuardados)
      });
      if (!r.ok) {
        const texto = await r.text();
        console.error('Firebase rechazó el guardado:', r.status, texto);
      } else {
        console.info(`Guardado OK: ${Object.keys(estadosGuardados).length} entradas.`);
      }
    } catch (e) {
      console.warn('No se pudieron guardar los estados:', e);
    }
  })();
  await guardadoEnCurso;
  guardadoEnCurso = null;
  if (guardadoPendiente) {
    guardadoPendiente = false;
    await guardarEstados();
  }
}

/* --------------------------------------------------------------------------
   Carga de datos
   -------------------------------------------------------------------------- */

async function cargarPeliculas() {
  try {
    const respuesta = await fetch('peliculas.json');
    if (!respuesta.ok) throw new Error(`Error HTTP ${respuesta.status}`);
    const datos = await respuesta.json();
    if (!Array.isArray(datos)) throw new Error('El JSON no contiene un array de películas.');

    await Promise.all([cargarEstadosGuardados(), cargarExtras(), cargarNotas(), cargarEnlaces(), cargarCaratulas()]);

    if (migrarEstadosAntiguos(datos)) {
      await guardarEstados();
    }

    peliculasBase = datos;
    generosPermitidos = calcularGenerosPermitidos(datos);
    reconstruirCatalogo();

    const ids = peliculas.map(p => p._id);
    const duplicados = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (duplicados.length) {
      console.warn('⚠️ IDs duplicados detectados:', [...new Set(duplicados)]);
    }

    inicializarFiltros();
    applyFilters();
    actualizarFabTemporal();
  } catch (error) {
    console.error('Error al cargar peliculas.json:', error);
    mensajeEstado.hidden = false;
    mensajeEstado.textContent =
      'No se pudo cargar el catálogo de películas. Comprueba que peliculas.json existe y es válido.';
    contador.textContent = 'Error al cargar';
    grid.replaceChildren();
  }
}

/* Las categorías válidas son las que ya existen en peliculas.json */
function calcularGenerosPermitidos(datos) {
  const set = new Set();
  datos.forEach(p => {
    (Array.isArray(p.generos) ? p.generos : []).forEach(g => {
      const n = normalizarGenero(g);
      if (n) set.add(n);
    });
  });
  return [...set].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
}

/* Junta peliculas.json + las añadidas desde el panel (que quedan al final = "más recientes") */
function reconstruirCatalogo() {
  peliculas = [...peliculasBase, ...extras].map((p, i) => prepararPelicula(p, i));
}

function prepararPelicula(pelicula, index) {
  const copia = { ...pelicula };
  copia._id = computeMovieId(pelicula);
  copia._index = index;
  copia._extra = Boolean(pelicula._extra);
  // Un enlace puesto desde la web manda sobre el del JSON (incluso para quitarlo: valor vacío)
  copia.letterboxd = normalizarUrlLetterboxd(
    Object.prototype.hasOwnProperty.call(enlacesGuardados, copia._id) ? enlacesGuardados[copia._id] : pelicula.letterboxd
  );
  copia._nota = leerNota(copia.letterboxd);
  // Un póster editado desde la web manda sobre el del JSON (incluso para quitarlo: valor vacío)
  copia.caratula = String(
    Object.prototype.hasOwnProperty.call(caratulasGuardadas, copia._id) ? caratulasGuardadas[copia._id] : (pelicula.caratula || '')
  ).trim();

  const generos = Array.isArray(pelicula.generos) ? pelicula.generos : [];
  copia._generos = [...new Set(generos.map(normalizarGenero).filter(Boolean))];

  copia._vista = Object.prototype.hasOwnProperty.call(estadosGuardados, copia._id)
    ? Boolean(estadosGuardados[copia._id])
    : Boolean(pelicula.vista);

  return copia;
}

/* --------------------------------------------------------------------------
   Filtros dinámicos
   -------------------------------------------------------------------------- */

function inicializarFiltros() {
  const decadaPrevia = filtroDecada.value;
  const generoPrevio = filtroGenero.value;

  const decadas = [
    ...new Set(
      peliculas
        .map(p => {
          if (p.decada != null && p.decada !== '') return Number(p.decada);
          if (p.año != null) return Math.floor(Number(p.año) / 10) * 10;
          return null;
        })
        .filter(d => d != null && !Number.isNaN(d))
    )
  ].sort((a, b) => a - b);

  filtroDecada.replaceChildren();
  const optTodas = document.createElement('option');
  optTodas.value = 'todas';
  optTodas.textContent = 'Todas';
  filtroDecada.appendChild(optTodas);

  decadas.forEach(d => {
    const opt = document.createElement('option');
    opt.value = String(d);
    opt.textContent = `${d}s`;
    filtroDecada.appendChild(opt);
  });

  const generos = [
    ...new Set(peliculas.flatMap(p => p._generos))
  ].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));

  filtroGenero.replaceChildren();
  const optTodos = document.createElement('option');
  optTodos.value = 'todos';
  optTodos.textContent = 'Todos';
  filtroGenero.appendChild(optTodos);

  generos.forEach(g => {
    const opt = document.createElement('option');
    opt.value = g;
    opt.textContent = g;
    filtroGenero.appendChild(opt);
  });

  // Al refrescar los filtros (p. ej. tras añadir películas) se conserva la selección
  if ([...filtroDecada.options].some(o => o.value === decadaPrevia)) filtroDecada.value = decadaPrevia;
  if ([...filtroGenero.options].some(o => o.value === generoPrevio)) filtroGenero.value = generoPrevio;
}

/* --------------------------------------------------------------------------
   Filtrado (compartido entre render y "al azar")
   -------------------------------------------------------------------------- */

function peliculasFiltradas() {
  const q = normalizarTexto(buscador.value);
  const decadaSeleccionada = filtroDecada.value;
  const generoSeleccionado = filtroGenero.value;
  const estadoSeleccionado = filtroEstado.value;
  const duracionSeleccionada = filtroDuracion ? filtroDuracion.value : 'todas';

  return peliculas.filter(pelicula => {
    if (decadaSeleccionada !== 'todas') {
      const decadaPelicula =
        pelicula.decada != null && pelicula.decada !== ''
          ? Number(pelicula.decada)
          : Math.floor(Number(pelicula.año) / 10) * 10;
      if (String(decadaPelicula) !== decadaSeleccionada) return false;
    }

    if (generoSeleccionado !== 'todos') {
      if (!pelicula._generos.includes(generoSeleccionado)) return false;
    }

    if (estadoSeleccionado === 'vistas' && !pelicula._vista) return false;
    if (estadoSeleccionado === 'no-vistas' && pelicula._vista) return false;

    if (duracionSeleccionada === 'menos-2h') {
      const d = Number(pelicula.duracion);
      if (!(d > 0 && d <= 120)) return false;
    }
    if (duracionSeleccionada === 'mas-2h') {
      const d = Number(pelicula.duracion);
      if (!(d > 120)) return false;
    }

    if (q) {
      const campos = [
        pelicula.titulo_es,
        pelicula.titulo_original,
        pelicula.director,
        Array.isArray(pelicula.pais) ? pelicula.pais.join(' ') : '',
        pelicula._generos.join(' ')
      ]
        .map(normalizarTexto)
        .join(' ');
      if (!campos.includes(q)) return false;
    }

    return true;
  });
}

/* --------------------------------------------------------------------------
   Aplicar filtros + ordenación + render
   -------------------------------------------------------------------------- */

/* Las películas sin nota de Letterboxd van siempre al final */
function compararNota(a, b, sentido) {
  if (a._nota == null && b._nota == null) return a.titulo_es.localeCompare(b.titulo_es, 'es', { sensitivity: 'base' });
  if (a._nota == null) return 1;
  if (b._nota == null) return -1;
  if (a._nota === b._nota) return a.titulo_es.localeCompare(b.titulo_es, 'es', { sensitivity: 'base' });
  return sentido === 'desc' ? b._nota - a._nota : a._nota - b._nota;
}

function applyFilters() {
  const ordenSeleccionado = filtroOrden.value;
  const lista = peliculasFiltradas();

  lista.sort((a, b) => {
    switch (ordenSeleccionado) {
      case 'titulo-az':
        return a.titulo_es.localeCompare(b.titulo_es, 'es', { sensitivity: 'base' });
      case 'titulo-za':
        return b.titulo_es.localeCompare(a.titulo_es, 'es', { sensitivity: 'base' });
      case 'anio-asc':
        return (Number(a.año) || 0) - (Number(b.año) || 0);
      case 'anio-desc':
        return (Number(b.año) || 0) - (Number(a.año) || 0);
      case 'duracion-asc':
        return (Number(a.duracion) || 0) - (Number(b.duracion) || 0);
      case 'duracion-desc':
        return (Number(b.duracion) || 0) - (Number(a.duracion) || 0);
      case 'letterboxd-desc':
        return compararNota(a, b, 'desc');
      case 'letterboxd-asc':
        return compararNota(a, b, 'asc');
      case 'json-asc':
        return a._index - b._index;
      case 'json-desc':
        return b._index - a._index;
      default:
        return 0;
    }
  });

  renderizarPeliculas(lista);
  actualizarContador(lista.length, peliculas.length);
  actualizarMensajeEstado(lista.length);
  actualizarBotonRapido();
}

/* --------------------------------------------------------------------------
   Render de tarjetas
   -------------------------------------------------------------------------- */

function renderizarPeliculas(lista) {
  const fragmento = document.createDocumentFragment();
  lista.forEach(pelicula => {
    fragmento.appendChild(crearTarjeta(pelicula));
  });
  grid.replaceChildren(fragmento);
}

/* Cinco estrellas con relleno proporcional a la nota (0-5) */
function crearEstrellas(nota) {
  const estrellas = document.createElement('span');
  estrellas.className = 'stars';
  estrellas.setAttribute('aria-hidden', 'true');
  const relleno = document.createElement('span');
  relleno.className = 'stars__fill';
  relleno.textContent = '★★★★★';
  relleno.style.setProperty('--pct', `${(nota / 5) * 100}%`);
  estrellas.appendChild(relleno);
  return estrellas;
}

/* Botón de Letterboxd: estrellas + nota (enlace), "Letterboxd" si aún no hay nota, o "Sin LBXD".
   Con editable=true y sesión de admin, "Sin LBXD" abre el cuadro para pegar el enlace. */
function crearBotonLetterboxd(pelicula, editable) {
  if (pelicula.letterboxd) {
    const enlace = document.createElement('a');
    enlace.className = 'lbxd';
    enlace.href = pelicula.letterboxd;
    enlace.target = '_blank';
    enlace.rel = 'noopener noreferrer';
    if (pelicula._nota != null) {
      enlace.setAttribute('aria-label', `Ver ${pelicula.titulo_es} en Letterboxd. Nota: ${formatearNota(pelicula._nota)} de 5`);
      enlace.appendChild(crearEstrellas(pelicula._nota));
      const nota = document.createElement('span');
      nota.className = 'lbxd__nota';
      nota.textContent = formatearNota(pelicula._nota);
      enlace.appendChild(nota);
    } else {
      enlace.classList.add('lbxd--sin-nota');
      enlace.textContent = 'Letterboxd';
      enlace.title = 'Todavía no hay nota; se rellena sola en la siguiente actualización';
      enlace.setAttribute('aria-label', `Ver ${pelicula.titulo_es} en Letterboxd`);
    }
    return enlace;
  }

  if (editable && esAdmin) {
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'lbxd lbxd--vacio lbxd--editable';
    boton.textContent = 'Sin LBXD';
    boton.title = 'Añadir el enlace de Letterboxd';
    boton.setAttribute('aria-label', `Añadir el enlace de Letterboxd de ${pelicula.titulo_es}`);
    boton.addEventListener('click', () => abrirEnlace(pelicula));
    return boton;
  }

  const vacio = document.createElement('span');
  vacio.className = 'lbxd lbxd--vacio';
  vacio.textContent = 'Sin LBXD';
  vacio.title = 'Esta película aún no tiene enlace de Letterboxd';
  return vacio;
}

function crearTarjeta(pelicula) {
  const card = document.createElement('article');
  card.className = 'movie-card';
  card.dataset.id = pelicula._id;

  // ─── Póster (con el botón Vista / No vista encima, arriba a la derecha) ───
  const poster = document.createElement('div');
  poster.className = 'movie-card__poster';
  const urlCaratula = String(pelicula.caratula || '').trim();
  if (urlCaratula) {
    const img = document.createElement('img');
    img.className = 'movie-card__cover';
    img.src = urlCaratula;
    img.alt = `Carátula de ${pelicula.titulo_es}`;
    img.loading = 'lazy';
    img.addEventListener('error', () => {
      img.remove();
      poster.classList.add('movie-card__poster--vacio');
    }, { once: true });
    poster.appendChild(img);
  } else {
    poster.classList.add('movie-card__poster--vacio');
  }
  card.appendChild(poster);

  const contenido = document.createElement('div');
  contenido.className = 'movie-card__content';

  const titulo = document.createElement('h3');
  titulo.className = 'movie-card__title';
  titulo.textContent = pelicula.titulo_es;
  contenido.appendChild(titulo);

  const tituloOriginal = String(pelicula.titulo_original || '').trim();
  if (tituloOriginal && tituloOriginal !== pelicula.titulo_es) {
    const pOriginal = document.createElement('p');
    pOriginal.className = 'movie-card__original-title';
    pOriginal.textContent = tituloOriginal;
    contenido.appendChild(pOriginal);
  }

  const metadatos = document.createElement('div');
  metadatos.className = 'movie-card__meta';

  const partes = [];
  if (pelicula.año) partes.push(String(pelicula.año));
  if (pelicula.duracion) partes.push(`${pelicula.duracion} min`);
  if (pelicula.director) partes.push(pelicula.director);
  if (Array.isArray(pelicula.pais) && pelicula.pais.length) {
    partes.push(pelicula.pais.join(', '));
  }

  partes.forEach(texto => {
    const span = document.createElement('span');
    span.textContent = texto;
    metadatos.appendChild(span);
  });
  contenido.appendChild(metadatos);

  if (pelicula._generos.length) {
    const contenedorGeneros = document.createElement('div');
    contenedorGeneros.className = 'movie-card__genres';
    pelicula._generos.forEach(genero => {
      const pill = document.createElement('span');
      pill.className = 'movie-card__genre';
      pill.textContent = genero;
      contenedorGeneros.appendChild(pill);
    });
    contenido.appendChild(contenedorGeneros);
  }

  const botonVista = document.createElement('button');
  botonVista.type = 'button';
  botonVista.className = 'movie-card__status';
  botonVista.dataset.action = 'toggle-vista';
  actualizarBotonEstado(botonVista, pelicula);
  if (esAdmin) {
    botonVista.addEventListener('click', () => toggleVista(pelicula, botonVista));
  } else {
    botonVista.disabled = true;
    botonVista.classList.add('movie-card__status--readonly');
    botonVista.title = 'Solo el administrador puede cambiar este estado';
  }
  poster.appendChild(botonVista);

  // ─── Acciones: botón de Letterboxd (estrellas) + añadir a la selección temporal ───
  const acciones = document.createElement('div');
  acciones.className = 'movie-card__actions';

  acciones.appendChild(crearBotonLetterboxd(pelicula, true));

  if (esAdmin) {
    const botonEditar = document.createElement('button');
    botonEditar.type = 'button';
    botonEditar.className = 'movie-card__edit-link';
    botonEditar.textContent = '✎';
    botonEditar.title = 'Editar póster y enlace de Letterboxd';
    botonEditar.setAttribute('aria-label', `Editar póster y enlace de Letterboxd de ${pelicula.titulo_es}`);
    botonEditar.addEventListener('click', () => abrirEnlace(pelicula));
    acciones.appendChild(botonEditar);
  }

  const botonAdd = document.createElement('button');
  botonAdd.type = 'button';
  botonAdd.className = 'movie-card__add';
  botonAdd.dataset.action = 'toggle-temporal';
  actualizarBotonTemporal(botonAdd, pelicula);
  botonAdd.addEventListener('click', () => toggleTemporal(pelicula, botonAdd));
  acciones.appendChild(botonAdd);

  contenido.appendChild(acciones);

  if (esAdmin && pelicula._extra) {
    const botonEliminar = document.createElement('button');
    botonEliminar.type = 'button';
    botonEliminar.className = 'movie-card__delete';
    botonEliminar.textContent = 'Eliminar del catálogo';
    botonEliminar.addEventListener('click', () => eliminarExtra(pelicula));
    contenido.appendChild(botonEliminar);
  }

  // ─── Toggle de sinopsis + sinopsis (debajo de las acciones) ───
  if (pelicula.sinopsis) {
    const toggleSin = document.createElement('button');
    toggleSin.type = 'button';
    toggleSin.className = 'movie-card__toggle-synopsis';
    toggleSin.textContent = 'Sinopsis';
    toggleSin.setAttribute('aria-expanded', 'false');
    toggleSin.setAttribute('aria-controls', `syn-${pelicula._id}`);
    contenido.appendChild(toggleSin);

    const sinopsis = document.createElement('p');
    sinopsis.className = 'movie-card__synopsis';
    sinopsis.id = `syn-${pelicula._id}`;
    sinopsis.textContent = pelicula.sinopsis;
    sinopsis.hidden = true;
    contenido.appendChild(sinopsis);

    toggleSin.addEventListener('click', () => {
      const abrir = sinopsis.hidden;
      sinopsis.hidden = !abrir;
      toggleSin.setAttribute('aria-expanded', abrir ? 'true' : 'false');
    });
  }

  card.appendChild(contenido);
  return card;
}

function actualizarBotonEstado(boton, pelicula) {
  if (pelicula._vista) {
    boton.classList.add('movie-card__status--watched');
    boton.classList.remove('movie-card__status--unwatched');
    boton.textContent = 'Vista';
    boton.setAttribute('aria-pressed', 'true');
    boton.setAttribute('aria-label', esAdmin ? `Marcar ${pelicula.titulo_es} como no vista` : `${pelicula.titulo_es}: vista`);
  } else {
    boton.classList.add('movie-card__status--unwatched');
    boton.classList.remove('movie-card__status--watched');
    boton.textContent = 'No vista';
    boton.setAttribute('aria-pressed', 'false');
    boton.setAttribute('aria-label', esAdmin ? `Marcar ${pelicula.titulo_es} como vista` : `${pelicula.titulo_es}: no vista`);
  }
}

/* --------------------------------------------------------------------------
   Cambio de estado Vista / No vista
   -------------------------------------------------------------------------- */

async function toggleVista(pelicula, boton) {
  if (!esAdmin) return;
  pelicula._vista = !pelicula._vista;
  estadosGuardados[pelicula._id] = pelicula._vista;
  console.info(`Toggle: "${pelicula.titulo_es}" (id=${pelicula._id}) → ${pelicula._vista}`);
  await guardarEstados();
  actualizarBotonEstado(boton, pelicula);

  const estadoFiltro = filtroEstado.value;
  if (estadoFiltro === 'vistas' || estadoFiltro === 'no-vistas') {
    applyFilters();
    const selector = `[data-id="${escapeAttr(pelicula._id)}"]`;
    const tarjeta = grid.querySelector(selector);
    if (tarjeta) {
      const nuevoBoton = tarjeta.querySelector('[data-action="toggle-vista"]');
      if (nuevoBoton) nuevoBoton.focus();
    }
  }
}

/* --------------------------------------------------------------------------
   Selección temporal (solo en memoria — se pierde al cerrar la pestaña)
   -------------------------------------------------------------------------- */

function toggleTemporal(pelicula, boton) {
  const idx = seleccionTemporal.indexOf(pelicula._id);
  if (idx >= 0) {
    seleccionTemporal.splice(idx, 1);
  } else {
    seleccionTemporal.push(pelicula._id);
  }
  actualizarBotonTemporal(boton, pelicula);
  actualizarFabTemporal();
  if (temporalModal.open) renderizarTemporal();
}

function agregarExtraTemporal() {
  if (!temporalInput) return;
  const titulo = temporalInput.value.trim();
  if (!titulo) return;

  const id = `custom:${titulo}`;
  if (!seleccionTemporal.includes(id)) {
    seleccionTemporal.push(id);
  }

  temporalInput.value = '';
  temporalInput.focus();
  actualizarFabTemporal();
  renderizarTemporal();
}

function actualizarBotonTemporal(boton, pelicula) {
  const enLista = seleccionTemporal.includes(pelicula._id);
  boton.textContent = enLista ? '✓' : '＋';
  boton.classList.toggle('movie-card__add--active', enLista);
  boton.setAttribute('aria-pressed', enLista ? 'true' : 'false');
  boton.setAttribute('aria-label', enLista
    ? `Quitar ${pelicula.titulo_es} de la selección temporal`
    : `Añadir ${pelicula.titulo_es} a la selección temporal`);
}

function actualizarFabTemporal() {
  if (!temporalFab) return;
  temporalCount.textContent = seleccionTemporal.length;
  temporalFab.hidden = seleccionTemporal.length === 0;
}

function renderizarTemporal() {
  temporalList.replaceChildren();

  if (seleccionTemporal.length === 0) {
    const vacio = document.createElement('p');
    vacio.className = 'temporal-empty';
    vacio.textContent = 'No has añadido ninguna película todavía.';
    temporalList.appendChild(vacio);
    return;
  }

  seleccionTemporal.forEach(id => {
    const esExtra = id.startsWith('custom:');
    const p = esExtra ? null : peliculas.find(x => x._id === id);
    if (!esExtra && !p) return;

    const item = document.createElement('div');
    item.className = 'temporal-item' + (esExtra ? ' temporal-item--custom' : '');

    const header = document.createElement('div');
    header.className = 'temporal-item__header';

    const titulo = document.createElement('span');
    titulo.className = 'temporal-item__title';

    if (esExtra) {
      titulo.textContent = id.slice(7);
      const badge = document.createElement('span');
      badge.className = 'temporal-item__badge';
      badge.textContent = 'externo';
      titulo.appendChild(badge);
    } else {
      titulo.textContent = p.titulo_es;
    }
    header.appendChild(titulo);

    const quitar = document.createElement('button');
    quitar.type = 'button';
    quitar.className = 'temporal-item__remove';
    quitar.setAttribute('aria-label', `Quitar ${esExtra ? id.slice(7) : p.titulo_es}`);
    quitar.textContent = '✕';
    quitar.addEventListener('click', () => {
      seleccionTemporal = seleccionTemporal.filter(x => x !== id);
      actualizarFabTemporal();
      renderizarTemporal();
      if (!esExtra) {
        const card = grid.querySelector(`[data-id="${escapeAttr(id)}"]`);
        if (card) {
          const b = card.querySelector('[data-action="toggle-temporal"]');
          if (b) actualizarBotonTemporal(b, p);
        }
      }
    });
    header.appendChild(quitar);
    item.appendChild(header);

    if (!esExtra) {
      const tituloOriginal = String(p.titulo_original || '').trim();
      if (tituloOriginal && tituloOriginal !== p.titulo_es) {
        const orig = document.createElement('p');
        orig.className = 'temporal-item__original';
        orig.textContent = tituloOriginal;
        item.appendChild(orig);
      }

      const meta = document.createElement('div');
      meta.className = 'temporal-item__meta';
      const partes = [];
      if (p.año) partes.push(String(p.año));
      if (p.duracion) partes.push(`${p.duracion} min`);
      if (p.director) partes.push(p.director);
      if (Array.isArray(p.pais) && p.pais.length) partes.push(p.pais.join(', '));
      partes.forEach(t => {
        const s = document.createElement('span');
        s.textContent = t;
        meta.appendChild(s);
      });
      if (partes.length) item.appendChild(meta);

      if (p._generos.length) {
        const generos = document.createElement('div');
        generos.className = 'temporal-item__genres';
        p._generos.forEach(g => {
          const pill = document.createElement('span');
          pill.className = 'temporal-item__genre';
          pill.textContent = g;
          generos.appendChild(pill);
        });
        item.appendChild(generos);
      }

      const filaLb = document.createElement('div');
      filaLb.className = 'lbxd-fila';
      filaLb.appendChild(crearBotonLetterboxd(p, false));
      item.appendChild(filaLb);

      if (p.sinopsis) {
        const sin = document.createElement('p');
        sin.className = 'temporal-item__synopsis';
        sin.textContent = p.sinopsis;
        item.appendChild(sin);
      }
    }

    temporalList.appendChild(item);
  });
}

/* --------------------------------------------------------------------------
   Random
   -------------------------------------------------------------------------- */

function elegirAlAzar(lista) {
  if (!lista.length) return null;
  return lista[Math.floor(Math.random() * lista.length)];
}

function mostrarRandom(pelicula) {
  randomContent.replaceChildren();

  const titulo = document.createElement('h3');
  titulo.className = 'random-content__title';
  titulo.textContent = pelicula.titulo_es;
  randomContent.appendChild(titulo);

  if (pelicula.titulo_original && pelicula.titulo_original !== pelicula.titulo_es) {
    const orig = document.createElement('p');
    orig.className = 'random-content__original';
    orig.textContent = pelicula.titulo_original;
    randomContent.appendChild(orig);
  }

  const meta = document.createElement('p');
  meta.className = 'random-content__meta';
  const partes = [];
  if (pelicula.año) partes.push(pelicula.año);
  if (pelicula.duracion) partes.push(`${pelicula.duracion} min`);
  if (pelicula.director) partes.push(pelicula.director);
  if (partes.length) meta.textContent = partes.join(' · ');
  if (partes.length) randomContent.appendChild(meta);

  if (!pelicula._extraExterna) {
    const filaLb = document.createElement('div');
    filaLb.className = 'lbxd-fila';
    filaLb.appendChild(crearBotonLetterboxd(pelicula, false));
    randomContent.appendChild(filaLb);
  }

  if (pelicula.sinopsis) {
    const sin = document.createElement('p');
    sin.className = 'random-content__synopsis';
    sin.textContent = pelicula.sinopsis;
    randomContent.appendChild(sin);
  }

  randomModal.showModal();
}

function randomDesdeFiltros() {
  const lista = peliculasFiltradas();
  if (!lista.length) {
    alert('No hay películas que coincidan con los filtros actuales.');
    return;
  }
  mostrarRandom(elegirAlAzar(lista));
}

function randomDesdeSeleccion() {
  const lista = seleccionTemporal
    .map(id => {
      if (id.startsWith('custom:')) {
        return { titulo_es: id.slice(7), _extraExterna: true };
      }
      return peliculas.find(p => p._id === id);
    })
    .filter(Boolean);

  if (!lista.length) {
    alert('Añade alguna película a la selección temporal primero.');
    return;
  }
  mostrarRandom(elegirAlAzar(lista));
}

/* --------------------------------------------------------------------------
   Contador y mensajes de estado
   -------------------------------------------------------------------------- */

function actualizarContador(visibles, total) {
  contador.textContent = `Mostrando ${visibles} de ${total} películas`;
}

function actualizarMensajeEstado(numeroResultados) {
  if (numeroResultados === 0) {
    mensajeEstado.hidden = false;
    mensajeEstado.textContent =
      peliculas.length === 0
        ? 'El catálogo está vacío.'
        : 'No hay películas que coincidan con los filtros seleccionados.';
  } else {
    mensajeEstado.hidden = true;
    mensajeEstado.textContent = '';
  }
}

/* --------------------------------------------------------------------------
   Limpiar filtros
   -------------------------------------------------------------------------- */

function limpiarFiltros() {
  buscador.value = '';
  filtroDecada.value = 'todas';
  filtroGenero.value = 'todos';
  filtroEstado.value = 'todas';
  if (filtroDuracion) filtroDuracion.value = 'todas';
  filtroOrden.value = 'json-desc';
  applyFilters();
  buscador.focus();
}

/* --------------------------------------------------------------------------
   Enlaces de Letterboxd desde la web (solo admin)
   Se guardan en Firebase (/enlaces_letterboxd/<id>) y mandan sobre el JSON.
   La nota la rellena después actualizar_letterboxd.py (GitHub Actions).
   -------------------------------------------------------------------------- */

let enlaceActual = null;

/* Guarda en Firebase un valor por película (/<ruta>/<id>). Lanza error si falla. */
async function guardarValorPelicula(ruta, pelicula, valor) {
  const r = await fetch(`${FIREBASE_URL}/${ruta}/${pelicula._id}.json`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(valor)
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
}

/* Guarda (o quita, con url vacía) el enlace de una película. */
async function guardarEnlace(pelicula, url) {
  await guardarValorPelicula('enlaces_letterboxd', pelicula, url);
  enlacesGuardados[pelicula._id] = url;
  pelicula.letterboxd = url;
  pelicula._nota = leerNota(url);
}

/* Guarda (o quita, con url vacía) el póster de una película. */
async function guardarCaratula(pelicula, url) {
  await guardarValorPelicula('caratulas', pelicula, url);
  caratulasGuardadas[pelicula._id] = url;
  pelicula.caratula = url;
}

function peliculaConEnlace(url, excepto) {
  return peliculas.find(p => p !== excepto && p.letterboxd === url);
}

/* Devuelve la URL del póster limpia, '' si está vacía o null si no es una dirección http(s) */
function normalizarUrlPoster(valor) {
  const url = String(valor == null ? '' : valor).trim();
  if (!url) return '';
  return /^https?:\/\/[^\s]+$/i.test(url) ? url : null;
}

let previewTemporizador = null;

function actualizarPreview() {
  const url = normalizarUrlPoster(enlaceCaratula.value);
  enlacePreviewAviso.hidden = true;
  if (!url) {
    enlacePreview.hidden = true;
    enlacePreview.removeAttribute('src');
    return;
  }
  enlacePreview.hidden = false;
  enlacePreview.src = url;
}

function abrirEnlace(pelicula) {
  if (!esAdmin) return;
  enlaceActual = pelicula;
  enlacePelicula.textContent = `${pelicula.titulo_es} (${pelicula.año})`;
  enlaceBuscar.href = urlBusquedaLetterboxd(pelicula);
  enlaceUrl.value = pelicula.letterboxd || '';
  enlaceCaratula.value = pelicula.caratula || '';
  enlaceQuitar.hidden = !pelicula.letterboxd;
  enlaceError.hidden = true;
  actualizarPreview();
  enlaceModal.showModal();
  enlaceUrl.focus();
  enlaceUrl.select();
}

async function enviarEnlace(e) {
  e.preventDefault();
  const crudoLb = enlaceUrl.value.trim();
  const url = crudoLb ? normalizarUrlLetterboxd(crudoLb) : '';
  if (crudoLb && !url) {
    mostrarError(enlaceError, 'Ese enlace de Letterboxd no vale: debe ser de la página de la película (letterboxd.com/film/...). Los enlaces cortos boxd.it no sirven.');
    return;
  }
  const poster = normalizarUrlPoster(enlaceCaratula.value);
  if (poster === null) {
    mostrarError(enlaceError, 'El enlace del póster debe empezar por http:// o https:// y ser la dirección de una imagen.');
    return;
  }
  if (url) {
    const repetida = peliculaConEnlace(url, enlaceActual);
    if (repetida) {
      mostrarError(enlaceError, `Ese enlace de Letterboxd ya lo tiene "${repetida.titulo_es}" (${repetida.año}).`);
      return;
    }
  }
  try {
    // Solo se escribe lo que ha cambiado
    if (url !== (enlaceActual.letterboxd || '')) await guardarEnlace(enlaceActual, url);
    if (poster !== (enlaceActual.caratula || '')) await guardarCaratula(enlaceActual, poster);
  } catch (err) {
    console.error(err);
    mostrarError(enlaceError, 'No se pudo guardar. Revisa la conexión e inténtalo de nuevo.');
    return;
  }
  enlaceModal.close();
  applyFilters();
}

/* "Quitar enlace": vacía el campo de Letterboxd y guarda (respeta lo que se haya cambiado del póster) */
function quitarEnlace() {
  enlaceUrl.value = '';
  enlaceForm.requestSubmit();
}

function mostrarError(elemento, mensaje) {
  elemento.textContent = mensaje;
  elemento.hidden = !mensaje;
}

/* ---- Modo rápido: recorre las películas sin enlace de una en una ---- */

let rapidoLista = [];
let rapidoIndice = 0;
let rapidoGuardando = false;

function actualizarBotonRapido() {
  const pendientes = peliculas.filter(p => !p.letterboxd).length;
  btnRapido.textContent = `Enlaces rápidos (${pendientes})`;
  btnRapido.hidden = !esAdmin || pendientes === 0;
}

function abrirRapido() {
  if (!esAdmin) return;
  rapidoLista = peliculas.filter(p => !p.letterboxd);
  rapidoIndice = 0;
  if (!rapidoLista.length) return;
  mostrarRapido();
  rapidoModal.showModal();
  rapidoUrl.focus();
}

function mostrarRapido() {
  const terminado = rapidoIndice >= rapidoLista.length;
  rapidoFormulario.hidden = terminado;
  rapidoFin.hidden = !terminado;
  mostrarError(rapidoError, '');

  if (terminado) {
    rapidoProgreso.textContent = `Repasadas ${rapidoLista.length} películas`;
    return;
  }

  const p = rapidoLista[rapidoIndice];
  rapidoProgreso.textContent = `Película ${rapidoIndice + 1} de ${rapidoLista.length}`;
  rapidoPeli.replaceChildren();

  const urlPoster = String(p.caratula || '').trim();
  if (urlPoster) {
    const img = document.createElement('img');
    img.className = 'rapido-peli__poster';
    img.src = urlPoster;
    img.alt = '';
    img.addEventListener('error', () => img.remove(), { once: true });
    rapidoPeli.appendChild(img);
  }
  const info = document.createElement('div');
  info.className = 'rapido-peli__info';
  const titulo = document.createElement('p');
  titulo.className = 'rapido-peli__titulo';
  titulo.textContent = p.titulo_es;
  info.appendChild(titulo);
  const original = String(p.titulo_original || '').trim();
  if (original && original !== p.titulo_es) {
    const o = document.createElement('p');
    o.className = 'rapido-peli__detalle';
    o.textContent = original;
    info.appendChild(o);
  }
  const detalle = document.createElement('p');
  detalle.className = 'rapido-peli__detalle';
  detalle.textContent = [p.año, p.director].filter(Boolean).join(' · ');
  info.appendChild(detalle);
  rapidoPeli.appendChild(info);

  rapidoBuscar.href = urlBusquedaLetterboxd(p);
  rapidoUrl.value = '';
  rapidoAnterior.disabled = rapidoIndice === 0;
  rapidoUrl.focus();
}

async function procesarRapido() {
  if (rapidoGuardando || rapidoIndice >= rapidoLista.length) return;
  const crudo = rapidoUrl.value.trim();
  if (!crudo) return;
  const url = normalizarUrlLetterboxd(crudo);
  if (!url) {
    mostrarError(rapidoError, 'Ese enlace no vale: debe ser de la página de la película (letterboxd.com/film/...). Los enlaces cortos boxd.it no sirven.');
    return;
  }
  const p = rapidoLista[rapidoIndice];
  const repetida = peliculaConEnlace(url, p);
  if (repetida) {
    mostrarError(rapidoError, `Ese enlace ya lo tiene "${repetida.titulo_es}" (${repetida.año}). ¿Has copiado el de la película correcta?`);
    return;
  }
  rapidoGuardando = true;
  try {
    await guardarEnlace(p, url);
    rapidoIndice++;
    mostrarRapido();
  } catch (err) {
    console.error(err);
    mostrarError(rapidoError, 'No se pudo guardar. Revisa la conexión e inténtalo de nuevo.');
  } finally {
    rapidoGuardando = false;
  }
}

/* --------------------------------------------------------------------------
   Panel de admin: añadir y eliminar películas
   Las películas nuevas se guardan en Firebase (/peliculas_extra) y se mezclan
   con peliculas.json al cargar la web, así que no hay que tocar el JSON.
   -------------------------------------------------------------------------- */

// Sinónimos habituales -> categoría que ya existe (solo se aplican si la categoría existe)
const ALIAS_GENEROS = {
  'guerra': 'Bélico', 'belica': 'Bélico', 'belico': 'Bélico',
  'sci-fi': 'Ciencia ficción', 'sci fi': 'Ciencia ficción', 'science fiction': 'Ciencia ficción',
  'policiaco': 'Crimen', 'policiaca': 'Crimen', 'policial': 'Crimen', 'gangsters': 'Crimen',
  'noir': 'Cine negro', 'film noir': 'Cine negro', 'neo-noir': 'Cine negro',
  'horror': 'Terror', 'biografia': 'Biográfico', 'biografica': 'Biográfico', 'biopic': 'Biográfico',
  'historia': 'Histórico', 'historica': 'Histórico', 'deporte': 'Deportes', 'deportivo': 'Deportes',
  'suspenso': 'Suspense', 'aventuras': 'Aventura', 'fantastico': 'Fantasía', 'fantastica': 'Fantasía',
  'romantico': 'Romance', 'romantica': 'Romance', 'familiar': 'Familia',
  'epica': 'Épico', 'epico': 'Épico'
};

let borradores = []; // películas analizadas, pendientes de guardar

function mapearGenero(texto) {
  const clave = normalizarTexto(normalizarGenero(texto));
  if (!clave) return null;
  const directo = generosPermitidos.find(g => normalizarTexto(g) === clave);
  if (directo) return directo;
  const alias = ALIAS_GENEROS[clave];
  return alias && generosPermitidos.includes(alias) ? alias : null;
}

function aLista(valor) {
  if (Array.isArray(valor)) return valor.map(v => String(v).trim()).filter(Boolean);
  if (typeof valor === 'string' && valor.trim()) return [valor.trim()];
  return [];
}

/* Acepta el JSON tal cual lo devuelve DeepSeek (con o sin ```json, con texto antes/después) */
function extraerJson(texto) {
  let t = String(texto || '').trim();
  const inicio = t.search(/[\[{]/);
  const fin = Math.max(t.lastIndexOf(']'), t.lastIndexOf('}'));
  if (inicio < 0 || fin < inicio) throw new Error('No encuentro ningún JSON en el texto pegado.');
  t = t.slice(inicio, fin + 1);
  let datos;
  try {
    datos = JSON.parse(t);
  } catch (e) {
    throw new Error(`El JSON no es válido: ${e.message}`);
  }
  const lista = Array.isArray(datos) ? datos : [datos];
  if (!lista.length) throw new Error('El JSON está vacío.');
  return lista;
}

function crearBorrador(raw) {
  const avisos = [];
  const errores = [];
  raw = raw && typeof raw === 'object' ? raw : {};

  const titulo_es = typeof raw.titulo_es === 'string' ? raw.titulo_es : '';
  if (!titulo_es.trim()) errores.push('Falta "titulo_es".');

  const anio = Number(raw['año'] ?? raw.anio ?? raw.year);
  if (!Number.isInteger(anio) || anio < 1880 || anio > 2100) errores.push('El año no es válido.');

  const generosOriginales = aLista(raw.generos);
  const generos = [];
  const descartados = [];
  generosOriginales.forEach(g => {
    const m = mapearGenero(g);
    if (!m) descartados.push(g);
    else if (!generos.includes(m)) generos.push(m);
  });
  if (descartados.length) avisos.push(`Géneros que no existen en el catálogo y se han quitado: ${descartados.join(', ')}.`);

  const duracion = Number(raw.duracion);
  if (!(duracion > 0)) avisos.push('No hay duración válida.');
  if (!String(raw.director || '').trim()) avisos.push('No hay director.');

  const datos = {
    titulo_es,
    titulo_original: typeof raw.titulo_original === 'string' ? raw.titulo_original : titulo_es,
    'año': anio,
    decada: Number.isInteger(anio) ? Math.floor(anio / 10) * 10 : 0,
    director: String(raw.director || '').trim(),
    duracion: duracion > 0 ? Math.round(duracion) : 0,
    pais: aLista(raw.pais),
    generos,
    subgeneros: aLista(raw.subgeneros),
    sinopsis: String(raw.sinopsis || '').trim(),
    vista: false,
    caratula: String(raw.caratula || '').trim(),
    letterboxd: normalizarUrlLetterboxd(raw.letterboxd)
  };

  let duplicada = false;
  if (!errores.length) {
    const id = computeMovieId(datos);
    const orig = normalizarTexto(datos.titulo_original);
    duplicada = [...peliculas].some(p => p._id === id || (normalizarTexto(p.titulo_original) === orig && Number(p.año) === anio));
    if (duplicada) avisos.push('Ya hay una película igual en el catálogo. Se deja sin marcar.');
  }

  return { datos, avisos, errores, incluir: !errores.length && !duplicada };
}

function borradorGuardable(b) {
  return b.incluir && !b.errores.length && b.datos.generos.length > 0;
}

function actualizarBotonGuardar() {
  const n = borradores.filter(borradorGuardable).length;
  addGuardar.disabled = n === 0;
  addGuardar.textContent = n === 1 ? 'Guardar 1 película' : `Guardar ${n} películas`;
}

function mostrarErrorAdd(mensaje) {
  addError.textContent = mensaje;
  addError.hidden = !mensaje;
}

function mostrarEstadoAdd(mensaje) {
  addEstado.textContent = mensaje;
  addEstado.hidden = !mensaje;
}

function abrirAdd() {
  if (!esAdmin) return;
  mostrarErrorAdd('');
  irAPaso(1);
  addModal.showModal();
  addJson.focus();
}

function irAPaso(paso) {
  addPaso1.hidden = paso !== 1;
  addPaso2.hidden = paso !== 2;
  addAnalizar.hidden = paso !== 1;
  addGuardar.hidden = paso !== 2;
  addVolver.hidden = paso !== 2;
}

function analizarJson() {
  mostrarErrorAdd('');
  mostrarEstadoAdd('');
  try {
    borradores = extraerJson(addJson.value).map(crearBorrador);
  } catch (e) {
    mostrarErrorAdd(e.message);
    return;
  }
  renderizarBorradores();
  irAPaso(2);
}

function crearChipGenero(borrador, genero) {
  const chip = document.createElement('span');
  chip.className = 'add-chip';
  chip.textContent = genero;
  const quitar = document.createElement('button');
  quitar.type = 'button';
  quitar.className = 'add-chip__quitar';
  quitar.textContent = '×';
  quitar.setAttribute('aria-label', `Quitar el género ${genero}`);
  quitar.addEventListener('click', () => {
    borrador.datos.generos = borrador.datos.generos.filter(g => g !== genero);
    renderizarBorradores();
  });
  chip.appendChild(quitar);
  return chip;
}

function crearCampoUrl(etiqueta, valor, placeholder, alCambiar) {
  const campo = document.createElement('div');
  campo.className = 'field';
  const label = document.createElement('label');
  label.textContent = etiqueta;
  const input = document.createElement('input');
  input.type = 'url';
  input.className = 'input';
  input.placeholder = placeholder;
  input.value = valor;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.addEventListener('input', () => alCambiar(input.value.trim()));
  label.appendChild(input);
  campo.appendChild(label);
  return campo;
}

function renderizarBorradores() {
  addLista.replaceChildren();

  borradores.forEach(b => {
    const fila = document.createElement('article');
    fila.className = 'add-row' + (b.errores.length ? ' add-row--error' : '');

    const cabecera = document.createElement('label');
    cabecera.className = 'add-row__cabecera';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = b.incluir;
    check.disabled = b.errores.length > 0;
    check.addEventListener('change', () => {
      b.incluir = check.checked;
      actualizarBotonGuardar();
    });
    const titulo = document.createElement('span');
    titulo.className = 'add-row__titulo';
    titulo.textContent = b.datos.titulo_es || '(sin título)';
    const detalle = document.createElement('span');
    detalle.className = 'add-row__detalle';
    detalle.textContent = [b.datos.titulo_original !== b.datos.titulo_es ? b.datos.titulo_original : '', b.datos.año || '', b.datos.director]
      .filter(Boolean).join(' · ');
    cabecera.append(check, titulo, detalle);
    fila.appendChild(cabecera);

    [...b.errores, ...b.avisos].forEach((texto, i) => {
      const p = document.createElement('p');
      p.className = i < b.errores.length ? 'add-row__error' : 'add-row__aviso';
      p.textContent = texto;
      fila.appendChild(p);
    });

    if (!b.errores.length) {
      // Géneros: solo se pueden elegir los que ya existen
      const generos = document.createElement('div');
      generos.className = 'add-chips';
      b.datos.generos.forEach(g => generos.appendChild(crearChipGenero(b, g)));

      const disponibles = generosPermitidos.filter(g => !b.datos.generos.includes(g));
      if (disponibles.length) {
        const selector = document.createElement('select');
        selector.className = 'select add-chips__selector';
        selector.setAttribute('aria-label', `Añadir género a ${b.datos.titulo_es}`);
        const base = document.createElement('option');
        base.value = '';
        base.textContent = '+ género';
        selector.appendChild(base);
        disponibles.forEach(g => {
          const o = document.createElement('option');
          o.value = g;
          o.textContent = g;
          selector.appendChild(o);
        });
        selector.addEventListener('change', () => {
          if (!selector.value) return;
          b.datos.generos.push(selector.value);
          renderizarBorradores();
        });
        generos.appendChild(selector);
      }
      fila.appendChild(generos);

      if (!b.datos.generos.length) {
        const p = document.createElement('p');
        p.className = 'add-row__error';
        p.textContent = 'Elige al menos un género.';
        fila.appendChild(p);
      }

      const campos = document.createElement('div');
      campos.className = 'add-row__campos';
      campos.appendChild(crearCampoUrl('Póster (enlace a la imagen)', b.datos.caratula, 'https://a.ltrbxd.com/...', v => { b.datos.caratula = v; }));
      const campoLb = crearCampoUrl('Enlace de Letterboxd', b.datos.letterboxd, 'https://letterboxd.com/film/...', v => { b.datos.letterboxd = v; });
      campos.appendChild(campoLb);
      fila.appendChild(campos);
    }

    addLista.appendChild(fila);
  });

  actualizarBotonGuardar();
}

async function guardarBorradores() {
  const lista = borradores.filter(borradorGuardable);
  if (!lista.length) return;

  // Validar los enlaces de Letterboxd antes de guardar nada
  for (const b of lista) {
    const crudo = String(b.datos.letterboxd || '').trim();
    if (crudo && !normalizarUrlLetterboxd(crudo)) {
      mostrarErrorAdd(`El enlace de Letterboxd de "${b.datos.titulo_es}" no es de una película (debe ser letterboxd.com/film/...).`);
      return;
    }
  }
  mostrarErrorAdd('');

  addGuardar.disabled = true;
  addGuardar.textContent = 'Guardando…';
  const ahora = Date.now();
  const guardadas = [];
  const fallidas = [];

  for (let i = 0; i < lista.length; i++) {
    const d = lista[i].datos;
    const registro = { ...d, letterboxd: normalizarUrlLetterboxd(d.letterboxd), 'añadida': ahora + i };
    const id = computeMovieId(registro);
    try {
      const r = await fetch(`${FIREBASE_URL}/peliculas_extra/${id}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(registro)
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      guardadas.push({ ...registro, _firebaseKey: id, _extra: true });
      lista[i].guardada = true;
    } catch (e) {
      console.error('No se pudo guardar', registro.titulo_es, e);
      fallidas.push(registro.titulo_es);
    }
  }

  if (guardadas.length) {
    extras = [...extras, ...guardadas];
    reconstruirCatalogo();
    inicializarFiltros();
    applyFilters();
  }

  borradores = borradores.filter(b => !b.guardada);
  if (fallidas.length) {
    mostrarErrorAdd(`No se pudieron guardar: ${fallidas.join(', ')}. Revisa la conexión y vuelve a intentarlo.`);
    renderizarBorradores();
  } else {
    addJson.value = '';
    irAPaso(1);
    mostrarEstadoAdd(`Guardadas ${guardadas.length} película${guardadas.length === 1 ? '' : 's'}. El enlace y la nota de Letterboxd se completan solos en la siguiente actualización automática.`);
  }
}

async function eliminarExtra(pelicula) {
  if (!esAdmin || !pelicula._extra) return;
  if (!confirm(`¿Eliminar "${pelicula.titulo_es}" del catálogo? Esta acción no se puede deshacer.`)) return;
  try {
    const r = await fetch(`${FIREBASE_URL}/peliculas_extra/${pelicula._firebaseKey || pelicula._id}.json`, { method: 'DELETE' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
  } catch (e) {
    console.error('No se pudo eliminar:', e);
    alert('No se pudo eliminar la película. Inténtalo de nuevo.');
    return;
  }
  extras = extras.filter(x => x._firebaseKey !== (pelicula._firebaseKey || pelicula._id));
  seleccionTemporal = seleccionTemporal.filter(id => id !== pelicula._id);
  reconstruirCatalogo();
  inicializarFiltros();
  applyFilters();
  actualizarFabTemporal();
}

/* Copia el prompt de DeepSeek (prompt_deepseek.txt) con la lista de géneros actual */
async function copiarPrompt() {
  const original = addCopiarPrompt.textContent;
  try {
    const r = await fetch('prompt_deepseek.txt', { cache: 'no-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const texto = (await r.text()).replace(/\{\{GENEROS\}\}/g, generosPermitidos.join(', '));
    await navigator.clipboard.writeText(texto);
    addCopiarPrompt.textContent = 'Prompt copiado';
  } catch (e) {
    console.error(e);
    addCopiarPrompt.textContent = 'No se pudo copiar';
  }
  setTimeout(() => { addCopiarPrompt.textContent = original; }, 2000);
}

/* --------------------------------------------------------------------------
   Eventos e inicialización
   -------------------------------------------------------------------------- */

buscador.addEventListener('input', applyFilters);
filtroDecada.addEventListener('change', applyFilters);
filtroGenero.addEventListener('change', applyFilters);
filtroEstado.addEventListener('change', applyFilters);
filtroOrden.addEventListener('change', applyFilters);
if (filtroDuracion) filtroDuracion.addEventListener('change', applyFilters);
btnLimpiar.addEventListener('click', limpiarFiltros);
if (btnRandomFiltros) btnRandomFiltros.addEventListener('click', randomDesdeFiltros);

// Enlaces de Letterboxd (cuadro individual y modo rápido)
enlaceForm.addEventListener('submit', enviarEnlace);
enlaceQuitar.addEventListener('click', quitarEnlace);
enlaceUrl.addEventListener('input', () => { if (!enlaceError.hidden) mostrarError(enlaceError, ''); });
enlaceCaratula.addEventListener('input', () => {
  if (!enlaceError.hidden) mostrarError(enlaceError, '');
  clearTimeout(previewTemporizador);
  previewTemporizador = setTimeout(actualizarPreview, 400);
});
enlacePreview.addEventListener('error', () => {
  enlacePreview.hidden = true;
  enlacePreviewAviso.hidden = false;
});
btnRapido.addEventListener('click', abrirRapido);
// Al pegar el enlace se guarda solo y salta a la siguiente película
rapidoUrl.addEventListener('paste', () => setTimeout(procesarRapido, 0));
rapidoUrl.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    e.preventDefault();
    procesarRapido();
  }
});
rapidoUrl.addEventListener('input', () => { if (!rapidoError.hidden) mostrarError(rapidoError, ''); });
rapidoSaltar.addEventListener('click', () => { rapidoIndice++; mostrarRapido(); });
rapidoAnterior.addEventListener('click', () => { if (rapidoIndice > 0) { rapidoIndice--; mostrarRapido(); } });
// Al cerrar el modo rápido se repintan las tarjetas con los enlaces nuevos
rapidoModal.addEventListener('close', applyFilters);

// Panel de admin: añadir películas
btnAdd.addEventListener('click', abrirAdd);
addAnalizar.addEventListener('click', analizarJson);
addGuardar.addEventListener('click', guardarBorradores);
addVolver.addEventListener('click', () => { mostrarErrorAdd(''); irAPaso(1); });
addCopiarPrompt.addEventListener('click', copiarPrompt);

// Login / logout
btnLogin.addEventListener('click', abrirLogin);
btnLogout.addEventListener('click', cerrarSesion);
loginForm.addEventListener('submit', enviarLogin);

// FAB: abrir modal de selección temporal
if (temporalFab) {
  temporalFab.addEventListener('click', () => {
    renderizarTemporal();
    temporalModal.showModal();
  });
}

// Input para añadir títulos externos
if (temporalAddBtn) {
  temporalAddBtn.addEventListener('click', agregarExtraTemporal);
}
if (temporalInput) {
  temporalInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      agregarExtraTemporal();
    }
  });
}

// Botones dentro de los modales (delegación simple)
document.addEventListener('click', (e) => {
  const accion = e.target.closest('[data-action]');
  if (!accion) return;
  const a = accion.dataset.action;

  if (a === 'close-modal' && temporalModal) temporalModal.close();
  if (a === 'clear-temporal') {
    seleccionTemporal = [];
    actualizarFabTemporal();
    renderizarTemporal();
    grid.querySelectorAll('[data-action="toggle-temporal"]').forEach(b => {
      const id = b.closest('.movie-card')?.dataset.id;
      const p = peliculas.find(x => x._id === id);
      if (p) actualizarBotonTemporal(b, p);
    });
  }
  if (a === 'random-temporal') randomDesdeSeleccion();
  if (a === 'close-random' && randomModal) randomModal.close();
  if (a === 'close-login' && loginModal) loginModal.close();
  if (a === 'close-add' && addModal) addModal.close();
  if (a === 'close-enlace' && enlaceModal) enlaceModal.close();
  if (a === 'close-rapido' && rapidoModal) rapidoModal.close();
});

// Cerrar modales al hacer click en el backdrop
// (el panel de añadir no se cierra al pulsar fuera, para no perder el JSON pegado)
[temporalModal, randomModal, loginModal, enlaceModal].forEach(m => {
  if (!m) return;
  m.addEventListener('click', (e) => {
    if (e.target === m) m.close();
  });
});

esAdmin = leerSesion();
actualizarUIAuth();
cargarPeliculas();